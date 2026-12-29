import { BrowserWindow, Menu, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import type { Logger } from './logger'

export function createMainWindow(logger: Logger): BrowserWindow {
  Menu.setApplicationMenu(null)

  const iconPath = path.join(__dirname, '../renderer/logo-win.png')
  const icon = fs.existsSync(iconPath) ? iconPath : undefined

  const win = new BrowserWindow({
    // macOS 使用原生内嵌红绿灯标题栏，与毛玻璃工具栏融为一体；Win/Linux 保留原生系统标题栏
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 19 } : undefined,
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
