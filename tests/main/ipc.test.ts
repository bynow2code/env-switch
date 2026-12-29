import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import path from 'node:path'
import fs from 'node:fs'
import { IPC_CHANNELS } from '../../src/shared/types'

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
    vi.restoreAllMocks()
    vi.clearAllMocks()
    vi.spyOn(fs, 'statSync').mockImplementation(() => ({ isDirectory: () => true }) as any)
    ipcMain = (await import('electron')).ipcMain
    data = { projects: [{ id: '1', name: 'demo', dir: '/p' }] }
    store = {
      load: () => JSON.parse(JSON.stringify(data)),
      save: (d: any) => { data = d },
      filePath: '/tmp/data.json'
    }
    projects = {
      buildProjectView: vi.fn(async (p: any) => view(p)),
      getProjectInfo: vi.fn(),
      switchProject: vi.fn(async (id: string) => ({ success: true, projectId: id, ...view(data.projects[0]) }))
    }
    registerProjectIpc({ ipcMain, store, projects, setupWatcher, closeWatcher } as never)
  })

  afterEach(() => { vi.restoreAllMocks() })

  it('registers project channels (no unused project:envFile channel)', () => {
    for (const ch of [
      IPC_CHANNELS.PROJECT_LIST, IPC_CHANNELS.PROJECT_GET, IPC_CHANNELS.PROJECT_CREATE,
      IPC_CHANNELS.PROJECT_DELETE, IPC_CHANNELS.PROJECT_REORDER, IPC_CHANNELS.PROJECT_SWITCH
    ]) expect(handlers.has(ch)).toBe(true)
    expect(handlers.has('project:envFile')).toBe(false)
  })

  it('project:list returns views and project:get returns single view or rejects', async () => {
    expect(await handlers.get(IPC_CHANNELS.PROJECT_LIST)!()).toEqual([view(data.projects[0])])
    expect(await handlers.get(IPC_CHANNELS.PROJECT_GET)!(null, '1')).toEqual(view(data.projects[0]))
    await expect(handlers.get(IPC_CHANNELS.PROJECT_GET)!(null, 'nope')).rejects.toThrow('Project not found')
  })

  it('project:create validates and adds projects with unique UUID ids', async () => {
    const spy = vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    await expect(handlers.get(IPC_CHANNELS.PROJECT_CREATE)!(null, '')).rejects.toThrow('Project directory is required')
    const created = await handlers.get(IPC_CHANNELS.PROJECT_CREATE)!(null, '/new/repo')
    expect(data.projects).toHaveLength(2)
    expect(setupWatcher).toHaveBeenCalledWith(created.id, path.resolve('/new/repo'))
    expect(created.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    await handlers.get(IPC_CHANNELS.PROJECT_CREATE)!(null, '/new/other')
    expect(data.projects[1].id).not.toBe(data.projects[2].id)
    spy.mockRestore()
  })

  it('project:create rejects missing dir, file path (non-directory), and duplicates', async () => {
    const spy = vi.spyOn(fs, 'existsSync').mockImplementation((p: any) => String(p) !== '/missing')
    await expect(handlers.get(IPC_CHANNELS.PROJECT_CREATE)!(null, '/missing')).rejects.toThrow('Directory does not exist')
    await expect(handlers.get(IPC_CHANNELS.PROJECT_CREATE)!(null, '/p')).rejects.toThrow('This project is already added')
    vi.mocked(fs.statSync).mockImplementationOnce(() => ({ isDirectory: () => false }) as any)
    await expect(handlers.get(IPC_CHANNELS.PROJECT_CREATE)!(null, '/some-file.txt')).rejects.toThrow('Directory does not exist')
    spy.mockRestore()
  })

  it('project:create allows case-distinct paths on case-sensitive filesystems', async () => {
    if (process.platform === 'win32') return
    vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    await handlers.get(IPC_CHANNELS.PROJECT_CREATE)!(null, '/P')
    expect(data.projects.map((p: any) => p.dir).sort()).toEqual(['/P', '/p'])
  })

  it('project:delete saves before closing watcher and keeps state if save fails', async () => {
    expect(await handlers.get(IPC_CHANNELS.PROJECT_DELETE)!(null, '1')).toEqual({ success: true })
    expect(data.projects).toHaveLength(0)
    expect(closeWatcher).toHaveBeenCalledWith('1')
    await expect(handlers.get(IPC_CHANNELS.PROJECT_DELETE)!(null, 'nope')).rejects.toThrow('Project not found')

    data = { projects: [{ id: '2', name: 'keep', dir: '/k' }] }
    closeWatcher.mockClear()
    store.save = () => { throw new Error('disk full') }
    await expect(handlers.get(IPC_CHANNELS.PROJECT_DELETE)!(null, '2')).rejects.toThrow('disk full')
    expect(closeWatcher).not.toHaveBeenCalled()
    expect(data.projects).toHaveLength(1)
  })

  it('project:reorder reorders, deduplicates ids, and keeps omitted projects', async () => {
    data.projects.push({ id: '2', name: 'two', dir: '/q' })
    await expect(handlers.get(IPC_CHANNELS.PROJECT_REORDER)!(null, 'bad')).rejects.toThrow('ids array is required')
    await handlers.get(IPC_CHANNELS.PROJECT_REORDER)!(null, ['2', '2', '1'])
    expect(data.projects.map((p: any) => p.id)).toEqual(['2', '1'])
    await handlers.get(IPC_CHANNELS.PROJECT_REORDER)!(null, ['2'])
    expect(data.projects.map((p: any) => p.id)).toEqual(['2', '1'])
  })

  it('project:switch delegates to project service with validation', async () => {
    await expect(handlers.get(IPC_CHANNELS.PROJECT_SWITCH)!(null, { id: '1', envFileName: '' })).rejects.toThrow('Environment file name is required')
    await expect(handlers.get(IPC_CHANNELS.PROJECT_SWITCH)!(null, { id: '1', envFileName: '../evil' })).rejects.toThrow('Invalid file name')
    const r = await handlers.get(IPC_CHANNELS.PROJECT_SWITCH)!(null, { id: '1', envFileName: '.env.a' })
    expect(projects.switchProject).toHaveBeenCalledWith('1', '.env.a')
    expect(r.success).toBe(true)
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

  it('settings:set propagates save failure before applying side effects', () => {
    store.save = () => { throw new Error('EACCES') }
    expect(() => handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, 5000)).toThrow('EACCES')
    expect(setPollInterval).not.toHaveBeenCalled()
    expect(watchers.rebuildWsl).not.toHaveBeenCalled()
  })
})
