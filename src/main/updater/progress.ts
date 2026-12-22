export type UpdateEvent =
  | { type: 'checking' }
  | { type: 'available'; version: string; releaseNotes?: string; manualInstall?: boolean; updateKind?: string; downloadUrl?: string }
  | { type: 'not-available'; version: string }
  | { type: 'downloading'; progress: number }
  | { type: 'downloaded'; version?: string | null }
  | { type: 'error'; message: string }

export function cmpVersion(a: string, b: string): number {
  const pa = String(a).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0)
  const pb = String(b).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0
    if (x !== y) return x > y ? 1 : -1
  }
  return 0
}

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
