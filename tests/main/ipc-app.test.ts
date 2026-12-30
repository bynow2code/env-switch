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

describe('titlebar overlay IPC handler', () => {
  it('updates native caption overlay colors by effective theme', async () => {
    const handlers = new Map<string, (...a: any[]) => any>()
    const fakeWin = { isDestroyed: () => false, setTitleBarOverlay: vi.fn() }
    const { ipcMain } = await import('electron')
    registerAppIpc({
      ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => handlers.set(ch, fn) } as any,
      getWindow: () => fakeWin as any,
      dialog: {} as any, shell: {} as any,
      getInfoPayload: () => ({})
    })
    const h = handlers.get(IPC_CHANNELS.APP_SET_TITLEBAR_OVERLAY)!
    h(null, 'dark')
    expect(fakeWin.setTitleBarOverlay).toHaveBeenCalledWith({ color: '#1e1e20', symbolColor: '#e5e5e7', height: 44 })
    h(null, 'light')
    expect(fakeWin.setTitleBarOverlay).toHaveBeenCalledWith({ color: '#f5f5f7', symbolColor: '#3a3a3c', height: 44 })
  })
})
