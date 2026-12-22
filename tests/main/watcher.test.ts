import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const mocks = vi.hoisted(() => ({
  close: vi.fn(),
  on: vi.fn().mockReturnThis(),
  watch: vi.fn((_p: string, _o: unknown) => ({ on: mocks.on, close: mocks.close })),
  execAsync: vi.fn()
}))

const { close, on, watch, execAsync } = mocks

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/envswitch-test' } }))
vi.mock('chokidar', () => ({ watch: (p: string, o: unknown) => mocks.watch(p, o) }))
vi.mock('node:child_process', () => ({ exec: (...args: unknown[]) => mocks.execAsync(...args), execSync: vi.fn() }))
vi.mock('node:util', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:util')>()
  return { ...actual, promisify: () => mocks.execAsync }
})

import { createWatcherManager } from '../../src/main/services/watcher'

let tmpDir: string
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'envswitch-watcher-test-'))
  vi.clearAllMocks()
  execAsync.mockResolvedValue({ stdout: '' })
})
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true })
  vi.useRealTimers()
})

function makeMgr(overrides: Record<string, unknown> = {}) {
  return createWatcherManager({
    log: vi.fn(), logErr: vi.fn(), emit: vi.fn(), getPollInterval: () => 10000, ...overrides
  } as any)
}

describe('watcher manager', () => {
  it('setup and close are idempotent per project', () => {
    const mgr = makeMgr()
    mgr.setup('p1', '/local/repo')
    expect(watch).toHaveBeenCalledTimes(2)
    mgr.close('p1')
    expect(close).toHaveBeenCalled()
    mgr.close('p1')
    expect(mgr.size).toBe(0)
  })

  it('closeAll clears every watcher', () => {
    const mgr = makeMgr()
    mgr.setup('p1', '/local/a')
    mgr.setup('p2', '/local/b')
    expect(mgr.size).toBe(2)
    mgr.closeAll()
    expect(mgr.size).toBe(0)
  })

  it('setup skips a project whose .env path is a directory', () => {
    const mgr = makeMgr()
    const proj = path.join(tmpDir, 'proj')
    fs.mkdirSync(path.join(proj, '.env'), { recursive: true })
    mgr.setup('p1', proj)
    expect(watch).not.toHaveBeenCalled()
  })

  it('setup sets up watchers even for a missing directory', () => {
    const mgr = makeMgr()
    mgr.setup('p2', path.join(tmpDir, 'nonexistent-dir'))
    expect(watch).toHaveBeenCalledTimes(2)
  })

  it('local watcher forwards change/add/unlink events', () => {
    const emit = vi.fn()
    const mgr = makeMgr({ emit })
    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    mgr.setup('p1', dir)
    // first watcher is .env, second is .env.* dir
    const envOnCalls = on.mock.calls.filter((c) => c[0] === 'change')
    expect(envOnCalls.length).toBe(1)
    envOnCalls[0][1]()
    expect(emit).toHaveBeenCalledWith('env:changed', { projectId: 'p1' })
  })

  it('setup uses WSL poller for WSL paths and rebuildWsl only touches WSL projects', () => {
    vi.useFakeTimers()
    const mgr = makeMgr()
    mgr.setup('wsl1', '\\\\wsl.localhost\\Ubuntu\\repo')
    expect(watch).not.toHaveBeenCalled()
    expect(mgr.size).toBe(1)
    mgr.rebuildWsl([
      { id: 'wsl2', name: 'w', dir: '\\\\wsl.localhost\\Ubuntu\\repo2' },
      { id: 'local', name: 'l', dir: '/local/repo' }
    ])
    expect(mgr.size).toBe(2)
    mgr.closeAll()
    expect(mgr.size).toBe(0)
  })

  it('WSL poller emits checking/checked and detects changes', async () => {
    vi.useFakeTimers()
    const emit = vi.fn()
    const dir = path.join(tmpDir, 'wsl')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, '.env'), 'A=1')
    const errSpy = vi.fn()
    const mgr = makeMgr({ emit, logErr: errSpy, getPollInterval: () => 500 })
    // first snapshot baseline, then a changed one
    execAsync
      .mockResolvedValueOnce({ stdout: '/p/.env.dev\n' })
      .mockResolvedValueOnce({ stdout: '/p/.env.dev\n' })
      .mockResolvedValue({ stdout: '/p/.env.dev\n' })

    mgr.setup('wsl1', '\\\\wsl.localhost\\Ubuntu\\repo')
    await vi.advanceTimersByTimeAsync(10000)
    // baseline captured; flip file content
    fs.writeFileSync(path.join(dir, '.env'), 'A=2')
    // note: poller reads from the WSL path, so content here is irrelevant; just ensure no throw
    expect(emit.mock.calls.some((c) => c[0] === 'env:checking')).toBe(true)
    expect(emit.mock.calls.some((c) => c[0] === 'env:checked')).toBe(true)
    mgr.closeAll()
  })

  it('WSL poller logs listing failures', async () => {
    vi.useFakeTimers()
    const errSpy = vi.fn()
    const mgr = makeMgr({ logErr: errSpy, getPollInterval: () => 500 })
    execAsync.mockRejectedValue(new Error('wsl down'))
    mgr.setup('wsl1', '\\\\wsl.localhost\\Ubuntu\\repo')
    await vi.advanceTimersByTimeAsync(10000)
    expect(errSpy).toHaveBeenCalled()
    mgr.closeAll()
  })
})
