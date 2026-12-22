import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import type { IpcMain, App, shell as Shell } from 'electron'
import type { Logger } from '../logger'
import { IPC_CHANNELS } from '../../shared/types'
import { cmpVersion, type Progress, type UpdateEvent } from './progress'
import { httpsGetJson, downloadFile, withTimeout } from './net'

const LINUX_RELEASES_URL = 'https://github.com/bynow2code/env-switch/releases'
const GH_OWNER = 'bynow2code'
const GH_REPO = 'env-switch'

export interface UpdaterCommonDeps {
  ipcMain: IpcMain
  app: App
  log: Logger['log']
  logErr: Logger['logErr']
  send: (e: UpdateEvent) => void
  progress: Progress
  shell: typeof Shell
}

export function registerWinLinuxUpdater(deps: UpdaterCommonDeps & { isAppImage: boolean }): void {
  const { ipcMain, app, log, logErr, send, progress, shell, isAppImage } = deps

  let pendingAppImageUrl: string | null = null
  let pendingAppImageVersion: string | null = null
  let pendingAppImagePath: string | null = null

  ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, async () => {
    if (!progress.claim('check')) { log('[UPDATE-LINUX] check-updates 忽略 - 正在检查中'); return }
    log(`[UPDATE-LINUX] check-updates 开始 …（isAppImage=${isAppImage}）`)
    send({ type: 'checking' })
    try {
      const rel = await withTimeout(
        httpsGetJson(`https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/releases/latest`),
        20000,
        '检查更新超时（可能网络无法访问 GitHub）'
      )
      const current = app.getVersion()
      const latest = String(rel.tag_name || '').replace(/^v/, '')
      if (!latest || cmpVersion(latest, current) <= 0) {
        log(`[UPDATE-LINUX] 已是最新版本 ${current}`)
        send({ type: 'not-available', version: current })
        return
      }
      if (isAppImage) {
        const assets = Array.isArray(rel.assets) ? rel.assets : []
        const asset = assets.find((a: any) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.appimage'))
        if (!asset) {
          log(`[UPDATE-LINUX] 未找到 .AppImage 更新包`)
          send({ type: 'error', message: '未找到可用的 AppImage 更新包，请手动前往下载页安装' })
          return
        }
        pendingAppImageUrl = asset.browser_download_url
        pendingAppImageVersion = latest
        log(`[UPDATE-LINUX] 发现 AppImage 新版本 ${latest}（asset: ${asset.name}）`)
        send({
          type: 'available', version: latest, releaseNotes: rel.body || '',
          updateKind: 'appimage', downloadUrl: LINUX_RELEASES_URL
        })
      } else {
        log(`[UPDATE-LINUX] 发现新版本 ${latest}（deb 形态，引导手动安装）`)
        send({
          type: 'available', version: latest, releaseNotes: rel.body || '',
          manualInstall: true, downloadUrl: LINUX_RELEASES_URL
        })
      }
    } catch (e) {
      log(`[UPDATE-LINUX] check-updates 失败: ${e instanceof Error ? e.message : String(e)}`)
      send({ type: 'error', message: e instanceof Error ? e.message : String(e) })
    } finally {
      progress.release('check')
      log('[UPDATE-LINUX] check-updates 流程结束')
    }
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_DOWNLOAD, async () => {
    if (isAppImage) {
      if (!pendingAppImageUrl) {
        log('[UPDATE-LINUX] download-update 忽略 - 无待下载更新')
        send({ type: 'error', message: '没有可下载的更新（请先检查更新）' })
        return
      }
      if (!progress.claim('download')) return
      log(`[UPDATE-LINUX] download-update 开始（${pendingAppImageUrl}）`)
      try {
        const tmpDir = path.join(app.getPath('temp'), 'envswitch-update')
        fs.rmSync(tmpDir, { recursive: true, force: true })
        fs.mkdirSync(tmpDir, { recursive: true })
        const target = path.join(tmpDir, 'EnvSwitch-new.AppImage')
        await downloadFile(pendingAppImageUrl, target, (percent) => {
          log(`[UPDATE-LINUX] 下载进度 ${percent}%`)
          send({ type: 'downloading', progress: percent })
        })
        pendingAppImagePath = target
        log(`[UPDATE-LINUX] AppImage 下载完成: ${target}`)
        send({ type: 'downloaded', version: pendingAppImageVersion })
      } catch (e) {
        log(`[UPDATE-LINUX] download-update 失败: ${e instanceof Error ? e.message : String(e)}`)
        send({ type: 'error', message: e instanceof Error ? e.message : String(e) })
      } finally {
        progress.release('download')
      }
    } else {
      log('[UPDATE-LINUX] download-update：打开 Releases 下载页')
      try { await shell.openExternal(LINUX_RELEASES_URL) }
      catch (e) { send({ type: 'error', message: e instanceof Error ? e.message : String(e) }) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_START, async () => {
    if (!isAppImage) {
      log('[UPDATE-LINUX] start-update：打开 Releases 下载页')
      try { await shell.openExternal(LINUX_RELEASES_URL) }
      catch (e) { send({ type: 'error', message: e instanceof Error ? e.message : String(e) }) }
      return
    }
    if (!pendingAppImagePath) {
      log('[UPDATE-LINUX] start-update 忽略 - 尚未下载更新')
      send({ type: 'error', message: '尚未下载更新' })
      return
    }
    try {
      const runningAppImage = process.env.APPIMAGE
      log(`[UPDATE-LINUX] start-update 开始（替换 ${runningAppImage}）`)
      const script = `#!/bin/bash
set -e
PID="${process.pid}"
NEW_IMG="${pendingAppImagePath}"
OLD_IMG="${runningAppImage}"

for i in $(seq 1 60); do
  if ! kill -0 "$PID" 2>/dev/null; then break; fi
  sleep 0.5
done
sleep 0.5

chmod --reference="$OLD_IMG" "$NEW_IMG" 2>/dev/null || chmod +x "$NEW_IMG"
mv -f "$NEW_IMG" "$OLD_IMG"
exec "$OLD_IMG" "$@"
`
      const scriptPath = path.join(app.getPath('temp'), 'envswitch-update', 'install-appimage.sh')
      fs.mkdirSync(path.dirname(scriptPath), { recursive: true })
      fs.writeFileSync(scriptPath, script, { mode: 0o755 })
      log(`[UPDATE-LINUX] 后台替换脚本已写入 ${scriptPath}`)
      spawn('bash', [scriptPath], { detached: true, stdio: 'ignore' }).unref()
      app.quit()
    } catch (e) {
      logErr('UPDATE-LINUX', 'start-update 失败', e)
      send({ type: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  })

  // Windows 分支：electron-updater（NSIS 流程）
  if (process.platform !== 'linux') {
    registerWinUpdater(deps)
  }
}

function registerWinUpdater(deps: UpdaterCommonDeps): void {
  const { ipcMain, app, log, send, progress } = deps
  let autoUpdater: any
  try {
    autoUpdater = require('electron-updater').autoUpdater
  } catch (e) {
    log(`[UPDATE] electron-updater 不可用: ${e instanceof Error ? e.message : String(e)}`)
    ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, () => send({ type: 'error', message: 'Updater not available.' }))
    ipcMain.handle(IPC_CHANNELS.UPDATE_DOWNLOAD, () => {})
    ipcMain.handle(IPC_CHANNELS.UPDATE_START, () => {})
    return
  }

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.setFeedURL({ provider: 'github', owner: GH_OWNER, repo: GH_REPO })
  log('[UPDATE] feedURL 已设置: provider=github, owner=bynow2code, repo=env-switch')

  autoUpdater.on('checking-for-update', () => { log('[UPDATE] checking-for-update'); send({ type: 'checking' }) })
  autoUpdater.on('update-available', (info: any) => {
    log(`[UPDATE] update-available, version = ${info && info.version}`)
    send({ type: 'available', version: info.version, releaseNotes: info.releaseNotes || '' })
  })
  autoUpdater.on('update-not-available', (info: any) => {
    log(`[UPDATE] update-not-available, version = ${info && info.version}`)
    send({ type: 'not-available', version: info.version })
  })
  autoUpdater.on('download-progress', (p: any) => {
    const percent = Math.round(p.percent || 0)
    log(`[UPDATE] download-progress ${percent}%`)
    send({ type: 'downloading', progress: percent })
  })
  autoUpdater.on('update-downloaded', (info: any) => {
    log(`[UPDATE] update-downloaded, version = ${info && info.version}`)
    send({ type: 'downloaded', version: info.version })
  })
  autoUpdater.on('error', (err: any) => {
    const msg = (err && err.message) || String(err)
    log(`[UPDATE] error: ${msg}`)
    send({ type: 'error', message: msg })
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, async () => {
    if (!progress.claim('check')) { log('[UPDATE] checkForUpdates 忽略 - 正在检查中'); return }
    log('[UPDATE] 开始 checkForUpdates() …（最多等待 20s）')
    try {
      await withTimeout(autoUpdater.checkForUpdates(), 20000, '检查更新超时（可能网络无法访问 GitHub，请检查网络或代理）')
    } catch (e) {
      log(`[UPDATE] checkForUpdates 失败/超时: ${e instanceof Error ? e.message : String(e)}`)
      send({ type: 'error', message: e instanceof Error ? e.message : String(e) })
    } finally {
      progress.release('check')
    }
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_DOWNLOAD, async () => {
    if (!progress.claim('download')) { log('[UPDATE] downloadUpdate 忽略 - 正在下载中'); return }
    try { await autoUpdater.downloadUpdate() }
    catch (e) { send({ type: 'error', message: e instanceof Error ? e.message : String(e) }) }
    finally { progress.release('download') }
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_START, () => {
    try { autoUpdater.quitAndInstall(false, true) }
    catch (e) { send({ type: 'error', message: e instanceof Error ? e.message : String(e) }) }
  })
}
