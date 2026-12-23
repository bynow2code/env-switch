import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/envswitch-test' } }))

const execFileSync = vi.fn()
vi.mock('node:child_process', () => ({ execFileSync: (...args: unknown[]) => execFileSync(...args) }))

let tmpDir: string
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'envswitch-env-test-')); vi.clearAllMocks() })
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }) })

describe('env services', () => {
  it('isWslPath / parseWslPath recognize both UNC forms and reject others', async () => {
    const { isWslPath, parseWslPath } = await import('../../src/main/services/env')
    expect(isWslPath('\\\\wsl.localhost\\Ubuntu\\home\\me\\repo')).toBe(true)
    expect(parseWslPath('\\\\wsl\\Ubuntu\\home\\me')).toEqual({ distro: 'Ubuntu', linuxPath: '/home/me' })
    expect(parseWslPath('C:\\Users\\me')).toBeNull()
    expect(isWslPath('/home/me/repo')).toBe(false)
  })

  it('wslCopyFile uses execFileSync with argument array (no shell injection) and rejects invalid paths', async () => {
    const { wslCopyFile } = await import('../../src/main/services/env')
    wslCopyFile('\\\\wsl.localhost\\Ubuntu\\a', '\\\\wsl.localhost\\Ubuntu\\b')
    expect(execFileSync).toHaveBeenCalledWith(
      'wsl.exe', ['-d', 'Ubuntu', 'cp', '--', '/a', '/b'],
      expect.objectContaining({ stdio: 'pipe', timeout: 5000 })
    )
    expect(() => wslCopyFile('\\\\wsl.localhost\\Ubuntu\\a', '/local/b')).toThrow('无法解析 WSL 路径')
    expect(() => wslCopyFile('\\\\wsl.localhost\\Ubuntu\\a', '\\\\wsl.localhost\\Debian\\b')).toThrow('无法解析 WSL 路径')
    // 非法发行版名（含 shell 元字符）被拒绝
    expect(() => wslCopyFile('\\\\wsl.localhost\\Ub;ntu\\a', '\\\\wsl.localhost\\Ub;ntu\\b')).toThrow('无法解析 WSL 路径')
  })

  it('wslListEnvFilesArgs quotes the path safely and rejects invalid distro', async () => {
    const { wslListEnvFilesArgs } = await import('../../src/main/services/env')
    expect(wslListEnvFilesArgs('Ubuntu', '/home/me')).toEqual([
      'wsl.exe', ['-d', 'Ubuntu', 'sh', '-c', "ls -1a '/home/me/.env.*' 2>/dev/null || true"]
    ])
    // 路径中单引号被转义，避免 shell 注入
    const [, args] = wslListEnvFilesArgs('Ubuntu', "/home/it's")
    expect(args[4]).toContain("'/home/it'\\''s/.env.*'")
    expect(() => wslListEnvFilesArgs('Ub;ntu', '/a')).toThrow('非法 WSL 发行版名称')
  })

  it('assertSafeChildName rejects path traversal and accepts plain filenames', async () => {
    const { assertSafeChildName } = await import('../../src/main/services/env')
    expect(() => assertSafeChildName('.env.dev')).not.toThrow()
    for (const bad of ['', '.', '..', '../secret', 'a/b', 'a\\b', '/etc/passwd']) {
      expect(() => assertSafeChildName(bad)).toThrow('非法文件名')
    }
  })

  it('parseEnvFileNames handles empty output and filters correctly', async () => {
    const { parseEnvFileNames } = await import('../../src/main/services/env')
    expect(parseEnvFileNames('')).toEqual([])
    expect(parseEnvFileNames('/p/.env.dev\n/p/.env.example\n/p/.env\n\n  /p/.env.prod  ')).toEqual(['.env.dev', '.env.prod'])
  })

  it('parseEnvFile strips quotes, skips comments/invalid lines, handles missing and unreadable files', async () => {
    const { parseEnvFile } = await import('../../src/main/services/env')
    const fp = path.join(tmpDir, '.env')
    fs.writeFileSync(fp, '# comment\nAPP_NAME="demo"\nAPP_ENV=dev\nKEY=\'single\'\nINVALID\n  SPACED = spaced value  \n')
    expect(parseEnvFile(fp)).toEqual({
      APP_NAME: 'demo', APP_ENV: 'dev', KEY: 'single', SPACED: 'spaced value'
    })
    expect(parseEnvFile(path.join(tmpDir, 'missing'))).toEqual({})
    const spy = vi.spyOn(fs, 'readFileSync').mockImplementation(() => { throw new Error('EACCES') })
    expect(parseEnvFile(fp)).toEqual({})
    spy.mockRestore()
  })

  it('readRawFile returns empty string on missing file', async () => {
    const { readRawFile } = await import('../../src/main/services/env')
    expect(readRawFile(path.join(tmpDir, 'missing'))).toBe('')
    const fp = path.join(tmpDir, '.env')
    fs.writeFileSync(fp, 'A=1')
    expect(readRawFile(fp)).toBe('A=1')
  })

  it('getActiveEnvFile matches by md5, breaks ties, and returns empty when no match', async () => {
    const { getActiveEnvFile } = await import('../../src/main/services/env')
    const projectDir = path.join(tmpDir, 'proj')
    fs.mkdirSync(projectDir)
    expect(getActiveEnvFile(projectDir, [], () => ({ projects: [] }))).toBe('')
    const content = 'A=1'
    fs.writeFileSync(path.join(projectDir, '.env'), content)
    fs.writeFileSync(path.join(projectDir, '.env.a'), content)
    fs.writeFileSync(path.join(projectDir, '.env.b'), content)
    const load = () => ({ projects: [{ id: '1', name: 'p', dir: projectDir, activeEnvFile: '.env.b' }] })
    expect(getActiveEnvFile(projectDir, ['.env.a', '.env.b'], load)).toBe('.env.b')
    expect(getActiveEnvFile(projectDir, ['.env.a', '.env.b'], () => ({ projects: [] }))).toBe('.env.a')
    fs.writeFileSync(path.join(projectDir, '.env'), 'A=changed')
    expect(getActiveEnvFile(projectDir, ['.env.a', '.env.b'], load)).toBe('')
  })

  it('getActiveEnvFile does not false-positive when .env is missing but an empty .env.xxx exists', async () => {
    const { getActiveEnvFile } = await import('../../src/main/services/env')
    const projectDir = path.join(tmpDir, 'proj-empty')
    fs.mkdirSync(projectDir)
    fs.writeFileSync(path.join(projectDir, '.env.dev'), '')
    // .env 不存在，空 .env.dev 不应被高亮
    expect(getActiveEnvFile(projectDir, ['.env.dev'], () => ({ projects: [] }))).toBe('')
  })

  it('md5 is stable and hashStr is deterministic', async () => {
    const { md5, hashStr } = await import('../../src/main/services/env')
    expect(md5('abc')).toBe('900150983cd24fb0d6963f7d28e17f72')
    expect(md5('abc')).toBe(md5('abc'))
    expect(hashStr('p1')).toBe(hashStr('p1'))
    expect(hashStr('')).toBe(0)
  })
})
