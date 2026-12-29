import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import type { AppData } from '../../shared/types'

// WSL 发行版名只允许字母数字、-、_、.（不含空白与 shell 元字符）
const DISTRO_RE = /^[A-Za-z0-9_.-]+$/

// 单引号包裹 POSIX 路径，转义内部单引号，防止 shell 命令注入
function shellQuote(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`
}

export function parseWslPath(windowsPath: string): { distro: string; linuxPath: string } | null {
  const match = windowsPath.match(/^\\\\wsl(?:\.localhost)?\\([^\\]+)\\(.+)$/i)
  if (!match) return null
  const distro = match[1]
  if (!DISTRO_RE.test(distro)) return null
  return { distro, linuxPath: '/' + match[2].replace(/\\/g, '/') }
}

export function isWslPath(filePath: string): boolean {
  return parseWslPath(filePath) !== null
}

// 校验文件名是项目目录的直接子项（basename），防止路径穿越（../、绝对路径、分隔符）
export function assertSafeChildName(name: string): void {
  if (!name || name === '.' || name === '..' || name.includes('/') || name.includes('\\') || path.isAbsolute(name)) {
    throw new Error('Invalid file name')
  }
}

export function wslCopyFile(sourcePath: string, targetPath: string): void {
  const source = parseWslPath(sourcePath)
  const target = parseWslPath(targetPath)
  if (!source || !target || source.distro !== target.distro) throw new Error('Unable to parse WSL path')
  // 用 execFileSync 传参数组：不经 cmd.exe 字符串拼接，避免命令注入
  execFileSync('wsl.exe', ['-d', source.distro, 'cp', '--', source.linuxPath, target.linuxPath], {
    stdio: 'pipe', timeout: 5000
  })
}

// 返回 [可执行程序, 参数数组]，供 execFile 使用，避免 shell 解析
export function wslListEnvFilesArgs(distro: string, linuxPath: string): [string, string[]] {
  if (!DISTRO_RE.test(distro)) throw new Error('Invalid WSL distribution name')
  // 引号只包目录，通配符 .env.* 放在引号外，否则 shell 不会展开 *
  const script = `ls -1a ${shellQuote(linuxPath)}/.env.* 2>/dev/null || true`
  return ['wsl.exe', ['-d', distro, 'sh', '-c', script]]
}

export function parseEnvFileNames(stdout: string): string[] {
  if (!stdout) return []
  return String(stdout).split('\n')
    .map((f) => f.trim().split('/').pop() ?? '')
    .filter((f) => f && f.startsWith('.env.') && f !== '.env.example')
}

export function readRawFile(fp: string): string {
  try { return fs.readFileSync(fp, 'utf-8') } catch { return '' }
}

export function md5(content: string): string {
  return crypto.createHash('md5').update(content).digest('hex')
}

export function getActiveEnvFile(projectDir: string, envFiles: string[], load: () => AppData): string {
  if (!envFiles || envFiles.length === 0) return ''
  const envPath = path.join(projectDir, '.env')
  // .env 不存在时 readRawFile 返回 ''，与空文件 md5 相同；此处显式排除，避免假阳性高亮
  if (!fs.existsSync(envPath)) return ''
  const envHash = md5(readRawFile(envPath))
  const matches = envFiles.filter((f) => md5(readRawFile(path.join(projectDir, f))) === envHash)
  if (matches.length === 0) return ''
  if (matches.length === 1) return matches[0]
  const stored = (load().projects || []).find((p) => p.dir === projectDir)?.activeEnvFile || ''
  if (stored && matches.includes(stored)) return stored
  return matches[0]
}

export function parseEnvFile(filePath: string): Record<string, string> {
  const result: Record<string, string> = {}
  try {
    if (!fs.existsSync(filePath)) return result
    const lines = fs.readFileSync(filePath, 'utf-8').split('\n')
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eqIdx = trimmed.indexOf('=')
      if (eqIdx === -1) continue
      const key = trimmed.substring(0, eqIdx).trim()
      let value = trimmed.substring(eqIdx + 1).trim()
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1)
      }
      result[key] = value
    }
  } catch { /* 解析失败返回已解析部分 */ }
  return result
}

export function hashStr(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) { h = (h << 5) - h + s.charCodeAt(i); h |= 0 }
  return h
}
