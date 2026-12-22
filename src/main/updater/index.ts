import type { IpcMain, App, shell as Shell } from 'electron'
import type { Logger } from '../logger'
import { createProgress, type UpdateEvent } from './progress'
import { registerWinLinuxUpdater } from './win-linux'
import { registerMacUpdater } from './mac'

export interface UpdaterDeps {
  ipcMain: IpcMain
  app: App
  shell: typeof Shell
  log: Logger['log']
  logErr: Logger['logErr']
  send: (e: UpdateEvent) => void
}

export function registerUpdater(deps: UpdaterDeps): void {
  const { ipcMain, app, shell, log, send } = deps
  const progress = createProgress(send)

  if (!app.isPackaged) {
    log('[UPDATE] 开发模式：跳过真实更新检查')
    ipcMain.handle('update:check', () =>
      send({ type: 'error', message: 'Running in dev mode. Auto-update only works in packaged builds.' })
    )
    ipcMain.handle('update:download', () => {})
    ipcMain.handle('update:start', () => {})
    return
  }

  const common = { ipcMain, app, shell, log, logErr: deps.logErr, send: progress.send, progress }
  if (process.platform === 'darwin') {
    registerMacUpdater(common)
  } else if (process.platform === 'linux') {
    registerWinLinuxUpdater({ ...common, isAppImage: !!process.env.APPIMAGE })
  } else {
    registerWinLinuxUpdater({ ...common, isAppImage: false })
  }
}
