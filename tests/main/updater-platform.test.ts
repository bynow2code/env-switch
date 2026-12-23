import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { IPC_CHANNELS } from '../../src/shared/types'

const mocks = vi.hoisted(() => ({
  httpsGetJson: vi.fn(),
  downloadFile: vi.fn(),
  withTimeout: vi.fn((p: Promise<any>) => p),
  spawn: vi.fn((_a?: unknown, _b?: unknown, _c?: unknown) => ({ unref: vi.fn() })),
  existsSync: vi.fn(() => true),
  rmSync: vi.fn(),
  mkdirSync: vi.fn(),
  writeFileSync: vi.fn(),
  openExternal: vi.fn(),
  readdirSync: vi.fn(() => ['EnvSwitch.app'])
}))

vi.mock('electron', () => ({ ipcMain: {}, app: {}, shell: {} }))
vi.mock('../../src/main/updater/net', () => ({
  httpsGetJson: mocks.httpsGetJson,
  downloadFile: mocks.downloadFile,
  withTimeout: mocks.withTimeout
}))
vi.mock('node:child_process', () => ({ spawn: (a: unknown, b: unknown, c: unknown) => mocks.spawn(a, b, c), execSync: vi.fn(), exec: vi.fn() }))
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return { ...actual, default: {
    ...actual,
    existsSync: mocks.existsSync,
    rmSync: mocks.rmSync,
    mkdirSync: mocks.mkdirSync,
    writeFileSync: mocks.writeFileSync,
    readdirSync: mocks.readdirSync
  } }
})

import { registerWinLinuxUpdater } from '../../src/main/updater/win-linux'
import { registerMacUpdater } from '../../src/main/updater/mac'
import { createProgress } from '../../src/main/updater/progress'

function makeDeps(isAppImage: boolean) {
  const handlers = new Map<string, (...a: any[]) => any>()
  const send = vi.fn()
  const app = { getVersion: () => '1.0.0', getPath: () => '/tmp', quit: vi.fn() }
  const progress = createProgress(send)
  return {
    handlers,
    send,
    app,
    deps: {
      ipcMain: {
        handle: (ch: string, fn: (...a: any[]) => any) => {
          if (handlers.has(ch)) throw new Error(`Attempted to register a second handler for '${ch}'`)
          handlers.set(ch, fn)
        }
      },
      app,
      shell: { openExternal: mocks.openExternal },
      log: vi.fn(), logErr: vi.fn(),
      send, progress,
      isAppImage
    } as any
  }
}

describe('win/linux updater', () => {
  const origPlatform = process.platform
  beforeEach(() => {
    vi.clearAllMocks()
    Object.defineProperty(process, 'platform', { value: 'linux' })
    mocks.withTimeout.mockImplementation((p: Promise<any>) => p)
    mocks.downloadFile.mockResolvedValue('/tmp/f')
    mocks.httpsGetJson.mockResolvedValue({ tag_name: 'v2.0.0', body: 'notes' })
  })

  it('check: reports not-available when latest <= current', async () => {
    const { handlers, send, deps } = makeDeps(false)
    registerWinLinuxUpdater(deps)
    mocks.httpsGetJson.mockResolvedValue({ tag_name: 'v1.0.0' })
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'not-available', version: '1.0.0' }))
  })

  it('check: deb mode reports manualInstall', async () => {
    const { handlers, send, deps } = makeDeps(false)
    registerWinLinuxUpdater(deps)
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'available', version: '2.0.0', manualInstall: true }))
  })

  it('check: AppImage mode reports available with asset, or error without', async () => {
    const { handlers, send, deps } = makeDeps(true)
    registerWinLinuxUpdater(deps)
    mocks.httpsGetJson.mockResolvedValueOnce({ tag_name: 'v2.0.0', assets: [{ name: 'EnvSwitch-2.0.0.AppImage', browser_download_url: 'https://x/a.AppImage' }] })
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'available', version: '2.0.0', updateKind: 'appimage' }))

    send.mockClear()
    mocks.httpsGetJson.mockResolvedValueOnce({ tag_name: 'v2.0.0', assets: [] })
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: expect.stringContaining('AppImage') }))
  })

  it('check: handles network error', async () => {
    const { handlers, send, deps } = makeDeps(false)
    registerWinLinuxUpdater(deps)
    mocks.httpsGetJson.mockRejectedValue(new Error('offline'))
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: 'offline' }))
  })

  it('check: ignores re-entrant calls', async () => {
    const { handlers, deps } = makeDeps(false)
    registerWinLinuxUpdater(deps)
    let resolve!: (v: any) => void
    mocks.httpsGetJson.mockReturnValue(new Promise((r) => { resolve = r }))
    const p1 = handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    resolve({ tag_name: 'v0.0.1' })
    await p1
    expect(mocks.httpsGetJson).toHaveBeenCalledTimes(1)
  })

  it('download: deb mode opens releases page', async () => {
    const { handlers, deps } = makeDeps(false)
    registerWinLinuxUpdater(deps)
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    expect(mocks.openExternal).toHaveBeenCalledWith(expect.stringContaining('/releases'))
  })

  it('download: AppImage requires a prior check, then downloads with progress', async () => {
    const { handlers, send, deps } = makeDeps(true)
    registerWinLinuxUpdater(deps)
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: expect.stringContaining('请先检查更新') }))

    send.mockClear()
    mocks.httpsGetJson.mockResolvedValueOnce({ tag_name: 'v2.0.0', assets: [{ name: 'EnvSwitch-2.0.0.AppImage', browser_download_url: 'https://x/a.AppImage' }] })
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    send.mockClear()
    mocks.downloadFile.mockImplementationOnce(async (_url: string, _p: string, onProgress: (n: number) => void) => { onProgress(50); return '/tmp/f' })
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'downloading', progress: 50 }))
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'downloaded' }))
  })

  it('download: AppImage handles failure', async () => {
    const { handlers, send, deps } = makeDeps(true)
    registerWinLinuxUpdater(deps)
    mocks.httpsGetJson.mockResolvedValueOnce({ tag_name: 'v2.0.0', assets: [{ name: 'EnvSwitch-2.0.0.AppImage', browser_download_url: 'https://x/a.AppImage' }] })
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    send.mockClear()
    mocks.downloadFile.mockRejectedValue(new Error('download failed'))
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: 'download failed' }))
  })

  it('start: deb mode opens releases; AppImage requires prior download then spawns script', async () => {
    const { handlers, send, deps, app } = makeDeps(false)
    registerWinLinuxUpdater(deps)
    await handlers.get(IPC_CHANNELS.UPDATE_START)!()
    expect(mocks.openExternal).toHaveBeenCalled()

    const ctx2 = makeDeps(true)
    registerWinLinuxUpdater(ctx2.deps)
    await ctx2.handlers.get(IPC_CHANNELS.UPDATE_START)!()
    expect(ctx2.send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: '尚未下载更新' }))

    // complete check + download
    mocks.httpsGetJson.mockResolvedValueOnce({ tag_name: 'v2.0.0', assets: [{ name: 'EnvSwitch-2.0.0.AppImage', browser_download_url: 'https://x/a.AppImage' }] })
    await ctx2.handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    mocks.downloadFile.mockResolvedValueOnce('/tmp/f')
    await ctx2.handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    await ctx2.handlers.get(IPC_CHANNELS.UPDATE_START)!()
    expect(mocks.writeFileSync).toHaveBeenCalled()
    expect(mocks.spawn).toHaveBeenCalledWith('bash', expect.arrayContaining([expect.stringContaining('install-appimage.sh')]), expect.anything())
    expect(ctx2.app.quit).toHaveBeenCalled()
  })

  afterEach(() => { Object.defineProperty(process, 'platform', { value: origPlatform }) })
})

describe('mac updater', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.withTimeout.mockImplementation((p: Promise<any>) => p)
    mocks.downloadFile.mockResolvedValue('/tmp/x.zip')
  })

  it('check reports not-available, no asset error, or available', async () => {
    const { handlers, send, deps } = makeDeps(false)
    registerMacUpdater(deps)
    mocks.httpsGetJson.mockResolvedValueOnce({ tag_name: 'v1.0.0' })
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'not-available' }))

    send.mockClear()
    mocks.httpsGetJson.mockResolvedValueOnce({ tag_name: 'v3.0.0', assets: [] })
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: expect.stringContaining('更新包') }))

    send.mockClear()
    mocks.httpsGetJson.mockResolvedValueOnce({ tag_name: 'v3.0.0', body: 'relnotes', assets: [{ name: 'EnvSwitch-3.0.0-x64.zip', browser_download_url: 'https://x/z.zip' }] })
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'available', version: '3.0.0' }))
  })

  it('check handles failure', async () => {
    const { handlers, send, deps } = makeDeps(false)
    registerMacUpdater(deps)
    mocks.httpsGetJson.mockRejectedValue(new Error('offline'))
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: 'offline' }))
  })

  it('download requires prior check, then downloads & extracts', async () => {
    const { handlers, send, deps } = makeDeps(false)
    registerMacUpdater(deps)
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: expect.stringContaining('请先检查更新') }))

    send.mockClear()
    mocks.httpsGetJson.mockResolvedValueOnce({ tag_name: 'v3.0.0', assets: [{ name: 'EnvSwitch-3.0.0-x64.zip', browser_download_url: 'https://x/z.zip' }] })
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    send.mockClear()
    // ditto spawn + readdirSync of extracted .app
    mocks.spawn.mockImplementationOnce(() => {
      const e: any = new EventEmitter()
      setTimeout(() => e.emit('close', 0), 0)
      return e
    })
    mocks.readdirSync.mockReturnValueOnce(['EnvSwitch.app'])
    mocks.downloadFile.mockImplementationOnce(async (_u: string, _p: string, onProgress: (n: number) => void) => { onProgress(75); return '/tmp/x.zip' })
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    await new Promise((r) => setTimeout(r, 10))
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'downloading', progress: 75 }))
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'downloaded' }))
  })

  it('start requires prior download then spawns install script', async () => {
    const { handlers, send, deps, app } = makeDeps(false)
    registerMacUpdater(deps)
    await handlers.get(IPC_CHANNELS.UPDATE_START)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: '尚未下载更新' }))

    // reach downloaded state via injected state through full flow
    mocks.httpsGetJson.mockResolvedValueOnce({ tag_name: 'v3.0.0', assets: [{ name: 'EnvSwitch-3.0.0-x64.zip', browser_download_url: 'https://x/z.zip' }] })
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    mocks.spawn.mockImplementationOnce(() => {
      const e: any = new EventEmitter()
      setTimeout(() => e.emit('close', 0), 0)
      return e
    })
    mocks.readdirSync.mockReturnValueOnce(['EnvSwitch.app'])
    mocks.downloadFile.mockResolvedValueOnce('/tmp/x.zip')
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    await new Promise((r) => setTimeout(r, 10))
    await handlers.get(IPC_CHANNELS.UPDATE_START)!()
    expect(mocks.writeFileSync).toHaveBeenCalled()
    expect(app.quit).toHaveBeenCalled()
  })
})
