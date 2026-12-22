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
          return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as AppData
        }
      } catch (e) {
        console.error('[Store] 加载数据失败:', e instanceof Error ? e.message : String(e))
      }
      return { projects: [] }
    },
    save(data: AppData) {
      try {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2))
      } catch (e) {
        console.error('[Store] 保存数据失败:', e instanceof Error ? e.message : String(e))
      }
    }
  }
}
