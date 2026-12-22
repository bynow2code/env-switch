import { contextBridge, ipcRenderer } from 'electron'

const api = {
  projects: {
    list: () => ipcRenderer.invoke('project:list'),
    get: (id: string) => ipcRenderer.invoke('project:get', id),
    create: (dir: string) => ipcRenderer.invoke('project:create', dir),
    remove: (id: string) => ipcRenderer.invoke('project:delete', id),
    reorder: (ids: string[]) => ipcRenderer.invoke('project:reorder', ids),
    switch: (id: string, envFileName: string) => ipcRenderer.invoke('project:switch', { id, envFileName }),
    envFile: (id: string, fileName: string) => ipcRenderer.invoke('project:envFile', { id, fileName })
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (wslPollInterval: number) => ipcRenderer.invoke('settings:set', wslPollInterval)
  },
  app: {
    getInfo: () => ipcRenderer.invoke('app:get-info'),
    selectFolder: () => ipcRenderer.invoke('app:select-folder'),
    openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url)
  },
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    start: () => ipcRenderer.invoke('update:start'),
    onEvent: (cb: (e: unknown) => void) => {
      const listener = (_ev: unknown, e: unknown) => cb(e)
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
