import { BrowserWindow, Menu, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import type { Logger } from './logger'

export function createMainWindow(logger: Logger): BrowserWindow {
  Menu.setApplicationMenu(null)

  const iconPath = path.join(__dirname, '../renderer/logo-win.png')
  const icon = fs.existsSync(iconPath) ? iconPath : undefined

  const isMac = process.platform === 'darwin'
  const win = new BrowserWindow({
    // 所有平台统一 44px 单条标题栏布局：macOS 内嵌原生红绿灯，Windows 与 Linux（含 Deepin）无边框 + 自定义窗口按钮
    frame: isMac,
    titleBarStyle: isMac ? 'hiddenInset' : undefined,
    trafficLightPosition: isMac ? { x: 12, y: 16 } : undefined,
    width: 1200,
    height: 720,
    minWidth: 900,
    minHeight: 600,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, '../preload/index.js')
    },
    icon
  })

  // 同步最大化/还原状态给前端切换图标
  const sendMaxState = () => { if (!win.isDestroyed()) win.webContents.send('window-maximize-changed', win.isMaximized()) }
  win.on('maximize', sendMaxState)
  win.on('unmaximize', sendMaxState)

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      logger.log(`[MAIN] 外部链接交由系统浏览器打开: ${url}`)
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  if (process.env.NODE_ENV === 'development') win.webContents.openDevTools()
  return win
}
