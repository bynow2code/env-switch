import type { IpcMain, BrowserWindow, dialog as Dialog, shell as Shell } from 'electron'
import { IPC_CHANNELS } from '../../shared/types'

export interface AppIpcDeps {
  ipcMain: IpcMain
  getWindow: () => BrowserWindow | null
  dialog: typeof Dialog
  shell: typeof Shell
  getInfoPayload: () => Record<string, unknown>
}

export function registerAppIpc(deps: AppIpcDeps): void {
  const { ipcMain, getWindow, dialog, shell, getInfoPayload } = deps

  ipcMain.handle(IPC_CHANNELS.APP_GET_INFO, () => getInfoPayload())

  ipcMain.handle(IPC_CHANNELS.APP_SELECT_FOLDER, async () => {
    const win = getWindow()
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      title: 'Select Project Root Directory',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle(IPC_CHANNELS.APP_OPEN_EXTERNAL, async (_e: unknown, url: string) => {
    if (/^https?:\/\//i.test(url)) await shell.openExternal(url)
  })
}
