import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { IPC_CHANNELS } from '../../src/shared/types'

// 复刻 Electron 的 ipcMain.handle 语义：同一通道二次注册会抛错
function makeStrictIpcMain() {
  const handlers = new Map<string, (...a: any[]) => any>()
  return {
    handlers,
    handle(ch: string, fn: (...a: any[]) => any) {
      if (handlers.has(ch)) throw new Error(`Attempted to register a second handler for '${ch}'`)
      handlers.set(ch, fn)
    }
  }
}

const mocks = vi.hoisted(() => {
  const listeners = new Map<string, ((...a: any[]) => void)[]>()
  const on = vi.fn((ev: string, cb: (...a: any[]) => void) => {
    const arr = listeners.get(ev) ?? []
    arr.push(cb)
    listeners.set(ev, arr)
  })
  const off = vi.fn((ev: string, cb: (...a: any[]) => void) => {
    const arr = listeners.get(ev) ?? []
    listeners.set(ev, arr.filter((x) => x !== cb))
  })
  const emit = (ev: string, ...args: any[]) => (listeners.get(ev) ?? []).forEach((cb) => cb(...args))
  return {
    listeners, on, off, emit,
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
    setFeedURL: vi.fn(),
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

vi.mock('electron', () => ({ ipcMain: {}, app: {}, shell: {} }))
vi.mock('electron-updater', () => ({ autoUpdater: mocks.autoUpdater }))
vi.mock('../../src/main/updater/net', () => ({
  withTimeout: (p: Promise<any>) => p
}))

import { registerUpdater } from '../../src/main/updater'

function makeDeps(ipcMain: ReturnType<typeof makeStrictIpcMain>) {
  return {
    ipcMain,
    app: { isPackaged: true, getVersion: () => '1.0.0', getPath: () => '/tmp', quit: vi.fn(), releaseSingleInstanceLock: vi.fn() },
    shell: { openExternal: vi.fn() },
    log: vi.fn(), logErr: vi.fn(), send: vi.fn()
  } as any
}

describe('updater IPC registration (strict duplicate check)', () => {
  const origPlatform = process.platform
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.autoUpdater.checkForUpdates.mockResolvedValue(undefined)
    mocks.autoUpdater.downloadUpdate.mockResolvedValue(undefined)
  })
  afterEach(() => { Object.defineProperty(process, 'platform', { value: origPlatform }) })

  it('does NOT double-register update channels on win32 (Critical regression)', () => {
    Object.defineProperty(process, 'platform', { value: 'win32' })
    const ipc = makeStrictIpcMain()
    expect(() => registerUpdater(makeDeps(ipc))).not.toThrow()
    expect(ipc.handlers.has(IPC_CHANNELS.UPDATE_CHECK)).toBe(true)
    expect(ipc.handlers.has(IPC_CHANNELS.UPDATE_DOWNLOAD)).toBe(true)
    expect(ipc.handlers.has(IPC_CHANNELS.UPDATE_START)).toBe(true)
    expect(mocks.autoUpdater.setFeedURL).toHaveBeenCalledTimes(1)
  })

  it('does NOT double-register update channels on linux (AppImage / deb)', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    const ipc = makeStrictIpcMain()
    expect(() => registerUpdater(makeDeps(ipc))).not.toThrow()
    expect(ipc.handlers.has(IPC_CHANNELS.UPDATE_CHECK)).toBe(true)
    expect(ipc.handlers.has(IPC_CHANNELS.UPDATE_DOWNLOAD)).toBe(true)
    expect(ipc.handlers.has(IPC_CHANNELS.UPDATE_START)).toBe(true)
  })

  it('does NOT double-register update channels on darwin', () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    const ipc = makeStrictIpcMain()
    expect(() => registerUpdater(makeDeps(ipc))).not.toThrow()
    expect(ipc.handlers.has(IPC_CHANNELS.UPDATE_CHECK)).toBe(true)
  })
})
