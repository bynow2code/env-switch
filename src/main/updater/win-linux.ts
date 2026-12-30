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

export interface AsyncCmdResult { code: number; stderrTail: string }

/**
 * 异步执行命令（绝不使用 spawnSync，避免 dpkg 安装期间卡死 Electron 主进程事件循环）。
 * 自带超时终止子进程与 stderr 尾部截断（防 ENOBUFS）。
 */
export function runAsyncCommand(
  cmd: string,
  args: string[],
  timeoutMs = 300000,
  spawnImpl: typeof spawn = spawn
): Promise<AsyncCmdResult> {
  return new Promise((resolve, reject) => {
    let settled = false
    let child: ReturnType<typeof spawn>
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try { child?.kill?.('SIGKILL') } catch { /* ignore */ }
      reject(new Error('timeout'))
    }, timeoutMs)
    try {
      // 不能加 detached（setsid 会脱离调用方会话/控制终端）：pkexec 依赖调用会话寻址桌面认证 agent 或控制终端
      child = spawnImpl(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    } catch (e) {
      clearTimeout(timer)
      settled = true
      reject(e)
      return
    }
    let stderrTail = ''
    child.stdout?.on('data', () => undefined)
    child.stderr?.on('data', (chunk: unknown) => { stderrTail = (stderrTail + String(chunk)).slice(-1500) })
    child.on('error', (err: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(err)
    })
    child.on('close', (code: number | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code: code ?? 1, stderrTail })
    })
  })
}

// shortcut: 无 pkexec 的极简系统会直接报 ENOENT 返回错误界面可重试，不回退无 tty 的 sudo（防隐形等待密码卡死）；若需要再接入 sudo -A。
function resolvePkexec(): string {
  if (existsSync('/usr/bin/pkexec')) return '/usr/bin/pkexec'
  if (existsSync('/bin/pkexec')) return '/bin/pkexec'
  return 'pkexec'
}

const GH_OWNER = 'bynow2code'
const GH_REPO = 'envswitch'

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
  const lang = () => deps.getLang ? deps.getLang() : 'en'
  let lastDownloadedPkg: string | null = null
  let pkgInstalling = false

  autoUpdater.autoDownload = false
  // 显式安装只在用户点击按钮时走我们自己的异步路径；禁止 electron-updater 在关窗时同步执行安装
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.setFeedURL({ provider: 'github', owner: GH_OWNER, repo: GH_REPO })
  log('[UPDATE] feedURL 已设置: provider=github, owner=bynow2code, repo=envswitch')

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
    lastDownloadedPkg = (info && (info.downloadedFile || info.file)) || (autoUpdater as any).downloadedUpdateHelper?.file || null
    log(`[UPDATE] update-downloaded, version = ${info && info.version}, file = ${lastDownloadedPkg}`)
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
      // Linux deb/rpm：electron-updater 内置 DebUpdater/RpmUpdater 用 spawnSync 跑包管理器，会把主进程卡死数十秒。
      // 改为异步 spawn pkexec dpkg -i 或 rpm -U --replacepkgs（数组传参无 shell），期间界面保持可交互并显示安装进度。
      const runningAppImage = process.env.APPIMAGE
      if (!runningAppImage) {
        if (pkgInstalling) { log('[UPDATE] 安装包安装已在进行中，忽略重复点击'); return }
        const pkgPath = (autoUpdater as any).downloadedUpdateHelper?.file || lastDownloadedPkg
        const isDeb = typeof pkgPath === 'string' && pkgPath.endsWith('.deb')
        const isRpm = typeof pkgPath === 'string' && pkgPath.endsWith('.rpm')
        if (!pkgPath || (!isDeb && !isRpm) || !existsSync(pkgPath)) {
          send({ type: 'error', message: t(lang(), 'noDebPackage') })
          return
        }
        pkgInstalling = true
        ;(autoUpdater as any).autoInstallOnAppQuit = false
        ;(autoUpdater as any).quitAndInstallCalled = true
        send({ type: 'installing' })
        const isRoot = typeof process.getuid === 'function' && process.getuid() === 0
        const tool = isDeb ? 'dpkg' : 'rpm'
        const toolArgs = isDeb ? ['-i', pkgPath] : ['-U', '--replacepkgs', pkgPath]
        const cmd = isRoot ? tool : resolvePkexec()
        // --disable-internal-agent：禁用 pkexec 在 stdin=/dev/null 下必失败的文本兜底 agent，强制只走桌面 GUI 密码框
        const args = isRoot ? toolArgs : ['--disable-internal-agent', tool, ...toolArgs]
        log(`[UPDATE] 异步执行包安装: ${cmd} ${args.join(' ')}`)
        void runAsyncCommand(cmd, args, 5 * 60 * 1000).then((res) => {
          if (res.code === 0) {
            log('[UPDATE] 包安装成功，准备重启应用')
            app.relaunch()
            app.releaseSingleInstanceLock()
            app.quit()
          } else {
            pkgInstalling = false
            log(`[UPDATE] 包安装返回非零码 ${res.code}: ${res.stderrTail}`)
            const detail = res.stderrTail.trim()
            send({ type: 'error', message: t(lang(), 'debInstallFailed', { code: res.code }) + (detail ? ` — ${detail}` : '') })
          }
        }).catch((e) => {
          pkgInstalling = false
          const msg = e instanceof Error && e.message === 'timeout' ? t(lang(), 'debInstallTimeout') : t(lang(), 'debInstallFailed', { code: -1 })
          log(`[UPDATE] 包安装异常: ${e instanceof Error ? e.message : String(e)}`)
          send({ type: 'error', message: msg })
        })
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
