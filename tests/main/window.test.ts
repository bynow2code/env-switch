import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'

const mocks = vi.hoisted(() => ({
  setApplicationMenu: vi.fn(),
  setWindowOpenHandler: vi.fn(),
  openDevTools: vi.fn(),
  openExternal: vi.fn(),
  BrowserWindowCtor: vi.fn(),
  existsSync: vi.fn((_p?: string) => false)
}))

vi.mock('electron', () => ({
  Menu: { setApplicationMenu: mocks.setApplicationMenu },
  shell: { openExternal: mocks.openExternal },
  nativeTheme: { shouldUseDarkColors: false },
  BrowserWindow: class {
    webContents = { setWindowOpenHandler: mocks.setWindowOpenHandler, openDevTools: mocks.openDevTools, send: vi.fn() }
    on = vi.fn()
    constructor(opts: unknown) { mocks.BrowserWindowCtor(opts) }
  }
}))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return { ...actual, default: { ...actual, existsSync: mocks.existsSync } }
})

import { createMainWindow } from '../../src/main/window'

function getOpenHandler(): (a: { url: string }) => { action: string } {
  return mocks.setWindowOpenHandler.mock.calls[0][0]
}

describe('createMainWindow', () => {
  const logger = { log: vi.fn() } as unknown as Parameters<typeof createMainWindow>[0]

  beforeEach(() => { vi.clearAllMocks() })

  it('creates a hardened window with no application menu', () => {
    createMainWindow(logger)
    expect(mocks.setApplicationMenu).toHaveBeenCalledWith(null)
    const opts = mocks.BrowserWindowCtor.mock.calls[0][0]
    expect(opts).toMatchObject({
      width: 1200, height: 720, minWidth: 900, minHeight: 600
    })
    expect(opts.webPreferences).toMatchObject({
      nodeIntegration: false, contextIsolation: true
    })
    expect(opts.webPreferences.preload).toContain('preload')
    expect(opts.icon).toBeUndefined()
  })

  it('uses the first icon candidate that exists', () => {
    mocks.existsSync.mockImplementation((p?: string) => String(p).includes('renderer'))
    createMainWindow(logger)
    expect(mocks.BrowserWindowCtor.mock.calls[0][0].icon).toContain('renderer')
  })

  it('opens http(s) links externally and denies the in-app window', () => {
    createMainWindow(logger)
    const handler = getOpenHandler()
    expect(handler({ url: 'https://example.com' })).toEqual({ action: 'deny' })
    expect(mocks.openExternal).toHaveBeenCalledWith('https://example.com')
    expect(logger.log).toHaveBeenCalled()
    mocks.openExternal.mockClear()
    expect(handler({ url: 'file:///etc/passwd' })).toEqual({ action: 'deny' })
    expect(mocks.openExternal).not.toHaveBeenCalled()
  })

  it('opens DevTools only in development mode', () => {
    const prev = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    createMainWindow(logger)
    expect(mocks.openDevTools).not.toHaveBeenCalled()
    process.env.NODE_ENV = 'development'
    createMainWindow(logger)
    expect(mocks.openDevTools).toHaveBeenCalled()
    process.env.NODE_ENV = prev
  })
})

describe('createMainWindow unified titlebar per platform', () => {
  const origPlatform = process.platform
  afterAll(() => Object.defineProperty(process, 'platform', { value: origPlatform }))
  const logger = { log: vi.fn() } as unknown as Parameters<typeof createMainWindow>[0]

  it('uses frameless window on Linux (incl. Deepin) and Windows, native inset on macOS', () => {
    for (const p of ['linux', 'win32']) {
      Object.defineProperty(process, 'platform', { value: p })
      createMainWindow(logger)
      expect(mocks.BrowserWindowCtor.mock.calls.at(-1)?.[0]).toMatchObject({ frame: false })
      expect(mocks.BrowserWindowCtor.mock.calls.at(-1)?.[0].titleBarStyle).toBeUndefined()
    }
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    createMainWindow(logger)
    expect(mocks.BrowserWindowCtor.mock.calls.at(-1)?.[0]).toMatchObject({ frame: true, titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 12, y: 16 } })
  })
})
