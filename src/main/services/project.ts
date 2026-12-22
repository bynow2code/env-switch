import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import type { Project, ProjectView, AppData } from '../../shared/types'
import type { Logger } from '../logger'
import {
  isWslPath,
  wslCopyFile,
  parseEnvFile,
  getActiveEnvFile,
  parseEnvFileNames,
  wslListEnvFilesCmd
} from './env'

export interface ProjectServiceDeps {
  load: () => AppData
  save: (data: AppData) => void
  log: Logger['log']
  logErr: Logger['logErr']
  emit: (event: string, payload: unknown) => void
}

export interface ProjectInfo {
  appName: string
  appEnv: string
  allEnvVars: Record<string, string>
  envFiles: string[]
  activeEnvFile: string
}

export interface ProjectService {
  getProjectInfo(projectDir: string): ProjectInfo
  buildProjectView(project: Project, includeAllEnvVars: boolean): ProjectView
  switchProject(id: string, envFileName: string): { success: true; projectId: string } & ProjectView
  emitEnvChanged(projectId: string, projectDir: string): void
}

export function createProjectService(deps: ProjectServiceDeps): ProjectService {
  const { load, save, log, logErr, emit } = deps

  function getProjectInfo(projectDir: string): ProjectInfo {
    const envVars = parseEnvFile(path.join(projectDir, '.env'))
    let envFiles: string[] = []
    try {
      if (isWslPath(projectDir)) {
        const parsed = /(^\\\\wsl(?:\.localhost)?\\([^\\]+)\\(.+)$)/i.exec(projectDir)
        if (parsed) {
          const output = execSync(wslListEnvFilesCmd(parsed[2], '/' + parsed[3].replace(/\\/g, '/')), {
            encoding: 'utf-8', timeout: 5000
          }).trim()
          envFiles = parseEnvFileNames(output)
        }
      } else if (fs.existsSync(projectDir)) {
        envFiles = fs.readdirSync(projectDir).filter((f) => f.startsWith('.env.') && f !== '.env.example')
      }
    } catch (e) {
      logErr('PROJECT', '获取项目信息失败', e)
      envFiles = []
    }
    return {
      appName: envVars['APP_NAME'] || '',
      appEnv: envVars['APP_ENV'] || '',
      allEnvVars: envVars,
      envFiles,
      activeEnvFile: getActiveEnvFile(projectDir, envFiles, load)
    }
  }

  function buildProjectView(project: Project, includeAllEnvVars: boolean): ProjectView {
    const info = getProjectInfo(project.dir)
    const view: ProjectView = {
      id: project.id,
      name: project.name,
      dir: project.dir,
      appName: info.appName,
      appEnv: info.appEnv,
      envFiles: info.envFiles,
      activeEnvFile: info.activeEnvFile
    }
    if (includeAllEnvVars) view.allEnvVars = info.allEnvVars
    return view
  }

  function emitEnvChanged(projectId: string, projectDir: string): void {
    const info = getProjectInfo(projectDir)
    emit('env:changed', { projectId, ...info })
    log(`[PROJECT] env-changed ${projectId}`)
  }

  function switchProject(id: string, envFileName: string): { success: true; projectId: string } & ProjectView {
    const data = load()
    const project = data.projects.find((p) => p.id === id)
    if (!project) throw new Error('项目不存在')
    const sourcePath = path.join(project.dir, envFileName)
    const targetPath = path.join(project.dir, '.env')
    if (!fs.existsSync(sourcePath)) throw new Error(`${envFileName} 文件不存在`)
    try {
      if (isWslPath(project.dir)) {
        wslCopyFile(sourcePath, targetPath)
      } else {
        const content = fs.readFileSync(sourcePath, 'utf-8')
        if (fs.existsSync(targetPath)) { try { fs.chmodSync(targetPath, 0o666) } catch { /* ignore */ } }
        fs.writeFileSync(targetPath, content, 'utf-8')
        try { fs.chmodSync(targetPath, 0o666) } catch { /* ignore */ }
      }
      project.activeEnvFile = envFileName
      save(data)
      emitEnvChanged(id, project.dir)
      log(`[PROJECT] 环境切换成功 ${id} -> ${envFileName}`)
      return { success: true, projectId: id, ...buildProjectView(project, false) }
    } catch (e) {
      logErr('PROJECT', '环境切换失败', id, envFileName, e)
      throw new Error('切换失败: ' + (e instanceof Error ? e.message : String(e)))
    }
  }

  return { getProjectInfo, buildProjectView, switchProject, emitEnvChanged }
}
