import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn()
}))

// api.ts captures window.api at import time; set it before dynamic import.
beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  const api = {
    projects: {
      list: vi.fn(() => mocks.invoke('project:list')),
      get: vi.fn((id: string) => mocks.invoke('project:get', id)),
      create: vi.fn((dir: string) => mocks.invoke('project:create', dir)),
      remove: vi.fn((id: string) => mocks.invoke('project:delete', id)),
      reorder: vi.fn((ids: string[]) => mocks.invoke('project:reorder', ids)),
      switch: vi.fn((id: string, f: string) => mocks.invoke('project:switch', id, f)),
      viewFile: vi.fn((id: string, f: string) => mocks.invoke('project:view-file', id, f)),
      saveFile: vi.fn((id: string, f: string, c: string) => mocks.invoke('project:save-file', id, f, c)),
      rename: vi.fn((id: string, n: string) => mocks.invoke('project:rename', id, n)),
      setExcludes: vi.fn((id: string, l: string[]) => mocks.invoke('project:set-excludes', id, l))
    },
    settings: { get: vi.fn(() => mocks.invoke('settings:get')), set: vi.fn((v: number) => mocks.invoke('settings:set', v)) },
    app: {
      getInfo: vi.fn(() => mocks.invoke('app:get-info')),
      selectFolder: vi.fn(() => mocks.invoke('app:select-folder')),
      openExternal: vi.fn((u: string) => mocks.invoke('app:openExternal', u)),
      windowControl: vi.fn((a: string) => mocks.invoke('app:window-control', a)),
      onMaximizeChange: vi.fn()
    },
    update: {
      check: vi.fn(() => mocks.invoke('update:check')),
      download: vi.fn(() => mocks.invoke('update:download')),
      start: vi.fn(() => mocks.invoke('update:start')),
      onEvent: vi.fn((cb: (e: unknown) => void) => {
        const l = (_e: unknown, p: unknown) => cb(p)
        mocks.on('update-event', l)
        return () => mocks.removeListener('update-event', l)
      })
    },
    onEnvChanged: vi.fn((cb: (p: unknown) => void) => {
      const l = (_e: unknown, p: unknown) => cb(p)
      mocks.on('env:changed', l)
      return () => mocks.removeListener('env:changed', l)
    }),
    onEnvChecking: vi.fn((cb: (p: unknown) => void) => {
      const l = (_e: unknown, p: unknown) => cb(p)
      mocks.on('env:checking', l)
      return () => mocks.removeListener('env:checking', l)
    }),
    onEnvChecked: vi.fn((cb: (p: unknown) => void) => {
      const l = (_e: unknown, p: unknown) => cb(p)
      mocks.on('env:checked', l)
      return () => mocks.removeListener('env:checked', l)
    })
  }
  ;(window as any).api = api
})

describe('renderer api wrapper', () => {
  it('delegates project/settings/app/update methods to window.api', async () => {
    const api = await import('../../src/renderer/src/api')
    await api.projectsApi.list()
    await api.projectsApi.get('1')
    await api.projectsApi.create('/d')
    await api.projectsApi.remove('1')
    await api.projectsApi.reorder(['1'])
    await api.projectsApi.switch('1', '.env.a')
    await api.projectsApi.viewFile('1', '.env.a')
    await api.projectsApi.saveFile('1', '.env.a', 'X=1')
    await api.projectsApi.rename('1', 'new')
    await api.projectsApi.setExcludes('1', ['.env.a'])
    await api.settingsApi.get()
    await api.settingsApi.set(5000)
    await api.appApi.getInfo()
    await api.appApi.selectFolder()
    await api.appApi.openExternal('https://x')
    await api.appApi.windowControl('close')
    await api.updateApi.check()
    await api.updateApi.download()
    await api.updateApi.start()
    expect(mocks.invoke).toHaveBeenCalledTimes(19)
  })

  it('delegates event subscriptions and forwards callbacks', async () => {
    const api = await import('../../src/renderer/src/api')
    const cb = vi.fn()
    api.updateApi.onEvent(cb)
    api.envEvents.onChanged(cb)
    api.envEvents.onChecking(cb)
    api.envEvents.onChecked(cb)
    expect(mocks.on).toHaveBeenCalledTimes(4)
    mocks.on.mock.calls[0][1]({}, { type: 'checking' })
    mocks.on.mock.calls[1][1]({}, { projectId: 'p1' })
    expect(cb).toHaveBeenCalledWith({ type: 'checking' })
    expect(cb).toHaveBeenCalledWith({ projectId: 'p1' })
  })
})
