import { describe, it, expect } from 'vitest'
import { diffLines, alignLines } from '../../src/shared/diff'

describe('alignLines (PhpStorm side-by-side alignment)', () => {
  it('pads null placeholders so both sides share row positions and reconstruct originals', () => {
    const l = ['A=1', 'B=2']
    const r = ['A=1', 'B=3', 'C=4']
    const rows = alignLines(l, r)
    expect(rows).toEqual([
      { left: 'A=1', right: 'A=1' },
      { left: 'B=2', right: 'B=3' },
      { left: null, right: 'C=4' }
    ])
    expect(rows.map(x => x.left).filter(v => v !== null)).toEqual(l)
    expect(rows.map(x => x.right).filter(v => v !== null)).toEqual(r)
  })

  it('pure additions on one side leave matching null gaps on the other', () => {
    const rows = alignLines(['A=1'], ['A=1', 'B=2', 'C=3'])
    expect(rows.length).toBe(3)
    expect(rows[1]).toEqual({ left: null, right: 'B=2' })
    expect(rows[2]).toEqual({ left: null, right: 'C=3' })
    expect(alignLines([], [])).toEqual([])
  })
})

describe('diffLines (pure LCS line diff)', () => {
  it('marks unchanged lines as same with zero add/del when identical', () => {
    const out = diffLines('A=1\nB=2\n', 'A=1\nB=2\n')
    expect(out).toEqual([
      { type: 'same', text: 'A=1' },
      { type: 'same', text: 'B=2' }
    ])
  })

  it('computes minimal mixed additions and deletions while preserving context lines', () => {
    const out = diffLines('APP_NAME=demo\nAPP_ENV=dev\nKEEP=1\n', 'APP_NAME=demo\nAPP_ENV=prod\nEXTRA=1\nKEEP=1\n')
    expect(out).toEqual([
      { type: 'same', text: 'APP_NAME=demo' },
      { type: 'del', text: 'APP_ENV=dev' },
      { type: 'add', text: 'APP_ENV=prod' },
      { type: 'add', text: 'EXTRA=1' },
      { type: 'same', text: 'KEEP=1' }
    ])
  })

  it('normalizes CRLF and trailing newline differences without false diffs', () => {
    expect(diffLines('A=1\r\nB=2\r\n', 'A=1\nB=2')).toEqual([
      { type: 'same', text: 'A=1' },
      { type: 'same', text: 'B=2' }
    ])
  })

  it('handles empty base (missing .env) and empty target cleanly', () => {
    expect(diffLines('', 'A=1\n')).toEqual([{ type: 'add', text: 'A=1' }])
    expect(diffLines('A=1', '')).toEqual([{ type: 'del', text: 'A=1' }])
    expect(diffLines('', '')).toEqual([])
  })
})
