import fs from 'node:fs'
import path from 'node:path'
import * as chokidar from 'chokidar'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Logger } from '../logger'
import type { Project } from '../../shared/types'
import { isWslPath, parseWslPath, wslListEnvFilesArgs, parseEnvFileNames, readRawFile, md5, hashStr } from './env'

const execFileAsync = promisify(execFile)
const MISSING_MARKER = '\0__missing__'

interface WatchEntry {
  close: () => void
  _dirWatcher?: { close: () => void }
}

export interface WatcherDeps {
  log: Logger['log']
  logErr: Logger['logErr']
  emit: (event: string, payload: unknown) => void
  getPollInterval: () => number
}

export interface WatcherManager {
  setup(projectId: string, projectDir: string): void
  close(projectId: string): void
  closeAll(): void
  rebuildWsl(projects: Project[]): void
  readonly size: number
}

export function createWatcherManager(deps: WatcherDeps): WatcherManager {
  const { log, logErr, emit, getPollInterval } = deps
  const watchers = new Map<string, WatchEntry>()

  function close(projectId: string): void {
    const w = watchers.get(projectId)
    if (!w) return
    try { w.close() } catch { /* ignore */ }
    if (w._dirWatcher) { try { w._dirWatcher.close() } catch { /* ignore */ } }
    watchers.delete(projectId)
  }

  function setupWslPoller(
    projectId: string,
    projectDir: string,
    parsed: NonNullable<ReturnType<typeof parseWslPath>>
  ): void {
    const interval = getPollInterval()

    async function snapshot(): Promise<Record<string, string> | null> {
      try {
        const [cmd, args] = wslListEnvFilesArgs(parsed.distro, parsed.linuxPath)
        const { stdout } = await execFileAsync(cmd, args, {
          encoding: 'utf-8', timeout: 8000, maxBuffer: 1024 * 1024, windowsHide: true
        })
        const files = parseEnvFileNames(stdout)
        const map: Record<string, string> = {}
        for (const f of ['.env', ...files]) {
          const fp = path.join(projectDir, f)
          map[f] = fs.existsSync(fp) ? md5(readRawFile(fp)) : MISSING_MARKER
        }
        return map
      } catch (e) {
        logErr('WATCHER', 'WSL 列举失败', projectDir, e)
        return null
      }
    }

    let prev: Record<string, string> | null = null
    let stopped = false
    let inFlight = false

    function endCheck(): void {
      if (stopped) return
      setTimeout(() => { if (!stopped) emit('env:checked', { projectId }) }, 500)
    }

    async function runCheck(): Promise<void> {
      if (stopped || inFlight) return
      inFlight = true
      emit('env:checking', { projectId })
      const snap = await snapshot()
      if (stopped) { inFlight = false; return }
      if (snap === null) { inFlight = false; endCheck(); return }
      try {
        if (prev === null) { prev = snap; return }
        const keysA = Object.keys(prev).sort().join(',')
        const keysB = Object.keys(snap).sort().join(',')
        let changed = keysA !== keysB
        if (!changed) {
          for (const k of Object.keys(snap)) {
            if (prev[k] !== snap[k]) { changed = true; break }
          }
        }
        if (changed) {
          prev = snap
          log(`[WATCHER] WSL env 变更 ${projectId}`)
          emit('env:changed', { projectId })
        }
      } finally {
        inFlight = false
        endCheck()
      }
    }

    const jitter = Math.abs(hashStr(projectId)) % Math.max(1000, interval || 5000)
    let timer: ReturnType<typeof setInterval> | null = null
    const starter = setTimeout(() => { timer = setInterval(() => { void runCheck() }, interval) }, jitter)
    watchers.set(projectId, {
      close() {
        stopped = true
        clearTimeout(starter)
        if (timer) clearInterval(timer)
      }
    })
  }

  function setup(projectId: string, projectDir: string): void {
    close(projectId)
    log(`[WATCHER] 设置监控 projectId=${projectId} ${projectDir}`)

    if (isWslPath(projectDir)) {
      const parsed = parseWslPath(projectDir)
      if (parsed) setupWslPoller(projectId, projectDir, parsed)
      return
    }

    const envPath = path.join(projectDir, '.env')
    try {
      if (fs.existsSync(envPath) && fs.statSync(envPath).isDirectory()) return
    } catch { return }

    const watcher = chokidar.watch(envPath, { persistent: true, ignoreInitial: true })
    // 编辑器原子保存（临时文件 rename 覆盖）会触发 add/unlink 而非 change
    const onEnvEvent = (): void => emit('env:changed', { projectId })
    watcher.on('add', onEnvEvent)
    watcher.on('change', onEnvEvent)
    watcher.on('unlink', onEnvEvent)
    watcher.on('error', (err) => logErr('WATCHER', '监控错误', projectDir, err.message))

    const dirWatcher = chokidar.watch(path.join(projectDir, '.env.*'), { persistent: true, ignoreInitial: true })
    dirWatcher.on('add', () => emit('env:changed', { projectId }))
    dirWatcher.on('change', () => emit('env:changed', { projectId }))
    dirWatcher.on('unlink', () => emit('env:changed', { projectId }))
    dirWatcher.on('error', (err) => logErr('WATCHER', '目录监控错误', projectDir, err.message))

    watchers.set(projectId, { close: () => { void watcher.close() }, _dirWatcher: dirWatcher })
  }

  return {
    setup,
    close,
    closeAll() { for (const id of [...watchers.keys()]) close(id) },
    rebuildWsl(projects) {
      for (const p of projects) {
        if (isWslPath(p.dir)) {
          try { setup(p.id, p.dir) } catch (e) { logErr('WATCHER', '重建 WSL 轮询失败', p.id, e) }
        }
      }
    },
    get size() { return watchers.size }
  }
}
