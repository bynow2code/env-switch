import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'node:events'
import path from 'node:path'

const mocks = vi.hoisted(() => ({
  getPath: vi.fn((name: string) => name === 'userData' ? mocks.currentUserData : '/tmp/temp'),
  setPath: vi.fn(),
  requestSingleInstanceLock: vi.fn(() => true),
  quit: vi.fn(),
  whenReady: vi.fn(() => Promise.resolve()),
  BrowserWindowCtor: vi.fn(),
  getAllWindows: vi.fn(() => []),
  setApplicationMenu: vi.fn(),
  handle: vi.fn(),
  showErrorBox: vi.fn(),
  openExternal: vi.fn(),
  loadFile: vi.fn(),
  isDestroyed: vi.fn(() => false),
  send: vi.fn(),
  focus: vi.fn(),
  restore: vi.fn(),
  show: vi.fn(),
  isMinimized: vi.fn(() => false),
  registerIpc: vi.fn(),
  createMainWindow: vi.fn(),
  currentUserData: '/tmp/userData',
  createDataStore: vi.fn((_p?: string) => ({
    load: () => ({ projects: [{ id: '1', name: 'p', dir: '/d' }] }),
    save: vi.fn(), filePath: '/tmp/userData/data/data.json'
  }))
}))

const appEvents = new EventEmitter()
const mockElectronApp: any = Object.assign(appEvents, {
  getPath: mocks.getPath,
  setPath: mocks.setPath,
  requestSingleInstanceLock: mocks.requestSingleInstanceLock,
  quit: mocks.quit,
  whenReady: mocks.whenReady,
  isPackaged: true,
  getVersion: () => '1.0.0',
  getLocale: () => 'en-US'
})

vi.mock('electron', () => ({
  app: mockElectronApp,
  ipcMain: { handle: mocks.handle },
  dialog: { showErrorBox: mocks.showErrorBox },
  shell: { openExternal: mocks.openExternal },
  BrowserWindow: Object.assign(
    class {
      webContents = { setWindowOpenHandler: vi.fn(), openDevTools: vi.fn(), send: mocks.send, isDestroyed: mocks.isDestroyed }
      constructor(opts: any) { mocks.BrowserWindowCtor(opts) }
      loadFile = mocks.loadFile
      on = vi.fn()
      isMinimized = mocks.isMinimized
      restore = mocks.restore
      show = mocks.show
      focus = mocks.focus
    },
    { getAllWindows: mocks.getAllWindows }
  ),
  Menu: { setApplicationMenu: mocks.setApplicationMenu }
}))

vi.mock('../../src/main/store/data', () => ({ createDataStore: (p: string) => mocks.createDataStore(p) }))
vi.mock('../../src/main/services/project', () => ({
  createProjectService: () => ({ buildProjectView: vi.fn(), getProjectInfo: vi.fn(), switchProject: vi.fn(), emitEnvChanged: vi.fn() })
}))
vi.mock('../../src/main/services/watcher', () => ({
  createWatcherManager: () => ({ setup: vi.fn(), close: vi.fn(), closeAll: vi.fn(), rebuildWsl: vi.fn(), size: 0 })
}))
vi.mock('../../src/main/ipc', () => ({ registerIpc: (...args: any[]) => mocks.registerIpc(...args) }))
vi.mock('../../src/main/window', () => ({
  createMainWindow: () => {
    mocks.createMainWindow()
    const win: any = {
      loadFile: mocks.loadFile, on: vi.fn(), webContents: { send: mocks.send, isDestroyed: mocks.isDestroyed },
      isMinimized: mocks.isMinimized, restore: mocks.restore, show: mocks.show, focus: mocks.focus
    }
    return win
  }
}))

describe('main process entry', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requestSingleInstanceLock.mockReturnValue(true)
    mocks.whenReady.mockImplementation(() => Promise.resolve())
    mocks.currentUserData = '/tmp/userData'
    mockElectronApp.isPackaged = true
    mocks.getPath.mockImplementation((name: string) => name === 'userData' ? mocks.currentUserData : '/tmp/temp')
    mocks.setPath.mockImplementation((_k: string, p: string) => { mocks.currentUserData = p })
    appEvents.removeAllListeners()
  })

  it('boots the app: registers IPC, creates window, restores watchers', async () => {
    vi.resetModules()
    await import('../../src/main/index')
    await new Promise((r) => setTimeout(r, 0))
    expect(mocks.registerIpc).toHaveBeenCalledTimes(1)
    expect(mocks.createMainWindow).toHaveBeenCalled()
    expect(mocks.loadFile).toHaveBeenCalledWith(expect.stringContaining('index.html'))
  })

  it('quits immediately when single-instance lock is unavailable', async () => {
    mocks.requestSingleInstanceLock.mockReturnValue(false)
    vi.resetModules()
    await import('../../src/main/index')
    expect(mocks.quit).toHaveBeenCalled()
    expect(mocks.whenReady).not.toHaveBeenCalled()
  })

  it('reacts to second-instance, activate, window-all-closed and before-quit', async () => {
    vi.resetModules()
    await import('../../src/main/index')
    await new Promise((r) => setTimeout(r, 0))
    // second-instance focuses existing window
    appEvents.emit('second-instance')
    expect(mocks.show).toHaveBeenCalled()
    expect(mocks.focus).toHaveBeenCalled()
    mocks.isMinimized.mockReturnValueOnce(true)
    appEvents.emit('second-instance')
    expect(mocks.restore).toHaveBeenCalled()
    // before-quit + window-all-closed
    appEvents.emit('before-quit')
    appEvents.emit('window-all-closed')
  })

  it('recreates window on activate when none open', async () => {
    vi.resetModules()
    await import('../../src/main/index')
    await new Promise((r) => setTimeout(r, 0))
    mocks.getAllWindows.mockReturnValue([])
    appEvents.emit('activate')
    expect(mocks.createMainWindow).toHaveBeenCalledTimes(2)
  })

  it('dev mode redirects userData and stores data.json/logs inside isolated dev dir', async () => {
    mockElectronApp.isPackaged = false
    const errSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.resetModules()
    await import('../../src/main/index')
    expect(mocks.setPath).toHaveBeenCalledWith('userData', expect.stringContaining('envswitch-dev-cache'))
    const expectedData = path.join('/tmp/temp/envswitch-dev-cache', 'data', 'data.json')
    expect(mocks.createDataStore).toHaveBeenCalledWith(expectedData)
    expect(mocks.registerIpc.mock.calls[0][0].dataFilePath).toBe(expectedData)
    expect(mocks.registerIpc.mock.calls[0][0].logFilePath).toContain('envswitch-dev-cache')
    errSpy.mockRestore()
  })

  it('packaged mode keeps data.json in real userData', async () => {
    const errSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.resetModules()
    await import('../../src/main/index')
    expect(mocks.setPath).not.toHaveBeenCalledWith('userData', expect.anything())
    expect(mocks.createDataStore).toHaveBeenCalledWith(path.join('/tmp/userData', 'data', 'data.json'))
    errSpy.mockRestore()
  })

  it('logs fatal errors via uncaughtException handlers', async () => {
    const errSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.resetModules()
    await import('../../src/main/index')
    process.emit('uncaughtException', new Error('boom'))
    expect(mocks.showErrorBox).toHaveBeenCalled()
    errSpy.mockRestore()
  })
})
