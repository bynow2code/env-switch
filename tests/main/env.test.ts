import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/envswitch-test' } }))

let tmpDir: string
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'envswitch-env-test-')) })
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }) })

describe('env services', () => {
  it('isWslPath recognizes UNC wsl paths', async () => {
    const { isWslPath, parseWslPath } = await import('../../src/main/services/env')
    expect(isWslPath('\\\\wsl.localhost\\Ubuntu\\home\\me\\repo')).toBe(true)
    expect(parseWslPath('\\\\wsl.localhost\\Ubuntu\\home\\me\\repo')).toEqual({ distro: 'Ubuntu', linuxPath: '/home/me/repo' })
    expect(isWslPath('/home/me/repo')).toBe(false)
  })

  it('parseEnvFileNames filters .env.xxx and excludes .env.example', async () => {
    const { parseEnvFileNames } = await import('../../src/main/services/env')
    expect(parseEnvFileNames('/p/.env.dev\n/p/.env.example\n/p/.env\n')).toEqual(['.env.dev'])
  })

  it('parseEnvFile strips quotes and skips comments', async () => {
    const fp = path.join(tmpDir, '.env')
    fs.writeFileSync(fp, '# comment\nAPP_NAME="demo"\nAPP_ENV=dev\nINVALID\n')
    const { parseEnvFile } = await import('../../src/main/services/env')
    expect(parseEnvFile(fp)).toEqual({ APP_NAME: 'demo', APP_ENV: 'dev' })
  })

  it('getActiveEnvFile matches by md5 and uses stored name to break ties', async () => {
    const projectDir = path.join(tmpDir, 'proj')
    fs.mkdirSync(projectDir)
    const content = 'A=1'
    fs.writeFileSync(path.join(projectDir, '.env'), content)
    fs.writeFileSync(path.join(projectDir, '.env.a'), content)
    fs.writeFileSync(path.join(projectDir, '.env.b'), content)
    const { getActiveEnvFile } = await import('../../src/main/services/env')
    const load = () => ({ projects: [{ id: '1', name: 'p', dir: projectDir, activeEnvFile: '.env.b' }] })
    expect(getActiveEnvFile(projectDir, ['.env.a', '.env.b'], load)).toBe('.env.b')
  })

  it('getActiveEnvFile returns empty when no md5 match', async () => {
    const projectDir = path.join(tmpDir, 'proj')
    fs.mkdirSync(projectDir)
    fs.writeFileSync(path.join(projectDir, '.env'), 'A=1')
    fs.writeFileSync(path.join(projectDir, '.env.a'), 'A=2')
    const { getActiveEnvFile } = await import('../../src/main/services/env')
    expect(getActiveEnvFile(projectDir, ['.env.a'], () => ({ projects: [] }))).toBe('')
  })
})
