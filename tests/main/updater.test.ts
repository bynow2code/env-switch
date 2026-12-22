import { describe, it, expect, vi } from 'vitest'

describe('updater helpers', () => {
  it('cmpVersion compares semver-like strings', async () => {
    const { cmpVersion } = await import('../../src/main/updater/progress')
    expect(cmpVersion('1.2.3', '1.2.2')).toBe(1)
    expect(cmpVersion('v1.2.3', '1.2.3')).toBe(0)
    expect(cmpVersion('1.2', '1.2.1')).toBe(-1)
  })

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
