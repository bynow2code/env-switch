import { describe, it, expect } from 'vitest'
import { diffLines, alignLines, computeHunks, applyHunkLeftToRight, applyHunkRightToLeft, sameEnvContent, toLines } from '../../src/shared/diff'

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

describe('computeHunks and hunk merge helpers (JetBrains block copy)', () => {
  it('computes separate hunks and copies only the targeted block without touching other hunks', () => {
    const l = ['A=1', 'B=left', 'SAME=x', 'C=left', 'D=end']
    const r = ['A=1', 'B=right', 'R=extra', 'SAME=x', 'C=right', 'D=end']
    const hs = computeHunks(l, r)
    expect(hs.length).toBe(2)
    expect(hs[0]).toMatchObject({ lStart: 1, lEnd: 2, rStart: 1, rEnd: 3 })

    // Copy hunk 1 from left to right -> replaces only B block on right, keeps C block on right
    const nextR = applyHunkLeftToRight(l, r, hs[0])
    expect(nextR).toEqual(['A=1', 'B=left', 'SAME=x', 'C=right', 'D=end'])

    // Copy hunk 2 (recomputed) from right to left
    const hs2 = computeHunks(l, nextR)
    expect(hs2.length).toBe(1)
    const nextL = applyHunkRightToLeft(l, nextR, hs2[0])
    expect(nextL).toEqual(['A=1', 'B=left', 'SAME=x', 'C=right', 'D=end'])
  })

  it('handles pure insertions on either side via empty slices', () => {
    const l = ['A=1']
    const r = ['A=1', 'B=2', 'C=3']
    const [h] = computeHunks(l, r)
    expect(h).toMatchObject({ lStart: 1, lEnd: 1, rStart: 1, rEnd: 3 })
    expect(applyHunkRightToLeft(l, r, h)).toEqual(['A=1', 'B=2', 'C=3'])
    expect(applyHunkLeftToRight(l, r, h)).toEqual(['A=1'])
  })
})

describe('sameEnvContent === diff view zero differences (invariant)', () => {
  it('ignores CRLF and trailing single newline identically to the diff view, and never disagrees with 0 diff rows', () => {
    expect(sameEnvContent('A=1\r\nB=2\r\n', 'A=1\nB=2')).toBe(true)
    expect(sameEnvContent('A=1\n', 'A=1')).toBe(true)
    expect(sameEnvContent('A=1\n\n', 'A=1\n')).toBe(false) // extra blank line is a real diff line

    const samples = [
      '', 'A=1', 'A=1\n', 'A=1\r\n', 'A=1\r\nB=2\n', 'A=1\nB=2',
      'A=1\n\n', '#c\nA=1\n', '#c\r\nA=1', 'B=2\nA=1\n'
    ]
    for (const a of samples) {
      for (const b of samples) {
        const aligned = alignLines(toLines(a), toLines(b))
        const zeroDiffRows = aligned.length === toLines(a).length && aligned.every(r => r.left === r.right)
        expect(sameEnvContent(a, b)).toBe(zeroDiffRows)
      }
    }
  })

  it('after applying every hunk from source to target via arrows, lines match so Active matches', () => {
    let l = toLines('# dev\r\nA=1\r\nB=old\r\n')
    let r = toLines('A=1\nB=new\nC=extra\n')
    while (true) {
      const hs = computeHunks(l, r)
      if (hs.length === 0) break
      r = applyHunkLeftToRight(l, r, hs[0])
    }
    // Same line contents -> joining with LF and trailing newline yields sameEnvContent true
    const lText = l.join('\n') + (l.length ? '\n' : '')
    const rText = r.join('\n') + (r.length ? '\n' : '')
    expect(sameEnvContent(lText, rText)).toBe(true)
  })
})
