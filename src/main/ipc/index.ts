import type { IpcMain, BrowserWindow, App, dialog as Dialog, shell as Shell } from 'electron'
import type { Logger } from '../logger'
import type { DataStore } from '../store/data'
import type { ProjectService } from '../services/project'
import type { WatcherManager } from '../services/watcher'
import type { AppLanguage, LanguageSetting } from '../../shared/i18n'
import { registerProjectIpc } from './projects'
import { registerSettingsIpc } from './settings'
import { registerAppIpc } from './app'
import { registerUpdater } from '../updater'

export interface RegisterIpcDeps {
  ipcMain: IpcMain
  app: App
  dialog: typeof Dialog
  shell: typeof Shell
  log: Logger['log']
  logErr: Logger['logErr']
  getWindow: () => BrowserWindow | null
  store: DataStore
  projects: ProjectService
  watchers: WatcherManager
  getPollInterval: () => number
  setPollInterval: (v: number) => void
  getLanguageSetting?: () => LanguageSetting
  setLanguageSetting?: (l: LanguageSetting) => void
  getLang?: () => AppLanguage
  dataFilePath: string
  logFilePath: string
}

export function registerIpc(deps: RegisterIpcDeps): void {
  const {
    ipcMain, app, dialog, shell, log, logErr, getWindow, store, projects, watchers,
    getPollInterval, setPollInterval, getLanguageSetting, setLanguageSetting, getLang, dataFilePath, logFilePath
  } = deps

  const getInfoPayload = () => ({
    version: app.getVersion(),
    isDev: !app.isPackaged,
    dataFilePath,
    logFilePath,
    repoUrl: 'https://github.com/bynow2code/envswitch',
    locale: app.getLocale(),
    platform: process.platform,
    isFlatpak: !!process.env.FLATPAK_ID
  })

  registerProjectIpc({
    ipcMain, store, projects, getLang,
    setupWatcher: (id, dir) => watchers.setup(id, dir),
    closeWatcher: (id) => watchers.close(id)
  })
  registerSettingsIpc({ ipcMain, store, watchers, getPollInterval, setPollInterval, getLanguageSetting, setLanguageSetting, getLang })
  registerAppIpc({ ipcMain, getWindow, dialog, shell, getInfoPayload, getLang })
  registerUpdater({
    ipcMain, app, shell, log, logErr, getLang,
    send: (e) => { const win = getWindow(); if (win && !win.isDestroyed()) win.webContents.send('update-event', e) }
  })
}
