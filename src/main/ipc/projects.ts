import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { IpcMain } from 'electron'
import { IPC_CHANNELS, type Project } from '../../shared/types'
import type { ProjectService } from '../services/project'
import type { DataStore } from '../store/data'
import { isWslPath, parseWslPath, assertSafeChildName } from '../services/env'
import { t, type AppLanguage, type MessageKey } from '../../shared/i18n'
import { checkProjectName } from '../../shared/projectName'
import { normalizeExcludeList } from '../../shared/envFilter'

export interface ProjectIpcDeps {
  ipcMain: IpcMain
  store: DataStore
  projects: ProjectService
  setupWatcher: (id: string, dir: string) => void
  closeWatcher: (id: string) => void
  getLang?: () => AppLanguage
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
  const { ipcMain, store, projects, setupWatcher, closeWatcher, getLang } = deps
  const h = (ch: string, fn: (...args: any[]) => unknown) => ipcMain.handle(ch, fn)
  const lang = () => getLang ? getLang() : 'en'
  const tr = (key: MessageKey) => t(lang(), key)

  h(IPC_CHANNELS.PROJECT_LIST, async () => {
    const data = store.load()
    return Promise.all(data.projects.map((p: Project) => projects.buildProjectView(p)))
  })

  h(IPC_CHANNELS.PROJECT_GET, async (_e: unknown, id: string) => {
    const p = store.load().projects.find((x: Project) => x.id === id)
    if (!p) throw new Error(tr('projectNotFound'))
    return projects.buildProjectView(p)
  })

  h(IPC_CHANNELS.PROJECT_CREATE, async (_e: unknown, dir: string) => {
    if (!dir) throw new Error(tr('projectDirRequired'))
    const normalizedDir = isWslPath(dir) ? dir : path.resolve(dir)
    if (!(await isDirAsync(normalizedDir))) throw new Error(tr('dirNotFound'))
    const data = store.load()
    const key = (s: string) => process.platform === 'win32' ? s.toLowerCase() : s
    if (data.projects.find((p: Project) => key(p.dir) === key(normalizedDir))) {
      throw new Error(tr('projectDuplicate'))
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
    if (idx === -1) throw new Error(tr('projectNotFound'))
    data.projects.splice(idx, 1)
    store.save(data)
    closeWatcher(id)
    return { success: true }
  })

  h(IPC_CHANNELS.PROJECT_REORDER, async (_e: unknown, ids: string[]) => {
    if (!Array.isArray(ids)) throw new Error(tr('idsRequired'))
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

  h(IPC_CHANNELS.PROJECT_VIEW_FILE, (_e: unknown, { id, fileName }: { id: string; fileName: string }) => {
    const p = store.load().projects.find((x: Project) => x.id === id)
    if (!p) throw new Error(tr('projectNotFound'))
    assertSafeChildName(fileName, lang())
    const fp = path.join(p.dir, fileName)
    if (!fs.existsSync(fp)) {
      if (fileName === '.env') return { fileName: '.env', content: '', currentContent: '' }
      throw new Error(t(getLang ? getLang() : 'en', 'fileNotFound', { file: fileName }))
    }
    // 限制单文件预览大小，避免误把超大文件读进内存卡死界面
    if (fs.statSync(fp).size > 1024 * 1024) throw new Error(t(getLang ? getLang() : 'en', 'fileTooLarge'))
    const currentPath = path.join(p.dir, '.env')
    return {
      fileName,
      content: fs.readFileSync(fp, 'utf-8'),
      currentContent: fs.existsSync(currentPath) ? fs.readFileSync(currentPath, 'utf-8') : ''
    }
  })

  h(IPC_CHANNELS.PROJECT_SAVE_FILE, (_e: unknown, { id, fileName, content }: { id: string; fileName: string; content: string }) => {
    const p = store.load().projects.find((x: Project) => x.id === id)
    if (!p) throw new Error(tr('projectNotFound'))
    assertSafeChildName(fileName, lang())
    // 信任边界：只允许写当前 .env 或受管的 .env.xxx 配置文件（不含模板 .env.example）
    if (fileName !== '.env' && (!fileName.startsWith('.env.') || fileName === '.env.example')) {
      throw new Error(t(lang(), 'invalidFileName'))
    }
    if (typeof content !== 'string' || Buffer.byteLength(content, 'utf-8') > 1024 * 1024) {
      throw new Error(t(lang(), 'fileTooLarge'))
    }
    const fp = path.join(p.dir, fileName)
    if (!fs.existsSync(p.dir) || !fs.statSync(p.dir).isDirectory()) {
      throw new Error(tr('dirNotFound'))
    }
    if (fs.existsSync(fp) && !fs.statSync(fp).isFile()) {
      throw new Error(t(lang(), 'invalidFileName'))
    }
    try {
      fs.writeFileSync(fp, content, 'utf-8')
    } catch (e) {
      throw new Error(t(lang(), 'saveFileFailed') + ': ' + (e instanceof Error ? e.message : String(e)))
    }
    return { success: true }
  })

  h(IPC_CHANNELS.PROJECT_RENAME, async (_e: unknown, { id, name }: { id: string; name: string }) => {
    const data = store.load()
    const p = data.projects.find((x: Project) => x.id === id)
    if (!p) throw new Error(tr('projectNotFound'))
    const check = checkProjectName(name, data.projects, id)
    if (!check.ok) throw new Error(t(lang(), check.key))
    p.name = check.value
    store.save(data)
    return projects.buildProjectView(p)
  })

  h(IPC_CHANNELS.PROJECT_SET_EXCLUDES, async (_e: unknown, { id, excludeEnvFiles }: { id: string; excludeEnvFiles: unknown }) => {
    if (!Array.isArray(excludeEnvFiles) || !(excludeEnvFiles as unknown[]).every((x) => typeof x === 'string')) {
      throw new Error(t(lang(), 'excludeInvalid'))
    }
    const data = store.load()
    const p = data.projects.find((x: Project) => x.id === id)
    if (!p) throw new Error(tr('projectNotFound'))
    p.excludeEnvFiles = normalizeExcludeList(excludeEnvFiles)
    store.save(data)
    return projects.buildProjectView(p)
  })

  h(IPC_CHANNELS.PROJECT_SWITCH, async (_e: unknown, { id, envFileName }: { id: string; envFileName: string }) => {
    if (!envFileName) throw new Error(tr('envFileRequired'))
    assertSafeChildName(envFileName, lang())
    return projects.switchProject(id, envFileName)
  })
}
