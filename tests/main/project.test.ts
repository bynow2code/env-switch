import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/envswitch-test' } }))

const execFileSync = vi.fn()
const execFileMock = vi.fn()
vi.mock('node:child_process', () => ({
  execFileSync: (...args: unknown[]) => execFileSync(...args),
  execFile: (...args: unknown[]) => execFileMock(...args)
}))

let tmpDir: string
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'envswitch-project-test-'))
  vi.clearAllMocks()
  execFileMock.mockImplementation((_c: unknown, _a: unknown, _o: unknown, cb: (e: Error | null, out: string, err: string) => void) => cb(null, '', ''))
})
afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

function makeDeps(projects: any[], overrides: Record<string, unknown> = {}) {
  let data = { projects }
  return {
    load: () => data,
    save: (d: any) => { data = d },
    log: vi.fn(),
    logErr: vi.fn(),
    emit: vi.fn(),
    ...overrides
  }
}

describe('project service', () => {
  it('buildProjectView returns view fields without allEnvVars', async () => {
    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, '.env'), 'APP_NAME=demo\nAPP_ENV=dev')
    fs.writeFileSync(path.join(dir, '.env.dev'), 'APP_NAME=demo\nAPP_ENV=dev')
    fs.writeFileSync(path.join(dir, '.env.example'), 'X=1')
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService(makeDeps([{ id: '1', name: 'demo', dir, activeEnvFile: '.env.dev' }]) as any)

    const view = await svc.buildProjectView({ id: '1', name: 'demo', dir, activeEnvFile: '.env.dev' })
    expect(view).not.toHaveProperty('allEnvVars')
    expect(view.envFiles).toEqual(['.env.dev'])
    expect(view.appName).toBe('demo')
    expect(view.activeEnvFile).toBe('.env.dev')
    const v2 = await svc.buildProjectView({ id: '1', name: 'demo', dir, activeEnvFile: '.env.other' })
    expect(v2.activeEnvFile).toBe('')
    // 仅注释/空白/顺序不同但解析出的 KV 一致，仍算使用中
    fs.writeFileSync(path.join(dir, '.env.dev'), '# comment\nAPP_ENV=dev\n\nAPP_NAME=demo\n')
    const v3 = await svc.buildProjectView({ id: '1', name: 'demo', dir, activeEnvFile: '.env.dev' })
    expect(v3.activeEnvFile).toBe('.env.dev')
    // KV 不一致则不算使用中
    fs.writeFileSync(path.join(dir, '.env.dev'), 'APP_NAME=demo\nAPP_ENV=changed\nEXTRA=1\n')
    const v4 = await svc.buildProjectView({ id: '1', name: 'demo', dir, activeEnvFile: '.env.dev' })
    expect(v4.activeEnvFile).toBe('')
  })

  it('getProjectInfo returns empty info for a missing directory', async () => {
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService(makeDeps([]) as any)
    const info = await svc.getProjectInfo(path.join(tmpDir, 'missing'))
    expect(info.envFiles).toEqual([])
    expect(info.appName).toBe('')
    expect(info.activeEnvFile).toBe('')
  })

  it('getProjectInfo handles WSL paths via async execFile without blocking', async () => {
    execFileMock.mockImplementation((_c: unknown, _a: unknown, _o: unknown, cb: (e: Error | null, out: string, err: string) => void) =>
      cb(null, '/p/.env.dev\n/p/.env.example\n', ''))
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService(makeDeps([]) as any)
    const info = await svc.getProjectInfo('\\\\wsl.localhost\\Ubuntu\\home\\me\\repo')
    expect(execFileMock).toHaveBeenCalled()
    expect(info.envFiles).toEqual(['.env.dev'])
  })

  it('getProjectInfo tolerates wsl.exe failure', async () => {
    execFileMock.mockImplementation((_c: unknown, _a: unknown, _o: unknown, cb: (e: Error | null, out: string, err: string) => void) =>
      cb(new Error('wsl not found'), '', ''))
    const { createProjectService } = await import('../../src/main/services/project')
    const deps = makeDeps([])
    const svc = createProjectService(deps as any)
    const info = await svc.getProjectInfo('\\\\wsl.localhost\\Ubuntu\\repo')
    expect(info.envFiles).toEqual([])
    expect(deps.logErr).toHaveBeenCalled()
  })

  it('switchProject copies local env file without forcing 0666 permissions', async () => {
    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, '.env.prod'), 'APP_ENV=prod')
    const existing = path.join(dir, '.env')
    fs.writeFileSync(existing, 'OLD=1')
    fs.chmodSync(existing, 0o600)
    const { createProjectService } = await import('../../src/main/services/project')
    const deps = makeDeps([{ id: '1', name: 'demo', dir }])
    const svc = createProjectService(deps as any)

    const result = await svc.switchProject('1', '.env.prod')
    expect(fs.readFileSync(existing, 'utf-8')).toBe('APP_ENV=prod')
    if (process.platform !== 'win32') expect(fs.statSync(existing).mode & 0o777).not.toBe(0o666)
    expect(deps.load().projects[0].activeEnvFile).toBe('.env.prod')
    expect(result.success).toBe(true)
    expect(result.activeEnvFile).toBe('.env.prod')
  })

  it('switchProject copies bytes verbatim (non-UTF-8 preserved) and rejects path traversal', async () => {
    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    const raw = Buffer.from([0x41, 0x3d, 0xff, 0xfe, 0x80, 0x0a])
    fs.writeFileSync(path.join(dir, '.env.gbk'), raw)
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService(makeDeps([{ id: '1', name: 'demo', dir }]) as any)
    await svc.switchProject('1', '.env.gbk')
    expect(fs.readFileSync(path.join(dir, '.env'))).toEqual(raw)
    await expect(svc.switchProject('1', '../outside')).rejects.toThrow('Invalid file name')
  })

  it('switchProject rejects unknown project and missing source file', async () => {
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService(makeDeps([]) as any)
    await expect(svc.switchProject('nope', '.env.a')).rejects.toThrow('Project not found')

    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    const svc2 = createProjectService(makeDeps([{ id: '1', name: 'd', dir }]) as any)
    await expect(svc2.switchProject('1', '.env.missing')).rejects.toThrow('.env.missing does not exist')
  })

  it('switchProject wraps copy failures', async () => {
    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, '.env.a'), 'A=1')
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService(makeDeps([{ id: '1', name: 'd', dir }]) as any)
    const spy = vi.spyOn(fs, 'copyFileSync').mockImplementation(() => { throw new Error('disk full') })
    await expect(svc.switchProject('1', '.env.a')).rejects.toThrow('Switch failed: disk full')
  })

  it('switchProject propagates save failure instead of reporting success', async () => {
    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    vi.spyOn(fs, 'copyFileSync').mockImplementation(() => {})
    vi.spyOn(fs, 'readdirSync').mockReturnValue([])
    const { createProjectService } = await import('../../src/main/services/project')
    const deps = makeDeps([{ id: '1', name: 'd', dir }], { save: () => { throw new Error('EACCES save failed') } })
    const svc = createProjectService(deps as any)
    await expect(svc.switchProject('1', '.env.a')).rejects.toThrow('Switch failed: EACCES save failed')
  })

  it('switchProject uses wslCopyFile for WSL projects', async () => {
    const { createProjectService } = await import('../../src/main/services/project')
    const deps = makeDeps([{ id: '1', name: 'd', dir: '\\\\wsl.localhost\\Ubuntu\\repo' }])
    const svc = createProjectService(deps as any)
    vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    execFileSync.mockReturnValue('')
    const result = await svc.switchProject('1', '.env.a')
    expect(result.success).toBe(true)
    expect(execFileSync).toHaveBeenCalled()
  })
})
