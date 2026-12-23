import { describe, it, expect, vi } from 'vitest'

describe('updater helpers', () => {
  it('createProgress emits through injected send and guards re-entry', async () => {
    const { createProgress } = await import('../../src/main/updater/progress')
    const send = vi.fn()
    const p = createProgress(send)
    p.send({ type: 'checking' })
    expect(send).toHaveBeenCalledWith({ type: 'checking' })
    expect(p.claim('check')).toBe(true)
    expect(p.claim('check')).toBe(false)
    p.release('check')
    expect(p.claim('check')).toBe(true)
  })
})
