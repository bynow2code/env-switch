import { contextBridge, ipcRenderer } from 'electron'
import type { UpdateEvent } from '../shared/types'
import type { LanguageSetting } from '../shared/i18n'
import type { ProjectView, ThemeSetting } from '../shared/types'

const api = {
  projects: {
    list: () => ipcRenderer.invoke('project:list'),
    get: (id: string) => ipcRenderer.invoke('project:get', id),
    create: (dir: string) => ipcRenderer.invoke('project:create', dir),
    remove: (id: string) => ipcRenderer.invoke('project:delete', id),
    reorder: (ids: string[]) => ipcRenderer.invoke('project:reorder', ids),
    switch: (id: string, envFileName: string) => ipcRenderer.invoke('project:switch', { id, envFileName }),
    viewFile: (id: string, fileName: string) => ipcRenderer.invoke('project:view-file', { id, fileName }),
    saveFile: (id: string, fileName: string, content: string) => ipcRenderer.invoke('project:save-file', { id, fileName, content }),
    rename: (id: string, name: string) => ipcRenderer.invoke('project:rename', { id, name }),
    setExcludes: (id: string, excludeEnvFiles: string[]): Promise<ProjectView> => ipcRenderer.invoke('project:set-excludes', { id, excludeEnvFiles })
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (s: { wslPollInterval?: number; language?: LanguageSetting; autoCheckUpdates?: boolean; theme?: ThemeSetting; excludeEnvFiles?: string[] }) => ipcRenderer.invoke('settings:set', s)
  },
  app: {
    getInfo: () => ipcRenderer.invoke('app:get-info'),
    selectFolder: () => ipcRenderer.invoke('app:select-folder'),
    openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url),
    windowControl: (action: 'minimize' | 'toggle-maximize' | 'close') => ipcRenderer.invoke('app:window-control', action),
    onMaximizeChange: (cb: (maximized: boolean) => void) => {
      const l = (_e: unknown, maximized: boolean) => cb(maximized)
      ipcRenderer.on('window-maximize-changed', l)
      return () => ipcRenderer.removeListener('window-maximize-changed', l)
    }
  },
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    start: () => ipcRenderer.invoke('update:start'),
    onEvent: (cb: (e: UpdateEvent) => void) => {
      const listener = (_ev: unknown, e: unknown) => cb(e as UpdateEvent)
      ipcRenderer.on('update-event', listener)
      return () => ipcRenderer.removeListener('update-event', listener)
    }
  },
  onEnvChanged: (cb: (p: { projectId: string }) => void) => {
    const listener = (_ev: unknown, p: { projectId: string }) => cb(p)
    ipcRenderer.on('env:changed', listener)
    return () => ipcRenderer.removeListener('env:changed', listener)
  },
  onEnvChecking: (cb: (p: { projectId: string }) => void) => {
    const listener = (_ev: unknown, p: { projectId: string }) => cb(p)
    ipcRenderer.on('env:checking', listener)
    return () => ipcRenderer.removeListener('env:checking', listener)
  },
  onEnvChecked: (cb: (p: { projectId: string }) => void) => {
    const listener = (_ev: unknown, p: { projectId: string }) => cb(p)
    ipcRenderer.on('env:checked', listener)
    return () => ipcRenderer.removeListener('env:checked', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
