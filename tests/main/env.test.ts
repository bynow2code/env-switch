import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/envswitch-test' } }))

const execSync = vi.fn()
vi.mock('node:child_process', () => ({ execSync: (...args: unknown[]) => execSync(...args) }))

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

  it('wslCopyFile builds the correct command and rejects mismatched paths', async () => {
    const { wslCopyFile } = await import('../../src/main/services/env')
    wslCopyFile('\\\\wsl.localhost\\Ubuntu\\a', '\\\\wsl.localhost\\Ubuntu\\b')
    expect(execSync).toHaveBeenCalledWith(
      'wsl.exe -d Ubuntu cp "/a" "/b"',
      expect.objectContaining({ stdio: 'pipe', timeout: 5000 })
    )
    expect(() => wslCopyFile('\\\\wsl.localhost\\Ubuntu\\a', '/local/b')).toThrow('无法解析 WSL 路径')
    expect(() => wslCopyFile('\\\\wsl.localhost\\Ubuntu\\a', '\\\\wsl.localhost\\Debian\\b')).toThrow('无法解析 WSL 路径')
  })

  it('wslListEnvFilesCmd builds the ls command', async () => {
    const { wslListEnvFilesCmd } = await import('../../src/main/services/env')
    expect(wslListEnvFilesCmd('Ubuntu', '/home/me')).toBe(
      'wsl.exe -d Ubuntu sh -c "ls -1a /home/me/.env.* 2>/dev/null || true"'
    )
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

  it('md5 is stable and hashStr is deterministic', async () => {
    const { md5, hashStr } = await import('../../src/main/services/env')
    expect(md5('abc')).toBe('900150983cd24fb0d6963f7d28e17f72')
    expect(md5('abc')).toBe(md5('abc'))
    expect(hashStr('p1')).toBe(hashStr('p1'))
    expect(hashStr('')).toBe(0)
  })
})
