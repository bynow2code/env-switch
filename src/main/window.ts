import { BrowserWindow, Menu, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import type { Logger } from './logger'

export function createMainWindow(logger: Logger): BrowserWindow {
  Menu.setApplicationMenu(null)

  const iconPath = path.join(__dirname, '../renderer/logo-win.png')
  const icon = fs.existsSync(iconPath) ? iconPath : undefined

  const isMac = process.platform === 'darwin'
  const isWin = process.platform === 'win32'
  const win = new BrowserWindow({
    // macOS 内嵌红绿灯；Windows 合并式自定义标题栏（系统原生最小化/最大化/关闭覆盖在工具栏右侧）；Linux 原生标题栏
    titleBarStyle: isMac ? 'hiddenInset' : (isWin ? 'hidden' : 'default'),
    trafficLightPosition: isMac ? { x: 14, y: 19 } : undefined,
    titleBarOverlay: isWin ? { color: '#f5f5f7', symbolColor: '#3a3a3c', height: 44 } : undefined,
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
