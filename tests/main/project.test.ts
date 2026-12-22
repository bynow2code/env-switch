import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/envswitch-test' } }))

let tmpDir: string
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'envswitch-project-test-')) })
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

    const detail = svc.buildProjectView({ id: '1', name: 'demo', dir }, true)
    expect(detail.allEnvVars).toEqual({ APP_NAME: 'demo', APP_ENV: 'dev' })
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
})
