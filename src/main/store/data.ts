import fs from 'node:fs'
import path from 'node:path'
import type { AppData } from '../../shared/types'

export interface DataStore {
  load(): AppData
  save(data: AppData): void
  readonly filePath: string
}

export function createDataStore(filePath: string): DataStore {
  const dir = path.dirname(filePath)
  return {
    filePath,
    load() {
      try {
        if (fs.existsSync(filePath)) {
          const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as AppData | null
          if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.projects)) {
            throw new Error('Invalid data.json structure')
          }
          return parsed
        }
      } catch (e) {
        console.error('[Store] 加载数据失败:', e instanceof Error ? e.message : String(e))
        // 损坏文件备份后返回空数据，避免下次 save 覆盖丢失恢复可能
        try {
          fs.copyFileSync(filePath, `${filePath}.corrupt-${Date.now()}`)
        } catch { /* ignore */ }
      }
      return { projects: [] }
    },
    save(data: AppData) {
      try {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
        // 写临时文件后原子 rename，避免写一半崩溃导致 data.json 损坏
        const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`
        fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
        fs.renameSync(tmp, filePath)
      } catch (e) {
        console.error('[Store] 保存数据失败:', e instanceof Error ? e.message : String(e))
        // 必须抛出让 IPC 调用方感知失败，避免界面显示成功但重启后丢失改动
        throw e
      }
    }
  }
}
