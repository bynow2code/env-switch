import { describe, it, expect, vi, beforeEach } from 'vitest'
import { IPC_CHANNELS } from '../../src/shared/types'

const handlers = new Map<string, (...args: any[]) => any>()
vi.mock('electron', () => ({ ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => handlers.set(ch, fn) } }))

import { registerAppIpc } from '../../src/main/ipc/app'

describe('app IPC handlers', () => {
  const win = { id: 1 }
  const dialog = { showOpenDialog: vi.fn() }
  const shell = { openExternal: vi.fn() }
  const getInfoPayload = vi.fn(() => ({ version: '1.2.3' }))

  let ipcMain: any
  beforeEach(async () => {
    handlers.clear()
    vi.clearAllMocks()
    ipcMain = (await import('electron')).ipcMain
    registerAppIpc({ ipcMain, getWindow: () => win as never, dialog: dialog as never, shell: shell as never, getInfoPayload })
  })

  it('get-info returns the injected payload', () => {
    expect(handlers.get(IPC_CHANNELS.APP_GET_INFO)!()).toEqual({ version: '1.2.3' })
    expect(getInfoPayload).toHaveBeenCalled()
  })

  it('select-folder returns null when no window', async () => {
    handlers.clear()
    registerAppIpc({ ipcMain, getWindow: () => null, dialog: dialog as never, shell: shell as never, getInfoPayload })
    expect(await handlers.get(IPC_CHANNELS.APP_SELECT_FOLDER)!()).toBeNull()
    expect(dialog.showOpenDialog).not.toHaveBeenCalled()
  })

  it('select-folder returns the first path when confirmed', async () => {
    dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ['/a', '/b'] })
    expect(await handlers.get(IPC_CHANNELS.APP_SELECT_FOLDER)!()).toBe('/a')
    expect(dialog.showOpenDialog).toHaveBeenCalledWith(win, {
      title: 'Select Project Root Directory', properties: ['openDirectory', 'createDirectory']
    })
  })

  it('select-folder returns null when canceled or empty', async () => {
    dialog.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: ['/a'] })
    expect(await handlers.get(IPC_CHANNELS.APP_SELECT_FOLDER)!()).toBeNull()
    dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [] })
    expect(await handlers.get(IPC_CHANNELS.APP_SELECT_FOLDER)!()).toBeNull()
  })

  it('openExternal allows http(s) only', async () => {
    const h = handlers.get(IPC_CHANNELS.APP_OPEN_EXTERNAL)!
    await h(null, 'https://example.com')
    expect(shell.openExternal).toHaveBeenCalledWith('https://example.com')
    shell.openExternal.mockClear()
    await h(null, 'javascript:alert(1)')
    expect(shell.openExternal).not.toHaveBeenCalled()
  })
})

describe('window control IPC handler', () => {
  it('minimizes, toggles maximize/unmaximize, and closes target window', async () => {
    const handlers = new Map<string, (...a: any[]) => any>()
    let maxed = false
    const fakeWin = {
      isDestroyed: () => false, isMaximized: () => maxed,
      minimize: vi.fn(), maximize: vi.fn(() => { maxed = true }), unmaximize: vi.fn(() => { maxed = false }), close: vi.fn()
    }
    const { ipcMain } = await import('electron')
    registerAppIpc({
      ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => handlers.set(ch, fn) } as any,
      getWindow: () => fakeWin as any,
      dialog: {} as any, shell: {} as any, getInfoPayload: () => ({})
    })
    const h = handlers.get(IPC_CHANNELS.APP_WINDOW_CONTROL)!
    h(null, 'minimize'); expect(fakeWin.minimize).toHaveBeenCalled()
    h(null, 'toggle-maximize'); expect(fakeWin.maximize).toHaveBeenCalled()
    h(null, 'toggle-maximize'); expect(fakeWin.unmaximize).toHaveBeenCalled()
    h(null, 'close'); expect(fakeWin.close).toHaveBeenCalled()
  })
})
