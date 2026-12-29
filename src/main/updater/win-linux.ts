/** Windows / Linux 更新器（对齐 easy-ops）：统一走 electron-updater，Linux 安装后经 systemd-run 重启。
 * 完整性校验由 electron-updater 基于 latest.yml / latest-linux.yml 的 sha512 负责。
 * 事件协议沿用 env-switch 的 UpdateEvent（type 字段），渲染层无需改动。
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { autoUpdater } from 'electron-updater'
import type { IpcMain, App, shell as Shell } from 'electron'
import type { Logger } from '../logger'
import { IPC_CHANNELS } from '../../shared/types'
import type { Progress, UpdateEvent } from './progress'
import { t, type AppLanguage } from '../../shared/i18n'
import { withTimeout } from './net'
import { resolveSystemdRunPath, planRelaunch } from './linuxRelaunch'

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
  getLang?: () => AppLanguage
}

/** 把新版本拉起来：systemd-run 请求必须同步发出（execFileSync），
 * 否则本进程所属 unit 结束时的 cgroup 清场会把还没交到 systemd 的请求一起杀掉。
 * 失败退回普通 detached 启动。 */
function relaunch(target: string): void {
  const systemdRunPath = resolveSystemdRunPath({ exists: existsSync, env: process.env })
  const plan = planRelaunch({
    target,
    unitName: `envswitch-relaunch-${Date.now()}`,
    hasSystemdRun: systemdRunPath !== null,
    systemdRunPath,
    env: process.env
  })
  if (plan.command !== target) {
    try {
      execFileSync(plan.command, plan.args, { stdio: 'ignore', timeout: 5000 })
      return
    } catch { /* systemd-run 不可用 / 会话总线不通：落到普通启动 */ }
  }
  try {
    const child = spawn(target, [], { detached: true, stdio: 'ignore' })
    child.on('error', () => undefined)
    child.unref()
  } catch { /* 应用马上退出，没有上报通道 */ }
}

export function registerWinLinuxUpdater(deps: UpdaterCommonDeps & { isAppImage?: boolean }): void {
  const { ipcMain, app, log, send, progress } = deps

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
      await withTimeout(autoUpdater.checkForUpdates(), 20000, t(deps.getLang ? deps.getLang() : 'en', 'updateCheckTimeout'))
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
    try {
      // Windows：NSIS 装完自己会把应用拉起来
      if (process.platform !== 'linux') {
        autoUpdater.quitAndInstall(false, true)
        return
      }
      // Linux deb：DebUpdater.doInstall 在 isForceRunAfter=true 时自行 app.relaunch()，
      // 不能关闭 autoRunAppAfterInstall，否则只装不跑、应用静默消失
      const runningAppImage = process.env.APPIMAGE
      if (!runningAppImage) {
        log('[UPDATE] Linux deb 包：安装后交由 electron-updater 重启')
        ;(autoUpdater as any).autoRunAppAfterInstall = true
        autoUpdater.quitAndInstall(false, true)
        return
      }
      // Linux AppImage：electron-updater 只负责换文件，重启交给 systemd-run（见 linuxRelaunch.ts）
      ;(autoUpdater as any).autoRunAppAfterInstall = false
      let destination: string | null = null
      const onRenamed = (filePath: string): void => { destination = filePath }
      const cleanup = (): void => {
        autoUpdater.off('appimage-filename-updated', onRenamed)
        ;(autoUpdater as any).off('before-quit-for-update', onBeforeQuit)
      }
      // BaseUpdater.quitAndInstall 在 setImmediate 里才发 before-quit-for-update 并 app.quit()，
      // 所以重启逻辑必须放在事件回调内，不能在 quitAndInstall() 同步返回后检查并移除监听器。
      const onBeforeQuit = (): void => {
        cleanup()
        app.releaseSingleInstanceLock()
        const target = destination || runningAppImage
        if (target) relaunch(target)
      }
      autoUpdater.on('appimage-filename-updated', onRenamed)
      ;(autoUpdater as any).on('before-quit-for-update', onBeforeQuit)
      try {
        autoUpdater.quitAndInstall()
      } catch (e) {
        cleanup()
        throw e
      }
      // 安装失败（doInstall 返回 false）时 quitAndInstallCalled 会被重置为 false，
      // 此时清理监听器，避免下次正常退出误触发 relaunch 或释放单实例锁
      if (!(autoUpdater as any).quitAndInstallCalled) cleanup()
    } catch (e) {
      send({ type: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  })
}
