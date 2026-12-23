import { describe, it, expect, vi } from 'vitest'
import { withTimeout } from '../../src/main/updater/net'

describe('withTimeout', () => {
  it('resolves when promise wins and rejects on timeout', async () => {
    expect(await withTimeout(Promise.resolve(42), 1000, 'timeout')).toBe(42)
    vi.useFakeTimers()
    const p = withTimeout(new Promise(() => {}), 100, 'timeout')
    vi.advanceTimersByTime(101)
    await expect(p).rejects.toThrow('timeout')
    vi.useRealTimers()
  })

  it('clears the timer when the promise settles first', async () => {
    vi.useFakeTimers()
    const clearSpy = vi.spyOn(global, 'clearTimeout')
    await withTimeout(Promise.resolve('ok'), 1000, 'timeout')
    expect(clearSpy).toHaveBeenCalled()
    clearSpy.mockRestore()
    vi.useRealTimers()
  })
})
