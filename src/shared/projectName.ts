import type { MessageKey } from './i18n'

export const MAX_PROJECT_NAME_LENGTH = 20

export type ProjectNameCheck = { ok: true; value: string } | { ok: false; key: MessageKey }

/**
 * 纯函数：校验项目显示名称（前后端共用同一规则）。
 * 规则：去首尾空格后非空；按 Unicode 字符数最长 20；不与其它项目重名（不区分大小写，排除自身 id）。
 */
export function checkProjectName(
  raw: unknown,
  projects: Array<{ id: string; name: string }>,
  selfId: string
): ProjectNameCheck {
  const value = typeof raw === 'string' ? raw.trim() : ''
  if (!value) return { ok: false, key: 'projectNameRequired' }
  if (Array.from(value).length > MAX_PROJECT_NAME_LENGTH) return { ok: false, key: 'projectNameTooLong' }
  const lower = value.toLowerCase()
  if (projects.some(p => p.id !== selfId && p.name.trim().toLowerCase() === lower)) {
    return { ok: false, key: 'projectNameDuplicate' }
  }
  return { ok: true, value }
}
