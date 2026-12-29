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
    resolveSystemdRunPath: vi.fn((_a?: unknown) => '/usr/bin/systemd-run'),
    // 透传 input.target，验证 destination 真实传入 systemd-run（而非写死路径）
    planRelaunch: vi.fn((input: any) => ({ command: '/usr/bin/systemd-run', args: ['--user', '--collect', '--no-block', input?.target] })),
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
  resolveSystemdRunPath: (...a: any[]) => mocks.resolveSystemdRunPath(...a),
  planRelaunch: (input: any) => mocks.planRelaunch(input)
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
    mocks.autoUpdater.quitAndInstallCalled = false
    mocks.execFileSync.mockReset()
    mocks.autoUpdater.on.mockClear()
    delete process.env.APPIMAGE
  })
  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: origPlatform })
    delete process.env.APPIMAGE
  })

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

  it('Linux AppImage relaunches via systemd-run on async before-quit-for-update (real BaseUpdater timing)', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    process.env.APPIMAGE = '/opt/EnvSwitch.AppImage'
    const { deps, handlers, app } = makeDeps('linux')
    registerWinLinuxUpdater(deps)
    mocks.autoUpdater.quitAndInstall.mockImplementation(() => {
      mocks.autoUpdater.quitAndInstallCalled = true
      mocks.autoUpdater.emit('appimage-filename-updated', '/opt/EnvSwitch-2.0.0.AppImage')
      // Real electron-updater BaseUpdater emits before-quit-for-update inside setImmediate, after returning
      setImmediate(() => mocks.autoUpdater.emit('before-quit-for-update'))
    })
    handlers.get(IPC_CHANNELS.UPDATE_START)!()
    // Before setImmediate fires, the old buggy code returned early and unhooked listeners here.
    expect(app.releaseSingleInstanceLock).not.toHaveBeenCalled()
    expect(mocks.execFileSync).not.toHaveBeenCalled()

    await new Promise((r) => setTimeout(r, 10))
    expect(mocks.autoUpdater.autoRunAppAfterInstall).toBe(false)
    expect(app.releaseSingleInstanceLock).toHaveBeenCalledTimes(1)
    expect(mocks.autoUpdater.quitAndInstall).toHaveBeenCalled()
    expect(mocks.planRelaunch).toHaveBeenCalledWith(expect.objectContaining({
      target: '/opt/EnvSwitch-2.0.0.AppImage', hasSystemdRun: true
    }))
    expect(mocks.execFileSync).toHaveBeenCalledWith(
      '/usr/bin/systemd-run',
      expect.arrayContaining(['--user', '--collect', '--no-block', '/opt/EnvSwitch-2.0.0.AppImage']),
      expect.anything()
    )
  })

  it('Linux AppImage same-name overwrite (no rename event) still relaunches using APPIMAGE', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    process.env.APPIMAGE = '/opt/EnvSwitch.AppImage'
    const { deps, handlers, app } = makeDeps('linux')
    registerWinLinuxUpdater(deps)
    mocks.autoUpdater.quitAndInstall.mockImplementation(() => {
      mocks.autoUpdater.quitAndInstallCalled = true
      setImmediate(() => mocks.autoUpdater.emit('before-quit-for-update'))
    })
    handlers.get(IPC_CHANNELS.UPDATE_START)!()
    await new Promise((r) => setTimeout(r, 10))
    expect(app.releaseSingleInstanceLock).toHaveBeenCalledTimes(1)
    expect(mocks.execFileSync).toHaveBeenCalledWith(
      '/usr/bin/systemd-run',
      expect.arrayContaining(['--user', '--collect', '--no-block', '/opt/EnvSwitch.AppImage']),
      expect.anything()
    )
  })

  it('Linux install cleans up listeners on failure so later quit never relaunches or releases lock', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    process.env.APPIMAGE = '/opt/EnvSwitch.AppImage'
    const { deps, handlers, app } = makeDeps('linux')
    registerWinLinuxUpdater(deps)
    // quitAndInstall returns with quitAndInstallCalled === false (doInstall failed)
    handlers.get(IPC_CHANNELS.UPDATE_START)!()
    await new Promise((r) => setTimeout(r, 5))
    mocks.autoUpdater.emit('before-quit-for-update')
    expect(mocks.autoUpdater.quitAndInstall).toHaveBeenCalled()
    expect(app.releaseSingleInstanceLock).not.toHaveBeenCalled()
    expect(mocks.execFileSync).not.toHaveBeenCalled()
    expect(mocks.spawn).not.toHaveBeenCalled()
  })

  it('Linux AppImage cleans up listeners and emits error if quitAndInstall throws', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    process.env.APPIMAGE = '/opt/EnvSwitch.AppImage'
    const { deps, handlers, app, send } = makeDeps('linux')
    registerWinLinuxUpdater(deps)
    mocks.autoUpdater.quitAndInstall.mockImplementation(() => { throw new Error('install blew up') })
    handlers.get(IPC_CHANNELS.UPDATE_START)!()
    mocks.autoUpdater.emit('before-quit-for-update')
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: 'install blew up' }))
    expect(app.releaseSingleInstanceLock).not.toHaveBeenCalled()
    expect(mocks.execFileSync).not.toHaveBeenCalled()
  })

  it('Linux deb package keeps autoRunAppAfterInstall so electron-updater relaunches', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    delete process.env.APPIMAGE
    const { deps, handlers, app } = makeDeps('linux')
    registerWinLinuxUpdater(deps)
    handlers.get(IPC_CHANNELS.UPDATE_START)!()
    expect(mocks.autoUpdater.autoRunAppAfterInstall).toBe(true)
    expect(mocks.autoUpdater.quitAndInstall).toHaveBeenCalledWith(false, true)
    expect(app.releaseSingleInstanceLock).not.toHaveBeenCalled()
    expect(mocks.execFileSync).not.toHaveBeenCalled()
  })

  it('Linux relaunch falls back to detached spawn when systemd-run fails', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    process.env.APPIMAGE = '/opt/EnvSwitch.AppImage'
    const { deps, handlers } = makeDeps('linux')
    registerWinLinuxUpdater(deps)
    mocks.execFileSync.mockImplementation(() => { throw new Error('no dbus') })
    mocks.autoUpdater.quitAndInstall.mockImplementation(() => {
      mocks.autoUpdater.quitAndInstallCalled = true
      mocks.autoUpdater.emit('appimage-filename-updated', '/opt/EnvSwitch-2.0.0.AppImage')
      setImmediate(() => mocks.autoUpdater.emit('before-quit-for-update'))
    })
    handlers.get(IPC_CHANNELS.UPDATE_START)!()
    await new Promise((r) => setTimeout(r, 10))
    expect(mocks.spawn).toHaveBeenCalledWith('/opt/EnvSwitch-2.0.0.AppImage', [], expect.objectContaining({ detached: true }))
    delete process.env.APPIMAGE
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
