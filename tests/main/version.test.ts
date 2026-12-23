import { describe, it, expect } from 'vitest'
import {
  normalizeVersion, compareVersions, isNewer, deriveAppPath,
  buildReplaceScript, parseLatestMacChecksums, decideMacUpdateAction
} from '../../src/main/updater/version'

describe('version helpers', () => {
  it('normalizeVersion / compareVersions / isNewer', () => {
    expect(normalizeVersion(' v1.2.3 ')).toBe('1.2.3')
    expect(compareVersions('1.2.3', '1.2.2')).toBe(1)
    expect(compareVersions('v1.2.3', '1.2.3')).toBe(0)
    expect(compareVersions('1.2', '1.2.1')).toBe(-1)
    expect(isNewer('1.0.0', '1.0.1')).toBe(true)
    expect(isNewer('2.0.0', '1.9.9')).toBe(false)
  })

  it('deriveAppPath strips to .app level and returns null when boundary unknown', () => {
    expect(deriveAppPath('/Applications/EnvSwitch.app/Contents/Resources/app.asar'))
      .toBe('/Applications/EnvSwitch.app')
    expect(deriveAppPath('/Applications/EnvSwitch.app/Contents/Resources/app'))
      .toBe('/Applications/EnvSwitch.app')
    expect(deriveAppPath('/tmp/other')).toBeNull()
  })

  it('parseLatestMacChecksums extracts url -> sha512 map', () => {
    const yml = [
      'version: 1.2.3',
      'files:',
      '  - url: EnvSwitch-1.2.3-arm64.zip',
      '    sha512: ABC==',
      '    size: 12345',
      '  - url: EnvSwitch-1.2.3-x64.zip',
      '    sha512: DEF==',
      '    size: 67890',
      'path: EnvSwitch-1.2.3-arm64.zip'
    ].join('\n')
    expect(parseLatestMacChecksums(yml)).toEqual({
      'EnvSwitch-1.2.3-arm64.zip': 'ABC==',
      'EnvSwitch-1.2.3-x64.zip': 'DEF=='
    })
    expect(parseLatestMacChecksums('')).toEqual({})
  })

  it('decideMacUpdateAction checks /Applications/.app and write permission', () => {
    expect(decideMacUpdateAction({ appPath: '/Applications/EnvSwitch.app', canWriteTarget: true }))
      .toBe('auto-replace')
    expect(decideMacUpdateAction({ appPath: '/Applications/EnvSwitch.app', canWriteTarget: false }))
      .toBe('manual-download')
    expect(decideMacUpdateAction({ appPath: '/Users/me/EnvSwitch.app', canWriteTarget: true }))
      .toBe('manual-download')
    expect(decideMacUpdateAction({ appPath: '/Applications/EnvSwitch.app/Contents/Resources/app', canWriteTarget: true }))
      .toBe('manual-download')
  })

  it('buildReplaceScript waits, stages via .new, replaces, xattr, opens, cleans up', () => {
    const script = buildReplaceScript({
      appPath: '/Applications/EnvSwitch.app',
      extractedAppPath: '/tmp/eu/extract/EnvSwitch.app',
      workDir: '/tmp/eu',
      errorFile: '/tmp/envswitch-update-error.log'
    })
    expect(script).toContain("#!/bin/sh")
    expect(script).toContain("'/Applications/EnvSwitch.app.new'")
    expect(script).toContain("'/Applications/EnvSwitch.app.old'")
    expect(script.indexOf('ditto')).toBeLessThan(script.indexOf('mv '))
    // 替换失败时回滚 .old
    expect(script).toContain('已回滚')
    expect(script).toContain('xattr -dr com.apple.quarantine')
    expect(script).toContain('open ')
    expect(script).toContain('rm -f "$0"')
    expect(script).toContain('fail()')
  })

  it('buildReplaceScript single-quotes paths with apostrophes', () => {
    const script = buildReplaceScript({
      appPath: "/Applications/It's.app",
      extractedAppPath: '/tmp/eu/EnvSwitch.app',
      workDir: '/tmp/eu',
      errorFile: '/tmp/err.log'
    })
    expect(script).toContain("'/Applications/It'\\''s.app'")
  })
})
