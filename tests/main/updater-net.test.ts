import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'node:events'

const get = vi.fn()
vi.mock('node:https', () => ({ default: { get: (...args: unknown[]) => get(...args) } }))

const createWriteStream = vi.fn()
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return { ...actual, default: { ...actual, createWriteStream: (...args: unknown[]) => createWriteStream(...args) } }
})

import { httpsGetJson, downloadFile, withTimeout } from '../../src/main/updater/net'

function makeRes(statusCode: number, headers: Record<string, string> = {}): any {
  const res: any = new EventEmitter()
  res.statusCode = statusCode
  res.headers = headers
  res.pipe = vi.fn()
  res.resume = vi.fn()
  return res
}

describe('httpsGetJson', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('parses JSON response', async () => {
    const res = makeRes(200)
    get.mockImplementation((_url, _opts, cb) => { cb(res); return new EventEmitter() })
    const promise = httpsGetJson('https://api.github.com/x')
    res.emit('data', '{"a":')
    res.emit('data', '1}')
    res.emit('end')
    expect(await promise).toEqual({ a: 1 })
    expect(get).toHaveBeenCalledWith('https://api.github.com/x', expect.objectContaining({
      headers: expect.objectContaining({ 'User-Agent': 'EnvSwitch' })
    }), expect.any(Function))
  })

  it('follows redirects', async () => {
    const res1 = makeRes(302, { location: 'https://redirected' })
    const res2 = makeRes(200)
    get.mockImplementationOnce((_url, _opts, cb) => { cb(res1); return new EventEmitter() })
      .mockImplementationOnce((_url, _opts, cb) => { cb(res2); return new EventEmitter() })
    const promise = httpsGetJson('https://original')
    res2.emit('data', '{"ok":true}')
    res2.emit('end')
    expect(await promise).toEqual({ ok: true })
    expect(get).toHaveBeenCalledTimes(2)
    expect(get.mock.calls[1][0]).toBe('https://redirected')
  })

  it('rejects on malformed JSON and request error', async () => {
    const res = makeRes(200)
    get.mockImplementation((_url, _opts, cb) => { cb(res); return new EventEmitter() })
    const p1 = httpsGetJson('https://api.github.com/x')
    res.emit('data', 'not json')
    res.emit('end')
    await expect(p1).rejects.toThrow('解析 GitHub 响应失败')

    const req = new EventEmitter()
    get.mockImplementation(() => req)
    const p2 = httpsGetJson('https://api.github.com/x')
    req.emit('error', new Error('ENOTFOUND'))
    await expect(p2).rejects.toThrow('ENOTFOUND')
  })

  it('rejects on non-2xx HTTP status and caps redirects', async () => {
    const res404 = makeRes(404)
    res404.resume = vi.fn()
    get.mockImplementation((_url, _opts, cb) => { cb(res404); return new EventEmitter() })
    await expect(httpsGetJson('https://api.github.com/missing')).rejects.toThrow('HTTP 404')

    let calls = 0
    const res302 = makeRes(302, { location: 'https://loop' })
    res302.resume = vi.fn()
    get.mockImplementation((_url, _opts, cb) => { calls++; cb(res302); return new EventEmitter() })
    await expect(httpsGetJson('https://loop')).rejects.toThrow('重定向次数过多')
    expect(calls).toBe(6) // initial + 5 redirects
  })
})

describe('downloadFile', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('downloads with progress and resolves on finish', async () => {
    const res = makeRes(200, { 'content-length': '4' })
    const file: any = new EventEmitter()
    file.close = vi.fn((cb?: () => void) => cb && cb())
    createWriteStream.mockReturnValue(file)
    get.mockImplementation((_url, _opts, cb) => { cb(res); return new EventEmitter() })

    const onProgress = vi.fn()
    const promise = downloadFile('https://x', '/tmp/f', onProgress)
    res.emit('data', Buffer.from('ab'))
    res.emit('data', Buffer.from('cd'))
    expect(res.pipe).toHaveBeenCalledWith(file)
    file.emit('finish')
    expect(await promise).toBe('/tmp/f')
    expect(onProgress).toHaveBeenCalledWith(50)
    expect(onProgress).toHaveBeenCalledWith(100)
  })

  it('rejects on request error and file error', async () => {
    const file: any = new EventEmitter()
    file.close = vi.fn()
    createWriteStream.mockReturnValue(file)
    const req = new EventEmitter()
    get.mockImplementation(() => req)
    const p1 = downloadFile('https://x', '/tmp/f', vi.fn())
    req.emit('error', new Error('network'))
    await expect(p1).rejects.toThrow('network')

    const res = makeRes(200)
    get.mockImplementation((_url, _opts, cb) => { cb(res); return new EventEmitter() })
    const p2 = downloadFile('https://x', '/tmp/f', vi.fn())
    file.emit('error', new Error('disk'))
    await expect(p2).rejects.toThrow('disk')
  })

  it('rejects on non-2xx HTTP status instead of saving error page', async () => {
    const file: any = new EventEmitter()
    file.close = vi.fn((cb?: () => void) => cb && cb())
    createWriteStream.mockReturnValue(file)
    const res404 = makeRes(404)
    res404.resume = vi.fn()
    get.mockImplementation((_url, _opts, cb) => { cb(res404); return new EventEmitter() })
    await expect(downloadFile('https://x/missing', '/tmp/f', vi.fn())).rejects.toThrow('HTTP 404')
    expect(res404.pipe).not.toHaveBeenCalled()
    expect(file.close).toHaveBeenCalled()
  })
})

describe('withTimeout', () => {
  it('resolves when promise wins and rejects on timeout', async () => {
    expect(await withTimeout(Promise.resolve(42), 1000, 'timeout')).toBe(42)
    vi.useFakeTimers()
    const p = withTimeout(new Promise(() => {}), 100, 'timeout')
    vi.advanceTimersByTime(101)
    await expect(p).rejects.toThrow('timeout')
    vi.useRealTimers()
  })
})
