export const DEFAULT_EXCLUDE_ENV_FILES: string[] = ['.env.example']

/** 规范化排除规则数组：去空格、截断超长项、去重；非数组返回 fallback。 */
export function normalizeExcludeList(input: unknown, fallback: string[] = []): string[] {
  if (!Array.isArray(input)) return [...fallback]
  const out: string[] = []
  for (const item of input) {
    if (typeof item !== 'string') continue
    const s = item.trim().slice(0, 200)
    if (s && !out.includes(s)) out.push(s)
  }
  return out
}

/** 解析用户在输入框里用逗号或换行分隔填写的规则文本。 */
export function parseExcludeInput(text: string): string[] {
  return normalizeExcludeList(String(text || '').split(/[,\n]/))
}

/** 计算某项目生效的排除列表：全局排除 + 卡片自定义排除（并集去重）。全局未设置时用默认排除 .env.example。 */
export function effectiveExcludes(globalExcludes: unknown, cardExcludes?: unknown): string[] {
  const g = Array.isArray(globalExcludes) ? normalizeExcludeList(globalExcludes) : DEFAULT_EXCLUDE_ENV_FILES
  return normalizeExcludeList([...g, ...normalizeExcludeList(cardExcludes)])
}

/** 判断文件名是否命中任一排除规则（支持精确文件名与 * / ? 通配符，整名锚定匹配）。 */
export function isEnvFileExcluded(fileName: string, excludes: string[]): boolean {
  for (const pattern of excludes) {
    if (!pattern) continue
    if (!pattern.includes('*') && !pattern.includes('?')) {
      if (fileName === pattern) return true
      continue
    }
    // 先转义正则特殊字符（保留 * 和 ? 给通配符替换），避免正则注入或 . 误匹配任意字符
    const regexBody = pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')
    if (new RegExp('^' + regexBody + '$').test(fileName)) return true
  }
  return false
}
