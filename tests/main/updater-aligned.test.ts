import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { IPC_CHANNELS } from '../../src/shared/types'

const mocks = vi.hoisted(() => {
  const listeners = new Map<string, ((...a: any[]) => void)[]>()
  const on = vi.fn((ev: string, cb: (...a: any[]) => void) => {
    const arr = listeners.get(ev) ?? []
    arr.push(cb)
    listeners.set(ev, arr)
  })
  const off = vi.fn((ev: string, cb: (...a: any[]) => void) => {
    listeners.set(ev, (listeners.get(ev) ?? []).filter((x) => x !== cb))
  })
  const emit = (ev: string, ...args: any[]) => (listeners.get(ev) ?? []).forEach((cb) => cb(...args))
  return {
    listeners, on, off, emit,
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
    setFeedURL: vi.fn(),
    execFileSync: vi.fn((_a?: unknown, _b?: unknown, _c?: unknown) => undefined),
    spawn: vi.fn((_a?: unknown, _b?: unknown, _c?: unknown) => ({ on: vi.fn(), unref: vi.fn() })),
    canUseSystemdRun: vi.fn((_a?: unknown) => true),
    planRelaunch: vi.fn((_a?: unknown) => ({ command: 'systemd-run', args: ['--user', '--collect', '--no-block', '/opt/App.AppImage'] })),
    autoUpdater: {
      on, off, emit,
      checkForUpdates: vi.fn(),
      downloadUpdate: vi.fn(),
      quitAndInstall: vi.fn(),
      setFeedURL: vi.fn(),
      autoDownload: true,
      autoInstallOnAppQuit: false
    } as any
  }
})

vi.mock('electron', () => ({ ipcMain: {}, app: {}, shell: { openExternal: vi.fn() } }))
vi.mock('electron-updater', () => ({ autoUpdater: mocks.autoUpdater }))
vi.mock('../../src/main/updater/net', () => ({ withTimeout: (p: Promise<any>) => p }))
vi.mock('node:child_process', () => ({
  execFileSync: (...a: any[]) => mocks.execFileSync(...a),
  spawn: (...a: any[]) => mocks.spawn(...a)
}))
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return { ...actual, default: { ...actual, existsSync: vi.fn(() => true) } }
})
vi.mock('../../src/main/updater/linuxRelaunch', () => ({
  canUseSystemdRun: (...a: any[]) => mocks.canUseSystemdRun(...a),
  planRelaunch: (...a: any[]) => mocks.planRelaunch(...a)
}))

import { registerWinLinuxUpdater } from '../../src/main/updater/win-linux'
import { createProgress } from '../../src/main/updater/progress'

function makeDeps(platform: string) {
  const handlers = new Map<string, (...a: any[]) => any>()
  const send = vi.fn()
  const app = { getVersion: () => '1.0.0', getPath: () => '/tmp', quit: vi.fn(), releaseSingleInstanceLock: vi.fn(), getAppPath: () => '/tmp/app.asar', isPackaged: true }
  return {
    handlers, send, app,
    deps: {
      ipcMain: {
        handle: (ch: string, fn: (...a: any[]) => any) => {
          if (handlers.has(ch)) throw new Error(`Attempted to register a second handler for '${ch}'`)
          handlers.set(ch, fn)
        }
      },
      app, shell: { openExternal: vi.fn() },
      log: vi.fn(), logErr: vi.fn(), send,
      progress: createProgress(send)
    } as any
  }
}

describe('win-linux updater (aligned with easy-ops)', () => {
  const origPlatform = process.platform
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.listeners.clear()
    mocks.autoUpdater.checkForUpdates.mockResolvedValue(undefined)
    mocks.autoUpdater.downloadUpdate.mockResolvedValue(undefined)
    mocks.autoUpdater.quitAndInstall.mockReset()
    mocks.execFileSync.mockReset()
    mocks.autoUpdater.on.mockClear()
  })
  afterEach(() => { Object.defineProperty(process, 'platform', { value: origPlatform }) })

  it('maps electron-updater events to env-switch UpdateEvent protocol', () => {
    const { deps, send } = makeDeps('win32')
    Object.defineProperty(process, 'platform', { value: 'win32' })
    registerWinLinuxUpdater(deps)
    expect(mocks.autoUpdater.setFeedURL).toHaveBeenCalledWith({ provider: 'github', owner: 'bynow2code', repo: 'env-switch' })
    expect(mocks.autoUpdater.autoDownload).toBe(false)

    mocks.autoUpdater.emit('checking-for-update')
    expect(send).toHaveBeenCalledWith({ type: 'checking' })
    mocks.autoUpdater.emit('update-available', { version: '2.0.0', releaseNotes: 'notes' })
    expect(send).toHaveBeenCalledWith({ type: 'available', version: '2.0.0', releaseNotes: 'notes' })
    mocks.autoUpdater.emit('update-not-available', { version: '1.0.0' })
    expect(send).toHaveBeenCalledWith({ type: 'not-available', version: '1.0.0' })
    mocks.autoUpdater.emit('download-progress', { percent: 55.6 })
    expect(send).toHaveBeenCalledWith({ type: 'downloading', progress: 56 })
    mocks.autoUpdater.emit('update-downloaded', { version: '2.0.0' })
    expect(send).toHaveBeenCalledWith({ type: 'downloaded', version: '2.0.0' })
    mocks.autoUpdater.emit('error', new Error('boom'))
    expect(send).toHaveBeenCalledWith({ type: 'error', message: 'boom' })
  })

  it('check/download/start delegate to electron-updater on Windows', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' })
    const { deps, handlers } = makeDeps('win32')
    registerWinLinuxUpdater(deps)
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    expect(mocks.autoUpdater.checkForUpdates).toHaveBeenCalled()
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    expect(mocks.autoUpdater.downloadUpdate).toHaveBeenCalled()
    handlers.get(IPC_CHANNELS.UPDATE_START)!()
    expect(mocks.autoUpdater.quitAndInstall).toHaveBeenCalledWith(false, true)
  })

  it('Linux install only swaps file then relaunches via systemd-run when renamed', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    const { deps, handlers, app } = makeDeps('linux')
    registerWinLinuxUpdater(deps)
    mocks.autoUpdater.quitAndInstall.mockImplementation(() => {
      mocks.autoUpdater.emit('appimage-filename-updated', '/opt/EnvSwitch-2.0.0.AppImage')
    })
    handlers.get(IPC_CHANNELS.UPDATE_START)!()
    expect(mocks.autoUpdater.autoRunAppAfterInstall).toBe(false)
    expect(app.releaseSingleInstanceLock).toHaveBeenCalled()
    expect(mocks.autoUpdater.quitAndInstall).toHaveBeenCalled()
    expect(mocks.execFileSync).toHaveBeenCalledWith('systemd-run', expect.arrayContaining(['--user', '--collect', '--no-block']), expect.anything())
  })

  it('Linux install does NOT relaunch when file was not renamed (install failed)', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    const { deps, handlers } = makeDeps('linux')
    registerWinLinuxUpdater(deps)
    handlers.get(IPC_CHANNELS.UPDATE_START)!()
    expect(mocks.autoUpdater.quitAndInstall).toHaveBeenCalled()
    expect(mocks.execFileSync).not.toHaveBeenCalled()
    expect(mocks.spawn).not.toHaveBeenCalled()
  })

  it('Linux relaunch falls back to detached spawn when systemd-run fails', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    const { deps, handlers } = makeDeps('linux')
    registerWinLinuxUpdater(deps)
    mocks.execFileSync.mockImplementation(() => { throw new Error('no dbus') })
    mocks.autoUpdater.quitAndInstall.mockImplementation(() => {
      mocks.autoUpdater.emit('appimage-filename-updated', '/opt/EnvSwitch-2.0.0.AppImage')
    })
    handlers.get(IPC_CHANNELS.UPDATE_START)!()
    expect(mocks.spawn).toHaveBeenCalledWith('/opt/EnvSwitch-2.0.0.AppImage', [], expect.objectContaining({ detached: true }))
  })

  it('ignores re-entrant check and download', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' })
    const { deps, handlers } = makeDeps('win32')
    registerWinLinuxUpdater(deps)
    let resolve!: (v: any) => void
    mocks.autoUpdater.checkForUpdates.mockReturnValue(new Promise((r) => { resolve = r }))
    const p = handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    resolve(undefined)
    await p
    expect(mocks.autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1)
  })
})
