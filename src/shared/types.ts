export interface Project {
  id: string
  name: string
  dir: string
  activeEnvFile?: string
}

export interface ProjectView {
  id: string
  name: string
  dir: string
  appName: string
  appEnv: string
  envFiles: string[]
  activeEnvFile: string
}

import type { LanguageSetting } from './i18n'

export interface EnvFileView {
  fileName: string
  content: string
  currentContent: string
}

export type ThemeSetting = 'auto' | 'light' | 'dark'

export interface Settings {
  wslPollInterval: number
  language: LanguageSetting
  autoCheckUpdates: boolean
  theme: ThemeSetting
}

export interface AppData {
  projects: Project[]
  wslPollInterval?: number
  language?: LanguageSetting
  autoCheckUpdates?: boolean
  theme?: ThemeSetting
}

export interface AppInfo {
  version: string
  isDev: boolean
  dataFilePath: string
  logFilePath: string
  repoUrl: string
  locale: string
}

export type UpdateEvent =
  | { type: 'checking' }
  | { type: 'available'; version: string; releaseNotes?: string }
  | { type: 'not-available'; version?: string }
  | { type: 'downloading'; progress: number }
  | { type: 'downloaded'; version?: string | null }
  | { type: 'error'; message: string }

export const IPC_CHANNELS = {
  PROJECT_LIST: 'project:list',
  PROJECT_GET: 'project:get',
  PROJECT_CREATE: 'project:create',
  PROJECT_DELETE: 'project:delete',
  PROJECT_REORDER: 'project:reorder',
  PROJECT_SWITCH: 'project:switch',
  PROJECT_VIEW_FILE: 'project:view-file',
  PROJECT_SAVE_FILE: 'project:save-file',
  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',
  APP_GET_INFO: 'app:get-info',
  APP_SELECT_FOLDER: 'app:select-folder',
  APP_OPEN_EXTERNAL: 'app:openExternal',
  UPDATE_CHECK: 'update:check',
  UPDATE_DOWNLOAD: 'update:download',
  UPDATE_START: 'update:start'
} as const
