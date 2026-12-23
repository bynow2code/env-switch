import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/envswitch-test' } }))

const execFileSync = vi.fn()
vi.mock('node:child_process', () => ({ execFileSync: (...args: unknown[]) => execFileSync(...args) }))

let tmpDir: string
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'envswitch-project-test-')); vi.clearAllMocks() })
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }) })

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
  it('buildProjectView includes allEnvVars only when requested', async () => {
    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, '.env'), 'APP_NAME=demo\nAPP_ENV=dev')
    fs.writeFileSync(path.join(dir, '.env.dev'), 'APP_NAME=demo\nAPP_ENV=dev')
    fs.writeFileSync(path.join(dir, '.env.example'), 'X=1')
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService(makeDeps([{ id: '1', name: 'demo', dir }]) as any)

    const base = svc.buildProjectView({ id: '1', name: 'demo', dir }, false)
    expect(base).not.toHaveProperty('allEnvVars')
    expect(base.envFiles).toEqual(['.env.dev'])
    expect(base.appName).toBe('demo')
    expect(base.activeEnvFile).toBe('.env.dev')

    const detail = svc.buildProjectView({ id: '1', name: 'demo', dir }, true)
    expect(detail.allEnvVars).toEqual({ APP_NAME: 'demo', APP_ENV: 'dev' })
  })

  it('getProjectInfo returns empty info for a missing directory', async () => {
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService(makeDeps([]) as any)
    const info = svc.getProjectInfo(path.join(tmpDir, 'missing'))
    expect(info.envFiles).toEqual([])
    expect(info.appName).toBe('')
    expect(info.activeEnvFile).toBe('')
  })

  it('getProjectInfo handles WSL paths via wsl.exe listing', async () => {
    execFileSync.mockReturnValue('/p/.env.dev\n/p/.env.example\n')
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService(makeDeps([]) as any)
    const info = svc.getProjectInfo('\\\\wsl.localhost\\Ubuntu\\home\\me\\repo')
    expect(execFileSync).toHaveBeenCalled()
    expect(info.envFiles).toEqual(['.env.dev'])
  })

  it('getProjectInfo tolerates wsl.exe failure', async () => {
    execFileSync.mockImplementation(() => { throw new Error('wsl not found') })
    const { createProjectService } = await import('../../src/main/services/project')
    const deps = makeDeps([])
    const svc = createProjectService(deps as any)
    const info = svc.getProjectInfo('\\\\wsl.localhost\\Ubuntu\\repo')
    expect(info.envFiles).toEqual([])
    expect(deps.logErr).toHaveBeenCalled()
  })

  it('switchProject copies local env file and emits env:changed', async () => {
    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, '.env.prod'), 'APP_ENV=prod')
    const emit = vi.fn()
    const { createProjectService } = await import('../../src/main/services/project')
    const deps = makeDeps([{ id: '1', name: 'demo', dir }], { emit })
    const svc = createProjectService(deps as any)

    const result = svc.switchProject('1', '.env.prod')
    expect(fs.readFileSync(path.join(dir, '.env'), 'utf-8')).toBe('APP_ENV=prod')
    expect(deps.load().projects[0].activeEnvFile).toBe('.env.prod')
    expect(emit).toHaveBeenCalledWith('env:changed', expect.objectContaining({ projectId: '1' }))
    expect(result.success).toBe(true)
  })

  it('switchProject copies bytes verbatim (non-UTF-8 preserved) and rejects path traversal', async () => {
    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    // GBK-like invalid UTF-8 bytes must survive the copy byte-for-byte
    const raw = Buffer.from([0x41, 0x3d, 0xff, 0xfe, 0x80, 0x0a])
    fs.writeFileSync(path.join(dir, '.env.gbk'), raw)
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService(makeDeps([{ id: '1', name: 'demo', dir }]) as any)
    svc.switchProject('1', '.env.gbk')
    expect(fs.readFileSync(path.join(dir, '.env'))).toEqual(raw)
    expect(() => svc.switchProject('1', '../outside')).toThrow('非法文件名')
  })

  it('switchProject rejects unknown project and missing source file', async () => {
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService(makeDeps([]) as any)
    expect(() => svc.switchProject('nope', '.env.a')).toThrow('项目不存在')

    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    const svc2 = createProjectService(makeDeps([{ id: '1', name: 'd', dir }]) as any)
    expect(() => svc2.switchProject('1', '.env.missing')).toThrow('文件不存在')
  })

  it('switchProject wraps copy failures', async () => {
    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, '.env.a'), 'A=1')
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService(makeDeps([{ id: '1', name: 'd', dir }]) as any)
    const spy = vi.spyOn(fs, 'copyFileSync').mockImplementation(() => { throw new Error('disk full') })
    expect(() => svc.switchProject('1', '.env.a')).toThrow('切换失败: disk full')
    spy.mockRestore()
  })

  it('switchProject uses wslCopyFile for WSL projects', async () => {
    const { createProjectService } = await import('../../src/main/services/project')
    const deps = makeDeps([{ id: '1', name: 'd', dir: '\\\\wsl.localhost\\Ubuntu\\repo' }])
    const svc = createProjectService(deps as any)
    const existsSpy = vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    execFileSync.mockReturnValue('')
    const result = svc.switchProject('1', '.env.a')
    expect(result.success).toBe(true)
    expect(execFileSync).toHaveBeenCalled()
    existsSpy.mockRestore()
  })

  it('emitEnvChanged emits the full info payload', async () => {
    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, '.env'), 'APP_NAME=x')
    const emit = vi.fn()
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService(makeDeps([], { emit }) as any)
    svc.emitEnvChanged('p1', dir)
    expect(emit).toHaveBeenCalledWith('env:changed', expect.objectContaining({
      projectId: 'p1', appName: 'x', allEnvVars: { APP_NAME: 'x' }
    }))
  })
})
