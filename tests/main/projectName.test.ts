import { describe, it, expect } from 'vitest'
import { checkProjectName } from '../../src/shared/projectName'

describe('checkProjectName (pure shared project name validator)', () => {
  const existing = [{ id: '1', name: 'demo' }, { id: '2', name: 'Prod-Api' }]

  it('trims whitespace and accepts unique names up to 20 chars', () => {
    expect(checkProjectName('  新名字  ', existing, '1')).toEqual({ ok: true, value: '新名字' })
    expect(checkProjectName('a'.repeat(20), existing, '1')).toEqual({ ok: true, value: 'a'.repeat(20) })
    // Own unchanged name allowed
    expect(checkProjectName('demo', existing, '1')).toEqual({ ok: true, value: 'demo' })
  })

  it('rejects empty, over-20 chars (including emoji code points), and case-insensitive duplicates', () => {
    expect(checkProjectName('   ', existing, '1')).toEqual({ ok: false, key: 'projectNameRequired' })
    expect(checkProjectName('', existing, '1')).toEqual({ ok: false, key: 'projectNameRequired' })
    expect(checkProjectName('a'.repeat(21), existing, '1')).toEqual({ ok: false, key: 'projectNameTooLong' })
    // 10 emoji = 10 code points (20 UTF-16 units) -> allowed; 11 emoji = 11 code points -> allowed; 21 code points -> rejected
    expect(checkProjectName('😀'.repeat(20), existing, '1').ok).toBe(true)
    expect(checkProjectName('😀'.repeat(21), existing, '1')).toEqual({ ok: false, key: 'projectNameTooLong' })

    expect(checkProjectName('DEMO', existing, '2')).toEqual({ ok: false, key: 'projectNameDuplicate' })
    expect(checkProjectName(' prod-api ', existing, '1')).toEqual({ ok: false, key: 'projectNameDuplicate' })
  })
})
