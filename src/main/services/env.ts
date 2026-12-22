import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execSync } from 'node:child_process'
import type { AppData } from '../../shared/types'

export function parseWslPath(windowsPath: string): { distro: string; linuxPath: string } | null {
  const match = windowsPath.match(/^\\\\wsl(?:\.localhost)?\\([^\\]+)\\(.+)$/i)
  if (!match) return null
  return { distro: match[1], linuxPath: '/' + match[2].replace(/\\/g, '/') }
}

export function isWslPath(filePath: string): boolean {
  return parseWslPath(filePath) !== null
}

export function wslCopyFile(sourcePath: string, targetPath: string): void {
  const source = parseWslPath(sourcePath)
  const target = parseWslPath(targetPath)
  if (!source || !target || source.distro !== target.distro) throw new Error('无法解析 WSL 路径')
  execSync(`wsl.exe -d ${source.distro} cp "${source.linuxPath}" "${target.linuxPath}"`, { stdio: 'pipe', timeout: 5000 })
}

export function wslListEnvFilesCmd(distro: string, linuxPath: string): string {
  return `wsl.exe -d ${distro} sh -c "ls -1a ${linuxPath}/.env.* 2>/dev/null || true"`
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
  const envHash = md5(readRawFile(path.join(projectDir, '.env')))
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
