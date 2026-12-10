# AGENTS.md

本文件是 FileMind 的长期开发规则与上下文恢复入口。任何 AI 编码工具（Codex、Claude Code、Cursor、Trae 等）接手本项目时，**先读本文件，再读 `docs/progress.md` 与 `docs/architecture.md`**。

---

## 1. 项目定位

- 产品：**FileMind** — Windows 桌面端 AI 文件与存储管理应用。
- 现阶段（V0.2.0）：**真实只读磁盘能力 + 演示业务数据**。已接入 Tauri 后端的卷枚举、单层目录浏览与目录扫描，全部只读；不提供真实删除/移动/清理命令，不发起真实大模型请求。
- 真实能力必须在真实 Tauri 窗口验证后才能宣称可用；未接入的模块必须在界面标注「尚未接入」，禁止用 mock 冒充真实。
- 设计语言：Minimal SaaS Dashboard + macOS 桌面应用质感；暖灰背景、1px 细边框、克制用色、高信息密度。
- 视觉基准：MailPulse / Vitaly / Fulcrum / Tessera 四张参考图提取的布局比例与信息密度（不照搬其内容与配色）。

## 2. 命令

| 目的 | 命令 |
| --- | --- |
| 安装依赖 | `npm install` |
| 开发（浏览器） | `npm run dev` → http://127.0.0.1:1420 |
| 类型检查 | `npm run typecheck` |
| 生产构建 | `npm run build` |
| 单元测试 | `npm run test` |
| 桌面窗口 | `npm run tauri dev`（需 Rust + MSVC + WebView2） |
| 桌面打包 | `npm run tauri build` → `src-tauri/target/release/bundle/nsis/*.exe` |

提交前必须至少通过 `npm run typecheck` 与 `npm run build`；涉及 `src/lib`、`src/components/ui` 的改动还需通过 `npm run test`。

## 3. 代码约定

- TypeScript strict，禁止 `any` 滥用；未使用变量会导致构建失败（`noUnusedLocals` / `noUnusedParameters`）。
- 路径别名 `@/` 指向 `src/`。
- 所有可见颜色、间距、圆角必须来自 `src/styles/index.css` 的设计令牌（`--c-*`、Tailwind `@theme` 映射），禁止在页面里硬编码色值。
- 基础组件统一放在 `src/components/ui/`，通过 `@/components/ui` 引入；新增组件需从 `ui/index.ts` 导出。
- **禁止使用原生 `<select>` / `<input type="date">` 等默认外观控件**，选择器一律使用 `CustomSelect`。
- 演示数据只允许写在 `src/data/mock.ts`；页面不得内置业务假数据。新增数据结构时同步更新类型导出。
- 真实磁盘能力统一走 `src/services/system.ts`（`listVolumes` / `listDirectory` / `startScan` / `setScanPaused` / `cancelScan`）与 `src-tauri` 命令；页面不得直接调用 Tauri `invoke`。
- 所有演示数据界面必须保留「演示数据 / 演示模式」标识；真实与演示混排时分别标注。
- 不使用大型第三方 UI 组件库；图表统一走 `src/components/charts.tsx` 的 `EChart`。
- 动效时长：导航 120–180ms、页面过渡 180–250ms；必须遵守 `reducedMotion` 与 `prefers-reduced-motion`。

## 4. Git 工作流（长期规则）

### 4.1 何时提交

每完成**一个功能、一个 Bug 修复、一次 UI 优化或一个开发阶段**后立即提交并推送；**不要**在每次保存文件时提交，**不要**攒到项目结束再一次性提交。

每次提交前依次执行：

1. `git status` + `git diff` 检查改动范围是否与描述一致，剔除无关文件。
2. 运行 `npm run typecheck`、`npm run build`、`npm run test`（如适用）。
3. 敏感信息扫描：检查是否出现 API Key、Token、密码、`.env`、用户路径或真实文件索引。
4. 生成符合规范的 Commit 信息。
5. `git add` → `git commit` → `git push`。
6. 更新 `docs/progress.md`（必要时同步 `CHANGELOG.md`），随同一次提交推送。

### 4.2 Commit 规范（Conventional Commits）

```
<type>(<scope>): <subject>
```

允许的 type：`feat`、`fix`、`ui`、`perf`、`refactor`、`docs`、`test`、`chore`。

- 尽量使用中文描述本次改动，准确说明「改了什么、为什么」。
- scope 示例：`overview`、`files`、`settings`、`ui`、`tauri`、`ci`、`docs`。
- 一次提交只做一件事；不要在同一个 commit 里混入无关的格式化改动。

示例：

```
feat(settings): 使用自研 CustomSelect 替换原生下拉框
fix(files): 修复 1280×800 下表格列换行
ui(overview): 收紧指标区行高与分隔线
chore(ci): 增加类型检查与构建流水线
```

### 4.3 禁止操作

- 禁止 `git push --force` / `--force-with-lease`（除非用户明确要求且已确认）。
- 禁止删除远程分支、改写已推送历史、覆盖他人提交。
- 禁止提交 `node_modules`、`dist`、`src-tauri/target`、`.env`、日志、本地数据库与用户文件。
- 禁止在仓库内写入任何真实凭据。

## 5. 安全边界

- 默认演示模式不得调用真实文件系统删除、磁盘清理、云上传或大模型 API。
- 真实磁盘命令必须保持只读：卷枚举、单层目录读取、扫描元数据；扫描与浏览不得跟随符号链接/目录联接点。
- Tauri 权限保持最小化（见 `src-tauri/capabilities/default.json`），新增权限需说明必要性。
- 若引入环境变量，使用 `.env.local`（已被 `.gitignore` 忽略），并提供 `.env.example` 占位说明。

## 6. 上下文恢复路径

1. `docs/progress.md` — 已完成 / 进行中 / 下一步。
2. `docs/architecture.md` — 分层、路由、数据流、动效适配。
3. `docs/design-system.md` — 令牌、排版、组件清单。
4. `CHANGELOG.md` — 最近一次版本改了什么。
5. `git log --oneline -20` — 最近提交轨迹。

## 7. 当前已知限制

- 本机已具备 Rust 1.100.1 + VS 2022 Build Tools + WebView2，`npm run tauri dev` 可运行并完成真实窗口验证；CI 仍只执行 `cargo check`。
- 真实能力清单：卷枚举、单层目录浏览、目录扫描（进度/暂停/取消/错误跳过）。清理、SMART、索引数据库、AI 请求尚未接入。
- ECharts 全量包已改为按需注册，若新增图表类型需同步在 `charts.tsx` 中 `echarts.use([...])`。
- 图标与文案均为演示内容，不代表真实设备。
