import { BrowserWindow, Menu, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import type { Logger } from './logger'

export function createMainWindow(logger: Logger): BrowserWindow {
  Menu.setApplicationMenu(null)

  const iconCandidates = [
    path.join(__dirname, '../renderer/logo-win.png'),
    path.join(__dirname, '../../client/dist/logo-win.png')
  ]
  const icon = iconCandidates.find((p) => fs.existsSync(p))

  const win = new BrowserWindow({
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
