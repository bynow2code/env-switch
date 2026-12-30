import type { AppInfo, EnvFileView, ProjectView, Settings, ThemeSetting, UpdateEvent } from '../shared/types'
import type { LanguageSetting } from '../shared/i18n'

export interface EnvSwitchApi {
  projects: {
    list(): Promise<ProjectView[]>
    get(id: string): Promise<ProjectView>
    create(dir: string): Promise<ProjectView>
    remove(id: string): Promise<{ success: true }>
    reorder(ids: string[]): Promise<{ success: true }>
    switch(id: string, envFileName: string): Promise<ProjectView>
    viewFile(id: string, fileName: string): Promise<EnvFileView>
    saveFile(id: string, fileName: string, content: string): Promise<{ success: true }>
    rename(id: string, name: string): Promise<ProjectView>
    setExcludes(id: string, excludeEnvFiles: string[]): Promise<ProjectView>
  }
  settings: {
    get(): Promise<Settings>
    set(s: { wslPollInterval?: number; language?: LanguageSetting; autoCheckUpdates?: boolean; theme?: ThemeSetting; excludeEnvFiles?: string[] }): Promise<Settings>
  }
  app: {
    getInfo(): Promise<AppInfo>
    selectFolder(): Promise<string | null>
    openExternal(url: string): Promise<void>
    windowControl(action: 'minimize' | 'toggle-maximize' | 'close'): Promise<void>
    onMaximizeChange(cb: (maximized: boolean) => void): () => void
  }
  update: {
    check(): Promise<void>
    download(): Promise<void>
    start(): Promise<void>
    onEvent(cb: (e: UpdateEvent) => void): () => void
  }
  onEnvChanged(cb: (p: { projectId: string }) => void): () => void
  onEnvChecking(cb: (p: { projectId: string }) => void): () => void
  onEnvChecked(cb: (p: { projectId: string }) => void): () => void
}

declare global {
  interface Window {
    api: EnvSwitchApi
  }
}

export {}
