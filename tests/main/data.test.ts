import { describe, it, expect, beforeEach, afterEach } from 'vitest'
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
})
