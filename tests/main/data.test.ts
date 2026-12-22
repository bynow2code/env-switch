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

  it('returns empty projects on malformed json', () => {
    const filePath = path.join(tmpDir, 'data', 'data.json')
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, '{invalid json')
    const store = createDataStore(filePath)
    expect(store.load()).toEqual({ projects: [] })
  })

  it('exposes filePath and tolerates save failure', () => {
    const filePath = path.join(tmpDir, 'data', 'data.json')
    const store = createDataStore(filePath)
    expect(store.filePath).toBe(filePath)
    const spy = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => { throw new Error('EACCES') })
    expect(() => store.save({ projects: [] })).not.toThrow()
    spy.mockRestore()
  })

  it('creates the parent directory on save', () => {
    const filePath = path.join(tmpDir, 'new', 'nested', 'data.json')
    const store = createDataStore(filePath)
    store.save({ projects: [{ id: '1', name: 'n', dir: '/d' }] })
    expect(fs.existsSync(path.dirname(filePath))).toBe(true)
    expect(store.load().projects).toHaveLength(1)
  })
})
