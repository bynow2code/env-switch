import type { ProjectView, Settings } from '../shared/types'

export interface EnvSwitchApi {
  projects: {
    list(): Promise<ProjectView[]>
    get(id: string): Promise<ProjectView>
    create(dir: string): Promise<ProjectView>
    remove(id: string): Promise<{ success: true }>
    reorder(ids: string[]): Promise<{ success: true }>
    switch(id: string, envFileName: string): Promise<ProjectView>
    envFile(id: string, fileName: string): Promise<{ fileName: string; vars: Record<string, string> }>
  }
  settings: {
    get(): Promise<Settings>
    set(v: number): Promise<Settings>
  }
  app: {
    getInfo(): Promise<Record<string, unknown>>
    selectFolder(): Promise<string | null>
    openExternal(url: string): Promise<void>
  }
  update: {
    check(): Promise<void>
    download(): Promise<void>
    start(): Promise<void>
    onEvent(cb: (e: unknown) => void): () => void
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
