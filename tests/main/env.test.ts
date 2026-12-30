import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { execFileSync as RealExecFileSync } from 'node:child_process'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/envswitch-test' } }))

const execFileSync = vi.fn()
let realExecFileSync: typeof RealExecFileSync
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  realExecFileSync = actual.execFileSync
  return { ...actual, execFileSync: (...args: unknown[]) => execFileSync(...args) }
})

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
    expect(() => wslCopyFile('\\\\wsl.localhost\\Ubuntu\\a', '/local/b')).toThrow('Unable to parse WSL path')
    expect(() => wslCopyFile('\\\\wsl.localhost\\Ubuntu\\a', '\\\\wsl.localhost\\Debian\\b')).toThrow('Unable to parse WSL path')
    expect(() => wslCopyFile('\\\\wsl.localhost\\Ub;ntu\\a', '\\\\wsl.localhost\\Ub;ntu\\b')).toThrow('Unable to parse WSL path')
  })

  it('wslListEnvFilesArgs quotes only dir so wildcard expands in real sh (including quote in path)', async () => {
    const { wslListEnvFilesArgs } = await import('../../src/main/services/env')
    expect(wslListEnvFilesArgs('Ubuntu', '/home/me')).toEqual([
      'wsl.exe', ['-d', 'Ubuntu', 'sh', '-c', "ls -1ad '/home/me'/.env.* 2>/dev/null || true"]
    ])
    const [, args] = wslListEnvFilesArgs('Ubuntu', "/home/it's")
    expect(args[4]).toContain("'/home/it'\\''s'/.env.*")
    expect(() => wslListEnvFilesArgs('Ub;ntu', '/a')).toThrow('Invalid WSL distribution name')

    // Prove real shell expansion using *.envtest names (sandbox intercepts .env* file writes).
    for (const dir of [tmpDir, path.join(tmpDir, "it's-dir")]) {
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, 'a.envtest'), 'x')
      fs.writeFileSync(path.join(dir, 'b.envtest'), 'y')
      // Directory named *.envtest with a nested file: -d must list dir itself, not its contents
      fs.mkdirSync(path.join(dir, 'sub.envtest'))
      fs.writeFileSync(path.join(dir, 'sub.envtest', 'inside.envtest'), 'z')
      const [, realArgs] = wslListEnvFilesArgs('Ubuntu', dir)
      const script = realArgs[4].replace('.env.*', '*.envtest')
      const out = realExecFileSync('sh', ['-c', script], { encoding: 'utf-8' }).trim()
      expect(out.split('\n').map((l) => path.basename(l)).sort()).toEqual(['a.envtest', 'b.envtest', 'sub.envtest'])
    }
  })

  it('assertSafeChildName localizes error when lang passed', async () => {
    const { assertSafeChildName } = await import('../../src/main/services/env')
    expect(() => assertSafeChildName('../x', 'zh')).toThrow('非法文件名')
    expect(() => assertSafeChildName('../x', 'en')).toThrow('Invalid file name')
  })

  it('assertSafeChildName rejects path traversal and accepts plain filenames', async () => {
    const { assertSafeChildName } = await import('../../src/main/services/env')
    expect(() => assertSafeChildName('.env.dev')).not.toThrow()
    for (const bad of ['', '.', '..', '../secret', 'a/b', 'a\\b', '/etc/passwd']) {
      expect(() => assertSafeChildName(bad)).toThrow('Invalid file name')
    }
  })

  it('parseEnvFileNames handles empty output and filters correctly', async () => {
    const { parseEnvFileNames } = await import('../../src/main/services/env')
    expect(parseEnvFileNames('')).toEqual([])
    expect(parseEnvFileNames('/p/.env.dev\n/p/.env.example\n/p/.env\n\n  /p/.env.prod  ')).toEqual(['.env.dev', '.env.prod'])
  })

  it('parseEnvFileNames respects custom exclude lists and wildcards instead of hardcoded .env.example', async () => {
    const { parseEnvFileNames } = await import('../../src/main/services/env')
    const out = '/p/.env.example\n/p/.env.local\n/p/.env.dev.local\n/p/.env.prod'
    expect(parseEnvFileNames(out, [])).toEqual(['.env.example', '.env.local', '.env.dev.local', '.env.prod'])
    expect(parseEnvFileNames(out, ['.env.*.local', '.env.example'])).toEqual(['.env.local', '.env.prod'])
    expect(parseEnvFileNames(out, ['.env.*'])).toEqual([])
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

  it('getMatchedEnvFiles returns ALL files whose content matches current .env (mocked fs)', async () => {
    const { getMatchedEnvFiles } = await import('../../src/main/services/env')
    const files: Record<string, string> = {
      '/p/.env': 'A=1\n',
      '/p/.env.a': 'A=1',
      '/p/.env.b': 'A=1\r\n',
      '/p/.env.c': 'A=2'
    }
    const ex = vi.spyOn(fs, 'existsSync').mockImplementation((p: unknown) => String(p) in files)
    const rd = vi.spyOn(fs, 'readFileSync').mockImplementation(((p: unknown) => files[String(p)] ?? '') as never)
    expect(getMatchedEnvFiles('/p', [])).toEqual([])
    expect(getMatchedEnvFiles('/p', ['.env.a', '.env.b', '.env.c'])).toEqual(['.env.a', '.env.b'])
    // .env 不存在时即使有空文件也不误匹配
    ex.mockImplementation(() => false)
    expect(getMatchedEnvFiles('/p', ['.env.a'])).toEqual([])
    ex.mockRestore()
    rd.mockRestore()
  })

  it('md5 is stable and hashStr is deterministic', async () => {
    const { md5, hashStr } = await import('../../src/main/services/env')
    expect(md5('abc')).toBe('900150983cd24fb0d6963f7d28e17f72')
    expect(md5('abc')).toBe(md5('abc'))
    expect(hashStr('p1')).toBe(hashStr('p1'))
    expect(hashStr('')).toBe(0)
  })
})
