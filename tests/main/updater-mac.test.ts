import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash } from 'node:crypto'
import { IPC_CHANNELS } from '../../src/shared/types'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  execFile: vi.fn((_a?: unknown, _b?: unknown, _c?: unknown): unknown => undefined),
  spawn: vi.fn((_a?: unknown, _b?: unknown, _c?: unknown) => ({ unref: vi.fn() })),
  openExternal: vi.fn(),
  writeFile: vi.fn(),
  mkdtemp: vi.fn(async (_p?: unknown) => '/tmp/envswitch-update-abc'),
  readFile: vi.fn(),
  readdir: vi.fn(),
  mkdir: vi.fn(),
  rm: vi.fn(),
  access: vi.fn(),
  createReadStream: vi.fn(),
  createWriteStream: vi.fn(),
  setFeedURL: vi.fn()
}))

vi.mock('electron', () => ({
  ipcMain: {},
  app: { getVersion: () => '1.0.0', getAppPath: () => '/Applications/EnvSwitch.app/Contents/Resources/app.asar', quit: vi.fn() },
  shell: { openExternal: (...a: any[]) => mocks.openExternal(...a) }
}))
vi.mock('node:child_process', () => ({
  execFile: (...a: any[]) => mocks.execFile(...a),
  spawn: (...a: any[]) => mocks.spawn(...a)
}))
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  const createReadStream = (...a: any[]) => mocks.createReadStream(...a)
  const createWriteStream = (...a: any[]) => mocks.createWriteStream(...a)
  const readFileSync = vi.fn(() => '')
  return {
    ...actual,
    createReadStream,
    createWriteStream,
    readFileSync,
    default: { ...actual, createReadStream, createWriteStream, readFileSync }
  }
})
vi.mock('node:fs/promises', () => ({
  access: (...a: any[]) => mocks.access(...a),
  mkdtemp: (...a: any[]) => mocks.mkdtemp(...a),
  readFile: (...a: any[]) => mocks.readFile(...a),
  readdir: (...a: any[]) => mocks.readdir(...a),
  mkdir: (...a: any[]) => mocks.mkdir(...a),
  rm: (...a: any[]) => mocks.rm(...a),
  writeFile: (...a: any[]) => mocks.writeFile(...a),
  constants: { W_OK: 2 }
}))
vi.mock('../../src/main/updater/net', () => ({ withTimeout: (p: Promise<any>) => p }))

import { registerMacUpdater } from '../../src/main/updater/mac'
import { createProgress } from '../../src/main/updater/progress'

function makeDeps() {
  const handlers = new Map<string, (...a: any[]) => any>()
  const send = vi.fn()
  return {
    handlers, send,
    deps: {
      ipcMain: {
        handle: (ch: string, fn: (...a: any[]) => any) => {
          if (handlers.has(ch)) throw new Error(`Attempted to register a second handler for '${ch}'`)
          handlers.set(ch, fn)
        }
      },
      log: vi.fn(), logErr: vi.fn(), send, progress: createProgress(send)
    } as any
  }
}

function makeResponse(body: string, status = 200): any {
  const bytes = Buffer.from(body)
  let sent = false
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k: string) => k === 'content-length' ? String(bytes.length) : null },
    body: {
      getReader: () => ({
        read: async () => {
          if (sent) return { done: true }
          sent = true
          return { done: false, value: bytes }
        },
        cancel: async () => {}
      })
    }
  }
}

const zipContent = 'ZIPDATA'
const zipSha512 = createHash('sha512').update(zipContent).digest('base64')
const manifest = `version: 2.0.0\nfiles:\n  - url: EnvSwitch-2.0.0-${process.arch}.zip\n    sha512: ${zipSha512}\n    size: 7\n`

describe('mac updater (aligned with easy-ops, sha512 verification)', () => {
  const origArch = process.arch
  beforeEach(() => {
    vi.clearAllMocks()
    Object.defineProperty(process, 'arch', { value: 'x64' })
    global.fetch = mocks.fetch as any
    mocks.access.mockResolvedValue(undefined)
    mocks.readdir.mockResolvedValue(['EnvSwitch.app'])
    mocks.mkdir.mockResolvedValue(undefined)
    mocks.rm.mockResolvedValue(undefined)
    mocks.writeFile.mockResolvedValue(undefined)
    mocks.readFile.mockResolvedValue(manifest)
    mocks.execFile.mockImplementation(((_cmd: unknown, _args: unknown, cb: (e: any) => void) => cb(null)) as never)
  })
  afterEach(() => { Object.defineProperty(process, 'arch', { value: origArch }) })

  const releaseJson = () => ({
    ok: true, status: 200,
    json: async () => ({
      tag_name: 'v2.0.0',
      html_url: 'https://github.com/bynow2code/env-switch/releases/tag/v2.0.0',
      assets: [
        { name: `EnvSwitch-2.0.0-x64.zip`, browser_download_url: 'https://dl/x64.zip' },
        { name: 'latest-mac.yml', browser_download_url: 'https://dl/latest-mac.yml' }
      ]
    })
  })

  it('check reports available for a newer version', async () => {
    const { deps, handlers, send } = makeDeps()
    registerMacUpdater(deps)
    mocks.fetch.mockResolvedValueOnce(releaseJson())
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'available', version: '2.0.0' }))
  })

  it('download verifies sha512 against latest-mac.yml before extraction', async () => {
    const { deps, handlers, send } = makeDeps()
    registerMacUpdater(deps)
    mocks.fetch.mockResolvedValueOnce(releaseJson())
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    // manifest response, then zip response
    mocks.fetch.mockResolvedValueOnce(makeResponse(manifest))
      .mockResolvedValueOnce(makeResponse(zipContent))
    // sha512File reads stream; emulate stream emitting zipContent
    mocks.createReadStream.mockImplementation(() => ({
      on: (ev: string, fn: (...a: any[]) => void) => {
        if (ev === 'data') setTimeout(() => fn(Buffer.from(zipContent)), 0)
        if (ev === 'end') setTimeout(() => fn(), 1)
        return {}
      }
    }))
    const out: any = { write: vi.fn(() => true), once: vi.fn(), end: vi.fn((cb: () => void) => cb()) }
    mocks.createWriteStream.mockReturnValue(out)
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'downloaded', version: '2.0.0' }))
    expect(mocks.execFile).toHaveBeenCalledWith('ditto', expect.arrayContaining(['-x', '-k']), expect.any(Function))
  })

  it('download rejects mismatched sha512 and opens release page', async () => {
    const { deps, handlers, send } = makeDeps()
    registerMacUpdater(deps)
    mocks.fetch.mockResolvedValueOnce(releaseJson())
    await handlers.get(IPC_CHANNELS.UPDATE_CHECK)!()
    mocks.fetch.mockResolvedValueOnce(makeResponse(manifest))
      .mockResolvedValueOnce(makeResponse('TAMPERED'))
    mocks.createReadStream.mockImplementation(() => ({
      on: (ev: string, fn: (...a: any[]) => void) => {
        if (ev === 'data') setTimeout(() => fn(Buffer.from('TAMPERED')), 0)
        if (ev === 'end') setTimeout(() => fn(), 1)
        return {}
      }
    }))
    mocks.createWriteStream.mockReturnValue({ write: vi.fn(() => true), once: vi.fn(), end: vi.fn((cb: () => void) => cb()) })
    await handlers.get(IPC_CHANNELS.UPDATE_DOWNLOAD)!()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: expect.stringContaining('sha512') }))
    expect(mocks.openExternal).toHaveBeenCalled()
    expect(mocks.execFile).not.toHaveBeenCalled()
  })
})
