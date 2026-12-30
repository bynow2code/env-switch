export interface DiffLine {
  type: 'same' | 'add' | 'del'
  text: string
}

export function toLines(text: string): string[] {
  if (!text) return []
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = normalized.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

function lcsDiff(a: string[], b: string[]): DiffLine[] {
  const n = a.length
  const m = b.length
  // shortcut: 超过 2000 行的超大文件退化为全删全增，避免 O(n*m) 表占内存；若常有大文件再换 Myers diff
  if (n > 2000 || m > 2000) {
    return [...a.map((text) => ({ type: 'del' as const, text })), ...b.map((text) => ({ type: 'add' as const, text }))]
  }
  const w = m + 1
  const dp = new Uint32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = a[i] === b[j]
        ? dp[(i + 1) * w + j + 1] + 1
        : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1])
    }
  }
  const out: DiffLine[] = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ type: 'same', text: a[i] }); i++; j++ }
    else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) { out.push({ type: 'del', text: a[i] }); i++ }
    else { out.push({ type: 'add', text: b[j] }); j++ }
  }
  while (i < n) out.push({ type: 'del', text: a[i] }), i++
  while (j < m) out.push({ type: 'add', text: b[j] }), j++
  return out
}

/** 行级 LCS diff：base 为当前 .env，target 为选中配置文件。 */
export function diffLines(baseText: string, targetText: string): DiffLine[] {
  return lcsDiff(toLines(baseText), toLines(targetText))
}

export interface SideRow { left: string | null; right: string | null }

/** PhpStorm 式左右并排对齐：null 表示该侧空位占位。两侧非 null 行按序拼接恰好等于各自原文件行。 */
export function alignLines(leftLines: string[], rightLines: string[]): SideRow[] {
  const seq = lcsDiff(leftLines, rightLines)
  const rows: SideRow[] = []
  let dels: string[] = []
  let adds: string[] = []
  const flush = (): void => {
    const count = Math.max(dels.length, adds.length)
    for (let k = 0; k < count; k++) {
      rows.push({ left: k < dels.length ? dels[k] : null, right: k < adds.length ? adds[k] : null })
    }
    dels = []
    adds = []
  }
  for (const item of seq) {
    if (item.type === 'same') {
      flush()
      rows.push({ left: item.text, right: item.text })
    } else if (item.type === 'del') {
      dels.push(item.text)
    } else {
      adds.push(item.text)
    }
  }
  flush()
  return rows
}

export interface DiffHunk {
  rowStart: number
  rowEnd: number
  lStart: number
  lEnd: number
  rStart: number
  rEnd: number
}

/** 把对齐结果中连续的不相等行归为一个差异块（JetBrains diff hunk），记录各自文件行切片范围。 */
export function computeHunks(leftLines: string[], rightLines: string[]): DiffHunk[] {
  const rows = alignLines(leftLines, rightLines)
  const hunks: DiffHunk[] = []
  let cur: DiffHunk | null = null
  let lc = 0
  let rc = 0
  const flush = (): void => { if (cur) { hunks.push(cur); cur = null } }
  rows.forEach((row, idx) => {
    if (row.left === row.right) {
      flush()
      lc++
      rc++
    } else {
      if (!cur) cur = { rowStart: idx, rowEnd: idx + 1, lStart: lc, lEnd: lc, rStart: rc, rEnd: rc }
      if (row.left !== null) { lc++; cur.lEnd = lc }
      if (row.right !== null) { rc++; cur.rEnd = rc }
      cur.rowEnd = idx + 1
    }
  })
  flush()
  return hunks
}

/** 用左侧差异块覆盖右侧对应行范围，返回新的右侧行数组。 */
export function applyHunkLeftToRight(leftLines: string[], rightLines: string[], h: DiffHunk): string[] {
  return [...rightLines.slice(0, h.rStart), ...leftLines.slice(h.lStart, h.lEnd), ...rightLines.slice(h.rEnd)]
}

/** 用右侧差异块覆盖左侧对应行范围，返回新的左侧行数组。 */
export function applyHunkRightToLeft(leftLines: string[], rightLines: string[], h: DiffHunk): string[] {
  return [...leftLines.slice(0, h.lStart), ...rightLines.slice(h.rStart, h.rEnd), ...leftLines.slice(h.lEnd)]
}

/** 与对比器 diff 完全一致的“内容一致”判定：CRLF/LF 统一、忽略末尾一个换行，按行内容逐行比较。 */
export function sameEnvContent(a: string, b: string): boolean {
  const la = toLines(a)
  const lb = toLines(b)
  if (la.length !== lb.length) return false
  for (let i = 0; i < la.length; i++) if (la[i] !== lb[i]) return false
  return true
}
