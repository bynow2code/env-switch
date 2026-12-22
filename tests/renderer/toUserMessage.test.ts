import { describe, it, expect } from 'vitest'
import { toUserMessage } from '../../src/renderer/src/utils/toUserMessage'

describe('toUserMessage', () => {
  it('strips Electron IPC prefix', () => {
    expect(toUserMessage(new Error("Error invoking remote method 'project:create': 目录不存在"))).toBe('目录不存在')
  })
  it('keeps plain messages', () => {
    expect(toUserMessage(new Error('网络错误'))).toBe('网络错误')
  })
  it('handles non-error values', () => {
    expect(toUserMessage('some string')).toBe('some string')
  })
})
