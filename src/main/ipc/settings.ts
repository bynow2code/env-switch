import type { IpcMain } from 'electron'
import { IPC_CHANNELS, type Settings, type ThemeSetting } from '../../shared/types'
import { isLanguageSetting, t, type AppLanguage, type LanguageSetting } from '../../shared/i18n'
import { normalizeExcludeList, DEFAULT_EXCLUDE_ENV_FILES } from '../../shared/envFilter'
import type { DataStore } from '../store/data'
import type { WatcherManager } from '../services/watcher'

export interface SettingsIpcDeps {
  ipcMain: IpcMain
  store: DataStore
  watchers: WatcherManager
  getPollInterval: () => number
  setPollInterval: (v: number) => void
  getLanguageSetting?: () => LanguageSetting
  setLanguageSetting?: (l: LanguageSetting) => void
  getLang?: () => AppLanguage
}

export function registerSettingsIpc(deps: SettingsIpcDeps): void {
  const { ipcMain, store, watchers, getPollInterval, setPollInterval } = deps
  const getLanguage = deps.getLanguageSetting ?? (() => 'auto' as LanguageSetting)
  const setLanguage = deps.setLanguageSetting ?? (() => {})
  const tr = (key: 'intervalInvalid' | 'invalidSettings' | 'languageInvalid') =>
    t(deps.getLang ? deps.getLang() : 'en', key)

  const isTheme = (v: unknown): v is ThemeSetting => v === 'auto' || v === 'light' || v === 'dark'
  const current = (): Settings => {
    const d = store.load()
    return {
      wslPollInterval: getPollInterval(),
      language: getLanguage(),
      autoCheckUpdates: d.autoCheckUpdates !== false,
      theme: isTheme(d.theme) ? d.theme : 'auto',
      excludeEnvFiles: normalizeExcludeList(d.excludeEnvFiles, DEFAULT_EXCLUDE_ENV_FILES)
    }
  }

  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => current())

  ipcMain.handle(IPC_CHANNELS.SETTINGS_SET, (_e: unknown, raw: unknown) => {
    if (!raw || typeof raw !== 'object') throw new Error(tr('invalidSettings'))
    const input = raw as {
      wslPollInterval?: unknown
      language?: unknown
      autoCheckUpdates?: unknown
      theme?: unknown
      excludeEnvFiles?: unknown
    }
    const hasInterval = input.wslPollInterval !== undefined
    const hasLanguage = input.language !== undefined
    const hasAutoCheck = input.autoCheckUpdates !== undefined
    const hasTheme = input.theme !== undefined
    const hasExcludes = input.excludeEnvFiles !== undefined
    if (!hasInterval && !hasLanguage && !hasAutoCheck && !hasTheme && !hasExcludes) throw new Error(tr('invalidSettings'))

    let interval = getPollInterval()
    if (hasInterval) {
      const val = Number(input.wslPollInterval)
      if (!Number.isFinite(val) || !Number.isInteger(val) || val < 500 || val > 60000) {
        throw new Error(tr('intervalInvalid'))
      }
      interval = val
    }
    if (hasLanguage && !isLanguageSetting(input.language)) throw new Error(tr('languageInvalid'))
    if (hasAutoCheck && typeof input.autoCheckUpdates !== 'boolean') throw new Error(tr('invalidSettings'))
    if (hasTheme && !isTheme(input.theme)) throw new Error(tr('invalidSettings'))
    if (hasExcludes && (!Array.isArray(input.excludeEnvFiles) || !(input.excludeEnvFiles as unknown[]).every((x) => typeof x === 'string'))) throw new Error(t(deps.getLang ? deps.getLang() : 'en', 'excludeInvalid'))

    const data = store.load()
    if (hasInterval) data.wslPollInterval = interval
    if (hasLanguage) data.language = input.language as LanguageSetting
    if (hasAutoCheck) data.autoCheckUpdates = input.autoCheckUpdates as boolean
    if (hasTheme) data.theme = input.theme as ThemeSetting
    if (hasExcludes) data.excludeEnvFiles = normalizeExcludeList(input.excludeEnvFiles)
    store.save(data)
    if (hasInterval) {
      setPollInterval(interval)
      watchers.rebuildWsl(data.projects)
    }
    if (hasLanguage) setLanguage(data.language as LanguageSetting)
    return current()
  })
}
