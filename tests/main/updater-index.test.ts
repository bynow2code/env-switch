import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  registerWinLinuxUpdater: vi.fn(),
  registerWinUpdater: vi.fn(),
  registerMacUpdater: vi.fn()
}))
vi.mock('electron', () => ({ ipcMain: {}, app: {}, shell: {} }))
vi.mock('../../src/main/updater/win-linux', () => ({
  registerWinLinuxUpdater: mocks.registerWinLinuxUpdater,
  registerWinUpdater: mocks.registerWinUpdater
}))
vi.mock('../../src/main/updater/mac', () => ({ registerMacUpdater: mocks.registerMacUpdater }))

import { registerUpdater } from '../../src/main/updater'

describe('registerUpdater dispatch', () => {
  let handlers: Map<string, (...a: any[]) => any>
  let deps: any

  beforeEach(() => {
    vi.clearAllMocks()
    vi.unstubAllEnvs()
    handlers = new Map()
    deps = {
      ipcMain: {
        handle: (ch: string, fn: (...a: any[]) => any) => {
          if (handlers.has(ch)) throw new Error(`Attempted to register a second handler for '${ch}'`)
          handlers.set(ch, fn)
        }
      },
      app: { isPackaged: false, getVersion: () => '1.0.0' },
      shell: {}, log: vi.fn(), logErr: vi.fn(), send: vi.fn()
    }
  })

  it('registers dev stubs when not packaged', () => {
    registerUpdater(deps)
    expect(handlers.has('update:check')).toBe(true)
    expect(handlers.has('update:download')).toBe(true)
    expect(handlers.has('update:start')).toBe(true)
    handlers.get('update:check')!()
    expect(deps.send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: expect.stringContaining('dev mode') }))
    expect(mocks.registerWinLinuxUpdater).not.toHaveBeenCalled()
    expect(mocks.registerMacUpdater).not.toHaveBeenCalled()
  })

  it('dispatches to mac updater on darwin', () => {
    const orig = process.platform
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    deps.app.isPackaged = true
    registerUpdater(deps)
    expect(mocks.registerMacUpdater).toHaveBeenCalledTimes(1)
    expect(mocks.registerWinLinuxUpdater).not.toHaveBeenCalled()
    Object.defineProperty(process, 'platform', { value: orig })
  })

  it('dispatches to win-linux updater on linux with AppImage detection', () => {
    const orig = process.platform
    Object.defineProperty(process, 'platform', { value: 'linux' })
    deps.app.isPackaged = true
    vi.stubEnv('APPIMAGE', '/opt/App.AppImage')
    registerUpdater(deps)
    expect(mocks.registerWinLinuxUpdater).toHaveBeenCalledWith(expect.objectContaining({ isAppImage: true }))
    vi.stubEnv('APPIMAGE', '')
    Object.defineProperty(process, 'platform', { value: orig })
  })

  it('dispatches to Windows updater on win32 (not win-linux)', () => {
    const orig = process.platform
    Object.defineProperty(process, 'platform', { value: 'win32' })
    deps.app.isPackaged = true
    registerUpdater(deps)
    expect(mocks.registerWinUpdater).toHaveBeenCalledTimes(1)
    expect(mocks.registerWinLinuxUpdater).not.toHaveBeenCalled()
    Object.defineProperty(process, 'platform', { value: orig })
  })
})
