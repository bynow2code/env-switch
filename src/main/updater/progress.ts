export type UpdateEvent =
  | { type: 'checking' }
  | { type: 'available'; version: string; releaseNotes?: string; manualInstall?: boolean; updateKind?: string; downloadUrl?: string }
  | { type: 'not-available'; version: string }
  | { type: 'downloading'; progress: number }
  | { type: 'downloaded'; version?: string | null }
  | { type: 'error'; message: string }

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
