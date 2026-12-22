# EnvSwitch Electron 脚手架对齐重构 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 把 EnvSwitch 从 `client + electron-main.js + Express/Socket.IO` 三段式结构迁移到 electron-vite 标准三进程 + IPC 直连脚手架，保留业务行为、数据格式与 UI。

**架构：** 单一 `package.json` + `electron-vite@6` 构建 `src/main`（TS/CJS）、`src/preload`（TS）、`src/renderer`（React 19 JSX）。主进程按 `ipc/` `store/` `services/` `updater/` 拆分；渲染层数据访问从 `fetch`/`socket.io-client` 改为 `window.api`；数据仍落 `userData/data/data.json`。

**技术栈：** Electron 43、electron-vite 6、Vite 8、React 19、TypeScript 5、Vitest 5.1.2、electron-builder 26、Node 22.12+。

**环境前提：** 本机 Node 未加入 PATH，所有命令须先 `export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH`。

---

## 文件结构（锁定分解决策）

**新建：**
- `electron.vite.config.ts` — 三进程构建配置
- `tsconfig.json` / `tsconfig.node.json` / `tsconfig.web.json` — TS 配置（node 严格、web `checkJs:false`）
- `electron-builder.yml` — 打包配置（从 package.json 的 `build` 字段外置）
- `vitest.config.ts` — 双环境测试配置
- `src/shared/types.ts` — 共享类型与 IPC 通道常量
- `src/main/index.ts` — 生命周期 / 单实例 / 装配
- `src/main/window.ts` — 窗口 / 外部链接 / 图标
- `src/main/logger.ts` — log / logErr / showFatal / 更新错误过滤
- `src/main/store/data.ts` — data.json 读写
- `src/main/services/env.ts` — 路径解析 / md5 / env 解析纯函数
- `src/main/services/project.ts` — getProjectInfo / buildProjectView / switchProject / emitEnvChanged
- `src/main/services/watcher.ts` — chokidar + WSL 轮询
- `src/main/ipc/index.ts` `projects.ts` `settings.ts` `app.ts` `updater.ts`
- `src/main/updater/index.ts` `win-linux.ts` `mac.ts` `progress.ts`
- `src/preload/index.ts` `src/preload/index.d.ts`
- `src/renderer/index.html` `src/renderer/src/main.jsx` `src/renderer/src/api.ts` `src/renderer/src/utils/toUserMessage.ts`
- `src/renderer/src/App.jsx`（从 client 迁入并改数据访问）
- `tests/main/*.test.ts` `tests/renderer/*.test.ts` `tests/renderer/jsdomShims.ts`

**修改：** `package.json`、`.gitignore`、`gen-icons.js`（输出改到 `build/`）、`README.md`、`README_EN.md`、`.github/workflows/release.yml`

**删除（迁移完成后）：** `electron-main.js`、`preload.js`、`client/` 整个目录

---

## 任务 1：脚手架与构建骨架

**文件：**
- 修改：`package.json`
- 创建：`electron.vite.config.ts`、`tsconfig.json`、`tsconfig.node.json`、`tsconfig.web.json`、`vitest.config.ts`
- 创建最小占位：`src/main/index.ts`、`src/preload/index.ts`、`src/renderer/index.html`、`src/renderer/src/main.jsx`、`src/renderer/src/App.jsx`

- [ ] **步骤 1：重写 package.json**

```json
{
  "name": "env-switch",
  "version": "0.1.0",
  "description": "ENV 配置操作工具",
  "license": "MIT",
  "author": "EnvSwitch",
  "main": "./out/main/index.js",
  "scripts": {
    "dev": "electron-vite dev",
    "build": "npm run typecheck && electron-vite build",
    "start": "electron-vite preview",
    "typecheck": "npm run typecheck:node && npm run typecheck:web",
    "typecheck:node": "tsc --noEmit -p tsconfig.node.json --composite false",
    "typecheck:web": "tsc --noEmit -p tsconfig.web.json --composite false",
    "test": "vitest run",
    "test:watch": "vitest",
    "gen-icons": "node gen-icons.js",
    "build:win": "npm run gen-icons && npm run build && electron-builder --win --x64",
    "build:win-appimage": "npm run gen-icons && npm run build && electron-builder --linux --x64 -c.linux.target=AppImage",
    "build:mac": "npm run gen-icons && npm run build && electron-builder --mac --x64 --arm64",
    "build:linux": "npm run gen-icons && npm run build && electron-builder --linux --x64",
    "client": "npm run dev",
    "electron-dev": "npm run dev",
    "electron-build": "npm run build:win",
    "electron-build-mac": "npm run build:mac",
    "electron-build-linux": "npm run build:linux",
    "electron-build-linux-appimage": "npm run build:win-appimage"
  },
  "dependencies": {
    "chokidar": "^3.6.0",
    "electron-updater": "^6.8.9"
  },
  "devDependencies": {
    "@dnd-kit/core": "^6.3.1",
    "@dnd-kit/sortable": "^10.0.0",
    "@dnd-kit/utilities": "^3.2.2",
    "@types/node": "^22.10.2",
    "@types/react": "^19.2.14",
    "@types/react-dom": "^19.2.3",
    "@vitejs/plugin-react": "^6.0.1",
    "electron": "^43.2.0",
    "electron-builder": "^26.0.0",
    "electron-vite": "^6.0.0",
    "jsdom": "^26.0.0",
    "png-to-ico": "^3.0.1",
    "react": "^19.2.6",
    "react-dom": "^19.2.6",
    "sharp": "^0.35.0",
    "typescript": "^5.7.2",
    "vite": "^8.0.12",
    "vitest": "^5.1.2"
  }
}
```

说明：移除 `build` 字段（外置到 `electron-builder.yml`）；`client` 与 `electron-*` 保留为别名；React/dnd-kit 从 client 依赖并入根 devDependencies（渲染产物不需要运行时安装）。

- [ ] **步骤 2：创建 electron.vite.config.ts**

```ts
import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { input: { index: resolve(__dirname, 'src/main/index.ts') } } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts') } } }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: { alias: { '@': resolve(__dirname, 'src/renderer/src') } },
    plugins: [react()],
    build: {
      rollupOptions: { input: { index: resolve(__dirname, 'src/renderer/index.html') } }
    }
  }
})
```

- [ ] **步骤 3：创建 TS 配置**

`tsconfig.json`：
```json
{ "files": [], "references": [{ "path": "./tsconfig.node.json" }, { "path": "./tsconfig.web.json" }] }
```

`tsconfig.node.json`：
```json
{
  "compilerOptions": {
    "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler",
    "strict": true, "esModuleInterop": true, "skipLibCheck": true,
    "types": ["node"], "noEmit": true, "resolveJsonModule": true
  },
  "include": ["src/main/**/*.ts", "src/preload/**/*.ts", "src/shared/**/*.ts", "tests/main/**/*.ts", "electron.vite.config.ts", "vitest.config.ts"]
}
```

`tsconfig.web.json`：
```json
{
  "compilerOptions": {
    "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler",
    "jsx": "react-jsx", "allowJs": true, "checkJs": false,
    "strict": true, "esModuleInterop": true, "skipLibCheck": true,
    "types": ["vite/client"], "noEmit": true
  },
  "include": ["src/renderer/**/*.jsx", "src/renderer/**/*.js", "src/preload/**/*.d.ts", "src/shared/**/*.ts"]
}
```

- [ ] **步骤 4：创建 vitest.config.ts**

```ts
import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

export default defineConfig({
  resolve: { alias: { '@': resolve(__dirname, 'src/renderer/src') } },
  test: {
    environment: 'node',
    include: ['tests/main/**/*.test.ts'],
    environmentMatchGlobs: [['tests/renderer/**', 'jsdom']],
    setupFiles: ['tests/renderer/jsdomShims.ts']
  }
})
```

- [ ] **步骤 5：创建最小占位入口**

`src/renderer/index.html`：
```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>EnvSwitch</title>
  </head>
  <body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body>
</html>
```

`src/renderer/src/main.jsx`：
```jsx
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
createRoot(document.getElementById('root')).render(<App />)
```

`src/renderer/src/App.jsx`：`export default function App() { return <div>EnvSwitch</div> }`

`src/main/index.ts`：`console.log('[Main] bootstrap')`（占位，任务 8 替换）

`src/preload/index.ts`：`export {}`（占位，任务 7 替换）

- [ ] **步骤 6：安装依赖并验证构建**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
cd /home/arthur/www/env-switch
npm install
npm run build
```

预期：`npm run build` 输出 `out/main/index.js`、`out/preload/index.js`、`out/renderer/index.html`，无错误。

- [ ] **步骤 7：Commit**

```bash
git add package.json package-lock.json electron.vite.config.ts tsconfig.json tsconfig.node.json tsconfig.web.json vitest.config.ts src/ .gitignore
git commit -m "build: scaffold electron-vite three-process structure"
```

---

## 任务 2：共享类型与数据层

**文件：**
- 创建：`src/shared/types.ts`、`src/main/store/data.ts`
- 测试：`tests/main/data.test.ts`

- [ ] **步骤 1：编写失败测试**

```ts
// tests/main/data.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/envswitch-test' } }))

describe('createDataStore', () => {
  it('returns empty projects when data file missing', async () => {
    const fs = await import('node:fs')
    vi.spyOn(fs, 'existsSync').mockReturnValue(false)
    const { createDataStore } = await import('../../src/main/store/data')
    const store = createDataStore('/tmp/envswitch-test/data/data.json')
    expect(store.load()).toEqual({ projects: [] })
  })

  it('round-trips data through save and load', async () => {
    const fs = await import('node:fs')
    const mem = new Map<string, string>()
    vi.spyOn(fs, 'existsSync').mockImplementation((p) => mem.has(String(p)))
    vi.spyOn(fs, 'readFileSync').mockImplementation((p) => mem.get(String(p)) ?? '')
    vi.spyOn(fs, 'writeFileSync').mockImplementation((p, d) => { mem.set(String(p), String(d)) })
    const { createDataStore } = await import('../../src/main/store/data')
    const store = createDataStore('/tmp/envswitch-test/data/data.json')
    const data = { projects: [{ id: '1', name: 'demo', dir: '/repo' }], wslPollInterval: 5000 }
    store.save(data)
    expect(store.load()).toEqual(data)
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/main/data.test.ts
```

预期：FAIL（`createDataStore` 不存在）。

- [ ] **步骤 3：实现共享类型**

```ts
// src/shared/types.ts
export interface Project {
  id: string
  name: string
  dir: string
  activeEnvFile?: string
}

export interface ProjectView {
  id: string
  name: string
  dir: string
  appName: string
  appEnv: string
  envFiles: string[]
  activeEnvFile: string
  allEnvVars?: Record<string, string>
}

export interface Settings {
  wslPollInterval: number
}

export interface AppData {
  projects: Project[]
  wslPollInterval?: number
}

export const IPC_CHANNELS = {
  PROJECT_LIST: 'project:list',
  PROJECT_GET: 'project:get',
  PROJECT_CREATE: 'project:create',
  PROJECT_DELETE: 'project:delete',
  PROJECT_REORDER: 'project:reorder',
  PROJECT_SWITCH: 'project:switch',
  PROJECT_ENV_FILE: 'project:envFile',
  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',
  APP_GET_INFO: 'app:get-info',
  APP_SELECT_FOLDER: 'app:select-folder',
  APP_OPEN_EXTERNAL: 'app:openExternal',
  UPDATE_CHECK: 'update:check',
  UPDATE_DOWNLOAD: 'update:download',
  UPDATE_START: 'update:start'
} as const

export const EVENTS = {
  ENV_CHANGED: 'env:changed',
  ENV_CHECKING: 'env:checking',
  ENV_CHECKED: 'env:checked',
  UPDATE_EVENT: 'update-event'
} as const
```

- [ ] **步骤 4：实现 data store**

```ts
// src/main/store/data.ts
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
```

- [ ] **步骤 5：运行测试验证通过**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/main/data.test.ts
```

预期：PASS（2 用例）。

- [ ] **步骤 6：Commit**

```bash
git add src/shared/types.ts src/main/store/data.ts tests/main/data.test.ts
git commit -m "feat: add shared types and data store"
```

---

## 任务 3：日志与 env 纯函数服务

**文件：**
- 创建：`src/main/logger.ts`、`src/main/services/env.ts`
- 测试：`tests/main/env.test.ts`

- [ ] **步骤 1：编写失败测试**

```ts
// tests/main/env.test.ts
import { describe, it, expect, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/envswitch-test' } }))

describe('env services', () => {
  it('isWslPath recognizes UNC wsl paths', async () => {
    const { isWslPath, parseWslPath } = await import('../../src/main/services/env')
    expect(isWslPath('\\\\wsl.localhost\\Ubuntu\\home\\me\\repo')).toBe(true)
    expect(parseWslPath('\\\\wsl$\\Ubuntu\\home\\me\\repo')).toEqual({ distro: 'Ubuntu', linuxPath: '/home/me/repo' })
    expect(isWslPath('/home/me/repo')).toBe(false)
  })

  it('parseEnvFileNames filters .env.xxx and excludes .env.example', async () => {
    const { parseEnvFileNames } = await import('../../src/main/services/env')
    expect(parseEnvFileNames('/p/.env.dev\n/p/.env.example\n/p/.env\n')).toEqual(['.env.dev'])
  })

  it('parseEnvFile strips quotes and skips comments', async () => {
    const fs = await import('node:fs')
    vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    vi.spyOn(fs, 'readFileSync').mockReturnValue('# comment\nAPP_NAME="demo"\nAPP_ENV=dev\nINVALID\n')
    const { parseEnvFile } = await import('../../src/main/services/env')
    expect(parseEnvFile('/p/.env')).toEqual({ APP_NAME: 'demo', APP_ENV: 'dev' })
  })

  it('getActiveEnvFile matches by md5 and uses stored name to break ties', async () => {
    const fs = await import('node:fs')
    vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    vi.spyOn(fs, 'readFileSync').mockImplementation((p) => {
      if (String(p).endsWith('/.env')) return 'A=1'
      if (String(p).endsWith('.env.a')) return 'A=1'
      if (String(p).endsWith('.env.b')) return 'A=1'
      return ''
    })
    const { getActiveEnvFile } = await import('../../src/main/services/env')
    const load = vi.fn(() => ({ projects: [{ id: '1', name: 'p', dir: '/p', activeEnvFile: '.env.b' }] }))
    expect(getActiveEnvFile('/p', ['.env.a', '.env.b'], load)).toBe('.env.b')
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/main/env.test.ts
```

预期：FAIL（模块不存在）。

- [ ] **步骤 3：实现 logger.ts**

```ts
// src/main/logger.ts
import fs from 'node:fs'
import path from 'node:path'
import { dialog } from 'electron'

export function createLogger(logDir: string) {
  const logFile = path.join(logDir, 'main.log')
  function fmt(args: unknown[]): string {
    return args.map((a) => {
      if (typeof a === 'string') return a
      if (a instanceof Error) return a.stack || a.message
      try { return JSON.stringify(a) } catch { return String(a) }
    }).join(' ')
  }
  function log(message: string): void {
    console.log(`[Main] ${message}`)
    try {
      if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true })
      fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${message}\n`)
    } catch { /* 日志写入失败不阻塞主流程 */ }
  }
  function logErr(tag: string, ...args: unknown[]): void {
    log(`[${tag}] ${fmt(args)}`)
  }
  function showFatal(title: string, detail: string): void {
    logErr('FATAL', `${title}: ${detail}`)
    try { dialog.showErrorBox(`EnvSwitch 启动失败 - ${title}`, detail) } catch { /* ignore */ }
  }
  function isUpdateRelatedError(reason: unknown): boolean {
    const msg = (reason && (reason as Error).message) || String(reason)
    return /Cannot download|net::|ERR_UPDATER|Update check failed|electron-updater|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ECONNRESET|status\s*\d{3}/i.test(msg)
  }
  return { log, logErr, showFatal, isUpdateRelatedError, logFile }
}

export type Logger = ReturnType<typeof createLogger>
```

- [ ] **步骤 4：实现 env.ts（从 electron-main.js 142-242 迁入，改为依赖注入）**

```ts
// src/main/services/env.ts
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execSync } from 'node:child_process'
import type { AppData } from '../../shared/types'

export function parseWslPath(windowsPath: string): { distro: string; linuxPath: string } | null {
  const match = windowsPath.match(/^\\\\wsl(?:\.localhost)?\\([^\\]+)\\(.+)$/i)
  if (!match) return null
  return { distro: match[1], linuxPath: '/' + match[2].replace(/\\/g, '/') }
}

export function isWslPath(filePath: string): boolean {
  return parseWslPath(filePath) !== null
}

export function wslCopyFile(sourcePath: string, targetPath: string): void {
  const source = parseWslPath(sourcePath)
  const target = parseWslPath(targetPath)
  if (!source || !target || source.distro !== target.distro) throw new Error('无法解析 WSL 路径')
  execSync(`wsl.exe -d ${source.distro} cp "${source.linuxPath}" "${target.linuxPath}"`, { stdio: 'pipe', timeout: 5000 })
}

export function wslListEnvFilesCmd(distro: string, linuxPath: string): string {
  return `wsl.exe -d ${distro} sh -c "ls -1a ${linuxPath}/.env.* 2>/dev/null || true"`
}

export function parseEnvFileNames(stdout: string): string[] {
  if (!stdout) return []
  return String(stdout).split('\n')
    .map((f) => f.trim().split('/').pop() ?? '')
    .filter((f) => f && f.startsWith('.env.') && f !== '.env.example')
}

export function readRawFile(fp: string): string {
  try { return fs.readFileSync(fp, 'utf-8') } catch { return '' }
}

export function md5(content: string): string {
  return crypto.createHash('md5').update(content).digest('hex')
}

export function getActiveEnvFile(projectDir: string, envFiles: string[], load: () => AppData): string {
  if (!envFiles || envFiles.length === 0) return ''
  const envHash = md5(readRawFile(path.join(projectDir, '.env')))
  const matches = envFiles.filter((f) => md5(readRawFile(path.join(projectDir, f))) === envHash)
  if (matches.length === 0) return ''
  if (matches.length === 1) return matches[0]
  const stored = (load().projects || []).find((p) => p.dir === projectDir)?.activeEnvFile || ''
  if (stored && matches.includes(stored)) return stored
  return matches[0]
}

export function parseEnvFile(filePath: string): Record<string, string> {
  const result: Record<string, string> = {}
  try {
    if (!fs.existsSync(filePath)) return result
    const lines = fs.readFileSync(filePath, 'utf-8').split('\n')
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eqIdx = trimmed.indexOf('=')
      if (eqIdx === -1) continue
      const key = trimmed.substring(0, eqIdx).trim()
      let value = trimmed.substring(eqIdx + 1).trim()
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1)
      }
      result[key] = value
    }
  } catch { /* 解析失败返回已解析部分 */ }
  return result
}

export function hashStr(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) { h = (h << 5) - h + s.charCodeAt(i); h |= 0 }
  return h
}
```

- [ ] **步骤 5：运行测试验证通过**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/main/env.test.ts
```

预期：PASS（4 用例）。

- [ ] **步骤 6：Commit**

```bash
git add src/main/logger.ts src/main/services/env.ts tests/main/env.test.ts
git commit -m "feat: add logger and env pure functions"
```

---

## 任务 4：项目服务（查询/切换/视图）

**文件：**
- 创建：`src/main/services/project.ts`
- 测试：`tests/main/project.test.ts`

- [ ] **步骤 1：编写失败测试**

```ts
// tests/main/project.test.ts
import { describe, it, expect, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/envswitch-test' } }))

describe('project service', () => {
  it('buildProjectView includes allEnvVars only when requested', async () => {
    const fs = await import('node:fs')
    vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    vi.spyOn(fs, 'readdirSync').mockReturnValue(['.env.dev', '.env.example'] as never)
    vi.spyOn(fs, 'readFileSync').mockImplementation((p) => String(p).endsWith('/.env') || String(p).endsWith('.env.dev') ? 'APP_NAME=demo\nAPP_ENV=dev' : '')
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService({
      load: () => ({ projects: [{ id: '1', name: 'demo', dir: '/p' }] }),
      log: vi.fn(), logErr: vi.fn(), emit: vi.fn()
    })
    const base = svc.buildProjectView({ id: '1', name: 'demo', dir: '/p' }, false)
    expect(base).not.toHaveProperty('allEnvVars')
    expect(base.envFiles).toEqual(['.env.dev'])
    expect(base.appName).toBe('demo')
    const detail = svc.buildProjectView({ id: '1', name: 'demo', dir: '/p' }, true)
    expect(detail.allEnvVars).toEqual({ APP_NAME: 'demo', APP_ENV: 'dev' })
  })

  it('switchProject copies local env file and emits env:changed', async () => {
    const fs = await import('node:fs')
    const writes = new Map<string, string>()
    vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    vi.spyOn(fs, 'readFileSync').mockReturnValue('APP_ENV=prod')
    vi.spyOn(fs, 'writeFileSync').mockImplementation((p, d) => { writes.set(String(p), String(d)) })
    vi.spyOn(fs, 'chmodSync').mockImplementation(() => {})
    const save = vi.fn()
    const emit = vi.fn()
    const { createProjectService } = await import('../../src/main/services/project')
    const svc = createProjectService({
      load: () => ({ projects: [{ id: '1', name: 'demo', dir: '/p' }] }),
      save, log: vi.fn(), logErr: vi.fn(), emit
    })
    const result = svc.switchProject('1', '.env.prod')
    expect(writes.get('/p/.env')).toBe('APP_ENV=prod')
    expect(save).toHaveBeenCalled()
    expect(emit).toHaveBeenCalledWith('env:changed', expect.objectContaining({ projectId: '1' }))
    expect(result.success).toBe(true)
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/main/project.test.ts
```

预期：FAIL（模块不存在）。

- [ ] **步骤 3：实现 project.ts（从 electron-main.js 251-319, 696-754 迁入）**

```ts
// src/main/services/project.ts
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import type { Project, ProjectView, AppData } from '../../shared/types'
import type { Logger } from '../logger'
import { isWslPath, wslCopyFile, parseEnvFile, getActiveEnvFile, parseEnvFileNames, wslListEnvFilesCmd } from './env'

export interface ProjectServiceDeps {
  load: () => AppData
  save: (data: AppData) => void
  log: Logger['log']
  logErr: Logger['logErr']
  emit: (event: string, payload: unknown) => void
}

export interface ProjectService {
  getProjectInfo(projectDir: string): Omit<ProjectView, 'id' | 'name' | 'dir'> & { allEnvVars: Record<string, string> }
  buildProjectView(project: Project, includeAllEnvVars: boolean): ProjectView
  switchProject(id: string, envFileName: string): { success: true; projectId: string } & ProjectView
  emitEnvChanged(projectId: string, projectDir: string): void
}

export function createProjectService(deps: ProjectServiceDeps): ProjectService {
  const { load, save, log, logErr, emit } = deps

  function getProjectInfo(projectDir: string) {
    const envVars = parseEnvFile(path.join(projectDir, '.env'))
    let envFiles: string[] = []
    try {
      if (isWslPath(projectDir)) {
        const parsed = /(^\\\\wsl(?:\.localhost)?\\([^\\]+)\\(.+)$)/i.exec(projectDir)
        if (parsed) {
          const output = execSync(wslListEnvFilesCmd(parsed[2], '/' + parsed[3].replace(/\\/g, '/')), { encoding: 'utf-8', timeout: 5000 }).trim()
          envFiles = parseEnvFileNames(output)
        }
      } else if (fs.existsSync(projectDir)) {
        envFiles = fs.readdirSync(projectDir).filter((f) => f.startsWith('.env.') && f !== '.env.example')
      }
    } catch (e) {
      logErr('PROJECT', '获取项目信息失败', e)
      envFiles = []
    }
    return {
      appName: envVars['APP_NAME'] || '',
      appEnv: envVars['APP_ENV'] || '',
      allEnvVars: envVars,
      envFiles,
      activeEnvFile: getActiveEnvFile(projectDir, envFiles, load)
    }
  }

  function buildProjectView(project: Project, includeAllEnvVars: boolean): ProjectView {
    const info = getProjectInfo(project.dir)
    const view: ProjectView = {
      id: project.id, name: project.name, dir: project.dir,
      appName: info.appName, appEnv: info.appEnv,
      envFiles: info.envFiles, activeEnvFile: info.activeEnvFile
    }
    if (includeAllEnvVars) view.allEnvVars = info.allEnvVars
    return view
  }

  function emitEnvChanged(projectId: string, projectDir: string): void {
    const info = getProjectInfo(projectDir)
    emit('env:changed', { projectId, ...info })
    log(`[PROJECT] env-changed ${projectId}`)
  }

  function switchProject(id: string, envFileName: string): { success: true; projectId: string } & ProjectView {
    const data = load()
    const project = data.projects.find((p) => p.id === id)
    if (!project) throw new Error('项目不存在')
    const sourcePath = path.join(project.dir, envFileName)
    const targetPath = path.join(project.dir, '.env')
    if (!fs.existsSync(sourcePath)) throw new Error(`${envFileName} 文件不存在`)
    try {
      if (isWslPath(project.dir)) {
        wslCopyFile(sourcePath, targetPath)
      } else {
        const content = fs.readFileSync(sourcePath, 'utf-8')
        if (fs.existsSync(targetPath)) { try { fs.chmodSync(targetPath, 0o666) } catch { /* ignore */ } }
        fs.writeFileSync(targetPath, content, 'utf-8')
        try { fs.chmodSync(targetPath, 0o666) } catch { /* ignore */ }
      }
      project.activeEnvFile = envFileName
      save(data)
      emitEnvChanged(id, project.dir)
      log(`[PROJECT] 环境切换成功 ${id} -> ${envFileName}`)
      return { success: true, projectId: id, ...buildProjectView(project, false) }
    } catch (e) {
      logErr('PROJECT', '环境切换失败', id, envFileName, e)
      throw new Error('切换失败: ' + (e instanceof Error ? e.message : String(e)))
    }
  }

  return { getProjectInfo, buildProjectView, switchProject, emitEnvChanged }
}
```

注意：`Logger` 类型来自 `../logger`，`Project/ProjectView/AppData` 来自 `../../shared/types`，已在代码顶部正确导入。

- [ ] **步骤 4：运行测试验证通过**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/main/project.test.ts
```

预期：PASS（2 用例）。

- [ ] **步骤 5：Commit**

```bash
git add src/main/services/project.ts tests/main/project.test.ts
git commit -m "feat: add project service with switch and view"
```

---

## 任务 5：文件监控服务

**文件：**
- 创建：`src/main/services/watcher.ts`
- 测试：`tests/main/watcher.test.ts`

- [ ] **步骤 1：编写失败测试**

```ts
// tests/main/watcher.test.ts
import { describe, it, expect, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/envswitch-test' } }))

describe('watcher manager', () => {
  it('setup and close are idempotent per project', async () => {
    const chokidar = await import('chokidar')
    const close = vi.fn()
    vi.spyOn(chokidar, 'watch').mockReturnValue({ on: vi.fn().mockReturnThis(), close } as never)
    const { createWatcherManager } = await import('../../src/main/services/watcher')
    const mgr = createWatcherManager({ log: vi.fn(), logErr: vi.fn(), emit: vi.fn(), getPollInterval: () => 10000 })
    mgr.setup('p1', '/local/repo')
    mgr.setup('p1', '/local/repo')
    expect(chokidar.watch).toHaveBeenCalledTimes(2)
    mgr.close('p1')
    expect(close).toHaveBeenCalled()
    mgr.close('p1')
    expect(mgr.size).toBe(0)
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/main/watcher.test.ts
```

预期：FAIL（模块不存在）。

- [ ] **步骤 3：实现 watcher.ts（从 electron-main.js 336-558 迁入，emit 注入）**

```ts
// src/main/services/watcher.ts
import fs from 'node:fs'
import path from 'node:path'
import chokidar from 'chokidar'
import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import type { Logger } from '../logger'
import type { Project } from '../../shared/types'
import { isWslPath, parseWslPath, wslListEnvFilesCmd, parseEnvFileNames, readRawFile, md5, hashStr } from './env'

const execAsync = promisify(exec)

export interface WatcherDeps {
  log: Logger['log']
  logErr: Logger['logErr']
  emit: (event: string, payload: unknown) => void
  getPollInterval: () => number
}

export interface WatcherManager {
  setup(projectId: string, projectDir: string): void
  close(projectId: string): void
  closeAll(): void
  rebuildWsl(projects: Project[]): void
  readonly size: number
}

export function createWatcherManager(deps: WatcherDeps): WatcherManager {
  const { log, logErr, emit, getPollInterval } = deps
  const watchers = new Map<string, { close: () => void; _dirWatcher?: { close: () => void } }>()

  function close(projectId: string): void {
    const w = watchers.get(projectId)
    if (!w) return
    try { w.close() } catch { /* ignore */ }
    if (w._dirWatcher) { try { w._dirWatcher.close() } catch { /* ignore */ } }
    watchers.delete(projectId)
  }

  function setupWslPoller(projectId: string, projectDir: string, parsed: NonNullable<ReturnType<typeof parseWslPath>>): void {
    const interval = getPollInterval()
    async function snapshot(): Promise<Record<string, string> | null> {
      try {
        const { stdout } = await execAsync(wslListEnvFilesCmd(parsed.distro, parsed.linuxPath), {
          encoding: 'utf-8', timeout: 8000, maxBuffer: 1024 * 1024, windowsHide: true
        })
        const files = parseEnvFileNames(stdout)
        const map: Record<string, string> = {}
        for (const f of ['.env', ...files]) {
          const content = readRawFile(path.join(projectDir, f))
          map[f] = content === '' ? '__missing__' : md5(content)
        }
        return map
      } catch (e) {
        logErr('WATCHER', 'WSL 列举失败', projectDir, e)
        return null
      }
    }
    let prev: Record<string, string> | null = null
    let stopped = false
    let inFlight = false
    function endCheck(): void {
      setTimeout(() => emit('env:checked', { projectId }), 500)
    }
    async function runCheck(): Promise<void> {
      if (stopped || inFlight) return
      inFlight = true
      emit('env:checking', { projectId })
      const snap = await snapshot()
      if (snap === null) { inFlight = false; endCheck(); return }
      try {
        if (prev === null) { prev = snap; return }
        const keysA = Object.keys(prev).sort().join(',')
        const keysB = Object.keys(snap).sort().join(',')
        let changed = keysA !== keysB
        if (!changed) for (const k of Object.keys(snap)) if (prev[k] !== snap[k]) { changed = true; break }
        if (changed) { prev = snap; log(`[WATCHER] WSL env 变更 ${projectId}`); emit('env:changed', { projectId }) }
      } finally { inFlight = false; endCheck() }
    }
    const jitter = Math.abs(hashStr(projectId)) % Math.max(1000, interval || 5000)
    let timer: NodeJS.Timeout | null = null
    const starter = setTimeout(() => { timer = setInterval(() => { void runCheck() }, interval) }, jitter)
    watchers.set(projectId, { close() { stopped = true; clearTimeout(starter); if (timer) clearInterval(timer) } })
  }

  function setup(projectId: string, projectDir: string): void {
    close(projectId)
    if (isWslPath(projectDir)) {
      const parsed = parseWslPath(projectDir)
      if (parsed) setupWslPoller(projectId, projectDir, parsed)
      return
    }
    const envPath = path.join(projectDir, '.env')
    try {
      if (fs.existsSync(envPath) && fs.statSync(envPath).isDirectory()) return
    } catch { return }
    const watcher = chokidar.watch(envPath, { persistent: true, ignoreInitial: true })
    watcher.on('change', () => emit('env:changed', { projectId }))
    watcher.on('error', (err) => logErr('WATCHER', '监控错误', projectDir, err.message))
    const dirWatcher = chokidar.watch(path.join(projectDir, '.env.*'), { persistent: true, ignoreInitial: true })
    dirWatcher.on('add', () => emit('env:changed', { projectId }))
    dirWatcher.on('unlink', () => emit('env:changed', { projectId }))
    dirWatcher.on('error', (err) => logErr('WATCHER', '目录监控错误', projectDir, err.message))
    const entry = { close: () => watcher.close(), _dirWatcher: dirWatcher }
    watchers.set(projectId, entry)
  }

  return {
    setup,
    close,
    closeAll() { for (const id of [...watchers.keys()]) close(id) },
    rebuildWsl(projects) { for (const p of projects) if (isWslPath(p.dir)) setup(p.id, p.dir) },
    get size() { return watchers.size }
  }
}
```

注意：watcher 只 emit `{ projectId }`，渲染层收到后调用 `project:get` 重算（任务 9 适配），与旧版 emit 全量信息的差异在渲染层消化。

- [ ] **步骤 4：运行测试验证通过**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/main/watcher.test.ts
```

预期：PASS（1 用例）。

- [ ] **步骤 5：Commit**

```bash
git add src/main/services/watcher.ts tests/main/watcher.test.ts
git commit -m "feat: add file watcher service"
```

---

## 任务 6：更新器模块

**文件：**
- 创建：`src/main/updater/progress.ts`、`index.ts`、`win-linux.ts`、`mac.ts`
- 测试：`tests/main/updater.test.ts`

- [ ] **步骤 1：编写失败测试**

```ts
// tests/main/updater.test.ts
import { describe, it, expect, vi } from 'vitest'

describe('updater helpers', () => {
  it('cmpVersion compares semver-like strings', async () => {
    const { cmpVersion } = await import('../../src/main/updater/progress')
    expect(cmpVersion('1.2.3', '1.2.2')).toBe(1)
    expect(cmpVersion('v1.2.3', '1.2.3')).toBe(0)
    expect(cmpVersion('1.2', '1.2.1')).toBe(-1)
  })

  it('createProgress emits through injected send and guards re-entry', async () => {
    const { createProgress } = await import('../../src/main/updater/progress')
    const send = vi.fn()
    const p = createProgress(send)
    p.send({ type: 'checking' })
    expect(send).toHaveBeenCalledWith({ type: 'checking' })
    expect(p.claim('check')).toBe(true)
    expect(p.claim('check')).toBe(false)
    p.release('check')
    expect(p.claim('check')).toBe(true)
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/main/updater.test.ts
```

预期：FAIL（模块不存在）。

- [ ] **步骤 3：实现 progress.ts**

```ts
// src/main/updater/progress.ts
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
```

- [ ] **步骤 4：实现 win-linux.ts（从 electron-main.js 924-1246 原样迁移）**

迁移规则：保留全部逻辑（`httpsGetJson`、`downloadFile`、`cmpVersion` 改用 `progress.ts` 导出、20s 超时、防重入、deb 手动下载、AppImage 后台替换脚本、electron-updater 事件转发与 feedURL）。把 `ipcMain.handle('app:check-updates'|'app:download-update'|'app:start-update', fn)` 改为导出 `registerWinLinuxUpdater({ ipcMain, app, log, logErr, send, progress, isAppImage })`，内部注册通道改为 `IPC_CHANNELS.UPDATE_CHECK` / `UPDATE_DOWNLOAD` / `UPDATE_START`（从 `../../shared/types` 导入，值分别为 `update:check` / `update:download` / `update:start`）；`send` 用注入的 `progress.send`；`isChecking`/`isDownloading` 用 `progress.claim('check')`/`claim('download')` + `release`。所有 `mainWindow.webContents.send` 改为 `send(...)`。保持 `LINUX_RELEASES_URL`、`GH_OWNER`、`GH_REPO` 常量。

- [ ] **步骤 5：实现 mac.ts（从 electron-main.js 1253-1429 原样迁移）**

迁移规则：保留 `fetchLatestRelease`、`httpsGetJson`、`downloadFile`、`ditto` 解压、`.app` 匹配、后台 install.sh（含 `osascript` 提权兜底与 `xattr` 去隔离）、20s 超时、防重入。导出 `registerMacUpdater({ ipcMain, app, log, logErr, send, progress })`，通道用 `IPC_CHANNELS.UPDATE_CHECK` / `UPDATE_DOWNLOAD` / `UPDATE_START`，同样用 `progress.claim/release` 替换 `isChecking`/`isDownloading`。

- [ ] **步骤 6：实现 index.ts（平台分流，从 electron-main.js 859-915 迁移）**

```ts
// src/main/updater/index.ts
import type { IpcMain, App } from 'electron'
import type { Logger } from '../logger'
import { createProgress, type UpdateEvent } from './progress'
import { registerWinLinuxUpdater } from './win-linux'
import { registerMacUpdater } from './mac'

export interface UpdaterDeps {
  ipcMain: IpcMain
  app: App
  log: Logger['log']
  logErr: Logger['logErr']
  send: (e: UpdateEvent) => void
  getInfoPayload: () => Record<string, unknown>
}

export function registerUpdater(deps: UpdaterDeps): void {
  const { ipcMain, app, log, send } = deps
  const progress = createProgress(send)
  // 注意：app:get-info 由 ipc/app.ts 的 registerAppIpc 统一注册，此处不重复注册。
  // getInfoPayload 保留在 deps 中仅为接口对称，可移除。

  if (!app.isPackaged) {
    log('[UPDATE] 开发模式：跳过真实更新检查')
    ipcMain.handle('update:check', () => send({ type: 'error', message: 'Running in dev mode. Auto-update only works in packaged builds.' }))
    ipcMain.handle('update:download', () => {})
    ipcMain.handle('update:start', () => {})
    return
  }

  const common = { ipcMain, app, log, logErr: deps.logErr, send: progress.send, progress }
  if (process.platform === 'darwin') {
    registerMacUpdater(common)
  } else if (process.platform === 'linux') {
    registerWinLinuxUpdater({ ...common, isAppImage: !!process.env.APPIMAGE })
  } else {
    registerWinLinuxUpdater({ ...common, isAppImage: false })
  }
}
```

- [ ] **步骤 7：运行测试验证通过**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/main/updater.test.ts
```

预期：PASS（2 用例）。

- [ ] **步骤 8：Commit**

```bash
git add src/main/updater tests/main/updater.test.ts
git commit -m "feat: port platform-specific updaters"
```

---

## 任务 7：IPC 层与 preload 桥

**文件：**
- 创建：`src/main/ipc/index.ts` `projects.ts` `settings.ts` `app.ts` `updater.ts`
- 创建：`src/preload/index.ts` `src/preload/index.d.ts`
- 测试：`tests/main/ipc.test.ts`

- [ ] **步骤 1：编写失败测试**

```ts
// tests/main/ipc.test.ts
import { describe, it, expect, vi } from 'vitest'

const handlers = new Map<string, (...args: any[]) => any>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => { handlers.set(ch, fn) } },
  dialog: { showOpenDialog: vi.fn() },
  shell: { openExternal: vi.fn() },
  app: { getVersion: () => '0.1.0', isPackaged: false, getPath: () => '/tmp' }
}))

describe('project IPC handlers', () => {
  it('registers project:list and returns views', async () => {
    const { registerProjectIpc } = await import('../../src/main/ipc/projects')
    const project = { id: '1', name: 'demo', dir: '/p' }
    const view = { ...project, appName: '', appEnv: '', envFiles: [], activeEnvFile: '' }
    registerProjectIpc({
      ipcMain: (await import('electron')).ipcMain,
      store: { load: () => ({ projects: [project] }), save: vi.fn(), filePath: '/tmp/data.json' },
      projects: { buildProjectView: () => view, getProjectInfo: vi.fn(), switchProject: vi.fn(), emitEnvChanged: vi.fn() },
      setupWatcher: vi.fn(),
      closeWatcher: vi.fn()
    } as never)
    expect(handlers.has('project:list')).toBe(true)
    expect(await handlers.get('project:list')!()).toEqual([view])
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/main/ipc.test.ts
```

预期：FAIL（模块不存在）。

- [ ] **步骤 3：实现 ipc/projects.ts**

```ts
// src/main/ipc/projects.ts
import type { IpcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/types'
import type { ProjectService } from '../services/project'
import type { DataStore } from '../store/data'
import type { Project, ProjectView } from '../../shared/types'

export interface ProjectIpcDeps {
  ipcMain: IpcMain
  store: DataStore
  projects: ProjectService
  setupWatcher: (id: string, dir: string) => void
  closeWatcher: (id: string) => void
}

export function registerProjectIpc(deps: ProjectIpcDeps): void {
  const { ipcMain, store, projects, setupWatcher, closeWatcher } = deps
  const h = (ch: string, fn: (...args: any[]) => unknown) => ipcMain.handle(ch, fn)

  h(IPC_CHANNELS.PROJECT_LIST, () => {
    const data = store.load()
    return data.projects.map((p) => projects.buildProjectView(p, false))
  })

  h(IPC_CHANNELS.PROJECT_GET, (_e, id: string) => {
    const p = store.load().projects.find((x) => x.id === id)
    if (!p) throw new Error('项目不存在')
    return projects.buildProjectView(p, true)
  })

  h(IPC_CHANNELS.PROJECT_CREATE, (_e, dir: string) => {
    if (!dir) throw new Error('请提供项目目录')
    const fs = require('node:fs') as typeof import('node:fs')
    const path = require('node:path') as typeof import('node:path')
    const { isWslPath } = require('../services/env') as typeof import('../services/env')
    const normalized = isWslPath(dir) ? dir : path.resolve(dir)
    // 目录存在性校验（本地 fs / WSL wsl.exe）从原文件 622-639 迁入
    let exists: boolean
    if (isWslPath(normalized)) {
      const m = /^\\\\wsl(?:\.localhost)?\\([^\\]+)\\(.+)$/i.exec(normalized)
      try {
        exists = m && require('node:child_process').execSync(`wsl.exe -d ${m[1]} test -d "${'/' + m[2].replace(/\\/g, '/')}" && echo OK || echo NO`, { encoding: 'utf-8', timeout: 5000 }).trim() === 'OK'
      } catch { exists = false }
    } else {
      exists = fs.existsSync(normalized)
    }
    if (!exists) throw new Error('目录不存在')
    const data = store.load()
    if (data.projects.find((p) => p.dir.toLowerCase() === normalized.toLowerCase())) throw new Error('该项目已添加')
    const project: Project = { id: Date.now().toString(), name: path.basename(normalized), dir: normalized }
    data.projects.push(project)
    store.save(data)
    setupWatcher(project.id, project.dir)
    return projects.buildProjectView(project, false)
  })

  h(IPC_CHANNELS.PROJECT_DELETE, (_e, id: string) => {
    const data = store.load()
    const idx = data.projects.findIndex((p) => p.id === id)
    if (idx === -1) throw new Error('项目不存在')
    closeWatcher(id)
    data.projects.splice(idx, 1)
    store.save(data)
    return { success: true }
  })

  h(IPC_CHANNELS.PROJECT_REORDER, (_e, ids: string[]) => {
    if (!Array.isArray(ids)) throw new Error('请提供 ids 数组')
    const data = store.load()
    const ordered = ids.map((id) => data.projects.find((p) => p.id === id)).filter(Boolean) as Project[]
    const remaining = data.projects.filter((p) => !ids.includes(p.id))
    data.projects = [...ordered, ...remaining]
    store.save(data)
    return { success: true }
  })

  h(IPC_CHANNELS.PROJECT_SWITCH, (_e, { id, envFileName }: { id: string; envFileName: string }) => {
    if (!envFileName) throw new Error('请提供 env 文件名')
    return projects.switchProject(id, envFileName)
  })

  h(IPC_CHANNELS.PROJECT_ENV_FILE, (_e, { id, fileName }: { id: string; fileName: string }) => {
    const path = require('node:path') as typeof import('node:path')
    const { parseEnvFile } = require('../services/env') as typeof import('../services/env')
    const p = store.load().projects.find((x) => x.id === id)
    if (!p) throw new Error('项目不存在')
    const fp = path.join(p.dir, fileName)
    if (!require('node:fs').existsSync(fp)) throw new Error('文件不存在')
    return { fileName, vars: parseEnvFile(fp) }
  })
}
```

注意：测试断言中 `registerProjectIpc` 需要接受简化依赖。实现时把测试里传的 `{ ipcMain, list, get }` 改为完整 `ProjectIpcDeps`（store/projects/setupWatcher/closeWatcher 用 mock），测试相应调整。上面代码块为生产实现，测试会在步骤 1 按此接口写。

- [ ] **步骤 4：实现 ipc/settings.ts**

```ts
// src/main/ipc/settings.ts
import type { IpcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/types'
import type { DataStore } from '../store/data'
import type { WatcherManager } from '../services/watcher'

export function registerSettingsIpc(deps: {
  ipcMain: IpcMain
  store: DataStore
  watchers: WatcherManager
  getPollInterval: () => number
  setPollInterval: (v: number) => void
}): void {
  const { ipcMain, store, watchers, getPollInterval, setPollInterval } = deps
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => ({ wslPollInterval: getPollInterval() }))
  ipcMain.handle(IPC_CHANNELS.SETTINGS_SET, (_e, raw: unknown) => {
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
```

- [ ] **步骤 5：实现 ipc/app.ts 与 ipc/updater.ts**

`ipc/app.ts`：
```ts
import type { IpcMain, BrowserWindow, dialog as Dialog, shell as Shell } from 'electron'
import { IPC_CHANNELS } from '../../shared/types'

export function registerAppIpc(deps: {
  ipcMain: IpcMain
  getWindow: () => BrowserWindow | null
  dialog: typeof Dialog
  shell: typeof Shell
  getInfoPayload: () => Record<string, unknown>
}): void {
  const { ipcMain, getWindow, dialog, shell, getInfoPayload } = deps
  ipcMain.handle(IPC_CHANNELS.APP_GET_INFO, () => getInfoPayload())
  ipcMain.handle(IPC_CHANNELS.APP_SELECT_FOLDER, async () => {
    const win = getWindow()
    if (!win) return null
    const result = await dialog.showOpenDialog(win, { title: '选择项目根目录', properties: ['openDirectory', 'createDirectory'] })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })
  ipcMain.handle(IPC_CHANNELS.APP_OPEN_EXTERNAL, async (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) await shell.openExternal(url)
  })
}
```

`ipc/updater.ts`（薄封装，通道注册由 `updater/index.ts` 内的 `registerUpdater` 统一完成）：
```ts
export { registerUpdater as registerUpdaterIpc } from '../updater'
```

说明：`registerUpdater` 内部已注册 `update:check` / `update:download` / `update:start` 三个通道（含 dev 桩与三平台实现），此处不要重复注册。

- [ ] **步骤 6：实现 ipc/index.ts 汇总**

```ts
import type { IpcMain, BrowserWindow, App, dialog as Dialog, shell as Shell } from 'electron'
import type { Logger } from '../logger'
import type { DataStore } from '../store/data'
import type { ProjectService } from '../services/project'
import type { WatcherManager } from '../services/watcher'
import { registerProjectIpc } from './projects'
import { registerSettingsIpc } from './settings'
import { registerAppIpc } from './app'
import { registerUpdater } from '../updater'

export function registerIpc(deps: {
  ipcMain: IpcMain
  app: App
  dialog: typeof Dialog
  shell: typeof Shell
  log: Logger['log']
  logErr: Logger['logErr']
  getWindow: () => BrowserWindow | null
  store: DataStore
  projects: ProjectService
  watchers: WatcherManager
  getPollInterval: () => number
  setPollInterval: (v: number) => void
  dataFilePath: string
  logFilePath: string
}): void {
  const { ipcMain, app, dialog, shell, log, logErr, getWindow, store, projects, watchers, getPollInterval, setPollInterval, dataFilePath, logFilePath } = deps
  const getInfoPayload = () => ({
    version: app.getVersion(),
    isDev: !app.isPackaged,
    dataFilePath,
    logFilePath,
    repoUrl: 'https://github.com/bynow2code/env-switch'
  })
  registerProjectIpc({ ipcMain, store, projects, setupWatcher: (id, dir) => watchers.setup(id, dir), closeWatcher: (id) => watchers.close(id) })
  registerSettingsIpc({ ipcMain, store, watchers, getPollInterval, setPollInterval })
  registerAppIpc({ ipcMain, getWindow, dialog, shell, getInfoPayload })
  registerUpdater({ ipcMain, app, log, logErr, send: (e) => getWindow()?.webContents.send('update-event', e), getInfoPayload })
}
```

- [ ] **步骤 7：实现 preload/index.ts 与 index.d.ts**

`src/preload/index.ts`：
```ts
import { contextBridge, ipcRenderer } from 'electron'

const api = {
  projects: {
    list: () => ipcRenderer.invoke('project:list'),
    get: (id: string) => ipcRenderer.invoke('project:get', id),
    create: (dir: string) => ipcRenderer.invoke('project:create', dir),
    remove: (id: string) => ipcRenderer.invoke('project:delete', id),
    reorder: (ids: string[]) => ipcRenderer.invoke('project:reorder', ids),
    switch: (id: string, envFileName: string) => ipcRenderer.invoke('project:switch', { id, envFileName }),
    envFile: (id: string, fileName: string) => ipcRenderer.invoke('project:envFile', { id, fileName })
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (wslPollInterval: number) => ipcRenderer.invoke('settings:set', wslPollInterval)
  },
  app: {
    getInfo: () => ipcRenderer.invoke('app:get-info'),
    selectFolder: () => ipcRenderer.invoke('app:select-folder'),
    openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url)
  },
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    start: () => ipcRenderer.invoke('update:start'),
    onEvent: (cb: (e: unknown) => void) => {
      const listener = (_ev: unknown, e: unknown) => cb(e)
      ipcRenderer.on('update-event', listener)
      return () => ipcRenderer.removeListener('update-event', listener)
    }
  },
  onEnvChanged: (cb: (p: { projectId: string }) => void) => {
    const listener = (_ev: unknown, p: { projectId: string }) => cb(p)
    ipcRenderer.on('env:changed', listener)
    return () => ipcRenderer.removeListener('env:changed', listener)
  },
  onEnvChecking: (cb: (p: { projectId: string }) => void) => {
    const listener = (_ev: unknown, p: { projectId: string }) => cb(p)
    ipcRenderer.on('env:checking', listener)
    return () => ipcRenderer.removeListener('env:checking', listener)
  },
  onEnvChecked: (cb: (p: { projectId: string }) => void) => {
    const listener = (_ev: unknown, p: { projectId: string }) => cb(p)
    ipcRenderer.on('env:checked', listener)
    return () => ipcRenderer.removeListener('env:checked', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
```

`src/preload/index.d.ts`：
```ts
export interface EnvSwitchApi {
  projects: {
    list(): Promise<import('../../shared/types').ProjectView[]>
    get(id: string): Promise<import('../../shared/types').ProjectView>
    create(dir: string): Promise<import('../../shared/types').ProjectView>
    remove(id: string): Promise<{ success: true }>
    reorder(ids: string[]): Promise<{ success: true }>
    switch(id: string, envFileName: string): Promise<import('../../shared/types').ProjectView>
    envFile(id: string, fileName: string): Promise<{ fileName: string; vars: Record<string, string> }>
  }
  settings: { get(): Promise<import('../../shared/types').Settings>; set(v: number): Promise<import('../../shared/types').Settings> }
  app: {
    getInfo(): Promise<Record<string, unknown>>
    selectFolder(): Promise<string | null>
    openExternal(url: string): Promise<void>
  }
  update: {
    check(): Promise<void>; download(): Promise<void>; start(): Promise<void>
    onEvent(cb: (e: unknown) => void): () => void
  }
  onEnvChanged(cb: (p: { projectId: string }) => void): () => void
  onEnvChecking(cb: (p: { projectId: string }) => void): () => void
  onEnvChecked(cb: (p: { projectId: string }) => void): () => void
}

declare global { interface Window { api: EnvSwitchApi } }
export {}
```

- [ ] **步骤 8：运行测试验证通过**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/main/ipc.test.ts
```

预期：PASS（测试接口按步骤 3 的完整 deps 调整后）。

- [ ] **步骤 9：Commit**

```bash
git add src/main/ipc src/preload tests/main/ipc.test.ts
git commit -m "feat: add IPC layers and preload bridge"
```

---

## 任务 8：主进程入口与窗口

**文件：**
- 创建：`src/main/window.ts`
- 修改：`src/main/index.ts`（替换占位）

- [ ] **步骤 1：实现 window.ts**

```ts
// src/main/window.ts
import { BrowserWindow, Menu, shell, app } from 'electron'
import path from 'node:path'
import type { Logger } from './logger'

export function createMainWindow(logger: Logger): BrowserWindow {
  Menu.setApplicationMenu(null)
  const win = new BrowserWindow({
    width: 1200, height: 720, minWidth: 900, minHeight: 600,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true,
      preload: path.join(__dirname, '../preload/index.js')
    },
    icon: path.join(__dirname, '../renderer/logo-win.png')
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env.NODE_ENV === 'development') win.webContents.openDevTools()
  return win
}
```

- [ ] **步骤 2：实现 index.ts（替换占位，从 electron-main.js 16-119, 1431-1485 迁入）**

```ts
// src/main/index.ts
import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { createLogger } from './logger'
import { createDataStore } from './store/data'
import { createProjectService } from './services/project'
import { createWatcherManager } from './services/watcher'
import { registerIpc } from './ipc'

const REAL_USER_DATA = app.getPath('userData')

if (!app.isPackaged) {
  const devCacheDir = path.join(app.getPath('temp'), 'envswitch-dev-cache')
  try {
    fs.mkdirSync(devCacheDir, { recursive: true })
    app.setPath('userData', devCacheDir)
  } catch { /* ignore */ }
}

const logger = createLogger(path.join(REAL_USER_DATA, 'logs'))
const { log, logErr, showFatal, isUpdateRelatedError } = logger

process.on('uncaughtException', (err) => showFatal('Uncaught Exception', err.stack || String(err)))
process.on('unhandledRejection', (reason) => {
  if (isUpdateRelatedError(reason)) { logErr('UPDATE-REJECTION', reason); return }
  showFatal('Unhandled Promise Rejection', reason instanceof Error ? reason.stack || reason.message : String(reason))
})

let mainWindow: BrowserWindow | null = null
let wslPollInterval = 10000
const dataFilePath = path.join(REAL_USER_DATA, 'data', 'data.json')
const store = createDataStore(dataFilePath)

{
  const saved = store.load().wslPollInterval
  if (typeof saved === 'number' && saved >= 500 && saved <= 60000) wslPollInterval = Math.floor(saved)
}

const projects = createProjectService({
  load: store.load, save: store.save, log, logErr,
  emit: (event, payload) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(event, payload) }
})
const watchers = createWatcherManager({
  log, logErr,
  emit: (event, payload) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(event, payload) },
  getPollInterval: () => wslPollInterval
})

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus() }
  })

  app.whenReady().then(async () => {
    registerIpc({
      ipcMain, app, dialog, shell, log, logErr,
      getWindow: () => mainWindow, store, projects, watchers,
      getPollInterval: () => wslPollInterval,
      setPollInterval: (v) => { wslPollInterval = v },
      dataFilePath, logFilePath: logger.logFile
    })

    const { createMainWindow } = await import('./window')
    mainWindow = createMainWindow(logger)
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
    mainWindow.on('closed', () => { mainWindow = null })

    for (const p of store.load().projects) {
      try { watchers.setup(p.id, p.dir) } catch (e) { logErr('WATCHER', '恢复监控失败', p.dir, e) }
    }
    log('[MAIN] EnvSwitch 启动完成')

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        void import('./window').then(({ createMainWindow }) => {
          mainWindow = createMainWindow(logger)
          mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
        })
      }
    })
  }).catch((e) => showFatal('启动失败', e instanceof Error ? e.stack || e.message : String(e)))

  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  app.on('before-quit', () => watchers.closeAll())
}
```

- [ ] **步骤 3：验证类型检查与构建**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npm run typecheck
npm run build
```

预期：通过。若 `createMainWindow` 动态 import 类型报错，改为顶层静态 import。

- [ ] **步骤 4：Commit**

```bash
git add src/main/index.ts src/main/window.ts
git commit -m "feat: wire main process lifecycle and window"
```

---

## 任务 9：渲染层迁移（fetch/socket → window.api）

**文件：**
- 创建：`src/renderer/src/api.ts`、`src/renderer/src/utils/toUserMessage.ts`、`tests/renderer/toUserMessage.test.ts`
- 修改：`src/renderer/src/App.jsx`（从 client/src/App.jsx 迁入）

- [ ] **步骤 1：编写失败测试**

```ts
// tests/renderer/toUserMessage.test.ts
import { describe, it, expect } from 'vitest'
import { toUserMessage } from '../../src/renderer/src/utils/toUserMessage'

describe('toUserMessage', () => {
  it('strips Electron IPC prefix', () => {
    expect(toUserMessage(new Error("Error invoking remote method 'project:create': 目录不存在"))).toBe('目录不存在')
  })
  it('keeps plain messages', () => {
    expect(toUserMessage(new Error('网络错误'))).toBe('网络错误')
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/renderer/toUserMessage.test.ts
```

预期：FAIL（模块不存在）。

- [ ] **步骤 3：实现 toUserMessage.ts 与 api.ts**

```ts
// src/renderer/src/utils/toUserMessage.ts
export function toUserMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.replace(/^Error invoking remote method '[^']+':\s*/, '')
}
```

```js
// src/renderer/src/api.ts
const api = window.api

export const projectsApi = {
  list: () => api.projects.list(),
  get: (id) => api.projects.get(id),
  create: (dir) => api.projects.create(dir),
  remove: (id) => api.projects.remove(id),
  reorder: (ids) => api.projects.reorder(ids),
  switch: (id, envFileName) => api.projects.switch(id, envFileName),
  envFile: (id, fileName) => api.projects.envFile(id, fileName)
}

export const settingsApi = {
  get: () => api.settings.get(),
  set: (v) => api.settings.set(v)
}

export const appApi = {
  getInfo: () => api.app.getInfo(),
  selectFolder: () => api.app.selectFolder(),
  openExternal: (url) => api.app.openExternal(url)
}

export const updateApi = {
  check: () => api.update.check(),
  download: () => api.update.download(),
  start: () => api.update.start(),
  onEvent: (cb) => api.update.onEvent(cb)
}

export const envEvents = {
  onChanged: (cb) => api.onEnvChanged(cb),
  onChecking: (cb) => api.onEnvChecking(cb),
  onChecked: (cb) => api.onEnvChecked(cb)
}
```

- [ ] **步骤 4：运行测试验证通过**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npx vitest run tests/renderer/toUserMessage.test.ts
```

预期：PASS（2 用例）。

- [ ] **步骤 5：迁移并改造 App.jsx**

从 `client/src/App.jsx` 复制到 `src/renderer/src/App.jsx`（连同 `App.css` 到 `src/renderer/src/App.css`、`public/` 下 favicon/logo 到 `src/renderer/public/`），然后逐处替换：

1. 删除 `import { io } from 'socket.io-client'` 与 `const API_BASE = '/api'`。
2. 新增 `import { projectsApi, settingsApi, appApi, updateApi, envEvents } from './api'` 与 `import { toUserMessage } from './utils/toUserMessage'`。
3. `fetch(`${API_BASE}/projects`)` → `projectsApi.list()`；`fetch(.../projects/${id})` → `projectsApi.get(id)`；`fetch(.../settings)` → `settingsApi.get()`；`PUT /settings` → `settingsApi.set(v)`；`POST /projects` → `projectsApi.create(dir)`；`DELETE` → `projectsApi.remove(id)`；`POST .../switch` → `projectsApi.switch(id, envFileName)`；`PUT /projects/reorder` → `projectsApi.reorder(ids)`。
4. `fetch` 的 `.json()` 与 `res.ok` 判断改为直接 `await`；`catch` 里统一 `toUserMessage(err)`。
5. Socket.IO 订阅块（429-443）改为：
```js
useEffect(() => {
  const offs = [
    envEvents.onChanged(({ projectId }) => {
      projectsApi.get(projectId).then((d) => applyProjectUpdate(projectId, pickEnvFields(d))).catch(() => {})
    }),
    envEvents.onChecking(({ projectId }) => setWslChecking((p) => ({ ...p, [projectId]: true }))),
    envEvents.onChecked(({ projectId }) => setWslChecking((p) => ({ ...p, [projectId]: false })))
  ]
  return () => offs.forEach((off) => off())
}, [applyProjectUpdate])
```
6. 更新相关 `window.electronAPI.checkForUpdates()` → `updateApi.check()`，`downloadUpdate()` → `updateApi.download()`，`startUpdate()` → `updateApi.start()`，`onUpdateEvent` → `updateApi.onEvent`，`getAppInfo` → `appApi.getInfo()`，`selectFolder` → `appApi.selectFolder()`。
7. App Info 里 GitHub 链接点击改为 `appApi.openExternal(url)`。

- [ ] **步骤 6：验证类型检查与构建**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npm run typecheck
npm run build
npx vitest run
```

预期：全部通过。

- [ ] **步骤 7：Commit**

```bash
git add src/renderer tests/renderer
git commit -m "feat: migrate renderer to IPC api"
```

---

## 任务 10：清理旧结构、打包配置与文档

**文件：**
- 修改：`gen-icons.js`、`.gitignore`、`README.md`、`README_EN.md`、`.github/workflows/release.yml`
- 创建：`build/.gitkeep`（若需要）
- 删除：`electron-main.js`、`preload.js`、`client/`

- [ ] **步骤 1：外置 electron-builder.yml**

```yaml
appId: com.envswitch.app
productName: EnvSwitch
files:
  - out/**/*
  - package.json
mac:
  category: public.app-category.developer-tools
  target:
    - target: dmg
      arch: [x64, arm64]
    - target: zip
      arch: [x64, arm64]
  icon: build/icon-mac.png
  artifactName: ${productName}-${version}-${arch}.${ext}
win:
  target:
    - target: nsis
      arch: [x64]
  icon: build/icon.ico
  artifactName: EnvSwitch-${version}-Setup.${ext}
linux:
  category: Development
  maintainer: EnvSwitch
  icon: build/icons
  target:
    - target: AppImage
      arch: [x64]
    - target: deb
      arch: [x64]
  artifactName: ${productName}-${version}-${arch}.${ext}
  extraResources:
    - from: build/icon.png
      to: icon.png
  desktop:
    entry:
      Name: EnvSwitch
      GenericName: ENV Config Manager
      Categories: Development;Utility;
      StartupWMClass: env-switch
  synopsis: ENV configuration switcher for .env files
nsis:
  oneClick: true
  createDesktopShortcut: true
  createStartMenuShortcut: true
  installerIcon: build/icon.ico
  uninstallerIcon: build/icon.ico
publish:
  provider: github
  owner: bynow2code
  repo: env-switch
  releaseType: release
```

- [ ] **步骤 2：改 gen-icons.js 输出到 build/**

把 `const clientPublic = path.join(__dirname, 'client', 'public')` 改为 `const outDir = path.join(__dirname, 'build')`，并把全部 `path.join(clientPublic, ...)` 改为 `path.join(outDir, ...)`；SVG 源文件从 `client/public/logo.svg`、`logo-mac.svg` 改为 `src/renderer/public/logo.svg`、`logo-mac.svg`（迁移时把这两个 SVG 复制到 `src/renderer/public/`）。生成 `logo-1024.png` → `build/icon.png`、`logo-mac.png` → `build/icon-mac.png`、`logo.ico` → `build/icon.ico`，并生成 `build/icons/16..512.png` 尺寸集供 Linux 使用。

- [ ] **步骤 3：更新 .gitignore**

把 `client/dist` 改为 `out`，新增 `build/*.png`、`build/*.ico`、`build/icons/`；保留 `.env`、日志、`release/` 等原有忽略项。

- [ ] **步骤 4：更新 CI workflow**

把 `.github/workflows/release.yml` 中 `npm ci` 双目录改为根单目录；构建产物 glob 保持 `release/*` 不变；把 `npm run build` 相关命令替换为新 scripts（`build:win` / `build:mac` / `build:linux`）。

- [ ] **步骤 5：更新文档**

`README.md` / `README_EN.md`：修正 Linux 平台表格（已支持 AppImage/deb）；构建命令更新为 `npm install && npm run dev`、`npm run build:win|mac|linux`。

- [ ] **步骤 6：删除旧文件**

```bash
git rm electron-main.js preload.js
git rm -r client/
```

- [ ] **步骤 7：全量验证**

```bash
export PATH=/home/arthur/.workbuddy/binaries/node/versions/22.12.0/bin:$PATH
npm run typecheck
npm test
npm run build
npm run gen-icons
npx electron-builder --dir --linux --x64
```

预期：typecheck/test/build/图标生成/AppImage 目录打包全部成功；`release/linux-unpacked` 内 `resources/app/out/` 含 main/preload/renderer 三目录。

- [ ] **步骤 8：Commit**

```bash
git add -A
git commit -m "refactor: remove legacy structure and finalize packaging"
```

---

## 自检

**规格覆盖度：** 规格第 2 节（范围）→ 任务 1-10；第 3 节（架构）→ 任务 1；第 4 节（目录）→ 任务 1-9；第 5 节（模块边界）→ 任务 2-8；第 6 节（IPC 通道）→ 任务 7；第 7 节（数据流）→ 任务 4/5/7/9；第 8 节（错误处理）→ 任务 3/4/9；第 9 节（测试）→ 任务 2-7/9；第 10 节（构建发布兼容）→ 任务 1/10；第 11 节（拒绝项）→ 全程遵守；第 12 节（风险）→ 任务 1 验证版本、任务 4/6 优先测试。

**占位符扫描：** 任务 6 中 win-linux.ts / mac.ts 为"从原文件原样迁移 + 明确转换规则"（非 TODO，源行号已给）；任务 9 中 App.jsx 给出逐处替换清单（非占位符）。无"待定/TODO/后续实现"。

**类型一致性：** `IPC_CHANNELS`、`EVENTS`、`ProjectView`、`Settings`、`Logger`、`ProjectService`、`WatcherManager` 在任务 2-8 中名称一致；preload 通道字符串与 `IPC_CHANNELS` 值一致。

**执行交接：** 用户已要求直接实现，采用内联执行（executing-plans），按任务顺序逐项勾选并验证。
