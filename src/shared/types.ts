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
  allEnvVars?: Record<string, string>
}

export interface Settings {
  wslPollInterval: number
}

export interface AppData {
  projects: Project[]
  wslPollInterval?: number
}

export const IPC_CHANNELS = {
  PROJECT_LIST: 'project:list',
  PROJECT_GET: 'project:get',
  PROJECT_CREATE: 'project:create',
  PROJECT_DELETE: 'project:delete',
  PROJECT_REORDER: 'project:reorder',
  PROJECT_SWITCH: 'project:switch',
  PROJECT_ENV_FILE: 'project:envFile',
  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',
  APP_GET_INFO: 'app:get-info',
  APP_SELECT_FOLDER: 'app:select-folder',
  APP_OPEN_EXTERNAL: 'app:openExternal',
  UPDATE_CHECK: 'update:check',
  UPDATE_DOWNLOAD: 'update:download',
  UPDATE_START: 'update:start'
} as const

export const EVENTS = {
  ENV_CHANGED: 'env:changed',
  ENV_CHECKING: 'env:checking',
  ENV_CHECKED: 'env:checked',
  UPDATE_EVENT: 'update-event'
} as const
