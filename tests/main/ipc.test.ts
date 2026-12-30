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
      IPC_CHANNELS.PROJECT_DELETE, IPC_CHANNELS.PROJECT_REORDER, IPC_CHANNELS.PROJECT_SWITCH,
      IPC_CHANNELS.PROJECT_VIEW_FILE, IPC_CHANNELS.PROJECT_RENAME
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

  it('project:view-file returns target and current .env content with safety checks', () => {
    const files: Record<string, string> = {
      '/p/.env.prod': 'APP_ENV=prod\n',
      '/p/.env': 'APP_ENV=dev\n'
    }
    vi.spyOn(fs, 'existsSync').mockImplementation((p: any) => String(p) in files)
    vi.spyOn(fs, 'readFileSync').mockImplementation(((p: any) => files[String(p)] ?? '') as any)
    vi.spyOn(fs, 'statSync').mockImplementation(() => ({ isDirectory: () => false, size: 20 }) as any)

    const res = handlers.get(IPC_CHANNELS.PROJECT_VIEW_FILE)!(null, { id: '1', fileName: '.env.prod' })
    expect(res).toEqual({ fileName: '.env.prod', content: 'APP_ENV=prod\n', currentContent: 'APP_ENV=dev\n' })
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_VIEW_FILE)!(null, { id: '1', fileName: '../secret' })).toThrow('Invalid file name')
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_VIEW_FILE)!(null, { id: 'nope', fileName: '.env.prod' })).toThrow('Project not found')
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_VIEW_FILE)!(null, { id: '1', fileName: '.env.missing' })).toThrow('.env.missing does not exist')
  })

  it('project:view-file returns empty content for missing .env (allows creating new) while .env.xxx missing still throws', () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(false)
    expect(handlers.get(IPC_CHANNELS.PROJECT_VIEW_FILE)!(null, { id: '1', fileName: '.env' })).toEqual({ fileName: '.env', content: '', currentContent: '' })
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_VIEW_FILE)!(null, { id: '1', fileName: '.env.missing' })).toThrow('.env.missing does not exist')
  })

  it('project:view-file rejects files larger than 1MB', () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    vi.spyOn(fs, 'statSync').mockReturnValue({ isDirectory: () => false, size: 1024 * 1024 + 1 } as any)
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_VIEW_FILE)!(null, { id: '1', fileName: '.env.big' })).toThrow('too large')
  })

  it('project:save-file writes .env and .env.xxx within whitelist and can create missing .env', () => {
    const statFor = (p: unknown) => String(p) === '/p'
      ? { isDirectory: () => true, isFile: () => false, size: 0 }
      : { isDirectory: () => false, isFile: () => true, size: 10 }
    const writeSpy = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => {})
    vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    vi.spyOn(fs, 'statSync').mockImplementation((p: unknown) => statFor(p) as any)

    expect(handlers.get(IPC_CHANNELS.PROJECT_SAVE_FILE)!(null, { id: '1', fileName: '.env.prod', content: 'A=2' })).toEqual({ success: true })
    expect(writeSpy).toHaveBeenCalledWith(path.join('/p', '.env.prod'), 'A=2', 'utf-8')
    expect(handlers.get(IPC_CHANNELS.PROJECT_SAVE_FILE)!(null, { id: '1', fileName: '.env', content: 'A=3\n' })).toEqual({ success: true })

    for (const bad of ['package.json', '.env.example', '../secret', 'sub/.env.x']) {
      expect(() => handlers.get(IPC_CHANNELS.PROJECT_SAVE_FILE)!(null, { id: '1', fileName: bad, content: 'x' })).toThrow('Invalid file name')
    }
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_SAVE_FILE)!(null, { id: '1', fileName: '.env.a', content: 'x'.repeat(1024 * 1024 + 1) })).toThrow('too large')
    // Missing .env (new project setup) is allowed to be created on Save
    vi.spyOn(fs, 'existsSync').mockImplementation((p: unknown) => String(p) === '/p')
    expect(handlers.get(IPC_CHANNELS.PROJECT_SAVE_FILE)!(null, { id: '1', fileName: '.env', content: 'NEW=1' })).toEqual({ success: true })
    expect(writeSpy).toHaveBeenCalledTimes(3)
  })

  it('project:save-file localizes write failure and non-file target errors', () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    vi.spyOn(fs, 'statSync').mockImplementation(((p: unknown) => String(p) === '/p'
      ? { isDirectory: () => true, isFile: () => false, size: 0 }
      : { isDirectory: () => false, isFile: () => true, size: 5 }) as any)
    vi.spyOn(fs, 'writeFileSync').mockImplementation(() => { throw new Error('EACCES') })
    registerProjectIpc({
      ipcMain, store, projects, setupWatcher, closeWatcher, getLang: () => 'zh'
    } as never)
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_SAVE_FILE)!(null, { id: '1', fileName: '.env', content: 'A=1' })).toThrow('保存文件失败: EACCES')

    vi.spyOn(fs, 'statSync').mockImplementation(((p: unknown) => String(p) === '/p'
      ? { isDirectory: () => true, isFile: () => false, size: 0 }
      : { isDirectory: () => false, isFile: () => false, size: 5 }) as any)
    expect(() => handlers.get(IPC_CHANNELS.PROJECT_SAVE_FILE)!(null, { id: '1', fileName: '.env', content: 'A=1' })).toThrow('非法文件名')
  })

  it('project:set-excludes validates array input and persists per-card exclude list', async () => {
    projects.buildProjectView.mockImplementation(async (p: any) => ({ ...view(p), excludeEnvFiles: p.excludeEnvFiles || [] }))
    await expect(handlers.get(IPC_CHANNELS.PROJECT_SET_EXCLUDES)!(null, { id: '1', excludeEnvFiles: '.env.x' })).rejects.toThrow('Exclude patterns must be a list of strings')
    await expect(handlers.get(IPC_CHANNELS.PROJECT_SET_EXCLUDES)!(null, { id: 'nope', excludeEnvFiles: [] })).rejects.toThrow('Project not found')
    const res = await handlers.get(IPC_CHANNELS.PROJECT_SET_EXCLUDES)!(null, { id: '1', excludeEnvFiles: [' .env.local ', '.env.local', '.env.sample'] })
    expect(data.projects[0].excludeEnvFiles).toEqual(['.env.local', '.env.sample'])
    expect(res.excludeEnvFiles).toEqual(['.env.local', '.env.sample'])
  })

  it('project:rename validates uniqueness and max length, persists and returns updated view', async () => {
    data.projects.push({ id: '2', name: 'Prod-Api', dir: '/q' })
    const ok = await handlers.get(IPC_CHANNELS.PROJECT_RENAME)!(null, { id: '1', name: '  我的项目  ' })
    expect(ok.name).toBe('我的项目')
    expect(data.projects.find((p: any) => p.id === '1').name).toBe('我的项目')

    await expect(handlers.get(IPC_CHANNELS.PROJECT_RENAME)!(null, { id: '1', name: 'prod-api' })).rejects.toThrow('already exists')
    await expect(handlers.get(IPC_CHANNELS.PROJECT_RENAME)!(null, { id: '1', name: 'x'.repeat(21) })).rejects.toThrow('20 characters')
    await expect(handlers.get(IPC_CHANNELS.PROJECT_RENAME)!(null, { id: '1', name: '   ' })).rejects.toThrow('required')
    await expect(handlers.get(IPC_CHANNELS.PROJECT_RENAME)!(null, { id: 'missing', name: 'ok' })).rejects.toThrow('Project not found')
    // Rejected calls did not change stored names
    expect(data.projects.find((p: any) => p.id === '1').name).toBe('我的项目')

    store.save = () => { throw new Error('disk full') }
    await expect(handlers.get(IPC_CHANNELS.PROJECT_RENAME)!(null, { id: '1', name: 'new-name' })).rejects.toThrow('disk full')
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
  let langSetting: any
  let intervalVal: number
  const watchers = { rebuildWsl: vi.fn() }
  const setPollInterval = vi.fn()

  beforeEach(async () => {
    handlers.clear()
    vi.clearAllMocks()
    langSetting = 'auto'
    intervalVal = 10000
    ipcMain = (await import('electron')).ipcMain
    data = { projects: [{ id: '1', name: 'p', dir: '/d' }] }
    store = { load: () => data, save: (d: any) => { data = d }, filePath: '/tmp/data.json' }
    setPollInterval.mockImplementation((v: number) => { intervalVal = v })
    registerSettingsIpc({
      ipcMain, store, watchers, getPollInterval: () => intervalVal, setPollInterval,
      getLanguageSetting: () => langSetting, setLanguageSetting: (l: any) => { langSetting = l }
    } as never)
  })

  it('settings:get returns current interval and default auto language/theme/autocheck', () => {
    expect(handlers.get(IPC_CHANNELS.SETTINGS_GET)!()).toEqual({ wslPollInterval: 10000, language: 'auto', autoCheckUpdates: true, theme: 'auto', excludeEnvFiles: ['.env.example'] })
  })

  it('settings:set validates interval range', () => {
    for (const bad of [100, 70000, 1.5, NaN, 'abc']) {
      expect(() => handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { wslPollInterval: bad })).toThrow('Interval must be')
    }
  })

  it('settings:set persists interval, updates interval and rebuilds WSL watchers', () => {
    expect(handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { wslPollInterval: 5000 })).toEqual({ wslPollInterval: 5000, language: 'auto', autoCheckUpdates: true, theme: 'auto', excludeEnvFiles: ['.env.example'] })
    expect(data.wslPollInterval).toBe(5000)
    expect(setPollInterval).toHaveBeenCalledWith(5000)
    expect(watchers.rebuildWsl).toHaveBeenCalledWith(data.projects)
  })

  it('settings:set persists language without rebuilding WSL watchers and validates values', () => {
    expect(handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { language: 'zh' })).toEqual({ wslPollInterval: 10000, language: 'zh', autoCheckUpdates: true, theme: 'auto', excludeEnvFiles: ['.env.example'] })
    expect(data.language).toBe('zh')
    expect(langSetting).toBe('zh')
    expect(setPollInterval).not.toHaveBeenCalled()
    expect(watchers.rebuildWsl).not.toHaveBeenCalled()

    expect(handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { language: 'en' })).toEqual({ wslPollInterval: 10000, language: 'en', autoCheckUpdates: true, theme: 'auto', excludeEnvFiles: ['.env.example'] })
    expect(handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { language: 'auto' })).toEqual({ wslPollInterval: 10000, language: 'auto', autoCheckUpdates: true, theme: 'auto', excludeEnvFiles: ['.env.example'] })

    for (const bad of ['fr', 'AUTO', 1, null]) {
      expect(() => handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { language: bad })).toThrow('Language must be auto, en or zh')
    }
    for (const bad of [null, 5, {}]) {
      expect(() => handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, bad)).toThrow('Invalid settings')
    }
    expect(store.load()).toEqual(data)
  })

  it('settings:set validates and persists autoCheckUpdates and theme', () => {
    const res = handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { autoCheckUpdates: false, theme: 'dark', excludeEnvFiles: ['.env.example'] })
    expect(res).toEqual({ wslPollInterval: 10000, language: 'auto', autoCheckUpdates: false, theme: 'dark', excludeEnvFiles: ['.env.example'] })
    expect(store.load().autoCheckUpdates).toBe(false)
    expect(store.load().theme).toBe('dark')
    expect(watchers.rebuildWsl).not.toHaveBeenCalled()

    expect(() => handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { autoCheckUpdates: 'yes' })).toThrow('Invalid settings')
    expect(() => handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { theme: 'blue' })).toThrow('Invalid settings')
  })

  it('settings:set persists custom global excludeEnvFiles, supports clearing [], and validates types', () => {
    const r = handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { excludeEnvFiles: [' .env.example ', '.env.*.local', '.env.example'] })
    expect(r.excludeEnvFiles).toEqual(['.env.example', '.env.*.local'])
    expect(data.excludeEnvFiles).toEqual(['.env.example', '.env.*.local'])
    const cleared = handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { excludeEnvFiles: [] })
    expect(cleared.excludeEnvFiles).toEqual([])
    expect(handlers.get(IPC_CHANNELS.SETTINGS_GET)!().excludeEnvFiles).toEqual([])
    for (const bad of ['.env.x', ['.env.x', 123], {}]) {
      expect(() => handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { excludeEnvFiles: bad })).toThrow('Exclude patterns must be a list of strings')
    }
  })

  it('settings:set propagates save failure before applying side effects', () => {
    store.save = () => { throw new Error('EACCES') }
    expect(() => handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { wslPollInterval: 5000, language: 'zh' })).toThrow('EACCES')
    expect(setPollInterval).not.toHaveBeenCalled()
    expect(watchers.rebuildWsl).not.toHaveBeenCalled()
    expect(langSetting).toBe('auto')
  })

  it('localizes settings and project errors via getLang', () => {
    registerSettingsIpc({
      ipcMain, store, watchers, getPollInterval: () => 10000, setPollInterval, getLang: () => 'zh'
    } as never)
    expect(() => handlers.get(IPC_CHANNELS.SETTINGS_SET)!(null, { wslPollInterval: 10 })).toThrow('间隔必须')

    registerProjectIpc({
      ipcMain, store, projects: { buildProjectView: vi.fn(), switchProject: vi.fn() },
      setupWatcher: vi.fn(), closeWatcher: vi.fn(), getLang: () => 'zh'
    } as never)
    return expect(handlers.get(IPC_CHANNELS.PROJECT_GET)!(null, 'missing')).rejects.toThrow('项目不存在')
  })
})
