# EnvSwitch Electron 脚手架对齐重构设计

- 日期：2026-12-22
- 状态：用户已批准设计，待编写实现计划
- 参考项目：`https://github.com/bynow2code/easy-ops`（master 分支，`docs/DEVELOPMENT.md` 与 2026-09-13 重构规格）
- 目标分支：当前 `master` 工作区原地重构

## 1. 目标与背景

EnvSwitch 当前是 Electron 43 + 根脚本 + 独立 `client/` React 19/Vite 8 子项目的三段式结构：

- 主进程 `electron-main.js` 单文件约 1486 行，混合了窗口、IPC、Express REST、Socket.IO、chokidar/WSL 监控与三平台更新逻辑。
- 渲染层通过 `http://127.0.0.1:<系统分配端口>` 调用 REST 并订阅 Socket.IO 事件，IPC 仅用于更新与选目录。
- 无 TypeScript、无测试、无统一构建工具。

本次重构对齐 easy-ops 的 Electron 脚手架，消除三段式链路与单文件职责堆积，同时**完整保留业务行为、数据格式与现有 UI**。

## 2. 范围

### 2.1 本次做

1. 引入 `electron-vite` 统一构建 `main` / `preload` / `renderer` 三进程到 `out/`。
2. 主进程 `main` / `preload` / `shared` 使用 TypeScript（严格模式，CJS 输出）。
3. 移除 Express、Socket.IO、cors、http 依赖；所有渲染层能力改走 IPC。
4. 主进程按职责拆分为 `ipc/` / `store/` / `watcher/` / `updater/` 模块。
5. 渲染层保留 React 19 + 手写 CSS + 现有组件结构，仅把数据访问从 `fetch`/`socket.io-client` 改为 `window.api`。
6. 引入 Vitest 双环境最小冒烟测试。
7. 外置 `electron-builder.yml`，适配新产物路径，保持三平台发布。

### 2.2 本次不做

- 不引入 Ant Design、zustand、主题体系等 UI 栈变更（React 19 保留，不降级到 18）。
- 不把渲染层 `.jsx` 转成 `.tsx`；`tsconfig.web.json` 设 `checkJs: false`。
- 不改动 `.env` 切换、md5 高亮、WSL 轮询、更新策略等业务语义。
- 不迁移 `data.json` 格式与路径，不引入 `electron-store`。
- 不改前端按钮/文案（仍遵循 AGENTS.md：界面英文）。
- 不删除旧 npm scripts 别名之外的历史文档（README 仅修正已漂移的平台说明）。

## 3. 架构决策

| 决策 | 选择 | 理由 |
|---|---|---|
| 构建工具 | `electron-vite@6.0.0` | 其 peerDep 支持 Vite 6/7/8；当前项目 Vite 8，无需降级渲染层工具链 |
| 三进程目录 | `src/main` / `src/preload` / `src/renderer` / `src/shared` | 对齐 easy-ops，Electron 标准布局 |
| 主进程输出 | CJS | 与 electron 主进程及既有 CommonJS 依赖兼容 |
| 渲染层语言 | JSX，`checkJs: false` | 保留 945 行 UI 与手写 CSS，避免大范围类型改造 |
| 通信 | IPC 直连 | 移除 HTTP/SSE 链路，主进程为数据权威层 |
| 持久化 | 直接读写 `userData/data/data.json` | 保留数据格式与路径，零迁移成本 |
| 测试 | Vitest（`node` + `jsdom` 双环境） | 对齐 easy-ops，纯函数与 IPC 注册可测 |

依赖版本基线：Electron 43、electron-vite 6、Vite 8、React 19、TypeScript 5、Vitest 5.1.2（peerDep 支持 Vite 8）、electron-builder 26；保留 `chokidar`、`electron-updater`、图标生成用 `sharp` + `png-to-ico`。移除 `express`、`cors`、`socket.io`、`socket.io-client`、`concurrently`（未使用）。本机需 Node 22.12+（electron-vite 6 与 Vitest 5 的 engines 要求）。

## 4. 目录结构

```
src/
├── main/
│   ├── index.ts              生命周期、单实例锁、装配、退出清理
│   ├── window.ts             窗口创建、外部链接、图标、开发模式缓存重定向
│   ├── logger.ts             log / logErr / showFatal / isUpdateRelatedError
│   ├── store/data.ts         loadData / saveData / Project / Settings 类型
│   ├── ipc/
│   │   ├── index.ts          registerIpc 汇总注册
│   │   ├── projects.ts       CRUD / 排序 / 切换 / env 文件读取
│   │   ├── settings.ts       WSL 轮询间隔读写
│   │   ├── app.ts            get-info / select-folder / openExternal
│   │   └── updater.ts        check / download / start（委托 updater/）
│   ├── services/
│   │   ├── env.ts            isWslPath / parseWslPath / wslCopyFile / parseEnvFile / getActiveEnvFile
│   │   ├── project.ts        getProjectInfo / buildProjectView / emitEnvChanged / 切换实现
│   │   └── watcher.ts        chokidar + WSL 轮询 + closeWatcher / rebuildWslWatchers
│   └── updater/
│       ├── index.ts          平台分流
│       ├── win-linux.ts      Windows / Linux 更新实现
│       ├── mac.ts            macOS 自研更新实现
│       └── progress.ts       update-event 推送与防重入
├── preload/
│   ├── index.ts              contextBridge 暴露 window.api
│   └── index.d.ts            Window.api 类型声明
├── renderer/
│   ├── index.html
│   └── src/                  App.jsx、App.css、components/、hooks/、api.ts
└── shared/
    └── types.ts              Project / ProjectView / Settings / IPC 通道常量
electron.vite.config.ts
electron-builder.yml
vitest.config.ts
tsconfig.json / tsconfig.node.json / tsconfig.web.json
tests/main/  tests/renderer/
```

## 5. 模块边界

- **`src/main/index.ts`**：唯一持有 `app` 生命周期与 `mainWindow` 引用；启动时读取 `data.json`、恢复所有 watcher、注册 IPC、创建窗口；`before-quit` 关闭 watcher 与 server 残留（无 server 后只清理 watcher）。保留开发模式 userData 缓存重定向，但日志与数据路径固定指向真实 userData。
- **`src/main/store/data.ts`**：唯一读写 `data.json` 的模块，负责原子化写入与格式容错；`Project` / `Settings` 类型在此定义或由 `shared/types.ts` 引入。
- **`src/main/services/*`**：纯业务逻辑，不依赖 `ipcMain`；接收参数、返回数据或抛出 `Error`。文件监控通过注入的 `emit` 回调推送事件。
- **`src/main/ipc/*`**：仅做参数校验、调用 services、把错误包装为可跨进程传递的 `Error`；`registerIpc` 在应用启动时调用一次。
- **`src/preload/index.ts`**：唯一暴露给渲染层的桥，按域分组（`projects` / `settings` / `app` / `update`），事件订阅返回取消函数。保持 `contextIsolation: true`、`nodeIntegration: false`。
- **`src/renderer/src/api.ts`**：封装 `window.api`，渲染层组件不直接触碰 `ipcRenderer` 或 `window.api` 内部细节。
- **`src/shared/types.ts`**：三进程共享的数据结构与 IPC 通道字符串常量，避免魔法字符串散落。

## 6. IPC 通道设计

### 6.1 请求-响应（`ipcRenderer.invoke`）

| 通道 | 入参 | 返回 |
|---|---|---|
| `project:list` | 无 | `ProjectView[]`（不含 allEnvVars） |
| `project:get` | `id: string` | `ProjectView`（含 allEnvVars） |
| `project:create` | `{ dir: string }` | `ProjectView` |
| `project:delete` | `id: string` | `{ success: true }` |
| `project:reorder` | `{ ids: string[] }` | `{ success: true }` |
| `project:switch` | `{ id: string, envFileName: string }` | `{ success, projectId, ...ProjectView }` |
| `project:envFile` | `{ id: string, fileName: string }` | `{ fileName, vars }` |
| `settings:get` | 无 | `{ wslPollInterval: number }` |
| `settings:set` | `{ wslPollInterval: number }` | `{ wslPollInterval: number }` |
| `app:get-info` | 无 | `{ version, ... }` |
| `app:select-folder` | 无 | `string \| null` |
| `app:openExternal` | `{ url: string }` | `void` |
| `update:check` / `update:download` / `update:start` | 无 | 更新结果 |

### 6.2 主进程推送（`webContents.send`）

| 通道 | 载荷 |
|---|---|
| `env:changed` | `{ projectId, appName, appEnv, envFiles, activeEnvFile }` |
| `env:checking` | `{ projectId }` |
| `env:checked` | `{ projectId }` |
| `update-event` | `{ status, ... }` |

## 7. 数据流

1. **项目 CRUD / 排序**：渲染层 `window.api.projects.*` → preload `invoke` → `ipc/projects.ts` 校验 → `services/project.ts` + `store/data.ts` → 返回 `ProjectView`；新增/删除同步 `setupWatcher` / `closeWatcher`。
2. **切换环境**：`project:switch` → 校验源文件存在 → 本地 `fs` 拷贝或 `wsl.exe cp` → 写 `activeEnvFile` → `getProjectInfo` 重算 → 推 `env:changed` → 返回结果。语义与现有实现一致。
3. **文件监控**：本地路径用 chokidar 监听 `.env` 与 `.env.*`；WSL 路径用异步 `wsl.exe ls` + Node 侧 md5 快照轮询（间隔 500–60000ms，按 projectId 稳定错峰）。变更时统一 `emitEnvChanged` 重算并推送 `env:changed`；轮询开始/结束推 `env:checking` / `env:checked`。设置变更时 `rebuildWslWatchers` 立即生效。
4. **更新**：完全由用户点击触发，不在启动时自动检查；Windows 走 electron-updater，macOS 自研 zip + ditto + 后台替换，Linux 区分 deb 手动下载与 AppImage 自更新；推送 `update-event`。保留 `isChecking` / `isDownloading` 防重入与更新类 rejection 过滤。

## 8. 错误处理

- IPC handler 统一抛 `Error`；渲染层 `toUserMessage()` 剥离 Electron 自动前缀 `Error invoking remote method '...': `，再把错误文案呈现给用户。
- 保留 `showFatal` 机制：`uncaughtException` / `unhandledRejection` 写日志并弹错误框；更新类 rejection 仅记日志，避免重复打扰。
- `loadData` / `saveData` 容错：解析失败返回 `{ projects: [] }`，写失败记日志不阻塞主流程。
- 校验双层：preload 侧按类型约束，主进程侧为权威校验（目录存在、间隔范围、ids 数组等）。

## 9. 测试策略

- `tests/main/`（node 环境）：`parseEnvFile`、`parseEnvFileNames`、`getActiveEnvFile`（md5 匹配与决胜负）、`isWslPath`/`parseWslPath`、`data` 读写容错、`settings` 范围校验、IPC handler 注册（用 `vi.mock('electron')` 捕获 `ipcMain.handle` 后直接调用）。
- `tests/renderer/`（jsdom 环境）：`toUserMessage`、渲染层 `api.ts` 对 `window.api` 的封装、最小组件渲染冒烟。
- `tests/renderer/jsdomShims.ts` 补齐 jsdom 缺失的 `matchMedia` 等全局。
- 验收命令：`npm run typecheck`、`npm test`、`npm run build` 全绿。

## 10. 构建、发布与兼容

- `package.json` scripts：`dev` / `build` / `typecheck` / `test` / `test:watch` / `start` / `build:win` / `build:mac` / `build:linux` / `gen-icons`；保留旧名别名 `electron-dev` → `dev`、`electron-build` → `build:win`、`electron-build-mac` → `build:mac`、`electron-build-linux` → `build:linux`、`electron-build-linux-appimage` → 对应 AppImage 构建、`client` → `dev`、`build` 旧语义并入新 `build`。
- `electron-builder.yml`：`appId: com.envswitch.app`、`productName: EnvSwitch` 保持不变以复用 userData；`files: [out/**/*, package.json]`；图标移到 `build/`；三平台 target 与 artifactName 保持现状。
- CI `.github/workflows/release.yml`：产物路径由 `client/dist` 改为 `out`，构建命令改为新 scripts；保留 `v*` tag 触发与三平台并行。
- 图标生成脚本 `gen-icons.js` 输出路径调整到 `build/`，并同步 `.gitignore`。
- README 修正 Linux 平台表格漂移（已支持 AppImage/deb），其余内容保留。

## 11. 明确拒绝的设计

- 不保留独立 HTTP server、Socket.IO 或 SSE 链路。
- 不引入 `electron-store`、Ant Design、zustand、主题三态。
- 不迁移或重命名 `data.json`，不做启动时自动导入旧配置。
- 不改变 `.env` 判定语义（md5 实时比对 + activeEnvFile 决胜负，无匹配不高亮）。
- 不在渲染层做文件读写或 Node 调用。
- 不把渲染层转为 TSX，不强制全量类型化 UI。

## 12. 风险与缓解

- **版本兼容**：electron-vite 6 与 Vite 8 组合较新，先在实现第一步验证 `npm run dev` / `build` 可跑通，再继续迁移。
- **业务逻辑回归**：`env.ts` / `project.ts` 为高风险 pure 模块，优先迁移并补测试；切换与监控行为逐项对照原文件验证。
- **更新逻辑复杂**：三平台更新代码原样搬迁，仅改调用入口，不重写；用类型检查与人工核对防止遗漏。
- **数据兼容**：`data.json` 结构保持不变，新旧版本可交替运行而不损坏数据。

## 13. 规格自检

- 占位符：无。
- 内部一致性：目录、IPC 通道、测试、构建章节互相匹配。
- 范围：单一重构目标，可由一份实现计划覆盖。
- 模糊性：已明确渲染层不转 TSX、数据不迁移、更新逻辑原样保留。
