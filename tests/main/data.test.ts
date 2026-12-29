import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createDataStore } from '../../src/main/store/data'

let tmpDir: string

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'envswitch-data-test-'))
})

afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('createDataStore', () => {
  it('returns empty projects when data file missing', () => {
    const store = createDataStore(path.join(tmpDir, 'data', 'data.json'))
    expect(store.load()).toEqual({ projects: [] })
  })

  it('round-trips data through save and load', () => {
    const store = createDataStore(path.join(tmpDir, 'data', 'data.json'))
    const data = { projects: [{ id: '1', name: 'demo', dir: '/repo' }], wslPollInterval: 5000 }
    store.save(data)
    expect(store.load()).toEqual(data)
  })

  it('returns empty projects on malformed json and backs up file', () => {
    const filePath = path.join(tmpDir, 'data', 'data.json')
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, '{invalid json')
    const store = createDataStore(filePath)
    expect(store.load()).toEqual({ projects: [] })
    expect(fs.readdirSync(path.dirname(filePath)).some((f) => f.startsWith('data.json.corrupt-'))).toBe(true)
  })

  it('returns empty projects and backs up valid JSON with invalid shape', () => {
    const filePath = path.join(tmpDir, 'data', 'data.json')
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    for (const raw of ['{}', '{"projects":"not-array"}', 'null', '[]']) {
      fs.writeFileSync(filePath, raw)
      const store = createDataStore(filePath)
      expect(store.load()).toEqual({ projects: [] })
    }
    expect(fs.readdirSync(path.dirname(filePath)).filter((f) => f.startsWith('data.json.corrupt-')).length).toBe(4)
  })

  it('exposes filePath and throws on save failure so callers do not report false success', () => {
    const filePath = path.join(tmpDir, 'data', 'data.json')
    const store = createDataStore(filePath)
    expect(store.filePath).toBe(filePath)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const spy = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => { throw new Error('EACCES') })
    expect(() => store.save({ projects: [] })).toThrow('EACCES')
    spy.mockRestore()
  })

  it('throws when atomic rename fails and leaves existing data intact', () => {
    const filePath = path.join(tmpDir, 'data', 'data.json')
    const store = createDataStore(filePath)
    store.save({ projects: [{ id: '1', name: 'old', dir: '/old' }] })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const spy = vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw new Error('EBUSY') })
    expect(() => store.save({ projects: [] })).toThrow('EBUSY')
    spy.mockRestore()
    expect(store.load().projects[0].dir).toBe('/old')
  })

  it('creates the parent directory on save', () => {
    const filePath = path.join(tmpDir, 'new', 'nested', 'data.json')
    const store = createDataStore(filePath)
    store.save({ projects: [{ id: '1', name: 'n', dir: '/d' }] })
    expect(fs.existsSync(path.dirname(filePath))).toBe(true)
    expect(store.load().projects).toHaveLength(1)
  })

  it('saves atomically via temp file + rename (no leftover temp file)', () => {
    const filePath = path.join(tmpDir, 'atomic', 'data.json')
    const store = createDataStore(filePath)
    store.save({ projects: [{ id: '1', name: 'n', dir: '/d' }] })
    const files = fs.readdirSync(path.dirname(filePath))
    expect(files).toEqual(['data.json'])
    expect(store.load().projects).toHaveLength(1)
  })
})
