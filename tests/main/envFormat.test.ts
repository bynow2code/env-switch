import { describe, it, expect, vi, afterEach } from 'vitest'
import fs from 'node:fs'
import { parseEnvEntries, tokenizeEnvLine, parseEnvDoc, serializeEnvDoc } from '../../src/shared/envFormat'

describe('parseEnvEntries (pure .env formatter)', () => {
  it('parses key=value pairs, skips comments/blanks/invalid lines and strips quotes', () => {
    const text = [
      '# header comment',
      '',
      'APP_NAME="My App"',
      "TOKEN='abc def'",
      'URL=https://example.com?a=1=2',
      'EMPTY=',
      'NO_EQUALS_LINE',
      '  SPACED = hello  ',
      'QUOTED_EQ="x=y"'
    ].join('\r\n')
    expect(parseEnvEntries(text)).toEqual([
      ['APP_NAME', 'My App'],
      ['TOKEN', 'abc def'],
      ['URL', 'https://example.com?a=1=2'],
      ['EMPTY', ''],
      ['SPACED', 'hello'],
      ['QUOTED_EQ', 'x=y']
    ])
  })

  it('handles empty input and keys that are empty after trimming', () => {
    expect(parseEnvEntries('')).toEqual([])
    expect(parseEnvEntries('   =value\n=novalue')).toEqual([])
  })
})

describe('tokenizeEnvLine (IDE .env syntax highlighter)', () => {
  it('colors comments, keys, values, export and inline comments without stripping text', () => {
    expect(tokenizeEnvLine('# comment line')).toEqual([{ type: 'comment', text: '# comment line' }])
    const toks = tokenizeEnvLine('  export APP_NAME="Hello # world" # real note')
    expect(toks[0]).toEqual({ type: 'plain', text: '  ' })
    expect(toks.find(t => t.type === 'export')?.text).toContain('export')
    expect(toks.find(t => t.type === 'key')).toEqual({ type: 'key', text: 'APP_NAME' })
    expect(toks.find(t => t.type === 'value')?.text).toBe('"Hello # world" ')
    expect(toks.filter(t => t.type === 'comment').pop()?.text).toBe('# real note')
    // Concatenating all tokens must reproduce the exact original line
    expect(toks.map(t => t.text).join('')).toBe('  export APP_NAME="Hello # world" # real note')
  })

  it('does not treat # passwords or quoted # as inline comments', () => {
    const pass = tokenizeEnvLine('PASSWORD=#secret')
    expect(pass.find(t => t.type === 'value')?.text).toBe('#secret')
    expect(pass.some(t => t.type === 'comment')).toBe(false)
    expect(tokenizeEnvLine('INVALID_LINE').map(t => t.text).join('')).toBe('INVALID_LINE')
  })
})

describe('parseEnvDoc / serializeEnvDoc (lossless .env round-trip)', () => {
  it('reconstructs original text byte-for-byte for LF, CRLF, trailing and no-trailing-newline inputs', () => {
    const samples = ['', 'A=1', 'A=1\n', 'A=1\r\n', 'A=1\r\nB=2\r\n', 'A=1\n\n', 'A=1\r\nB=2']
    for (const raw of samples) {
      const d = parseEnvDoc(raw)
      expect(serializeEnvDoc(d.lines, d.eol, d.trailing)).toBe(raw)
    }
  })
})

describe('parseEnvFile integration with parseEnvEntries', () => {
  afterEach(() => vi.restoreAllMocks())
  it('extracts APP_NAME and APP_ENV with legacy behavior via virtual file', async () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    vi.spyOn(fs, 'readFileSync').mockReturnValue('# c\nAPP_NAME="demo"\nAPP_ENV=dev\nBAD\n' as never)
    const { parseEnvFile } = await import('../../src/main/services/env')
    expect(parseEnvFile('/virtual/dir/config-sample')).toEqual({ APP_NAME: 'demo', APP_ENV: 'dev' })
  })
})

describe('getMatchedEnvFiles normalized comparison', () => {
  afterEach(() => vi.restoreAllMocks())
  it('returns all files matching CRLF/LF-normalized content', async () => {
    const files: Record<string, string> = {
      '/proj/.env': 'APP_ENV=test',
      '/proj/.env.test': 'APP_ENV=test\r\n',
      '/proj/.env.other': 'APP_ENV=other\r\n'
    }
    vi.spyOn(fs, 'existsSync').mockImplementation((p: unknown) => String(p) in files)
    vi.spyOn(fs, 'readFileSync').mockImplementation(((p: unknown) => files[String(p)] ?? '') as never)
    const { getMatchedEnvFiles } = await import('../../src/main/services/env')
    expect(getMatchedEnvFiles('/proj', ['.env.test', '.env.other'])).toEqual(['.env.test'])
    // .env 不存在时返回空列表
    vi.spyOn(fs, 'existsSync').mockImplementation((p: unknown) => String(p) !== '/proj/.env')
    expect(getMatchedEnvFiles('/proj', ['.env.test'])).toEqual([])
  })
})
