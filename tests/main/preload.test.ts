import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn()
}))

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: mocks.exposeInMainWorld },
  ipcRenderer: { invoke: mocks.invoke, on: mocks.on, removeListener: mocks.removeListener }
}))

describe('preload bridge', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    vi.resetModules()
    await import('../../src/preload/index')
  })

  const getApi = (): any => mocks.exposeInMainWorld.mock.calls[0][1]

  it('exposes the api under the expected key', () => {
    expect(mocks.exposeInMainWorld).toHaveBeenCalledWith('api', expect.any(Object))
  })

  it('project methods invoke the right channels with payloads', async () => {
    const api = getApi()
    mocks.invoke.mockResolvedValue('result')
    await api.projects.list()
    expect(mocks.invoke).toHaveBeenLastCalledWith('project:list')
    await api.projects.get('1')
    expect(mocks.invoke).toHaveBeenLastCalledWith('project:get', '1')
    await api.projects.create('/dir')
    expect(mocks.invoke).toHaveBeenLastCalledWith('project:create', '/dir')
    await api.projects.remove('1')
    expect(mocks.invoke).toHaveBeenLastCalledWith('project:delete', '1')
    await api.projects.reorder(['1', '2'])
    expect(mocks.invoke).toHaveBeenLastCalledWith('project:reorder', ['1', '2'])
    await api.projects.switch('1', '.env.a')
    expect(mocks.invoke).toHaveBeenLastCalledWith('project:switch', { id: '1', envFileName: '.env.a' })
    await api.projects.viewFile('1', '.env.a')
    expect(mocks.invoke).toHaveBeenLastCalledWith('project:view-file', { id: '1', fileName: '.env.a' })
    await api.projects.saveFile('1', '.env.a', 'X=1')
    expect(mocks.invoke).toHaveBeenLastCalledWith('project:save-file', { id: '1', fileName: '.env.a', content: 'X=1' })
    await api.projects.rename('1', 'new')
    expect(mocks.invoke).toHaveBeenLastCalledWith('project:rename', { id: '1', name: 'new' })
    await api.projects.setExcludes('1', ['.env.a'])
    expect(mocks.invoke).toHaveBeenLastCalledWith('project:set-excludes', { id: '1', excludeEnvFiles: ['.env.a'] })
  })

  it('settings/app/update methods invoke the right channels', async () => {
    const api = getApi()
    await api.settings.get()
    expect(mocks.invoke).toHaveBeenLastCalledWith('settings:get')
    await api.settings.set(5000)
    expect(mocks.invoke).toHaveBeenLastCalledWith('settings:set', 5000)
    await api.app.getInfo()
    expect(mocks.invoke).toHaveBeenLastCalledWith('app:get-info')
    await api.app.selectFolder()
    expect(mocks.invoke).toHaveBeenLastCalledWith('app:select-folder')
    await api.app.openExternal('https://x')
    expect(mocks.invoke).toHaveBeenLastCalledWith('app:openExternal', 'https://x')
    await api.app.windowControl('minimize')
    expect(mocks.invoke).toHaveBeenLastCalledWith('app:window-control', 'minimize')
    await api.update.check()
    expect(mocks.invoke).toHaveBeenLastCalledWith('update:check')
    await api.update.download()
    expect(mocks.invoke).toHaveBeenLastCalledWith('update:download')
    await api.update.start()
    expect(mocks.invoke).toHaveBeenLastCalledWith('update:start')
  })

  it('event subscriptions forward payload and return an unsubscribe function', () => {
    const api = getApi()
    const cb = vi.fn()
    const off = api.update.onEvent(cb)
    const listener = mocks.on.mock.calls[0][1]
    listener({}, { type: 'checking' })
    expect(cb).toHaveBeenCalledWith({ type: 'checking' })
    off()
    expect(mocks.removeListener).toHaveBeenCalledWith('update-event', listener)
  })

  it('env event subscriptions use the correct channels', () => {
    const api = getApi()
    mocks.on.mockClear()
    const cb = vi.fn()
    api.onEnvChanged(cb)
    expect(mocks.on).toHaveBeenCalledWith('env:changed', expect.any(Function))
    mocks.on.mock.calls[0][1]({}, { projectId: 'p1' })
    expect(cb).toHaveBeenCalledWith({ projectId: 'p1' })
    api.onEnvChecking(cb)
    expect(mocks.on).toHaveBeenLastCalledWith('env:checking', expect.any(Function))
    api.onEnvChecked(cb)
    expect(mocks.on).toHaveBeenLastCalledWith('env:checked', expect.any(Function))
  })
})
