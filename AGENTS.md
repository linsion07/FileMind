# AGENTS.md

本文件是 FileMind 的长期开发规则与上下文恢复入口。任何 AI 编码工具（Codex、Claude Code、Cursor、Trae 等）接手本项目时，**先读本文件，再读 `docs/progress.md` 与 `docs/architecture.md`**。

---

## 1. 项目定位

- 产品：**FileMind** — Windows 桌面端 AI 文件与存储管理应用。
- 现阶段（V0.6.0 开发中，自 V0.5.0 起）：**真实只读磁盘能力 + 真实清理隔离链路 + 可扩展 AI Provider Adapter + 本地优先成本控制**。已接入 Tauri 后端的卷枚举（含总线 / 介质类型）、单层目录浏览、目录扫描，以及多协议模型列表 / 连接测试 / 对话命令；文件管理已接入真实文件操作（打开、资源管理器定位、重命名、新建文件夹、复制 / 移动、移入隔离区）。AI 助手页已接入真实对话，并提供本地规则优先判定、分析缓存、Token 与费用统计、每日额度、脱敏与发送预览。缓存清理由 Rust 后端执行：预览 → 逐项选择 → 移入可恢复隔离区 → 恢复 / 永久删除（需确认）；除隔离链路与文件操作外，磁盘操作只读。**生产环境不得包含演示数据**：索引、分类、重复文件、文件动态、NAS 等尚未接入的能力一律显示「未接入 / 等待扫描 / 暂无数据」。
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
| 桌面可执行文件 | `npm run tauri build` → `src-tauri/target/release/filemind.exe`（`bundle.targets` 为空，不再产出 NSIS） |
| 桌面安装包 | `./installer/scripts/Build.ps1 -FileMindRoot . -WixBin <wix314> -BuildApp` → `installer/dist/Setup.exe` + `Setup.exe.json` |

提交前必须至少通过 `npm run typecheck` 与 `npm run build`；涉及 `src/lib`、`src/components/ui` 的改动还需通过 `npm run test`。

## 3. 代码约定

- TypeScript strict，禁止 `any` 滥用；未使用变量会导致构建失败（`noUnusedLocals` / `noUnusedParameters`）。
- 路径别名 `@/` 指向 `src/`。
- 所有可见颜色、间距、圆角必须来自 `src/styles/index.css` 的设计令牌（`--c-*`、Tailwind `@theme` 映射），禁止在页面里硬编码色值。
- 基础组件统一放在 `src/components/ui/`，通过 `@/components/ui` 引入；新增组件需从 `ui/index.ts` 导出。
- **禁止使用原生 `<select>` / `<input type="date">` 等默认外观控件**，选择器一律使用 `CustomSelect`。
- `src/data/types.ts` 只允许放领域类型与展示映射；`src/lib/appInfo.ts` 放版本号。**生产环境禁止内置演示业务数据**（虚构磁盘、文件、容量、趋势、建议、NAS、扫描与清理结果），也不得在真实接口失败时回退到硬编码数据；未接入能力显示「未接入」，未扫描显示「等待扫描」，无记录显示「暂无数据」。新增数据结构时同步更新类型导出。
- 真实磁盘能力统一走 `src/services/system.ts`（`listVolumes` / `listDirectory` / `startScan` / `setScanPaused` / `cancelScan` / `openPath` / `revealPath` / `renameEntry` / `createFolder` / `copyEntries` / `moveEntries`）与 `src-tauri` 命令；页面不得直接调用 Tauri `invoke`。
- 真实卷列表只允许来自 `src/store/devices.ts`（`useVolumes()`）单一数据源，磁盘路由为 `device:${volumeId}`；禁止恢复硬编码的 C / D / 外部存储条目，卷不存在时显示「未连接」而不是回退演示设备。
- `src-tauri/src/fileops.rs` 的 `guard` / `guard_name` 是所有文件写操作（重命名、新建、复制、移动）的唯一路径准入判断：拒绝相对路径、`..`、盘符根、Windows / Program Files / ProgramData、回收站与卷信息目录、重解析点；新增写命令必须先过 `guard`。
- 文件删除只能走 `cleanup.rs` 的隔离链路（`cleanup_trash_paths`），不得在 `fileops.rs` 或前端实现删除；当前只支持文件、不支持文件夹，永久删除仍只能 `cleanup_purge(confirm=true)`。
- 清理能力统一走 `src/services/cleanup.ts`（`cleanupScan` / `cleanupPlan` / `cleanupExecute` / `cleanupBatches` / `cleanupRestore` / `cleanupPurge` / `onCleanupProgress`），执行者只能是 `src-tauri/src/cleanup.rs`。前端不得自行拼接删除路径逻辑，也不得绕过预览直接调用执行命令。
- `src-tauri/src/cleanup.rs` 的保护规则（`classify`）是唯一准入判断：系统目录、Program Files、ProgramData、回收站 / 卷信息 / Recovery / Boot / PerfLogs、用户个人目录、`.git` / `.svn` / `.hg`、虚拟机磁盘、数据库、密钥与浏览器凭据文件默认拒绝，仅允许包含缓存白名单组件的路径。新增清理位置必须走白名单，禁止放宽为「任意目录」。
- 清理默认移入 `<app_data_dir>/quarantine/<batchId>/` 隔离区，`manifest.json` 是操作日志与恢复清单，字段变更需保持向后可恢复；永久删除必须由用户显式确认（`confirm=true`），不得作为默认行为或批量默认选项。
- 报告必须区分 `quarantinedBytes`（可恢复）与 `freedBytes`（实际释放），隔离操作不得计入释放空间；新增统计字段时保持该语义。
- AI 能力统一走 `src/services/ai.ts`（`listModels` / `testConnection` / `chat` / `cancelChat` / 凭据读写），页面不得直接调用 `invoke`。
- **禁止在前端硬编码固定模型清单或模型 ID 假设**：服务商预设与已知模型写在 `src/data/providers.ts`，模型以 Models API 动态发现为主，手动 Model ID 作为兜底；新增服务商需补充 `PROVIDER_PRESETS` 与协议映射。
- **API Key 只允许经 `ai_save_credential` 存入 Windows 凭据管理器**；前端状态仅保留 `hasCredential` 布尔值，禁止写入 localStorage、配置导出、日志或 Toast。
- 模型目录、请求参数与快速/深度分工统一由 `src/store/ai.ts` 管理（persist `filemind.ai`）；页面通过 actions 修改，不直接改 store 内部结构。
- 成本控制与隐私判定统一走 `src/lib/aiPolicy.ts`：新增可本地回答的意图需同步补 `LocalIntent`、`classifyLocalIntent` 与 `buildLocalAnswer`；缓存键必须包含问题、Model ID、目录范围、脱敏状态与提示词版本。
- 默认不得把可本地判定的问题（容量、清理、重复、大文件、查找）发给云端模型；每日额度、模型价格与脱敏开关由用户配置，超限或未配置时必须降级为本地规则。
- 发起 AI 请求前必须遵守隐私默认值：脱敏用户目录与邮箱，仅分析用户显式添加的目录；不得发送历史对话正文或文件正文。
- `src-tauri/src/ai.rs` 中协议差异必须显式分支（OpenAI / OpenAI Compatible / Anthropic / Gemini / Ollama），禁止假定所有厂商兼容 OpenAI 协议；新增协议需同时补 `Protocol`、`build_chat_request`、`parse_model_list` 与前端 `AiProtocol`。
- 页面不得为「凑满界面」填入假数值或公式生成的假曲线；空状态必须说明缺少哪项能力（如「需要完成目录扫描」「索引建立后可用」）。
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

- 默认只读：扫描、浏览与搜索不得修改用户文件；浏览器预览环境不提供真实磁盘操作，也不得以演示数据替代。清理、删除与移动必须独立授权。
- 大模型请求必须由用户显式配置服务商并触发（连接测试 / 刷新模型 / 对话），不得在后台静默发起；AI 不可用时本地文件管理功能必须保持正常。
- 密钥一律存 Windows 凭据管理器（`keyring`，条目 `FileMind / ai:<providerId>`），禁止明文进配置、日志、Git 或导出文件；默认不上传文件正文，后续接入内容分析前必须提供预览与目录范围控制。
- 真实磁盘命令默认只读：卷枚举、单层目录读取、扫描元数据；扫描与浏览不得跟随符号链接/目录联接点。
- 写操作仅限清理隔离链路（`cleanup_execute` / `cleanup_restore` / `cleanup_purge`），且必须保持：预览先行、保护规则二次校验、默认隔离不删除、永久删除需显式确认、操作日志可恢复。
- 清理相关的自动化测试只能在 `%LOCALAPPDATA%\Temp\FileMindCleanupTest-*` 这类专门创建的临时目录中执行，**禁止使用用户真实文件作为删除测试对象**；测试结束必须清理临时目录。
- Tauri 权限保持最小化（见 `src-tauri/capabilities/default.json`），新增权限需说明必要性。
- 若引入环境变量，使用 `.env.local`（已被 `.gitignore` 忽略）；凭据不通过环境变量下发。

## 6. 上下文恢复路径

1. `docs/progress.md` — 已完成 / 进行中 / 下一步。
2. `docs/architecture.md` — 分层、路由、数据流、动效适配。
3. `docs/design-system.md` — 令牌、排版、组件清单。
4. `CHANGELOG.md` — 最近一次版本改了什么。
5. `git log --oneline -20` — 最近提交轨迹。

## 7. 当前已知限制

- 本机已具备 Rust 1.100.1 + VS 2022 Build Tools + WebView2，`npm run tauri dev` 可运行并完成真实窗口验证；CI 仍只执行 `cargo check`，但其 `rust` job 必须运行在 `windows-latest`（后端调用 `windows` crate 与 `std::os::windows`，Linux 无法编译）。
- 真实能力清单：卷枚举（含总线 / 介质类型）、单层目录浏览、目录扫描（进度/暂停/取消/错误跳过）；文件打开 / 定位 / 重命名 / 新建文件夹 / 复制 / 移动 / 移入隔离区；AI 模型列表、连接测试、对话与取消、凭据读写（OpenAI / OpenAI Compatible / Anthropic / Gemini / Ollama）；AI 助手本地优先判定、缓存、用量与额度；缓存位置扫描、清理预览、隔离、恢复与永久删除（Rust）；全局索引与查询、智能分类、空间分析、重复文件识别、Alt+Space 浮窗。SMART 与 NAS 尚未接入。
- 设备介质 / 总线识别依赖 `IOCTL_STORAGE_QUERY_PROPERTY`：非管理员或权限受限时会被拒绝，此时一律显示「介质未知 / 总线未知」，禁止推断；文件删除当前只支持文件，文件夹删除会被拒绝并提示。
- 文件操作的界面级验收（重命名、新建、复制 / 移动、移入隔离区与恢复）需在真实 Tauri 窗口执行，未验收前文档不得宣称已通过；自动化测试只允许在 `%LOCALAPPDATA%\Temp\FileMind*Test-*` 临时目录执行。
- 清理与重复文件的界面级链路已在真实 Tauri 窗口用 `%LOCALAPPDATA%\Temp\FileMind*Test-*` 临时目录验收（预览 / 勾选 / 隔离 / 恢复），但**未对本机真实缓存执行隔离或删除**；隔离区位于应用数据目录而非 Windows 回收站，删除隔离副本前需保留 `manifest.json`。
- AI 真实对话尚未用有效凭据在 Tauri 窗口完成端到端验证；不支持流式输出，对话为单轮且不发送历史正文；同类问题聚合目前只在前端分组展示，未合并为批量请求。
- `reqwest` 必须保持 `default-features = false` + `native-tls`（默认 rustls 需要 NASM，本机不可用）；`cargo` 未在 PATH，需使用 `$env:USERPROFILE\.cargo\bin\cargo.exe`。
- 模型名称与 Model ID 只写经官方文档核实的条目，其余依赖 Models API；目录来源与更新日期见 `src/data/providers.ts`。
- ECharts 全量包已改为按需注册，若新增图表类型需同步在 `charts.tsx` 中 `echarts.use([...])`。
- 安装包不再是 Tauri NSIS（`bundle.targets` 已置空），唯一正式安装器是 `installer/` 的 WPF `Setup.exe` + WiX MSI，必须用 `installer/scripts/Build.ps1` 构建；`Setup.exe` 无 `/S` 静默参数，验收只能走 GUI。
- 安装包当前**未做代码签名**（`Setup.exe.json` 的 `authenticode: NotSigned`）；干净机首次安装、「所有用户」perMachine（需 UAC）、旧 NSIS 0.5.0 / 0.6.0 升级迁移与「彻底删除当前账户数据」选项尚未人工验收，文档不得宣称通过。
- 关闭主窗口后进程仍驻留（QuickLauncher 需保留 Alt+Space 热键），当前没有「退出应用」入口，卸载或重装前必须先结束 `filemind.exe`。
- 界面上的设备、容量与统计数据必须来自真实读取；未接入的能力以空状态呈现，不得以图标或文案暗示存在真实设备。

