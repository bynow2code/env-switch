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
vi.mock('node:child_process', () => ({ execFile: (...args: unknown[]) => mocks.execAsync(...args), execFileSync: vi.fn() }))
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

  it('both .env and .env.* watchers forward add, change and unlink events', () => {
    const emit = vi.fn()
    const mgr = makeMgr({ emit })
    const dir = path.join(tmpDir, 'repo')
    fs.mkdirSync(dir)
    mgr.setup('p1', dir)
    // Both the .env file watcher and .env.* dir watcher register all three events
    // (rename-over atomic save on .env emits add/unlink rather than change).
    for (const ev of ['add', 'change', 'unlink']) {
      const calls = on.mock.calls.filter((c) => c[0] === ev)
      expect(calls.length).toBe(2)
      emit.mockClear()
      calls.forEach((c) => c[1]())
      expect(emit).toHaveBeenCalledTimes(2)
      expect(emit).toHaveBeenCalledWith('env:changed', { projectId: 'p1' })
    }
    mgr.closeAll()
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

  it('WSL poller truly detects content changes and emits env:changed', async () => {
    vi.useFakeTimers()
    const emit = vi.fn()
    const errSpy = vi.fn()
    const mgr = makeMgr({ emit, logErr: errSpy, getPollInterval: () => 500 })
    // 控制 wsl.exe 列举结果，以及 UNC 路径上的文件读取
    execAsync.mockResolvedValue({ stdout: '/p/.env\n' })
    let currentEnv = 'A=1'
    const existsSpy = vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    const readSpy = vi.spyOn(fs, 'readFileSync').mockImplementation((fp: any) =>
      String(fp).endsWith('.env') ? currentEnv : ''
    )

    mgr.setup('wsl1', '\\\\wsl.localhost\\Ubuntu\\repo')
    // jitter <= 1000ms；先跑一轮建立基线
    await vi.advanceTimersByTimeAsync(1500)
    expect(emit.mock.calls.some((c) => c[0] === 'env:checking')).toBe(true)
    expect(emit.mock.calls.some((c) => c[0] === 'env:changed')).toBe(false)
    // 变更 .env 内容，再跑一轮，应真正推 env:changed
    currentEnv = 'A=2'
    await vi.advanceTimersByTimeAsync(1000)
    expect(emit.mock.calls.some((c) => c[0] === 'env:changed')).toBe(true)
    expect(emit.mock.calls.some((c) => c[0] === 'env:checked')).toBe(true)

    existsSpy.mockRestore()
    readSpy.mockRestore()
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
