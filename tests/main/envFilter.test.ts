import { describe, it, expect } from 'vitest'
import { isEnvFileExcluded, normalizeExcludeList, parseExcludeInput, effectiveExcludes, DEFAULT_EXCLUDE_ENV_FILES } from '../../src/shared/envFilter'

describe('envFilter (pure exclusion matching rules)', () => {
  it('matches exact filenames and supports * and ? wildcards anchored to whole filename', () => {
    expect(isEnvFileExcluded('.env.example', ['.env.example'])).toBe(true)
    expect(isEnvFileExcluded('.env.example2', ['.env.example'])).toBe(false)
    // Dot is literal, not regex wildcard
    expect(isEnvFileExcluded('.envXexample', ['.env.example'])).toBe(false)
    expect(isEnvFileExcluded('.env.example', ['.env.*'])).toBe(true)
    expect(isEnvFileExcluded('.env.development.local', ['.env.*.local'])).toBe(true)
    expect(isEnvFileExcluded('.env.development.prod', ['.env.*.local'])).toBe(false)
    expect(isEnvFileExcluded('.env.a.local', ['.env.?.local'])).toBe(true)
    expect(isEnvFileExcluded('.env.ab.local', ['.env.?.local'])).toBe(false)
  })

  it('parses user input by comma/newline, trims and dedupes', () => {
    expect(parseExcludeInput(' .env.example, .env.sample \n.env.local, .env.example ')).toEqual(['.env.example', '.env.sample', '.env.local'])
    expect(normalizeExcludeList(['  a  ', '', 123, null, 'a'])).toEqual(['a'])
    expect(normalizeExcludeList('not-array', DEFAULT_EXCLUDE_ENV_FILES)).toEqual(['.env.example'])
  })

  it('merges global and per-card excludes while distinguishing default vs explicit empty global list', () => {
    expect(effectiveExcludes(undefined, ['.env.local'])).toEqual(['.env.example', '.env.local'])
    expect(effectiveExcludes([], ['.env.local'])).toEqual(['.env.local']) // user cleared global list -> .env.example no longer excluded globally
    expect(effectiveExcludes([], [])).toEqual([])
    expect(effectiveExcludes(['.env.example'], ['.env.local', '.env.example'])).toEqual(['.env.example', '.env.local'])
  })
})
