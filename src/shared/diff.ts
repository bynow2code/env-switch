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
