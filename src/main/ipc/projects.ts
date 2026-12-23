import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import type { IpcMain } from 'electron'
import { IPC_CHANNELS, type Project, type ProjectView } from '../../shared/types'
import type { ProjectService } from '../services/project'
import type { DataStore } from '../store/data'
import { isWslPath, parseWslPath, parseEnvFile, assertSafeChildName } from '../services/env'

export interface ProjectIpcDeps {
  ipcMain: IpcMain
  store: DataStore
  projects: ProjectService
  setupWatcher: (id: string, dir: string) => void
  closeWatcher: (id: string) => void
}

function dirExists(dir: string): boolean {
  if (isWslPath(dir)) {
    const parsed = parseWslPath(dir)
    if (!parsed) return false
    try {
      // 用 execFileSync 传参数组，避免 shell 注入；退出码 0 表示目录存在
      execFileSync('wsl.exe', ['-d', parsed.distro, 'test', '-d', parsed.linuxPath], {
        stdio: 'pipe', timeout: 5000
      })
      return true
    } catch { return false }
  }
  return fs.existsSync(dir)
}

export function registerProjectIpc(deps: ProjectIpcDeps): void {
  const { ipcMain, store, projects, setupWatcher, closeWatcher } = deps
  const h = (ch: string, fn: (...args: any[]) => unknown) => ipcMain.handle(ch, fn)

  h(IPC_CHANNELS.PROJECT_LIST, () => {
    const data = store.load()
    return data.projects.map((p: Project) => projects.buildProjectView(p, false))
  })

  h(IPC_CHANNELS.PROJECT_GET, (_e: unknown, id: string) => {
    const p = store.load().projects.find((x: Project) => x.id === id)
    if (!p) throw new Error('项目不存在')
    return projects.buildProjectView(p, true)
  })

  h(IPC_CHANNELS.PROJECT_CREATE, (_e: unknown, dir: string) => {
    if (!dir) throw new Error('请提供项目目录')
    const normalizedDir = isWslPath(dir) ? dir : path.resolve(dir)
    if (!dirExists(normalizedDir)) throw new Error('目录不存在')
    const data = store.load()
    if (data.projects.find((p: Project) => p.dir.toLowerCase() === normalizedDir.toLowerCase())) {
      throw new Error('该项目已添加')
    }
    const project: Project = {
      id: Date.now().toString(),
      name: path.basename(normalizedDir),
      dir: normalizedDir
    }
    data.projects.push(project)
    store.save(data)
    setupWatcher(project.id, project.dir)
    return projects.buildProjectView(project, false)
  })

  h(IPC_CHANNELS.PROJECT_DELETE, (_e: unknown, id: string) => {
    const data = store.load()
    const idx = data.projects.findIndex((p: Project) => p.id === id)
    if (idx === -1) throw new Error('项目不存在')
    closeWatcher(id)
    data.projects.splice(idx, 1)
    store.save(data)
    return { success: true }
  })

  h(IPC_CHANNELS.PROJECT_REORDER, (_e: unknown, ids: string[]) => {
    if (!Array.isArray(ids)) throw new Error('请提供 ids 数组')
    const data = store.load()
    const ordered = ids
      .map((id) => data.projects.find((p: Project) => p.id === id))
      .filter(Boolean) as Project[]
    const remaining = data.projects.filter((p: Project) => !ids.includes(p.id))
    data.projects = [...ordered, ...remaining]
    store.save(data)
    return { success: true }
  })

  h(IPC_CHANNELS.PROJECT_SWITCH, (_e: unknown, { id, envFileName }: { id: string; envFileName: string }) => {
    if (!envFileName) throw new Error('请提供 env 文件名')
    assertSafeChildName(envFileName)
    return projects.switchProject(id, envFileName)
  })

  h(IPC_CHANNELS.PROJECT_ENV_FILE, (_e: unknown, { id, fileName }: { id: string; fileName: string }) => {
    const p = store.load().projects.find((x: Project) => x.id === id)
    if (!p) throw new Error('项目不存在')
    assertSafeChildName(fileName)
    const fp = path.join(p.dir, fileName)
    if (!fs.existsSync(fp)) throw new Error('文件不存在')
    return { fileName, vars: parseEnvFile(fp) }
  })
}
