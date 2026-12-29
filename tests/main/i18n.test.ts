import { describe, it, expect } from 'vitest'
import { resolveLanguage, isLanguageSetting, t } from '../../src/shared/i18n'

describe('i18n shared pure functions', () => {
  it('resolveLanguage handles auto (zh locales vs others) and explicit overrides', () => {
    for (const loc of ['zh-CN', 'zh-TW', 'zh-Hans-CN', 'ZH-Hant']) {
      expect(resolveLanguage('auto', loc)).toBe('zh')
    }
    for (const loc of ['en-US', 'en-GB', 'ja-JP', 'fr-FR', '']) {
      expect(resolveLanguage('auto', loc)).toBe('en')
    }
    expect(resolveLanguage('zh', 'en-US')).toBe('zh')
    expect(resolveLanguage('en', 'zh-CN')).toBe('en')
  })

  it('isLanguageSetting only accepts auto, en, zh', () => {
    expect(isLanguageSetting('auto')).toBe(true)
    expect(isLanguageSetting('en')).toBe(true)
    expect(isLanguageSetting('zh')).toBe(true)
    for (const bad of ['en-US', 'zh-CN', '', null, undefined, 1]) expect(isLanguageSetting(bad)).toBe(false)
  })

  it('t returns localized strings and interpolates variables', () => {
    expect(t('en', 'projectNotFound')).toBe('Project not found')
    expect(t('zh', 'projectNotFound')).toBe('项目不存在')
    expect(t('zh', 'fileNotFound', { file: '.env.prod' })).toBe('.env.prod 文件不存在')
    expect(t('en', 'updateDownloading', { progress: 42 })).toBe('Downloading update: 42%')
    // Missing variable keeps placeholder instead of rendering "undefined"
    expect(t('en', 'fileNotFound')).toBe('{file} does not exist')
    expect(t('zh', 'integrityFail')).toContain('完整性校验失败')
    expect(t('zh', 'noArchPackage', { arch: 'arm64' })).toBe('未找到适用于当前架构（arm64）的更新包')
  })
})
