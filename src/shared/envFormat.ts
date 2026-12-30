/** 纯函数：把 .env 文本解析为按文件顺序排列的 [key, value] 列表（跳过注释/空行/无等号行，去除首尾成对引号）。 */
export function parseEnvEntries(text: string): [string, string][] {
  const out: [string, string][] = []
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq === -1) continue
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1)
    }
    if (key) out.push([key, value])
  }
  return out
}

export type EnvTokenType = 'comment' | 'key' | 'op' | 'value' | 'export' | 'plain'
export interface EnvToken { type: EnvTokenType; text: string }

/** 纯函数：按 IDE dotenv 语法给一行着色分词（保留行首空白、注释、export 前缀、键、等号、值与引号外行内注释）。 */
export function tokenizeEnvLine(line: string): EnvToken[] {
  if (!line) return []
  const tokens: EnvToken[] = []
  const ws = line.match(/^\s*/)?.[0] || ''
  let rest = ws ? line.slice(ws.length) : line
  if (ws) tokens.push({ type: 'plain', text: ws })
  if (!rest) return tokens
  if (rest.startsWith('#')) { tokens.push({ type: 'comment', text: rest }); return tokens }
  const exp = rest.match(/^export\s+/)
  if (exp) { tokens.push({ type: 'export', text: exp[0] }); rest = rest.slice(exp[0].length) }
  const eq = rest.indexOf('=')
  if (eq === -1) { tokens.push({ type: 'plain', text: rest }); return tokens }
  tokens.push({ type: 'key', text: rest.slice(0, eq) }, { type: 'op', text: '=' })
  const valPart = rest.slice(eq + 1)
  let inSingle = false
  let inDouble = false
  for (let i = 0; i < valPart.length; i++) {
    const ch = valPart[i]
    if (ch === "'" && !inDouble) inSingle = !inSingle
    else if (ch === '"' && !inSingle && valPart[i - 1] !== '\\') inDouble = !inDouble
    // 仅在引号外且 # 前是空白时才算行内注释（避免 # 开头的密码被误标成注释）
    else if (ch === '#' && !inSingle && !inDouble && i > 0 && (valPart[i - 1] === ' ' || valPart[i - 1] === '\t')) {
      tokens.push({ type: 'value', text: valPart.slice(0, i) }, { type: 'comment', text: valPart.slice(i) })
      return tokens
    }
  }
  tokens.push({ type: 'value', text: valPart })
  return tokens
}

export interface EnvTextDoc {
  lines: string[]
  eol: '\r\n' | '\n'
  trailing: boolean
}

/** 无损拆分 .env 文本：去掉末尾一个换行作为 trailing 标记，保留每行内容与原换行符类型（CRLF 或 LF）。 */
export function parseEnvDoc(text: string): EnvTextDoc {
  const eol: '\r\n' | '\n' = text.includes('\r\n') ? '\r\n' : '\n'
  const trailing = /\r?\n$/.test(text)
  // 空文本也保留一个空行 ['']，保证对比器里至少有一行可输入框可编辑；序列化回来仍是 '' 无损
  const lines = text === '' ? [''] : text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return { lines, eol, trailing }
}

/** parseEnvDoc 的逆运算：lines + 换行符格式 + 末尾换行标记还原原始文本。 */
export function serializeEnvDoc(lines: string[], eol: '\r\n' | '\n', trailing: boolean): string {
  if (lines.length === 0) return ''
  return lines.join(eol) + (trailing ? eol : '')
}
