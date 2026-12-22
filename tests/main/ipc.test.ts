import { describe, it, expect, vi, beforeEach } from 'vitest'
import fs from 'node:fs'
import { IPC_CHANNELS } from '../../src/shared/types'
import * as envService from '../../src/main/services/env'

const handlers = new Map<string, (...args: any[]) => any>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => { handlers.set(ch, fn) } },
  dialog: { showOpenDialog: vi.fn() },
  shell: { openExternal: vi.fn() },
  app: { getVersion: () => '0.1.0', isPackaged: false, getPath: () => '/tmp' }
}))

import { registerProjectIpc } from '../../src/main/ipc/projects'
import { registerSettingsIpc } from '../../src/main/ipc/settings'

describe('project IPC handlers', () => {
  let ipcMain: any
  let data: any
  let store: any
  let projects: any
  const view = (p: any) => ({ ...p, appName: '', appEnv: '', envFiles: [], activeEnvFile: '' })
  const setupWatcher = vi.fn()
  const closeWatcher = vi.fn()

  beforeEach(async () => {
    handlers.clear()
    vi.clearAllMocks()
    ipcMain = (await import('electron')).ipcMain
    data = { projects: [{ id: '1', name: 'demo', dir: '/p' }] }
    store = { load: () => data, save: (d: any) => { data = d }, filePath: '/tmp/data.json' }
    projects = {
      buildProjectView: vi.fn((p: any) => view(p)),
      getProjectInfo: vi.fn(),
      switchProject: vi.fn((id: string, f: string) => ({ success: true, projectId: id, ...view(data.projects[0]) })),
      emitEnvChanged: vi.fn()
    }
    registerProjectIpc({ ipcMain, store, projects, setupWatcher, closeWatcher } as never)
  })

  it('registers all project channels', () => {
    for (const ch of [
      IPC_CHANNELS.PROJECT_LIST, IPC_CHANNELS.PROJECT_GET, IPC_CHANNELS.PROJECT_CREATE,
      IPC_CHANNELS.PROJECT_DELETE, IPC_CHANNELS.PROJECT_REORDER, IPC_CHANNELS.PROJECT_SWITCH,
      IPC_CHANNELS.PROJECT_ENV_FILE
    ]) expect(handlers.has(ch)).toBe(true)
  })

  it('project:list returns views', async () => {
    expect(await handlers.get(IPC_CHANNELS.PROJECT_LIST)!()).toEqual([view(data.projects[0])])
  })

  it('project:get returns a single view or throws', () => {
    expect(handlers.get(IPC_CHANNELS.PROJECT_GET)!(null, '1')).toEqual(view(data.projects[0]))
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_GET)!(null, 'nope')).toThrow('项目不存在')
  })

  it('project:create validates and adds a project', () => {
    const spy = vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_CREATE)!(null, '')).toThrow('请提供项目目录')
    const created = handlers.get(IPC_CHANNELS.PROJECT_CREATE)!(null, '/new/repo')
    expect(projects.buildProjectView).toHaveBeenCalled()
    expect(data.projects).toHaveLength(2)
    expect(setupWatcher).toHaveBeenCalled()
    expect(created).toBeDefined()
    spy.mockRestore()
  })

  it('project:create rejects missing dir and duplicates', () => {
    const spy = vi.spyOn(fs, 'existsSync').mockImplementation((p: any) => String(p) !== '/missing')
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_CREATE)!(null, '/missing')).toThrow('目录不存在')
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_CREATE)!(null, '/p')).toThrow('该项目已添加')
    spy.mockRestore()
  })

  it('project:delete removes project and closes watcher', () => {
    expect(handlers.get(IPC_CHANNELS.PROJECT_DELETE)!(null, '1')).toEqual({ success: true })
    expect(data.projects).toHaveLength(0)
    expect(closeWatcher).toHaveBeenCalledWith('1')
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_DELETE)!(null, 'nope')).toThrow('项目不存在')
  })

  it('project:reorder reorders and keeps unknown ids', () => {
    data.projects.push({ id: '2', name: 'two', dir: '/q' })
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_REORDER)!(null, 'bad')).toThrow('请提供 ids 数组')
    handlers.get(IPC_CHANNELS.PROJECT_REORDER)!(null, ['2', '1'])
    expect(data.projects.map((p: any) => p.id)).toEqual(['2', '1'])
    handlers.get(IPC_CHANNELS.PROJECT_REORDER)!(null, ['2'])
    expect(data.projects.map((p: any) => p.id)).toEqual(['2', '1'])
  })

  it('project:switch delegates to project service with validation', () => {
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_SWITCH)!(null, { id: '1', envFileName: '' })).toThrow('请提供 env 文件名')
    const r = handlers.get(IPC_CHANNELS.PROJECT_SWITCH)!(null, { id: '1', envFileName: '.env.a' })
    expect(projects.switchProject).toHaveBeenCalledWith('1', '.env.a')
    expect(r.success).toBe(true)
  })

  it('project:envFile reads parsed vars', () => {
    const spy = vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    const parsed = vi.spyOn(envService, 'parseEnvFile').mockReturnValue({ A: '1' })
    expect(handlers.get(IPC_CHANNELS.PROJECT_ENV_FILE)!(null, { id: '1', fileName: '.env.a' })).toEqual({ fileName: '.env.a', vars: { A: '1' } })
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_ENV_FILE)!(null, { id: 'nope', fileName: '.env.a' })).toThrow('项目不存在')
    spy.mockRestore()
    parsed.mockRestore()
  })
})

describe('settings IPC handlers', () => {
  let ipcMain: any
  let data: any
  let store: any
  const watchers = { rebuildWsl: vi.fn() }
  const setPollInterval = vi.fn()

  beforeEach(async () => {
    handlers.clear()
    vi.clearAllMocks()
    ipcMain = (await import('electron')).ipcMain
    data = { projects: [{ id: '1', name: 'p', dir: '/d' }] }
    store = { load: () => data, save: (d: any) => { data = d }, filePath: '/tmp/data.json' }
    registerSettingsIpc({ ipcMain, store, watchers, getPollInterval: () => 10000, setPollInterval } as never)
  })

  it('settings:get returns current interval', () => {
    expect(handlers.get(IPC_CHANNELS.SETTINGS_GET)!()).toEqual({ wslPollInterval: 10000 })
  })

  it('settings:set validates range', () => {
    for (const bad of [100, 70000, 1.5, NaN, 'abc']) {
      expect(() => handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, bad)).toThrow('Interval must be')
    }
  })

  it('settings:set persists, updates interval and rebuilds WSL watchers', () => {
    expect(handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, 5000)).toEqual({ wslPollInterval: 5000 })
    expect(data.wslPollInterval).toBe(5000)
    expect(setPollInterval).toHaveBeenCalledWith(5000)
    expect(watchers.rebuildWsl).toHaveBeenCalledWith(data.projects)
  })
})
