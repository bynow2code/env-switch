/** macOS 无签名自研更新器（对齐 easy-ops）：下载 zip → latest-mac.yml 的 sha512 校验 →
 * ditto 解压 → 后台脚本替换 .app → xattr 去隔离 → 重启。失败现场落 errorFile 供下次启动读取。
 * 事件协议沿用 env-switch 的 UpdateEvent（type 字段）。
 */
import { app, shell } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, readFileSync } from 'node:fs'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import type { IpcMain } from 'electron'
import type { Logger } from '../logger'
import { IPC_CHANNELS } from '../../shared/types'
import type { Progress, UpdateEvent } from './progress'
import { withTimeout } from './net'
import {
  compareVersions,
  deriveAppPath,
  buildReplaceScript,
  parseLatestMacChecksums,
  decideMacUpdateAction
} from './version'

const REPO = 'bynow2code/env-switch'
const WORK_DIR_PREFIX = 'envswitch-update-'
const FETCH_TIMEOUT_MS = 15000
const DOWNLOAD_IDLE_TIMEOUT_MS = 30000
export const MAC_UPDATE_ERROR_FILE = path.join(os.tmpdir(), 'envswitch-update-error.log')

export function consumeMacUpdateError(): string | null {
  try {
    const text = readFileSync(MAC_UPDATE_ERROR_FILE, 'utf8').trim()
    fs.rm(MAC_UPDATE_ERROR_FILE, { force: true }).catch(() => undefined)
    return text.length > 0 ? text : null
  } catch { return null }
}

function sha512File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha512')
    const stream = createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('base64')))
    stream.on('error', reject)
  })
}

interface ReleaseAsset { name: string; browser_download_url: string }
interface Release { tag: string; htmlUrl: string; assets: ReleaseAsset[] }

async function fetchLatestRelease(): Promise<Release> {
  const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'EnvSwitch' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  })
  if (!response.ok) throw new Error(`Failed to fetch latest release: HTTP ${response.status}`)
  const json = (await response.json()) as { tag_name?: string; html_url?: string; assets?: ReleaseAsset[] }
  return {
    tag: json.tag_name ?? '',
    htmlUrl: json.html_url ?? `https://github.com/${REPO}/releases/latest`,
    assets: json.assets ?? []
  }
}

async function canWrite(targetDir: string): Promise<boolean> {
  try { await fs.access(targetDir, fs.constants.W_OK); return true }
  catch { return false }
}

function runDitto(source: string, target: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('ditto', ['-x', '-k', source, target], (err) => (err ? reject(err) : resolve()))
  })
}

async function cleanupStaleWorkDirs(): Promise<void> {
  const entries = await fs.readdir(os.tmpdir()).catch(() => [])
  await Promise.all(
    entries
      .filter((name) => name.startsWith(WORK_DIR_PREFIX))
      .map((name) => fs.rm(path.join(os.tmpdir(), name), { recursive: true, force: true }).catch(() => undefined))
  )
}

export interface MacUpdaterDeps {
  ipcMain: IpcMain
  log: Logger['log']
  logErr: Logger['logErr']
  send: (e: UpdateEvent) => void
  progress: Progress
}

export function registerMacUpdater(deps: MacUpdaterDeps): void {
  const { ipcMain, log, logErr, send, progress } = deps

  let pendingRelease: Release | null = null
  let extractedAppPath: string | null = null
  let extractedVersion: string | null = null
  let workDir: string | null = null
  // 使待安装产物与 pendingRelease 失效，避免 check 新版本后误装旧解压包
  const invalidateDownload = (): void => {
    extractedAppPath = null
    extractedVersion = null
    workDir = null
  }

  const openReleasePage = async (url: string): Promise<void> => { await shell.openExternal(url) }

  ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, async () => {
    if (!progress.claim('check')) { log('[UPDATE-MAC] check 忽略 - 正在检查中'); return }
    log('[UPDATE-MAC] check-updates 开始 …')
    send({ type: 'checking' })
    try {
      const release = await withTimeout(fetchLatestRelease(), FETCH_TIMEOUT_MS + 5000, 'Update check timed out (GitHub may be unreachable)')
      if (!release.tag) { send({ type: 'error', message: 'Latest release tag was not found' }); return }
      const current = app.getVersion()
      if (compareVersions(current, release.tag) >= 0) {
        log(`[UPDATE-MAC] 已是最新版本 ${current}`)
        send({ type: 'not-available', version: current })
      } else {
        // 新 release 到来时作废旧版本的解压产物
        if (pendingRelease && pendingRelease.tag !== release.tag) invalidateDownload()
        pendingRelease = release
        log(`[UPDATE-MAC] 发现新版本 ${release.tag}`)
        send({ type: 'available', version: release.tag.replace(/^v/i, ''), releaseNotes: '' })
      }
    } catch (e) {
      log(`[UPDATE-MAC] check-updates 失败: ${e instanceof Error ? e.message : String(e)}`)
      send({ type: 'error', message: e instanceof Error ? e.message : String(e) })
    } finally { progress.release('check') }
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_DOWNLOAD, async () => {
    if (!progress.claim('download')) { log('[UPDATE-MAC] download-update 忽略 - 正在下载中'); return }
    if (!pendingRelease) {
      send({ type: 'error', message: 'No update to download (check for updates first)' })
      progress.release('download')
      return
    }
    const release = pendingRelease
    invalidateDownload() // 新一轮下载作废旧产物
    const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
    // 严格匹配当前架构，绝不静默装错架构的包
    const asset = release.assets.find((a) => a.name.endsWith(`${arch}.zip`))
    if (!asset) {
      send({ type: 'error', message: `No update package found for architecture (${arch})` })
      await openReleasePage(release.htmlUrl).catch(() => undefined)
      progress.release('download')
      return
    }
    // 无代码签名的自研链路必须借 electron-updater 的清单做 sha512 完整性校验
    const manifestAsset = release.assets.find((a) => a.name === 'latest-mac.yml')
    if (!manifestAsset) {
      send({ type: 'error', message: 'Update manifest missing; cannot verify integrity. Opened download page for manual install.' })
      await openReleasePage(release.htmlUrl).catch(() => undefined)
      progress.release('download')
      return
    }
    log(`[UPDATE-MAC] download-update 开始（${asset.name}）`)
    try {
      await cleanupStaleWorkDirs()
      workDir = await fs.mkdtemp(path.join(os.tmpdir(), WORK_DIR_PREFIX))
      const zipPath = path.join(workDir, asset.name)
      const manifestPath = path.join(workDir, 'latest-mac.yml')
      const manifestResponse = await fetch(manifestAsset.browser_download_url, {
        redirect: 'follow', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      })
      if (!manifestResponse.ok || !manifestResponse.body) throw new Error(`Failed to download update manifest: HTTP ${manifestResponse.status}`)
      await pipeline(manifestResponse, manifestPath)
      const checksums = parseLatestMacChecksums(await fs.readFile(manifestPath, 'utf8'))
      const expectedSha512 = checksums[asset.name]
      if (!expectedSha512) throw new Error(`Checksum not found in manifest for ${asset.name}`)

      // 空闲超时：每收到一个 chunk 重置计时器，只惩罚死连接
      const idleController = new AbortController()
      let idleTimer: ReturnType<typeof setTimeout> | null = null
      const armIdleTimer = (): void => {
        if (idleTimer) clearTimeout(idleTimer)
        idleTimer = setTimeout(
          () => idleController.abort(new Error(`Download timed out: no data for ${DOWNLOAD_IDLE_TIMEOUT_MS / 1000} seconds`)),
          DOWNLOAD_IDLE_TIMEOUT_MS
        )
      }
      try {
        armIdleTimer()
        const response = await fetch(asset.browser_download_url, { redirect: 'follow', signal: idleController.signal })
        if (!response.ok || !response.body) throw new Error(`Download failed: HTTP ${response.status}`)
        await pipeline(response, zipPath, armIdleTimer, (percent) => send({ type: 'downloading', progress: percent }))
      } finally {
        if (idleTimer) clearTimeout(idleTimer)
      }

      const actualSha512 = await sha512File(zipPath)
      if (actualSha512 !== expectedSha512) throw new Error('Update integrity check failed (sha512 mismatch); download discarded')

      const extractDir = path.join(workDir, 'extract')
      await fs.mkdir(extractDir, { recursive: true })
      await runDitto(zipPath, extractDir)
      const appBundle = (await fs.readdir(extractDir)).find((n) => n.endsWith('.app'))
      if (!appBundle) throw new Error('No .app bundle found in update package')
      extractedAppPath = path.join(extractDir, appBundle)
      extractedVersion = release.tag
      log(`[UPDATE-MAC] 下载、校验并解压完成，新 .app: ${extractedAppPath}`)
      send({ type: 'downloaded', version: release.tag.replace(/^v/i, '') })
    } catch (e) {
      invalidateDownload()
      log(`[UPDATE-MAC] download-update 失败: ${e instanceof Error ? e.message : String(e)}`)
      send({ type: 'error', message: e instanceof Error ? e.message : String(e) })
      await openReleasePage(release.htmlUrl).catch(() => undefined)
    } finally { progress.release('download') }
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_START, () => {
    void (async () => {
      if (!pendingRelease) { send({ type: 'error', message: 'Please check for updates first' }); return }
      if (!extractedAppPath || !workDir || extractedVersion !== pendingRelease.tag) {
        send({ type: 'error', message: 'Downloaded update does not match current release; please download again' })
        await openReleasePage(pendingRelease.htmlUrl).catch(() => undefined)
        return
      }
      try {
        await fs.access(extractedAppPath)
      } catch {
        send({ type: 'error', message: 'Downloaded update package is missing; please download again' })
        await openReleasePage(pendingRelease.htmlUrl).catch(() => undefined)
        return
      }
      const appPath = deriveAppPath(app.getAppPath())
      if (!appPath) {
        send({ type: 'error', message: 'Cannot determine app location; opened download page for manual replacement' })
        await openReleasePage(pendingRelease.htmlUrl).catch(() => undefined)
        return
      }
      const writable = await canWrite(path.dirname(appPath))
      const action = decideMacUpdateAction({ appPath, canWriteTarget: writable })
      if (action === 'manual-download') {
        send({ type: 'error', message: 'Auto-update not supported at current location or permissions; opened download page' })
        await openReleasePage(pendingRelease.htmlUrl).catch(() => undefined)
        return
      }
      await fs.rm(MAC_UPDATE_ERROR_FILE, { force: true }).catch(() => undefined)
      const script = buildReplaceScript({
        appPath, extractedAppPath, workDir, errorFile: MAC_UPDATE_ERROR_FILE
      })
      // 随机文件名 + 独占创建，避免可预测路径的 symlink 抢占
      const scriptPath = path.join(os.tmpdir(), `envswitch-replace-${Date.now()}-${Math.random().toString(36).slice(2)}.sh`)
      await fs.writeFile(scriptPath, script, { mode: 0o755, flag: 'wx' })
      const child = spawn('/bin/sh', [scriptPath], { detached: true, stdio: 'ignore' })
      // spawn 失败必须处理，否则未处理的 'error' 事件触发致命框
      await new Promise<void>((resolve, reject) => {
        child.once('error', reject)
        child.once('spawn', () => resolve())
      })
      child.unref()
      app.quit()
    })().catch((e) => {
      logErr('UPDATE-MAC', 'start-update 失败', e)
      send({ type: 'error', message: e instanceof Error ? e.message : String(e) })
    })
  })
}

/** 把 fetch 响应流式写到文件，按 content-length 逐块上报百分比（0-100） */
async function pipeline(
  response: Response,
  destPath: string,
  armIdleTimer?: () => void,
  onProgress?: (percent: number) => void
): Promise<void> {
  const totalBytes = parseInt(response.headers.get('content-length') || '0', 10)
  if (onProgress && totalBytes > 0) onProgress(0)
  const reader = response.body!.getReader()
  const out = createWriteStream(destPath)
  let received = 0
  // 创建写流后立即挂 error 监听，避免写失败触发未处理的 'error' 事件
  let writeError: Error | null = null
  const onError = (e: Error): void => { writeError = e }
  out.on('error', onError)
  const waitDrainOrError = (): Promise<void> => new Promise<void>((resolve, reject) => {
    const cleanup = (): void => { out.off('drain', onDrain); out.off('error', onFail); out.off('close', onFail) }
    const onDrain = (): void => { cleanup(); resolve() }
    const onFail = (): void => { cleanup(); reject(writeError || new Error('Write stream closed prematurely')) }
    out.once('drain', onDrain)
    out.once('error', onFail)
    out.once('close', onFail)
  })
  try {
    while (true) {
      if (writeError) throw writeError
      const { done, value } = await reader.read()
      if (done) break
      armIdleTimer?.()
      received += value.byteLength
      if (onProgress && totalBytes > 0) onProgress(Math.min(100, Math.round((received / totalBytes) * 100)))
      if (!out.write(Buffer.from(value))) await waitDrainOrError()
    }
    await new Promise<void>((resolve, reject) => {
      const cleanup = (): void => { out.off('error', onEndError); out.off('close', onEndError) }
      const onEndError = (): void => { cleanup(); reject(writeError || new Error('Write stream closed prematurely')) }
      out.once('error', onEndError)
      out.once('close', onEndError)
      out.end(() => { cleanup(); resolve() })
    })
  } catch (e) {
    reader.cancel().catch(() => undefined)
    out.destroy()
    throw writeError || e
  } finally {
    out.off('error', onError)
  }
}
