import type { UpdateEvent } from '../../shared/types'
import type { LanguageSetting } from '../../shared/i18n'
import type { ThemeSetting } from '../../shared/types'

const api = window.api

export const projectsApi = {
  list: () => api.projects.list(),
  get: (id: string) => api.projects.get(id),
  create: (dir: string) => api.projects.create(dir),
  remove: (id: string) => api.projects.remove(id),
  reorder: (ids: string[]) => api.projects.reorder(ids),
  switch: (id: string, envFileName: string) => api.projects.switch(id, envFileName),
  viewFile: (id: string, fileName: string) => api.projects.viewFile(id, fileName),
  saveFile: (id: string, fileName: string, content: string) => api.projects.saveFile(id, fileName, content),
  rename: (id: string, name: string) => api.projects.rename(id, name),
  setExcludes: (id: string, excludeEnvFiles: string[]) => api.projects.setExcludes(id, excludeEnvFiles)
}

export const settingsApi = {
  get: () => api.settings.get(),
  set: (s: { wslPollInterval?: number; language?: LanguageSetting; autoCheckUpdates?: boolean; theme?: ThemeSetting; excludeEnvFiles?: string[] }) => api.settings.set(s)
}

export const appApi = {
  getInfo: () => api.app.getInfo(),
  selectFolder: () => api.app.selectFolder(),
  openExternal: (url: string) => api.app.openExternal(url),
  windowControl: (action: 'minimize' | 'toggle-maximize' | 'close') => api.app.windowControl(action),
  onMaximizeChange: (cb: (maximized: boolean) => void) => api.app.onMaximizeChange(cb)
}

export const updateApi = {
  check: () => api.update.check(),
  download: () => api.update.download(),
  start: () => api.update.start(),
  onEvent: (cb: (e: UpdateEvent) => void) => api.update.onEvent(cb)
}

export const envEvents = {
  onChanged: (cb: (p: { projectId: string }) => void) => api.onEnvChanged(cb),
  onChecking: (cb: (p: { projectId: string }) => void) => api.onEnvChecking(cb),
  onChecked: (cb: (p: { projectId: string }) => void) => api.onEnvChecked(cb)
}
