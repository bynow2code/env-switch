import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import type { Project, ProjectView, AppData } from '../../shared/types'
import type { Logger } from '../logger'
import { t, type AppLanguage } from '../../shared/i18n'
import {
  parseWslPath,
  isWslPath,
  wslCopyFile,
  parseEnvFile,
  parseEnvFileNames,
  wslListEnvFilesArgs,
  assertSafeChildName
} from './env'
import { effectiveExcludes, isEnvFileExcluded } from '../../shared/envFilter'

export interface ProjectServiceDeps {
  load: () => AppData
  save: (data: AppData) => void
  log: Logger['log']
  logErr: Logger['logErr']
  emit: (event: string, payload: unknown) => void
  getLang?: () => AppLanguage
}

export interface ProjectInfo {
  appName: string
  appEnv: string
  envFiles: string[]
  activeEnvFile: string
}

export interface ProjectService {
  getProjectInfo(projectDir: string, extraExcludes?: string[], activeSelection?: string): Promise<ProjectInfo>
  buildProjectView(project: Project): Promise<ProjectView>
  switchProject(id: string, envFileName: string): Promise<{ success: true; projectId: string } & ProjectView>
}

function execText(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { encoding: 'utf-8', timeout: 5000, windowsHide: true }, (err, stdout) => {
      if (err) reject(err)
      else resolve(String(stdout))
    })
  })
}

export function createProjectService(deps: ProjectServiceDeps): ProjectService {
  const { load, save, log, logErr } = deps
  const lang = () => deps.getLang ? deps.getLang() : 'en'

  async function getProjectInfo(projectDir: string, extraExcludes?: string[], activeSelection?: string): Promise<ProjectInfo> {
    const excludes = effectiveExcludes(load().excludeEnvFiles, extraExcludes)
    let envFiles: string[] = []
    try {
      if (isWslPath(projectDir)) {
        const parsed = parseWslPath(projectDir)
        if (parsed) {
          const [cmd, args] = wslListEnvFilesArgs(parsed.distro, parsed.linuxPath)
          envFiles = parseEnvFileNames(await execText(cmd, args), excludes)
        }
      } else if (fs.existsSync(projectDir)) {
        envFiles = fs.readdirSync(projectDir).filter((f) => f.startsWith('.env.') && !isEnvFileExcluded(f, excludes))
      }
    } catch (e) {
      logErr('PROJECT', '获取项目信息失败', e)
      envFiles = []
    }
    // 在 await 之后一次性读取 .env 与 md5，避免跨 await 读到新旧混合内容
    const envPath = path.join(projectDir, '.env')
    const envVars = parseEnvFile(envPath)
    // 解析后的 KV 完全一致才算使用中（忽略注释/空白/键顺序差异）
    const kvEqual = (a: Record<string, string>, b: Record<string, string>) => {
      const keys = Object.keys(a)
      return keys.length === Object.keys(b).length && keys.every((k) => k in b && a[k] === b[k])
    }
    const activeEnvFile =
      activeSelection &&
      envFiles.includes(activeSelection) &&
      fs.existsSync(envPath) &&
      kvEqual(envVars, parseEnvFile(path.join(projectDir, activeSelection)))
        ? activeSelection
        : ''
    return {
      appName: envVars['APP_NAME'] || '',
      appEnv: envVars['APP_ENV'] || '',
      envFiles,
      activeEnvFile
    }
  }

  async function buildProjectView(project: Project): Promise<ProjectView> {
    const info = await getProjectInfo(project.dir, project.excludeEnvFiles, project.activeEnvFile)
    return {
      id: project.id,
      name: project.name,
      dir: project.dir,
      appName: info.appName,
      appEnv: info.appEnv,
      envFiles: info.envFiles,
      activeEnvFile: info.activeEnvFile,
      excludeEnvFiles: project.excludeEnvFiles || []
    }
  }

  async function switchProject(id: string, envFileName: string): Promise<{ success: true; projectId: string } & ProjectView> {
    const data = load()
    const project = data.projects.find((p) => p.id === id)
    if (!project) throw new Error(t(lang(), 'projectNotFound'))
    assertSafeChildName(envFileName, lang())
    const sourcePath = path.join(project.dir, envFileName)
    const targetPath = path.join(project.dir, '.env')
    if (!fs.existsSync(sourcePath)) throw new Error(t(lang(), 'fileNotFound', { file: envFileName }))
    try {
      if (isWslPath(project.dir)) {
        wslCopyFile(sourcePath, targetPath, lang())
      } else {
        // 逐字节拷贝，保留原 .env 权限，避免改写非 UTF-8 字节（如 GBK 中文）
        fs.copyFileSync(sourcePath, targetPath)
      }
      project.activeEnvFile = envFileName
      save(data)
      log(`[PROJECT] 环境切换成功 ${id} -> ${envFileName}`)
      return { success: true, projectId: id, ...(await buildProjectView(project)) }
    } catch (e) {
      logErr('PROJECT', '环境切换失败', id, envFileName, e)
      throw new Error(t(lang(), 'switchFailed') + ': ' + (e instanceof Error ? e.message : String(e)))
    }
  }

  return { getProjectInfo, buildProjectView, switchProject }
}
