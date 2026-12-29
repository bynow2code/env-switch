import type { UpdateEvent } from '../../shared/types'

export type { UpdateEvent }

export function createProgress(send: (e: UpdateEvent) => void) {
  const busy = new Set<string>()
  return {
    send,
    claim(key: string): boolean {
      if (busy.has(key)) return false
      busy.add(key)
      return true
    },
    release(key: string): void { busy.delete(key) }
  }
}

export type Progress = ReturnType<typeof createProgress>
