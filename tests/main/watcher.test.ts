import { describe, it, expect, vi, beforeEach } from 'vitest'

const close = vi.fn()
const on = vi.fn().mockReturnThis()
const watch = vi.fn(() => ({ on, close }))

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/envswitch-test' } }))
vi.mock('chokidar', () => ({ watch: (...args: any[]) => watch(...args) }))

describe('watcher manager', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('setup and close are idempotent per project', async () => {
    const { createWatcherManager } = await import('../../src/main/services/watcher')
    const mgr = createWatcherManager({
      log: vi.fn(), logErr: vi.fn(), emit: vi.fn(), getPollInterval: () => 10000
    } as any)

    mgr.setup('p1', '/local/repo')
    expect(watch).toHaveBeenCalledTimes(2)
    mgr.close('p1')
    expect(close).toHaveBeenCalled()
    mgr.close('p1')
    expect(mgr.size).toBe(0)
  })
})
