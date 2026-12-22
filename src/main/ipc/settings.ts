import type { IpcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/types'
import type { DataStore } from '../store/data'
import type { WatcherManager } from '../services/watcher'

export interface SettingsIpcDeps {
  ipcMain: IpcMain
  store: DataStore
  watchers: WatcherManager
  getPollInterval: () => number
  setPollInterval: (v: number) => void
}

export function registerSettingsIpc(deps: SettingsIpcDeps): void {
  const { ipcMain, store, watchers, getPollInterval, setPollInterval } = deps

  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => ({ wslPollInterval: getPollInterval() }))

  ipcMain.handle(IPC_CHANNELS.SETTINGS_SET, (_e: unknown, raw: unknown) => {
    const val = Number(raw)
    if (!Number.isFinite(val) || !Number.isInteger(val) || val < 500 || val > 60000) {
      throw new Error('Interval must be an integer between 500 and 60000 ms.')
    }
    const data = store.load()
    data.wslPollInterval = val
    store.save(data)
    setPollInterval(val)
    watchers.rebuildWsl(data.projects)
    return { wslPollInterval: val }
  })
}
