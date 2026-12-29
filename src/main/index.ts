import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { createLogger } from './logger'
import { createDataStore } from './store/data'
import { createProjectService } from './services/project'
import { createWatcherManager } from './services/watcher'
import { registerIpc } from './ipc'
import { createMainWindow } from './window'
import { consumeMacUpdateError } from './updater/mac'
import { isLanguageSetting, resolveLanguage, t, type LanguageSetting } from '../shared/i18n'

if (!app.isPackaged) {
  // 开发模式隔离 userData（含单实例锁、data.json、日志），避免与正式版同时运行时互相覆盖
  const devCacheDir = path.join(app.getPath('temp'), 'envswitch-dev-cache')
  try {
    fs.mkdirSync(devCacheDir, { recursive: true })
    app.setPath('userData', devCacheDir)
  } catch { /* ignore */ }
}

const USER_DATA = app.getPath('userData')
let languageSetting: LanguageSetting = 'auto'
const getLang = () => resolveLanguage(languageSetting, app.getLocale())
const logger = createLogger(path.join(USER_DATA, 'logs'), getLang)
const { log, logErr, showFatal, isUpdateRelatedError } = logger

let mainWindow: BrowserWindow | null = null
let wslPollInterval = 10000

const dataFilePath = path.join(USER_DATA, 'data', 'data.json')
const store = createDataStore(dataFilePath)

process.on('uncaughtException', (err) => {
  showFatal(t(getLang(), 'fatalUncaught'), err.stack || String(err))
})
process.on('unhandledRejection', (reason) => {
  if (isUpdateRelatedError(reason)) { logErr('UPDATE-REJECTION', reason); return }
  showFatal(t(getLang(), 'fatalRejection'), reason instanceof Error ? reason.stack || reason.message : String(reason))
})

{
  const saved = store.load().wslPollInterval
  if (typeof saved === 'number' && saved >= 500 && saved <= 60000) {
    wslPollInterval = Math.floor(saved)
  }
  const savedLang = store.load().language
  if (isLanguageSetting(savedLang)) languageSetting = savedLang
}

const emit = (event: string, payload: unknown) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(event, payload)
}

// 开发模式优先加载 electron-vite 注入的 Vite dev server（支持 HMR），否则加载构建产物
function loadRenderer(win: BrowserWindow): void {
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devUrl) win.loadURL(devUrl)
  else win.loadFile(path.join(__dirname, '../renderer/index.html'))
}

const projects = createProjectService({
  load: store.load,
  save: store.save,
  log,
  logErr,
  emit,
  getLang
})

const watchers = createWatcherManager({
  log,
  logErr,
  emit,
  getPollInterval: () => wslPollInterval
})

const gotLock = app.requestSingleInstanceLock()

if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    registerIpc({
      ipcMain,
      app,
      dialog,
      shell,
      log,
      logErr,
      getWindow: () => mainWindow,
      store,
      projects,
      watchers,
      getPollInterval: () => wslPollInterval,
      setPollInterval: (v) => { wslPollInterval = v },
      getLanguageSetting: () => languageSetting,
      setLanguageSetting: (l) => { languageSetting = l },
      getLang,
      dataFilePath,
      logFilePath: logger.logFile
    })

    mainWindow = createMainWindow(logger)
    loadRenderer(mainWindow)
    mainWindow.on('closed', () => { mainWindow = null })

    for (const p of store.load().projects) {
      try { watchers.setup(p.id, p.dir) }
      catch (e) { logErr('WATCHER', '恢复监控失败', p.dir, e) }
    }

    // 读取上次 mac 后台替换脚本的失败现场（消费后清除），便于诊断
    const macUpdateError = consumeMacUpdateError()
    if (macUpdateError) logErr('UPDATE-MAC', '上次自动更新失败:', macUpdateError)

    log('[MAIN] EnvSwitch 启动完成')

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow(logger)
        loadRenderer(mainWindow)
        mainWindow.on('closed', () => { mainWindow = null })
      }
    })
  }).catch((e) => showFatal(t(getLang(), 'fatalStartup'), e instanceof Error ? e.stack || e.message : String(e)))

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => watchers.closeAll())
}
