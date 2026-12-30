import type { IpcMain, App, shell as Shell } from 'electron'
import type { Logger } from '../logger'
import { t, type AppLanguage } from '../../shared/i18n'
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
  getLang?: () => AppLanguage
}

export function registerUpdater(deps: UpdaterDeps): void {
  const { ipcMain, app, shell, log, send } = deps
  const progress = createProgress(send)
  const lang = () => deps.getLang ? deps.getLang() : 'en'

  if (!app.isPackaged) {
    log('[UPDATE] 开发模式：跳过真实更新检查')
    ipcMain.handle('update:check', () =>
      send({ type: 'error', message: t(lang(), 'devModeUpdate') })
    )
    ipcMain.handle('update:download', () => {})
    ipcMain.handle('update:start', () => {})
    return
  }

  // Flatpak 沙箱内应用目录只读，electron-updater 也无法识别其格式；只给手动安装提示，不跑自更新
  if (process.platform === 'linux' && process.env.FLATPAK_ID) {
    log('[UPDATE] Flatpak 沙箱环境：跳过内置自更新')
    ipcMain.handle('update:check', () =>
      send({ type: 'error', message: t(lang(), 'flatpakUpdateHint') })
    )
    ipcMain.handle('update:download', () => {})
    ipcMain.handle('update:start', () => {})
    return
  }

  const common = { ipcMain, app, shell, log, logErr: deps.logErr, send: progress.send, progress, getLang: lang }
  if (process.platform === 'darwin') {
    registerMacUpdater(common)
  } else {
    // Windows 与 Linux 统一走 electron-updater（对齐 easy-ops）；Linux 安装后经 systemd-run 重启
    registerWinLinuxUpdater(common)
  }
}
