/** 版本比较与 macOS 自研替换脚本（对齐 easy-ops）。 */
import type { UpdateEvent } from './progress'

export function normalizeVersion(version: string): string {
  return version.trim().replace(/^v/i, '')
}

export function compareVersions(a: string, b: string): -1 | 0 | 1 {
  const left = normalizeVersion(a).split('.').map((n) => Number.parseInt(n, 10) || 0)
  const right = normalizeVersion(b).split('.').map((n) => Number.parseInt(n, 10) || 0)
  const length = Math.max(left.length, right.length)
  for (let i = 0; i < length; i += 1) {
    const l = left[i] ?? 0
    const r = right[i] ?? 0
    if (l > r) return 1
    if (l < r) return -1
  }
  return 0
}

export function isNewer(current: string, remote: string): boolean {
  return compareVersions(current, remote) < 0
}

/** 把 app.getAppPath() 剥到 .app 层级；无法确认 .app 边界时返回 null，交给上层走手动下载 */
export function deriveAppPath(appPath: string): string | null {
  const match = appPath.match(/^(.*\.app)\/Contents\/Resources\/app(?:\.asar)?$/)
  return match ? match[1] : null
}

/** 单引号包裹，彻底关闭 shell 展开（路径可能含外部可控片段） */
function shQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`
}

/** 后台替换脚本：等待主进程退出 → 拷到 .new → 移除旧包 → 改名 → 去隔离 → 重启。
 * 拷贝成功前绝不删除旧包，避免 ditto 失败把应用删成不可用；失败原因落 errorFile 供下次启动读取。 */
export function buildReplaceScript(input: {
  appPath: string
  extractedAppPath: string
  workDir: string
  errorFile: string
}): string {
  const { appPath, extractedAppPath, workDir, errorFile } = input
  const staged = `${appPath}.new`
  const q = shQuote
  return [
    '#!/bin/sh',
    `fail() { printf '%s\\n' "$1" >> ${q(errorFile)} 2>/dev/null || true; exit 1; }`,
    'WAITED=0',
    `while pgrep -f ${q(appPath)} > /dev/null 2>&1; do`,
    ' WAITED=$((WAITED + 1))',
    ` if [ "$WAITED" -ge 60 ]; then fail '等待应用退出超时(60 秒)'; fi`,
    ' sleep 1',
    'done',
    `ditto ${q(extractedAppPath)} ${q(staged)} || fail '拷贝新版本失败'`,
    // 先把旧包挪到 .old 作备份，替换失败可回滚，成功后再删备份
    `mv ${q(appPath)} ${q(`${appPath}.old`)} || fail '备份旧版本失败'`,
    `mv ${q(staged)} ${q(appPath)} || { mv ${q(`${appPath}.old`)} ${q(appPath)}; fail '替换新版本失败，已回滚'; }`,
    `xattr -dr com.apple.quarantine ${q(appPath)} 2>/dev/null || true`,
    `rm -rf ${q(`${appPath}.old`)}`,
    `open ${q(appPath)}`,
    `rm -rf ${q(workDir)}`,
    'rm -f "$0"'
  ].join('\n')
}

/** 从 electron-updater 的 latest-mac.yml 提取 文件名 → sha512(base64) 映射 */
export function parseLatestMacChecksums(yml: string): Record<string, string> {
  const result: Record<string, string> = {}
  let inFiles = false
  let currentUrl: string | null = null
  for (const raw of yml.split(/\r?\n/)) {
    const line = raw.trim()
    if (line === 'files:') { inFiles = true; continue }
    if (inFiles && !/^(?:-\s+)?(?:url|sha512|size):/.test(line)) break
    if (!inFiles) continue
    const url = line.match(/^(?:-\s+)?url:\s*(\S+)$/)
    if (url) { currentUrl = url[1]; continue }
    const sha = line.match(/^sha512:\s*(\S+)$/)
    if (sha && currentUrl) { result[currentUrl] = sha[1]; currentUrl = null }
  }
  return result
}

export type MacUpdateAction = 'auto-replace' | 'manual-download'

export function decideMacUpdateAction(input: { appPath: string; canWriteTarget: boolean }): MacUpdateAction {
  const inApplications = input.appPath.startsWith('/Applications/') && input.appPath.endsWith('.app')
  if (!inApplications) return 'manual-download'
  if (!input.canWriteTarget) return 'manual-download'
  return 'auto-replace'
}

export type { UpdateEvent }
