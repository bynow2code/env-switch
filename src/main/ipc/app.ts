import type { IpcMain, BrowserWindow, dialog as Dialog, shell as Shell } from 'electron'
import { IPC_CHANNELS } from '../../shared/types'
import { t, type AppLanguage } from '../../shared/i18n'

export interface AppIpcDeps {
  ipcMain: IpcMain
  getWindow: () => BrowserWindow | null
  dialog: typeof Dialog
  shell: typeof Shell
  getInfoPayload: () => Record<string, unknown>
  getLang?: () => AppLanguage
}

export function registerAppIpc(deps: AppIpcDeps): void {
  const { ipcMain, getWindow, dialog, shell, getInfoPayload, getLang } = deps

  ipcMain.handle(IPC_CHANNELS.APP_GET_INFO, () => getInfoPayload())

  ipcMain.handle(IPC_CHANNELS.APP_SELECT_FOLDER, async () => {
    const win = getWindow()
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      title: t(getLang ? getLang() : 'en', 'selectFolderTitle'),
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle(IPC_CHANNELS.APP_OPEN_EXTERNAL, async (_e: unknown, url: string) => {
    if (/^https?:\/\//i.test(url)) await shell.openExternal(url)
  })

  ipcMain.handle(IPC_CHANNELS.APP_SET_TITLEBAR_OVERLAY, (_e: unknown, theme: unknown) => {
    const win = getWindow()
    if (!win || win.isDestroyed() || typeof win.setTitleBarOverlay !== 'function') return
    const dark = theme === 'dark'
    win.setTitleBarOverlay({
      color: dark ? '#1e1e20' : '#f5f5f7',
      symbolColor: dark ? '#e5e5e7' : '#3a3a3c',
      height: 44
    })
  })
}
