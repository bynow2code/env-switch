const api = window.api

export const projectsApi = {
  list: () => api.projects.list(),
  get: (id: string) => api.projects.get(id),
  create: (dir: string) => api.projects.create(dir),
  remove: (id: string) => api.projects.remove(id),
  reorder: (ids: string[]) => api.projects.reorder(ids),
  switch: (id: string, envFileName: string) => api.projects.switch(id, envFileName),
  envFile: (id: string, fileName: string) => api.projects.envFile(id, fileName)
}

export const settingsApi = {
  get: () => api.settings.get(),
  set: (v: number) => api.settings.set(v)
}

export const appApi = {
  getInfo: () => api.app.getInfo(),
  selectFolder: () => api.app.selectFolder(),
  openExternal: (url: string) => api.app.openExternal(url)
}

export const updateApi = {
  check: () => api.update.check(),
  download: () => api.update.download(),
  start: () => api.update.start(),
  onEvent: (cb: (e: unknown) => void) => api.update.onEvent(cb)
}

export const envEvents = {
  onChanged: (cb: (p: { projectId: string }) => void) => api.onEnvChanged(cb),
  onChecking: (cb: (p: { projectId: string }) => void) => api.onEnvChecking(cb),
  onChecked: (cb: (p: { projectId: string }) => void) => api.onEnvChecked(cb)
}
