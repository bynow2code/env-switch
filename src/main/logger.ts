import fs from 'node:fs'
import path from 'node:path'
import { dialog } from 'electron'

export function createLogger(logDir: string) {
  const logFile = path.join(logDir, 'main.log')

  function fmt(args: unknown[]): string {
    return args.map((a) => {
      if (typeof a === 'string') return a
      if (a instanceof Error) return a.stack || a.message
      try { return JSON.stringify(a) } catch { return String(a) }
    }).join(' ')
  }

  function log(message: string): void {
    console.log(`[Main] ${message}`)
    try {
      if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true })
      fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${message}\n`)
    } catch { /* 日志写入失败不阻塞主流程 */ }
  }

  function logErr(tag: string, ...args: unknown[]): void {
    log(`[${tag}] ${fmt(args)}`)
  }

  function showFatal(title: string, detail: string): void {
    logErr('FATAL', `${title}: ${detail}`)
    try { dialog.showErrorBox(`EnvSwitch 启动失败 - ${title}`, detail) } catch { /* ignore */ }
  }

  function isUpdateRelatedError(reason: unknown): boolean {
    const msg = (reason && (reason as Error).message) || String(reason)
    return /Cannot download|net::|ERR_UPDATER|Update check failed|electron-updater|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ECONNRESET|status\s*\d{3}/i.test(msg)
  }

  return { log, logErr, showFatal, isUpdateRelatedError, logFile }
}

export type Logger = ReturnType<typeof createLogger>
