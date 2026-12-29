import fs from 'node:fs'
import path from 'node:path'
import { dialog } from 'electron'
import { t, type AppLanguage } from '../shared/i18n'

export function createLogger(logDir: string, getLang: () => AppLanguage = () => 'en') {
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
      // 单文件超过 5MB 时滚动为 .1 备份，避免无限增长
      try {
        if (fs.existsSync(logFile) && fs.statSync(logFile).size > 5 * 1024 * 1024) {
          fs.renameSync(logFile, `${logFile}.1`)
        }
      } catch { /* ignore rotation failure */ }
      fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${message}\n`)
    } catch { /* 日志写入失败不阻塞主流程 */ }
  }

  function logErr(tag: string, ...args: unknown[]): void {
    log(`[${tag}] ${fmt(args)}`)
  }

  function showFatal(title: string, detail: string): void {
    logErr('FATAL', `${title}: ${detail}`)
    try { dialog.showErrorBox(`${t(getLang(), 'appErrorTitle')} - ${title}`, detail) } catch { /* ignore */ }
  }

  function isUpdateRelatedError(reason: unknown): boolean {
    const msg = String((reason as Error)?.message ?? reason)
    return /Cannot download|net::|ERR_UPDATER|Update check failed|electron-updater|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ECONNRESET|status\s*\d{3}/i.test(msg)
  }

  return { log, logErr, showFatal, isUpdateRelatedError, logFile }
}

export type Logger = ReturnType<typeof createLogger>
