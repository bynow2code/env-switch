import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash } from 'node:crypto'
import { app } from 'electron'
import { IPC_CHANNELS } from '../../src/shared/types'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  execFile: vi.fn((_a?: unknown, _b?: unknown, _c?: unknown): unknown => undefined),
  spawn: vi.fn((_a?: unknown, _b?: unknown, _c?: unknown) => ({
    once: (ev: string, cb: () => void) => { if (ev === 'spawn') setTimeout(cb, 0); return {} },
    unref: vi.fn()
  })),
  openExternal: vi.fn(),
  writeFile: vi.fn(),
  mkdtemp: vi.fn(async (_p?: unknown) => '/tmp/envswitch-update-abc'),
  readFile: vi.fn(),
  readdir: vi.fn(),
  mkdir: vi.fn(),
  rm: vi.fn(),
  access: vi.fn(),
  createReadStream: vi.fn(),
  createWriteStream: vi.fn(),
  setFeedURL: vi.fn()
}))

vi.mock('electron', () => ({
  ipcMain: {},
  app: { getVersion: () => '1.0.0', getAppPath: () => '/Applications/EnvSwitch.app/Contents/Resources/app.asar', quit: vi.fn() },
  shell: { openExternal: (...a: any[]) => mocks.openExternal(...a) }
}))
vi.mock('node:child_process', () => ({
  execFile: (...a: any[]) => mocks.execFile(...a),
  spawn: (...a: any[]) => mocks.spawn(...a)
}))
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  const createReadStream = (...a: any[]) => mocks.createReadStream(...a)
  const createWriteStream = (...a: any[]) => mocks.createWriteStream(...a)
  const readFileSync = vi.fn(() => '')
  return {
    ...actual,
    createReadStream,
    createWriteStream,
    readFileSync,
    default: { ...actual, createReadStream, createWriteStream, readFileSync }
  }
})
vi.mock('node:fs/promises', () => ({
  access: (...a: any[]) => mocks.access(...a),
  mkdtemp: (...a: any[]) => mocks.mkdtemp(...a),
  readFile: (...a: any[]) => mocks.readFile(...a),
  readdir: (...a: any[]) => mocks.readdir(...a),
  mkdir: (...a: any[]) => mocks.mkdir(...a),
  rm: (...a: any[]) => mocks.rm(...a),
  writeFile: (...a: any[]) => mocks.writeFile(...a),
  constants: { W_OK: 2 }
}))
vi.mock('../../src/main/updater/net', () => ({ withTimeout: (p: Promise<any>) => p }))

import { registerMacUpdater } from '../../src/main/updater/mac'
import { createProgress } from '../../src/main/updater/progress'

function makeDeps() {
  const handlers = new Map<string, (...a: any[]) => any>()
  const send = vi.fn()
  return {
    handlers, send,
    deps: {
      ipcMain: {
        handle: (ch: string, fn: (...a: any[]) => any) => {
          if (handlers.has(ch)) throw new Error(`Attempted to register a second handler for '${ch}'`)
          handlers.set(ch, fn)
        }
      },
      log: vi.fn(), logErr: vi.fn(), send, progress: createProgress(send)
    } as any
  }
}

function makeResponse(body: string, status = 200): any {
  const bytes = Buffer.from(body)
  let sent = false
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k: string) => k === 'content-length' ? String(bytes.length) : null },
    body: {
      getReader: () => ({
        read: async () => {
          if (sent) return { done: true }
          sent = true
          return { done: false, value: bytes }
        },
        cancel: async () => {}
      })
    }
  }
}

const zipContent = 'ZIPDATA'
const zipSha512 = createHash('sha512').update(zipContent).digest('base64')
// 固定 x64 文件名，避免与 beforeEach 里设置的 process.arch 在 arm64 机器上不一致
const manifest = `version: 2.0.0\nfiles:\n  - url: EnvSwitch-2.0.0-x64.zip\n    sha512: ${zipSha512}\n    size: 7\n`

function makeOut(): any {
  const out: any = {
    write: vi.fn(() => true),
    once: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    end: vi.fn((cb: () => void) => cb()),
    destroy: vi.fn()
  }
  return out
}

describe('mac updater (aligned with easy-ops, sha512 verification)', () => {
  const origArch = process.arch
  const origGetAppPath = app.getAppPath
  beforeEach(() => {
    app.getAppPath = origGetAppPath
    vi.clearAllMocks()
    mocks.fetch.mockReset()
    Object.defineProperty(process, 'arch', { value: 'x64' })
    global.fetch = mocks.fetch as any
    mocks.access.mockResolvedValue(undefined)
    mocks.readdir.mockResolvedValue(['EnvSwitch.app'])
    mocks.mkdir.mockResolvedValue(undefined)
    mocks.rm.mockResolvedValue(undefined)
    mocks.writeFile.mockResolvedValue(undefined)
    mocks.readFile.mockResolvedValue(manifest)
    mocks.execFile.mockImplementation(((_cmd: unknown, _args: unknown, cb: (e: any) => void) => cb(null)) as never)
  })
  afterEach(() => { Object.defineProperty(process, 'arch', { value: origArch }) })

  const releaseJson = () => ({
    ok: true, status: 200,
    json: async () => ({
      tag_name: 'v2.0.0',
      html_url: 'https://github.com/bynow2code/env-switch/releases/tag/v2.0.0',
      assets: [
        { name: `EnvSwitch-2.0.0-x64.zip`, browser_download_url: 'https://dl/x64.zip' },
        { name: 'latest-mac.yml', browser_download_url: 'https://dl/latest-mac.yml' }
      ]
    })
  })

  it('check reports available for a newer version', async () => {
    const { deps, handlers, send } = makeDeps()
    registerMacUpdater(deps)
    mocks.fetch.mockResolvedValueOnce(releaseJson())
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'available', version: '2.0.0' }))
  })

  it('download verifies sha512 against latest-mac.yml before extraction', async () => {
    const { deps, handlers, send } = makeDeps()
    registerMacUpdater(deps)
    mocks.fetch.mockResolvedValueOnce(releaseJson())
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    // manifest response, then zip response
    mocks.fetch.mockResolvedValueOnce(makeResponse(manifest))
      .mockResolvedValueOnce(makeResponse(zipContent))
    // sha512File reads stream; emulate stream emitting zipContent
    mocks.createReadStream.mockImplementation(() => ({
      on: (ev: string, fn: (...a: any[]) => void) => {
        if (ev === 'data') setTimeout(() => fn(Buffer.from(zipContent)), 0)
        if (ev === 'end') setTimeout(() => fn(), 1)
        return {}
      }
    }))
    mocks.createWriteStream.mockReturnValue(makeOut())
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'downloaded', version: '2.0.0' }))
    expect(mocks.execFile).toHaveBeenCalledWith('ditto', expect.arrayContaining(['-x', '-k']), expect.any(Function))
  })

  it('download rejects mismatched sha512 and opens release page', async () => {
    const { deps, handlers, send } = makeDeps()
    registerMacUpdater(deps)
    mocks.fetch.mockResolvedValueOnce(releaseJson())
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    mocks.fetch.mockResolvedValueOnce(makeResponse(manifest))
      .mockResolvedValueOnce(makeResponse('TAMPERED'))
    mocks.createReadStream.mockImplementation(() => ({
      on: (ev: string, fn: (...a: any[]) => void) => {
        if (ev === 'data') setTimeout(() => fn(Buffer.from('TAMPERED')), 0)
        if (ev === 'end') setTimeout(() => fn(), 1)
        return {}
      }
    }))
    mocks.createWriteStream.mockReturnValue(makeOut())
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: expect.stringContaining('sha512') }))
    expect(mocks.openExternal).toHaveBeenCalled()
    expect(mocks.execFile).not.toHaveBeenCalled()
  })

  it('UPDATE_START auto-replaces after successful download+check', async () => {
    const { deps, handlers, send } = makeDeps()
    registerMacUpdater(deps)
    mocks.fetch.mockResolvedValueOnce(releaseJson())
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    mocks.fetch.mockResolvedValueOnce(makeResponse(manifest)).mockResolvedValueOnce(makeResponse(zipContent))
    mocks.createReadStream.mockImplementation(() => ({
      on: (ev: string, fn: (...a: any[]) => void) => {
        if (ev === 'data') setTimeout(() => fn(Buffer.from(zipContent)), 0)
        if (ev === 'end') setTimeout(() => fn(), 1)
        return {}
      }
    }))
    mocks.createWriteStream.mockReturnValue(makeOut())
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    handlers.get(IPC_CHANNELS.UPDATE_START)!()
    await new Promise((r) => setTimeout(r, 20))
    expect(mocks.writeFile).toHaveBeenCalledWith(
      expect.stringContaining('envswitch-replace-'),
      expect.stringContaining('xattr -dr com.apple.quarantine'),
      { mode: 0o755, flag: 'wx' }
    )
    expect(mocks.spawn).toHaveBeenCalledWith('/bin/sh', expect.any(Array), expect.objectContaining({ detached: true }))
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }))
  })

  it('download handles write-stream error without unhandled error or hanging (Critical #1)', async () => {
    const { deps, handlers, send } = makeDeps()
    registerMacUpdater(deps)
    mocks.fetch.mockResolvedValueOnce(releaseJson())
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    mocks.fetch.mockResolvedValueOnce(makeResponse(manifest)).mockResolvedValueOnce(makeResponse(zipContent))
    mocks.createReadStream.mockImplementation(() => ({
      on: (ev: string, fn: (...a: any[]) => void) => {
        if (ev === 'data') setTimeout(() => fn(Buffer.from(zipContent)), 0)
        if (ev === 'end') setTimeout(() => fn(), 1)
        return {}
      }
    }))
    // 模拟写流背压后触发 error（磁盘满）
    const out: any = {
      write: vi.fn(() => false),
      on: vi.fn(),
      off: vi.fn(),
      once: vi.fn((ev: string, cb: (...a: any[]) => void) => {
        if (ev === 'error') setTimeout(() => cb(new Error('ENOSPC')), 0)
        return out
      }),
      end: vi.fn((cb: () => void) => cb()),
      destroy: vi.fn()
    }
    mocks.createWriteStream.mockReturnValue(out)
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }))
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'downloaded' }))
  })

  it('UPDATE_START rejects stale extracted version after a new check (Critical #2)', async () => {
    const { deps, handlers, send } = makeDeps()
    registerMacUpdater(deps)
    mocks.fetch.mockResolvedValueOnce(releaseJson())
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    mocks.fetch.mockResolvedValueOnce(makeResponse(manifest)).mockResolvedValueOnce(makeResponse(zipContent))
    mocks.createReadStream.mockImplementation(() => ({
      on: (ev: string, fn: (...a: any[]) => void) => {
        if (ev === 'data') setTimeout(() => fn(Buffer.from(zipContent)), 0)
        if (ev === 'end') setTimeout(() => fn(), 1)
        return {}
      }
    }))
    mocks.createWriteStream.mockReturnValue(makeOut())
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    // 模拟又 check 到 v2.1.0
    mocks.fetch.mockResolvedValueOnce({
      ok: true, status: 200,
      json: async () => ({ tag_name: 'v2.1.0', html_url: 'https://x', assets: [] })
    })
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    handlers.get(IPC_CHANNELS.UPDATE_START)!()
    await new Promise((r) => setTimeout(r, 20))
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: expect.stringContaining('does not match current release') }))
    expect(mocks.spawn).not.toHaveBeenCalled()
  })

  it('localizes update error prompts via getLang', async () => {
    const { deps, handlers, send } = makeDeps()
    registerMacUpdater({ ...deps, getLang: () => 'zh' } as never)
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    expect(send).toHaveBeenCalledWith({ type: 'error', message: '没有可下载的更新（请先检查更新）' })
  })

  it('UPDATE_START manual-download when app is not under /Applications', async () => {
    const { deps, handlers, send } = makeDeps()
    registerMacUpdater(deps)
    app.getAppPath = () => '/Users/me/EnvSwitch.app/Contents/Resources/app.asar'
    mocks.fetch.mockResolvedValueOnce(releaseJson())
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    mocks.fetch.mockResolvedValueOnce(makeResponse(manifest)).mockResolvedValueOnce(makeResponse(zipContent))
    mocks.createReadStream.mockImplementation(() => ({
      on: (ev: string, fn: (...a: any[]) => void) => {
        if (ev === 'data') setTimeout(() => fn(Buffer.from(zipContent)), 0)
        if (ev === 'end') setTimeout(() => fn(), 1)
        return {}
      }
    }))
    mocks.createWriteStream.mockReturnValue(makeOut())
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    handlers.get(IPC_CHANNELS.UPDATE_START)!()
    await new Promise((r) => setTimeout(r, 20))
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: expect.stringContaining('not supported at current location') }))
    expect(mocks.spawn).not.toHaveBeenCalled()
  })
})
