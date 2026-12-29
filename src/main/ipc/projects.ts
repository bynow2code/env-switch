import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { IpcMain } from 'electron'
import { IPC_CHANNELS, type Project } from '../../shared/types'
import type { ProjectService } from '../services/project'
import type { DataStore } from '../store/data'
import { isWslPath, parseWslPath, assertSafeChildName } from '../services/env'

export interface ProjectIpcDeps {
  ipcMain: IpcMain
  store: DataStore
  projects: ProjectService
  setupWatcher: (id: string, dir: string) => void
  closeWatcher: (id: string) => void
}

function isDirAsync(dir: string): Promise<boolean> {
  if (isWslPath(dir)) {
    const parsed = parseWslPath(dir)
    if (!parsed) return Promise.resolve(false)
    // 用 execFile 参数数组异步检查目录，避免阻塞主进程且无 shell 注入
    return new Promise((resolve) => {
      execFile('wsl.exe', ['-d', parsed.distro, 'test', '-d', parsed.linuxPath], {
        timeout: 5000, windowsHide: true
      }, (err) => resolve(!err))
    })
  }
  try {
    return Promise.resolve(fs.existsSync(dir) && fs.statSync(dir).isDirectory())
  } catch {
    return Promise.resolve(false)
  }
}

export function registerProjectIpc(deps: ProjectIpcDeps): void {
  const { ipcMain, store, projects, setupWatcher, closeWatcher } = deps
  const h = (ch: string, fn: (...args: any[]) => unknown) => ipcMain.handle(ch, fn)

  h(IPC_CHANNELS.PROJECT_LIST, async () => {
    const data = store.load()
    return Promise.all(data.projects.map((p: Project) => projects.buildProjectView(p)))
  })

  h(IPC_CHANNELS.PROJECT_GET, async (_e: unknown, id: string) => {
    const p = store.load().projects.find((x: Project) => x.id === id)
    if (!p) throw new Error('Project not found')
    return projects.buildProjectView(p)
  })

  h(IPC_CHANNELS.PROJECT_CREATE, async (_e: unknown, dir: string) => {
    if (!dir) throw new Error('Project directory is required')
    const normalizedDir = isWslPath(dir) ? dir : path.resolve(dir)
    if (!(await isDirAsync(normalizedDir))) throw new Error('Directory does not exist')
    const data = store.load()
    const key = (s: string) => process.platform === 'win32' ? s.toLowerCase() : s
    if (data.projects.find((p: Project) => key(p.dir) === key(normalizedDir))) {
      throw new Error('This project is already added')
    }
    const project: Project = {
      id: randomUUID(),
      name: path.basename(normalizedDir),
      dir: normalizedDir
    }
    data.projects.push(project)
    store.save(data)
    setupWatcher(project.id, project.dir)
    return projects.buildProjectView(project)
  })

  h(IPC_CHANNELS.PROJECT_DELETE, async (_e: unknown, id: string) => {
    const data = store.load()
    const idx = data.projects.findIndex((p: Project) => p.id === id)
    if (idx === -1) throw new Error('Project not found')
    data.projects.splice(idx, 1)
    store.save(data)
    closeWatcher(id)
    return { success: true }
  })

  h(IPC_CHANNELS.PROJECT_REORDER, async (_e: unknown, ids: string[]) => {
    if (!Array.isArray(ids)) throw new Error('ids array is required')
    const uniqueIds = Array.from(new Set(ids))
    const data = store.load()
    const ordered = uniqueIds
      .map((id) => data.projects.find((p: Project) => p.id === id))
      .filter(Boolean) as Project[]
    const remaining = data.projects.filter((p: Project) => !uniqueIds.includes(p.id))
    data.projects = [...ordered, ...remaining]
    store.save(data)
    return { success: true }
  })

  h(IPC_CHANNELS.PROJECT_SWITCH, async (_e: unknown, { id, envFileName }: { id: string; envFileName: string }) => {
    if (!envFileName) throw new Error('Environment file name is required')
    assertSafeChildName(envFileName)
    return projects.switchProject(id, envFileName)
  })
}
