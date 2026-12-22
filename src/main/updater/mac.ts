import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import type { Logger } from '../logger'
import { IPC_CHANNELS } from '../../shared/types'
import { cmpVersion, type Progress, type UpdateEvent } from './progress'
import { httpsGetJson, downloadFile, withTimeout } from './net'

const GH_OWNER = 'bynow2code'
const GH_REPO = 'env-switch'

export interface MacUpdaterDeps {
  ipcMain: import('electron').IpcMain
  app: import('electron').App
  log: Logger['log']
  logErr: Logger['logErr']
  send: (e: UpdateEvent) => void
  progress: Progress
}

export function registerMacUpdater(deps: MacUpdaterDeps): void {
  const { ipcMain, app, log, logErr, send, progress } = deps

  async function fetchLatestRelease(): Promise<{ version: string; releaseNotes: string; asset: any }> {
    const json = await httpsGetJson(`https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/releases/latest`)
    const version = String(json.tag_name || '').replace(/^v/, '')
    const arch = process.arch
    const assets = Array.isArray(json.assets) ? json.assets : []
    const asset = assets.find((a: any) => typeof a.name === 'string' && a.name.endsWith(`-${arch}.zip`))
      || assets.find((a: any) => typeof a.name === 'string' && a.name.endsWith('.zip'))
    return { version, releaseNotes: json.body || '', asset }
  }

  let pendingAsset: any = null
  let pendingVersion: string | null = null
  let pendingAppPath: string | null = null

  ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, async () => {
    if (!progress.claim('check')) { log('[UPDATE-MAC] check-updates 忽略 - 正在检查中'); return }
    log('[UPDATE-MAC] check-updates 开始 …')
    send({ type: 'checking' })
    try {
      const rel = await withTimeout(fetchLatestRelease(), 20000, '检查更新超时（可能网络无法访问 GitHub）')
      const current = app.getVersion()
      if (!rel.version || cmpVersion(rel.version, current) <= 0) {
        log(`[UPDATE-MAC] 已是最新版本 ${current}`)
        send({ type: 'not-available', version: current })
      } else if (!rel.asset) {
        log(`[UPDATE-MAC] 未找到匹配当前架构(${process.arch})的更新包`)
        send({ type: 'error', message: `未找到匹配当前架构(${process.arch})的更新包` })
      } else {
        pendingAsset = rel.asset
        pendingVersion = rel.version
        log(`[UPDATE-MAC] 发现新版本 ${rel.version}（asset: ${rel.asset.name}）`)
        send({ type: 'available', version: rel.version, releaseNotes: rel.releaseNotes })
      }
    } catch (e) {
      log(`[UPDATE-MAC] check-updates 失败: ${e instanceof Error ? e.message : String(e)}`)
      send({ type: 'error', message: e instanceof Error ? e.message : String(e) })
    } finally {
      progress.release('check')
    }
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_DOWNLOAD, async () => {
    if (!progress.claim('download')) return
    if (!pendingAsset) {
      log('[UPDATE-MAC] download-update 忽略 - 无待下载更新')
      send({ type: 'error', message: '没有可下载的更新（请先检查更新）' })
      progress.release('download')
      return
    }
    log(`[UPDATE-MAC] download-update 开始（${pendingAsset.name}）`)
    try {
      const tmpDir = path.join(app.getPath('temp'), 'envswitch-update')
      fs.rmSync(tmpDir, { recursive: true, force: true })
      fs.mkdirSync(tmpDir, { recursive: true })
      const zipPath = path.join(tmpDir, pendingAsset.name)
      await downloadFile(pendingAsset.browser_download_url, zipPath, (percent) => {
        log(`[UPDATE-MAC] 下载进度 ${percent}%`)
        send({ type: 'downloading', progress: percent })
      })
      const extractDir = path.join(tmpDir, 'extracted')
      fs.mkdirSync(extractDir, { recursive: true })
      await new Promise<void>((resolve, reject) => {
        const p = spawn('ditto', ['-x', '-k', zipPath, extractDir])
        p.on('error', reject)
        p.on('close', (code) => code === 0 ? resolve() : reject(new Error('解压失败 (ditto exit ' + code + ')')))
      })
      const apps = fs.readdirSync(extractDir).filter((n) => n.endsWith('.app'))
      if (apps.length === 0) throw new Error('更新包内未找到 .app')
      pendingAppPath = path.join(extractDir, apps[0])
      log(`[UPDATE-MAC] 下载并解压完成，新 .app: ${pendingAppPath}`)
      send({ type: 'downloaded', version: pendingVersion })
    } catch (e) {
      log(`[UPDATE-MAC] download-update 失败: ${e instanceof Error ? e.message : String(e)}`)
      send({ type: 'error', message: e instanceof Error ? e.message : String(e) })
    } finally {
      progress.release('download')
    }
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_START, () => {
    if (!pendingAppPath) {
      log('[UPDATE-MAC] start-update 忽略 - 尚未下载更新')
      send({ type: 'error', message: '尚未下载更新' })
      return
    }
    try {
      const targetApp = path.resolve(process.execPath, '../../..')
      log(`[UPDATE-MAC] start-update 开始（替换 ${targetApp}）`)
      const script = `#!/bin/bash
set -e
PID="${process.pid}"
NEW_APP="${pendingAppPath}"
TARGET_APP="${targetApp}"

for i in $(seq 1 60); do
  if ! kill -0 "$PID" 2>/dev/null; then break; fi
  sleep 0.5
done
sleep 0.5

if rm -rf "$TARGET_APP" 2>/dev/null && ditto "$NEW_APP" "$TARGET_APP" 2>/dev/null; then
  :
else
  osascript -e "do shell script \\"rm -rf '$TARGET_APP' && ditto '$NEW_APP' '$TARGET_APP'\\" with administrator privileges"
fi

xattr -dr com.apple.quarantine "$TARGET_APP" 2>/dev/null || true
open "$TARGET_APP"
`
      const scriptPath = path.join(app.getPath('temp'), 'envswitch-update', 'install.sh')
      fs.mkdirSync(path.dirname(scriptPath), { recursive: true })
      fs.writeFileSync(scriptPath, script, { mode: 0o755 })
      log(`[UPDATE-MAC] 后台安装脚本已写入 ${scriptPath}`)
      spawn('bash', [scriptPath], { detached: true, stdio: 'ignore' }).unref()
      app.quit()
    } catch (e) {
      logErr('UPDATE-MAC', 'start-update 失败', e)
      send({ type: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  })
}
