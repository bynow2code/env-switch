import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  registerProjectIpc: vi.fn(),
  registerSettingsIpc: vi.fn(),
  registerAppIpc: vi.fn(),
  registerUpdater: vi.fn()
}))

vi.mock('electron', () => ({ ipcMain: {}, app: {}, dialog: {}, shell: {} }))
vi.mock('../../src/main/ipc/projects', () => ({ registerProjectIpc: mocks.registerProjectIpc }))
vi.mock('../../src/main/ipc/settings', () => ({ registerSettingsIpc: mocks.registerSettingsIpc }))
vi.mock('../../src/main/ipc/app', () => ({ registerAppIpc: mocks.registerAppIpc }))
vi.mock('../../src/main/updater', () => ({ registerUpdater: mocks.registerUpdater }))

import { registerIpc } from '../../src/main/ipc'

describe('registerIpc', () => {
  const deps = {
    ipcMain: {}, app: { getVersion: () => '9.9.9', getLocale: () => 'en-US' }, dialog: {}, shell: {},
    log: vi.fn(), logErr: vi.fn(), getWindow: vi.fn(() => null),
    store: { load: () => ({ projects: [] }), save: vi.fn(), filePath: '/d.json' },
    projects: {}, watchers: { setup: vi.fn(), close: vi.fn() },
    getPollInterval: () => 10000, setPollInterval: vi.fn(),
    dataFilePath: '/d.json', logFilePath: '/l.log'
  }

  beforeEach(() => { vi.clearAllMocks() })

  it('registers all IPC domains with wired dependencies', () => {
    registerIpc(deps as never)
    expect(mocks.registerProjectIpc).toHaveBeenCalledTimes(1)
    expect(mocks.registerSettingsIpc).toHaveBeenCalledTimes(1)
    expect(mocks.registerAppIpc).toHaveBeenCalledTimes(1)
    expect(mocks.registerUpdater).toHaveBeenCalledTimes(1)

    const appDeps = mocks.registerAppIpc.mock.calls[0][0]
    expect(appDeps.getInfoPayload()).toMatchObject({
      version: '9.9.9', dataFilePath: '/d.json', logFilePath: '/l.log'
    })

    const projDeps = mocks.registerProjectIpc.mock.calls[0][0]
    projDeps.setupWatcher('p1', '/dir')
    projDeps.closeWatcher('p1')
    expect(deps.watchers.setup).toHaveBeenCalledWith('p1', '/dir')
    expect(deps.watchers.close).toHaveBeenCalledWith('p1')

    const updaterDeps = mocks.registerUpdater.mock.calls[0][0]
    updaterDeps.send({ type: 'checking' })
    expect(deps.getWindow).toHaveBeenCalled()
  })

  it('send is a no-op when no window is available', () => {
    registerIpc(deps as never)
    const updaterDeps = mocks.registerUpdater.mock.calls[0][0]
    expect(() => updaterDeps.send({ type: 'checking' })).not.toThrow()
  })
})
