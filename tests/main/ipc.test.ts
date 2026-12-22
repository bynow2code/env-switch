import { describe, it, expect, vi } from 'vitest'

const handlers = new Map<string, (...args: any[]) => any>()

vi.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (...a: any[]) => any) => { handlers.set(ch, fn) }
  },
  dialog: { showOpenDialog: vi.fn() },
  shell: { openExternal: vi.fn() },
  app: { getVersion: () => '0.1.0', isPackaged: false, getPath: () => '/tmp' }
}))

describe('project IPC handlers', () => {
  it('registers project:list and returns views', async () => {
    const { registerProjectIpc } = await import('../../src/main/ipc/projects')
    const project = { id: '1', name: 'demo', dir: '/p' }
    const view = { ...project, appName: '', appEnv: '', envFiles: [], activeEnvFile: '' }
    registerProjectIpc({
      ipcMain: (await import('electron')).ipcMain,
      store: { load: () => ({ projects: [project] }), save: vi.fn(), filePath: '/tmp/data.json' },
      projects: { buildProjectView: () => view, getProjectInfo: vi.fn(), switchProject: vi.fn(), emitEnvChanged: vi.fn() },
      setupWatcher: vi.fn(),
      closeWatcher: vi.fn()
    } as never)
    expect(handlers.has('project:list')).toBe(true)
    expect(await handlers.get('project:list')!()).toEqual([view])
  })

  it('registers settings:get and settings:set with validation', async () => {
    const { registerSettingsIpc } = await import('../../src/main/ipc/settings')
    const watchers = { rebuildWsl: vi.fn() }
    registerSettingsIpc({
      ipcMain: (await import('electron')).ipcMain,
      store: { load: () => ({ projects: [] }), save: vi.fn(), filePath: '/tmp/data.json' },
      watchers,
      getPollInterval: () => 10000,
      setPollInterval: vi.fn()
    } as never)
    expect(handlers.has('settings:get')).toBe(true)
    expect(await handlers.get('settings:get')!()).toEqual({ wslPollInterval: 10000 })
    expect(() => handlers.get('settings:set')!(null, 100)).toThrow('Interval must be')
  })
})
