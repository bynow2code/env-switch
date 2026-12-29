import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const mocks = vi.hoisted(() => ({ showErrorBox: vi.fn() }))
vi.mock('electron', () => ({ dialog: { showErrorBox: mocks.showErrorBox } }))

import { createLogger } from '../../src/main/logger'

describe('logger', () => {
  let logDir: string
  beforeEach(() => {
    logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'envswitch-logger-'))
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    fs.rmSync(logDir, { recursive: true, force: true })
  })

  it('log writes to console and file, creating the directory', () => {
    const nested = path.join(logDir, 'nested', 'logs')
    const logger = createLogger(nested)
    logger.log('hello')
    expect(console.log).toHaveBeenCalledWith('[Main] hello')
    expect(fs.existsSync(nested)).toBe(true)
    expect(fs.readFileSync(logger.logFile, 'utf-8')).toMatch(/\[.+\] hello\n$/)
    expect(logger.logFile).toBe(path.join(nested, 'main.log'))
  })

  it('log tolerates write failures without throwing', () => {
    const logger = createLogger(path.join(logDir, 'bad'))
    const spy = vi.spyOn(fs, 'appendFileSync').mockImplementation(() => { throw new Error('EACCES') })
    expect(() => logger.log('still ok')).not.toThrow()
    spy.mockRestore()
  })

  it('logErr formats strings, Errors and cyclic objects', () => {
    const logger = createLogger(logDir)
    logger.logErr('TAG', 'plain', new Error('boom'))
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    logger.logErr('CYCLE', cyclic)
    const content = fs.readFileSync(logger.logFile, 'utf-8')
    expect(content).toContain('[TAG] plain Error: boom')
    expect(content).toContain('[CYCLE] [object Object]')
  })

  it('rotates main.log to main.log.1 when exceeding 5MB', () => {
    const logger = createLogger(logDir)
    fs.mkdirSync(logDir, { recursive: true })
    fs.writeFileSync(logger.logFile, Buffer.alloc(5 * 1024 * 1024 + 10, 65))
    logger.log('after rotate')
    expect(fs.statSync(`${logger.logFile}.1`).size).toBe(5 * 1024 * 1024 + 10)
    expect(fs.readFileSync(logger.logFile, 'utf-8')).toContain('after rotate')
  })

  it('does not rotate small log files', () => {
    const logger = createLogger(logDir)
    logger.log('small')
    expect(fs.existsSync(`${logger.logFile}.1`)).toBe(false)
  })

  it('showFatal logs and shows an error box', () => {
    const logger = createLogger(logDir)
    logger.showFatal('标题', '详情')
    expect(fs.readFileSync(logger.logFile, 'utf-8')).toContain('[FATAL] 标题: 详情')
    expect(mocks.showErrorBox).toHaveBeenCalledWith('EnvSwitch Error - 标题', '详情')
  })

  it('localizes error box prefix via getLang', () => {
    const logger = createLogger(logDir, () => 'zh')
    logger.showFatal('启动失败', '详情')
    expect(mocks.showErrorBox).toHaveBeenCalledWith('EnvSwitch 错误 - 启动失败', '详情')
  })

  it('showFatal tolerates dialog failure', () => {
    mocks.showErrorBox.mockImplementation(() => { throw new Error('no display') })
    const logger = createLogger(logDir)
    expect(() => logger.showFatal('T', 'D')).not.toThrow()
  })

  it('isUpdateRelatedError recognizes updater signatures only', () => {
    const logger = createLogger(logDir)
    expect(logger.isUpdateRelatedError(new Error('Cannot download update'))).toBe(true)
    expect(logger.isUpdateRelatedError({ message: 'net::ERR_FAILED' })).toBe(true)
    expect(logger.isUpdateRelatedError('ERR_UPDATER_CHECK')).toBe(true)
    expect(logger.isUpdateRelatedError('ECONNREFUSED')).toBe(true)
    expect(logger.isUpdateRelatedError('status 404')).toBe(true)
    expect(logger.isUpdateRelatedError(new Error('failed to update cache'))).toBe(false)
    expect(logger.isUpdateRelatedError('release the port')).toBe(false)
  })
})
