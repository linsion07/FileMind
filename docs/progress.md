# 开发进度

> 最后更新：2026-12-17 · 未发布（C 盘近期缓存增长）
> 每次完成功能/修复后更新本文件，并与代码一起提交。

## 仓库

| 项目 | 值 |
| --- | --- |
| 远程仓库 | https://github.com/linsion07/FileMind （公开） |
| 默认分支 | main |
| 首次提交 | `86385bb` feat: 初始化 FileMind 桌面端前端与双主题工作台 |
| CI | `.github/workflows/ci.yml`（typecheck / build / test / cargo check） |

## 阶段总览

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| P0 | 项目初始化、构建链路、设计令牌 | 已完成 |
| P1 | 全局布局：标题栏、侧边栏、工具栏、命令面板 | 已完成 |
| P2 | 存储概览首页（高保真） | 已完成 |
| P3 | 文件管理 / 文件动态 | 已完成 |
| P4 | 智能分类 / 缓存清理 / 重复文件 / 空间分析 | 已完成 |
| P5 | 设备页：本地磁盘、外部存储、NAS | 已完成 |
| P6 | 设置 / 帮助与反馈 | 已完成 |
| P7 | 深浅主题、减少动效、响应式适配 | 已完成 |
| P8 | UI 基础组件自定义下拉框（CustomSelect） | 已完成 |
| P9 | Tauri 2 工程骨架 | 已完成（真实窗口已验证） |
| P10 | 仓库与持续版本管理（Git + CI） | 已完成 |
| P11 | FluidMotion 动效系统与 Motion Tokens | 已完成 |
| P12 | 缓存清理状态机与数据过渡 | 已完成 |
| P13 | Tauri 真实只读磁盘能力（卷、目录、扫描） | 已完成 |
| P14 | 大模型 Provider Adapter、成本控制与隐私 | 阶段 A / B 已完成（阶段 C 属于 P16） |
| P15 | Windows EXE 打包与发布 | 已完成（NSIS EXE 已产出并验证） |
| P16 | Rust 真实清理与安全机制 | 已完成（临时目录测试通过；真实窗口人工验收待执行） |
| P17 | V0.6.0 阶段一：移除生产环境演示数据 | 已完成（typecheck / test / build / 浏览器冒烟通过） |
| P18 | V0.6.0 阶段二：真实设备、文件浏览与容量统计 | 已完成（真实窗口：设备列表与真实目录已验证；写操作待人工点击验收） |
| P19 | V0.6.0 阶段三：真实空间分析与文件分类 | 已完成（Rust 聚合 + 硬链接去重；typecheck / test / build / cargo test 通过；界面待真实窗口验收） |
| P20 | V0.6.0 阶段四：FluidSearch 持久化索引与真实搜索 | 已完成（SQLite 索引 + 真实窗口：建索引 / 检索 / 定位 / 取消均已验证） |
| P21 | V0.6.0 阶段五：实时增量索引 | 已完成（`ReadDirectoryChangesW` 递归监听 + 去重合并增量写库；真实运行中创建 / 改名 / 追加 / 删除均已验证；USN/MFT 快路径仍未接入） |
| P22 | V0.6.0 阶段六：Alt+Space 浮窗与自然语言搜索 | 已完成（Rust 全局热键 + 独立浮窗，结构化检索 + 本地规则解析 + 显式触发的 AI 解析；typecheck / test / build / cargo test 通过；真实窗口热键验收待执行） |
| P23 | V0.6.0 阶段七-A：真实重复文件识别 | 已完成（体积预筛 + SHA-256 内容指纹、可暂停/取消、只读展示、副本移入隔离区；cargo test 17 passed / 前端 45 passed；真实窗口界面待验收） |
| P24 | V0.6.0 阶段七-B：清理预览逐文件勾选与隔离区容量 | 已完成（预览逐文件勾选 + include 白名单执行、隔离区 20 GiB 上限与占用展示；cargo test 18 passed / 前端 45 passed；真实窗口界面待验收） |
| P25 | V0.6.0 阶段八：动效核查、性能实测与 EXE 构建 | 已完成（动效令牌与 reduced-motion 核查 + 浏览器运行时采样、3 项 release 性能实测、NSIS EXE 0.6.0 产出 4.04 MiB；真实窗口帧级性能与安装包运行待人工验收） |
| P26 | V0.6.0 安装器替换（WPF Setup + WiX MSI）与真实窗口全量验收 | 已完成（`installer/` 工程接入、NSIS 停用、安装 / 启动 / 卸载 / 重装验收通过；浮窗、重复文件、隔离区恢复、首屏耗时已在真实窗口验证；AI 端到端与签名仍受凭据 / 证书阻塞） |
| P27 | V0.6.0 稳定性：修复界面未响应卡死 | 已完成（Tauri 阻塞命令全部改为 async + `spawn_blocking`；前端增加请求令牌与并发复用守卫；typecheck / build / 前端 45 passed / Rust 18 passed 通过） |
| P28 | C 盘近期缓存增长 | 已实现，待发布 |

## 近期完成（倒序）

### 2026-12-17 · C 盘近期缓存增长

- 应用在后台为清理白名单识别的 C 盘位置建立基线，每 5 分钟比较一次，可手动刷新。快照只读取文件元数据，跳过重解析点与受保护文件。SQLite 保留当前基线和近 24 小时的变化记录。读取受限或达到扫描上限的目录保留旧基线，并从当次汇总中排除。
- 「缓存清理」按应用展示仍在原位置的新出现文件和原有文件增长，超过 512 MiB 时在主界面提醒。目录可直接打开原有清理预览，默认不勾选文件。隔离与恢复会触发刷新，已恢复的同一文件按原有记录比较。
- AI 助手默认使用本机快照回答。模型解读从用户已允许的目录取统计，确认发送前显示确切消息。请求只包含固定类别、数量和字节数。
- 自动检查记录的是观察时的文件变化。短时间内创建又删除的文件可能观察不到，新发现的位置先建立基线。大小使用逻辑文件大小，清理执行继续使用既有保护规则与可恢复隔离区。
- 验证通过 npm 类型检查、生产构建、49 项前端单测与 22 项 Rust 单测（3 项性能测试按原设置跳过）。Windows 独立测试配置已验证启动时自动建立基线。真实模型请求仍待可用凭据验收。

### 2026-12-15 · V0.6.0 修复多次点击与磁盘分析时的界面「未响应」

- 根因：Tauri 2 中同步 `#[tauri::command]` 在窗口主线程执行。此前卷枚举（含设备属性 IOCTL / 网络盘查询，且概览页每 10s 轮询）、目录读取、缓存位置扫描与清理预览 / 执行 / 恢复 / 永久删除、索引统计与检索、目录分析 / 重复文件开始扫描、文件打开 / 定位 / 复制 / 移动等命令均为同步函数；分析盘或磁盘繁忙时这些命令阻塞 Win32 消息循环，叠加多次点击并发请求，Windows 判定窗口「未响应」。
- Rust 后端：`disks.rs`（`list_volumes`）、`fs_browse.rs`（`list_directory`）、`scan.rs`（`start_scan`）、`analysis.rs`（`analyze_directory`）、`duplicates.rs`（`duplicates_scan`）、`cleanup.rs`（`cleanup_scan` / `cleanup_plan` / `cleanup_execute` / `cleanup_quarantine_usage` / `cleanup_batches` / `cleanup_restore` / `cleanup_purge` / `cleanup_trash_paths`）、`search_index.rs`（`index_build` / `index_watch_start` / `index_stats` / `search_files`）、`fileops.rs`（`open_path` / `reveal_path` / `copy_entries` / `move_entries`）全部改为 `pub async fn`，内部用 `tauri::async_runtime::spawn_blocking` 执行原有阻塞逻辑；`State` 先 `inner().clone()` 再移入闭包，原注册表 / 保护规则 / 返回语义保持不变。
- 前端并发守卫：`RealFilesBrowser.tsx` 用 `loadSequence` 令牌丢弃过期目录响应；`store/devices.ts` 复用 in-flight 卷读取 Promise；`pages/Overview.tsx` 改用 `useVolumes()` 单一数据源并复用 `refresh`；`RealStoragePanel.tsx` 用 `loadingRef` / `taskRef.current` 阻止重复刷新与重复启动扫描；`RealCleanup.tsx` 用 `scanningRef` 阻止重复扫描与目录选择并在 `finally` 复位；`store/search.ts` 用 `searchRequestId` 只接收最后一次检索结果，`refreshStats` 复用并发请求。
- 验证：`npm run typecheck` 通过；`npm run test` 45 passed；`npm run build` 通过；`cargo check --target x86_64-pc-windows-msvc` 通过；`cargo test --lib --target x86_64-pc-windows-msvc` 18 passed / 3 ignored。
- 未在真实 Tauri 窗口做本轮卡死的交互复现与帧级性能复测，文档不宣称「已通过人工验收」；发布安装包已用本次改动重新构建。
- 发布：GitHub Release `v0.6.0`（https://github.com/linsion07/FileMind/releases/tag/v0.6.0 ）上传 `Setup.exe`（305,362,432 字节，sha256 `B206644B8B5F3E2C75DB0457E2276155095D7332AD510FF6BB0DE20FD87F2142`，sourceCommit `0115aa6`）与 `Setup.exe.json`；远程此前没有任何 Release / tag 资产，本地旧版 NSIS 安装包（0.2.0 / 0.5.0 / 0.6.0）已删除。

### 2026-12-11 · V0.6.0 安装器替换与真实窗口全量验收

- 安装器替换：接入用户提供的新版安装器工程到 `installer/`（WPF 外壳 `Setup.exe` + WiX 3.14.1 编译的 perUser / perMachine 两套 MSI + 内嵌 WebView2 离线包），`src-tauri/tauri.conf.json` 的 `bundle.targets` 由 `["nsis"]` 改为 `[]`，`npm run tauri build` 只产出 `filemind.exe`，正式安装包改由 `installer/scripts/Build.ps1` 产出 `installer/dist/Setup.exe` + `Setup.exe.json`。构建契约要求 tauri 版本为 `X.Y.Z`、`identifier = app.filemind.desktop`、`bundle.resources` / `externalBin` 为空、payload 为 x64 PE 且 `ProductVersion` 与版本号一致。
- 打包产物（本机，仓库外构建目录）：`C:\build\filemind-setup\Setup.exe`（约 305 MB，含两套 MSI 与 WebView2 1.3.327.23 离线包）与 `Setup.exe.json`（version 0.6.0、architecture x64、payload / WebView2 SHA-256、`authenticode: NotSigned`）。构建时 WebView2 需 Authenticode `Valid` + `CN=Microsoft Corporation` + ≥50 MB；`installer/dist/` 已加入 `.gitignore`，避免 vite 监视构建产物导致 `EBUSY`。
- 安装 / 启动 / 卸载验收（真实 GUI，无 `/S` 静默参数）：首次安装选择「仅当前用户」+ 自定义目录 `E:\FileMindAccept` + 桌面与开始菜单快捷方式 → 完成页显示「FileMind 已安装 / 0.6.0 已就绪」→ 完成页「启动 FileMind」成功 → 卸载默认保留数据，完成页「已卸载 FileMind / 你的 FileMind 应用数据已保留。」，安装目录、快捷方式与注册表项已移除而 `%APPDATA%\app.filemind.desktop` 保留 → 重装走默认 `%LOCALAPPDATA%\FileMind`（仅开始菜单）并再次显示 0.6.0 已就绪。
- Alt+Space 浮窗（阶段六，真实窗口）：用 `keybd_event` 发送 Alt+Space 键序触发全局热键，浮窗 760×420 显示为独立窗口并聚焦输入框；输入 `filemind` 后本地规则直接检索索引，返回「557 条结果 · 1815 ms」并列出名称 / 所在目录 / 类型 / 修改日期；Esc 后窗口隐藏（`IsWindowVisible=false`）；未配置模型时「AI 解析」按钮保持禁用，不静默请求云端。
- 重复文件识别（阶段七-A，真实窗口）：识别范围为自建临时目录 `%LOCALAPPDATA%\Temp\FileMindDuplicateAccept-2026`（3 份相同 1 MiB PDF + 2 个不同小文件）→「读取 3 个文件 · 比对 3 个 · 用时 0.0s」「重复组 1 / 冗余副本 2 / 可回收 2.0 MB / 已比对 3.0 MB」；展开组显示 3 个绝对路径、大小、修改时间与「建议保留 / 副本」标签 →「选中多余副本」后按钮变「移入隔离区 · 2.0 MB」→ 二次确认弹窗说明「将移动 2 个重复副本，隔离后占用 2.0 MB，每组至少保留一份」→ 执行后 Shell 核实两个 PDF 进入 `quarantine\fileops-1796973949367\files\` 并生成 `manifest.json`。
- 隔离区恢复（阶段七-B，真实窗口）：在「缓存清理 → 隔离区」点击该批次「恢复全部」，Shell 核实 `a\report-2026.pdf` 与 `b\report-2026 (1).pdf` 回到原目录，面板同步变为「0 个文件 · 3 个批次」、该批次状态「已恢复 2」、按钮禁用；验收结束后删除临时目录。
- 清理预览（阶段七-B，真实窗口，只读部分）：扫描得到「已识别 32 个可清理位置 · 共 6.57 GB」（安全 2.37 GB / 需要确认 4.20 GB / 受保护 0 项），表格逐行含复选框、文件数、占用、风险标签与说明；勾选 npm 包缓存后顶部按钮变「隔离选中 · 633 MB」、底部「已选择 1 项 · 预计隔离 633 MB」。**未对本机真实缓存执行隔离或删除**（避免破坏本机工具链，符合「不得用真实文件做删除测试」的约束）。
- 首屏耗时（真实窗口，安装后的 0.6.0 包，Win32 轮询口径）：进程启动 → 主窗口外壳可见 43 / 51 / 80 ms；→ WebView2 内容宿主（`Chrome_WidgetWin_1`）可见 378 / 394 / 394 ms。口径说明：均为热启动（文件已在系统缓存）、单机 3 次采样，不含首帧绘制完成与 React 首屏交互就绪，不作为跨设备结论；帧级 FPS 仍未测量。
- 修复：空间分析矩形树图悬浮提示曾显示 `undefined · undefined`，原因是 tooltip formatter 只读取 `params.name` 与 `data.sizeText`，ECharts 传入数组或节点包装时为空。改为兼容数组入参并回退到 `data.name` / `data.path` 与 `data.value` 体积文本，缺失体积时只显示名称。

### 2026-12-11 · V0.6.0 阶段八：动效核查、性能实测与 EXE 构建

- 版本号统一升到 `0.6.0`：`package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/lib/appInfo.ts`。
- 动效核查（代码 + 浏览器运行时）：页面切换走 `@fluid-motion/core` 的 page preset（`motionDuration.normal = 200 ms`，落在 AGENTS 要求的 180–250 ms），导航项与悬停走 `--motion-fast`（120–180 ms）；`reducedMotion`（system / on / off）在引擎层短路位移与淡入，CSS 侧另有 `prefers-reduced-motion` 与 `data-reduced-motion` 兜底，`src/motion/tokens.test.ts` 4 项断言全部通过。浏览器实测：概览 ↔ 缓存清理往返切换时页面容器 opacity 逐帧 0 → 0.14 → 0.31 → … → 1 单调上升，无白闪、无 `vite-error-overlay`、控制台无 error / warning。
- 性能实测（真实运行，非估算）：新增 3 个 `#[ignore]` 性能测试，全部只在 `%LOCALAPPDATA%\Temp\FileMind*Test-perf-*` 临时目录生成文件并在结束后删除。release 档案本机结果：
  - 目录分析 `analysis perf`：3000 个文件 / 31 个目录 → 161.9 ms（≈18,530 文件/秒，0.054 ms/文件）。
  - 索引建立 `index perf`：3000 个文件 / 321 个目录 → 151.9 ms（0.051 ms/文件）；关键词查询 20 次 12.2 ms（≈0.61 ms/次，limit 50，命中 1000 条）。
  - 重复文件 `duplicates perf`：120 MiB 内容指纹 → 163.1 ms（≈735.6 MiB/s，40 组 × 3 份）。
  - 同一套测试在 debug 档案下为 1621.6 ms / 1423.8 ms / 9243.4 ms（13.0 MiB/s），仅用于说明「性能必须用 release 验收」，不作为发布数据。
- 构建产物：`npm run tauri build` 成功，前端 2253 个模块 6.04 s 构建，release 编译 49.65 s，产出 `src-tauri/target/release/filemind.exe` 与 `src-tauri/target/release/bundle/nsis/FileMind_0.6.0_x64-setup.exe`（4.04 MiB）；前端主包 566.05 kB（gzip 165.93 kB）、ECharts 507.71 kB（gzip 170.37 kB）。
- 验证：`npm run typecheck` 通过；`npm run test` 45 passed；`npm run build` 通过；`cargo test --lib` 18 passed + 3 ignored；浏览器预览运行时核查 PASS。
- 明确未完成（不美化）：帧级性能（FPS / 首屏耗时）与动效流畅度未在真实 Tauri 窗口测量，现有数字只覆盖 Rust 后端与浏览器预览；安装包尚未完成「安装 → 启动 → 卸载」人工验收；EXE 未做代码签名。

### 2026-12-11 · V0.6.0 阶段七-B：清理预览逐文件勾选与隔离区容量

- `src-tauri/src/cleanup.rs`：`execute_roots_core` 增加 `include: Option<&HashSet<String>>` 参数，在逐项保护规则复检之后按白名单过滤——只有用户在预览中显式勾选的路径才会被移动，未勾选的文件计入 `skippedFiles` 并保留在原位置；仍保持「预览先行 + 保护规则二次校验 + 默认隔离不删除」。
- `cleanup_execute` 增加可选 `include`：为空数组时直接返回「未选择任何文件，已取消执行」；非空时规范化后作为白名单传递给 core，避免前端拼接删除逻辑。
- 新增隔离区容量上限 `QUARANTINE_LIMIT_BYTES = 20 GiB` 与 `cleanup_quarantine_usage` 命令（返回 `usedBytes` / `limitBytes` / `batchCount` / `itemCount`，只累计 `manifest.json` 中 `status == "quarantined"` 的实际占用）；达到上限时 `cleanup_execute` 拒绝执行并提示先恢复或永久删除已有批次，不做自动清理。
- `src/services/cleanup.ts`：`cleanupExecute(roots, include?)` 与 `cleanupQuarantineUsage()`。
- `src/components/RealCleanup.tsx`：预览对话框改为逐文件勾选（默认全选可隔离文件、支持全选 / 取消全选、显示已选文件数与体积、受保护行不可勾选并标注原因），执行时只传勾选路径；预览超过 200 行时说明未显示行沿用当前勾选状态，清单被后端截断时提示未列出文件本次不会移动。
- 隔离区面板新增容量行：占用 / 上限、文件数与批次数、占用进度条；达到 80% 显示警告，达到上限显示「新的清理会被拒绝」；隔离、恢复、永久删除后自动刷新占用统计；浏览器预览环境显示「占用统计不可用（需要桌面端）」而不填假数据。
- 新增 Rust 单测 `include_filter_moves_only_selected_files`：在 `%LOCALAPPDATA%\Temp\FileMindCleanupTest-*` 临时目录放 2 个缓存文件，勾选其中 1 个执行后 `movedFiles = 1` / `skippedFiles = 1`，未勾选文件仍在原位置；`quarantine_usage_in` 统计 1 批次 / 1 文件 / 占用 > 0，恢复后归零；测试结束删除临时目录。
- 验证：`npm run typecheck` 通过；`npm run test` 45 passed；`npm run build` 通过；`cargo build` 通过；`cargo test --lib` 18 passed。
- 明确未接入（不美化）：逐文件勾选尚未在真实 Tauri 窗口人工验收；预览清单受 `PLAN_FILE_LIMIT = 4000` 限制，超出部分不会在本轮移动；隔离区上限为固定 20 GiB，暂不支持用户自定义配额，也不做自动清理。

### 2026-12-11 · V0.6.0 阶段七-A：真实重复文件识别

- 新增 `src-tauri/src/duplicates.rs`：只读遍历目标目录（不跟随重解析点、跳过 `$RECYCLE.BIN` 与 `System Volume Information`、跳过小于阈值的文件与空文件），先按体积分桶，再对同体积候选以 1 MiB 分块流式计算 SHA-256 内容指纹，只有指纹完全一致才成组。
- 结果按「可回收空间」降序返回，最多 300 组、每组最多 50 个副本（`truncated` 如实标记），组内按修改时间升序并建议保留最早一份；`wastedBytes` 只累计除保留项外的副本占用，报告区分 `hashedBytes`（比对内容量）与 `wastedBytes`（隔离后可释放），不把隔离操作算作已释放。
- 进度事件 `duplicates://progress`（读取数 / 待比对 / 已比对 / 组数 / 可回收 / 当前路径 / 错误数 / 暂停态），结束后 `duplicates://done` 返回完整报告；复用 `ScanRegistry` 的暂停与取消，取消时返回部分结果并标记 `cancelled`。
- 新增 `src/services/duplicates.ts`（`startDuplicateScan` / `onDuplicatesProgress` / `onDuplicatesDone`）与 `src/store/duplicates.ts`（任务、进度、报告、暂停与错误状态，按任务 ID 过滤事件，避免上一任务的结果串台）。
- 重写 `src/pages/Duplicates.tsx`：目录选择 + 最小体积阈值、进度条与暂停 / 取消、完成统计（组数 / 冗余副本 / 可回收空间 / 已比对内容）、可展开的副本明细（体积、占用、修改时间、打开、资源管理器定位）、「选中多余副本」批量勾选与二次确认后调用 `cleanup_trash_paths` 移入隔离区。默认不勾选任何文件，避免误删；界面明确标注隔离区占用不等于已释放，永久删除仍需在「清理」页显式确认。
- 新增 Rust 单测 `groups_identical_content_only` / `reports_empty_when_no_candidates`：在 `%LOCALAPPDATA%\Temp\FileMindDuplicatesTest-*` 临时目录验证内容一致的三个文件成一组、同体积不同内容不误判、空文件与小文件被忽略、无候选时返回空报告，测试结束删除临时目录。
- 验证：`npm run typecheck` 通过；`npm run test` 45 passed；`npm run build` 通过；`cargo build` 通过；`cargo test --lib` 17 passed。
- 明确未接入（不美化）：重复文件界面尚未在真实 Tauri 窗口完成人工验收；仅比对文件内容，不处理文件夹、硬链接跨卷与云端占位文件；识别依赖本地磁盘读取，超大目录耗时随内容量增长，尚未提供进度预估时间。

### 2026-12-11 · V0.6.0 阶段六：Alt+Space 浮窗与自然语言搜索

- 新增 `src-tauri/src/quicklaunch.rs`：`RegisterHotKey(null, id, MOD_ALT|MOD_NOREPEAT, VK_SPACE)` 注册全局热键，专用线程 `GetMessageW` 消息循环处理 `WM_HOTKEY`（退出时 `UnregisterHotKey`）；`QuickState` 记录 `registered` 与失败原因，`QuickStatus { hotkey, registered, error }` 供界面如实显示。注册失败（被其他程序占用等）不静默，返回错误码文案。
- 浮窗为独立第二窗口（label `quick`，`index.html?window=quick`），760×420、无边框、不可缩放、置顶、不占任务栏、启动时隐藏创建（避免首次唤起延迟）；`CloseRequested` 转为隐藏、`Focused(false)` 自动隐藏，保证热键随时可再次唤起；显示时 `emit_to("quick", "quick://show", ())` 通知前端重置状态。命令 `quick_hide` / `quick_status`，`capabilities/default.json` 的 `windows` 增加 `"quick"`。
- `src-tauri/src/search_index.rs` 的 `search_files` 增加可选 `filters`（`SearchFilters`：`extensions` / `kinds` / `minSize` / `maxSize` / `modifiedAfterMs` / `modifiedBeforeMs` / `dirsOnly` / `filesOnly` / `root` / `sort`），动态拼装 WHERE / ORDER BY / LIMIT（参数走 `params_from_iter`，不拼接用户输入）；`filters` 为 `None` 时行为与旧版纯关键词检索一致，空关键词且无条件时返回空结果，不做全表返回。类型大类映射 `KIND_EXTENSIONS`（image / video / audio / document / sheet / slide / archive / code / app）。
- 新增 `src/lib/nlQuery.ts`（纯函数，无副作用）：本地解析大小（`大于 100MB`、`500MB 以内`）、时间（今天 / 昨天 / 本周 / 上月 / 最近 N 天等）、扩展名（`.pdf` 与 `pdf 文件 / pdf 格式`）、类型大类、仅文件夹 / 仅文件、排序偏好，剩余文本作为关键词；`describePlan` 生成界面条件描述，`parseAiFilters` 严格校验 AI 返回的 JSON 并对缺失字段回退本地结果。
- 新增 `src/lib/nlQuery.test.ts`（11 个用例，固定时间基准）：覆盖纯关键词、口令前缀剥离、类型 + 大小、相对天数 + 后缀大小、中文数字、固定区间、点号扩展名、`pdf 文件` 写法、仅文件夹 / 排序、条件与关键词并存、无法识别内容保持原样。
- 新增 `src/pages/QuickLauncher.tsx`：输入即搜（150ms 防抖，`requestToken` 丢弃过期响应），↑↓ 选择、Enter 打开、Ctrl+Enter 在资源管理器定位、Esc 隐藏；空态给出示例问句与「该能力需要先建立索引」提示；「AI 解析」按钮才发起真实模型请求（快速模型 + Key / 额度校验 + 脱敏，只发送检索语句不含路径，记录 token 用量与费用），未配置模型时明确回退本地规则结果。
- `src/main.tsx` 按 `?window=quick` 分流渲染浮窗，主界面结构不变；`src/services/search.ts` 新增 `quickStatus` / `quickHide` / `onQuickShow` 与 `SearchFilters`；`src/store/search.ts` 记录 `lastQuery` 并传结构化条件；`src/pages/Search.tsx` 显示解析出的条件徽标（类型 / 扩展名 / 大小 / 时间 / 排序）与 Alt+Space 提示，`kindOfExtension` 迁入 `src/components/fileIcons.tsx` 复用。
- 验证：`npm run typecheck` 通过；`npm run test` 45 passed（新增 11 个 nlQuery 用例）；`npm run build` 通过；`cargo build` 无警告；`cargo test --lib` 15 passed（新增 `filters_restrict_by_kind_size_and_time`）。
- 明确未接入（不美化）：热键唤起、浮窗检索与 AI 解析尚未在真实 Tauri 窗口人工验收；AI 解析不支持流式输出，仍是单轮请求；索引枚举方式继续如实标注 `directory-walk`，未使用 USN / MFT；浮窗依赖前端同源资源，浏览器预览下热键与浮窗不可用（仅主窗口可用）。

### 2026-12-11 · V0.6.0 阶段五：实时增量索引

- `src-tauri/src/search_index.rs` 新增增量监听：每个索引根目录一个 `ReadDirectoryChangesW` 递归监听线程（`FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OVERLAPPED`，缓冲区 256 KB），以 `CreateEventW` + `WaitForSingleObject` 做 500ms 切片等待，每轮检查停止标志，退出时 `CancelIo` + `CloseHandle`；`start_watch` 用 `std::panic::catch_unwind` 包裹监听循环，panic 时写入 `last_error` 而非静默退出。
- 新增 `IndexWatchRegistry`（`add_entry` / `stop_all` / `roots` / `record_changes` / `changed_count` / `last_event_ms` / `set_error` / `error` / `status`）与 `IndexWatchStatus`（`active` / `roots` / `changes` / `last_event_ms` / `last_error`），由 `lib.rs` 以 `.manage()` 注册；应用启动时 `autostart_watch(&handle, &registry)` 对有索引数据的根目录自动开启监听。
- 新增命令 `index_watch_start` / `index_watch_stop` / `index_watch_status`，事件 `index://changed`（节流 400ms，未推送的计数不丢）；前端 `src/services/search.ts` 新增 `indexWatchStatus` / `indexWatchStart` / `indexWatchStop` / `onIndexChanged`，`src/store/search.ts` 新增 `watch` / `refreshWatch` 并在收到事件时刷新统计。
- 新增 `apply_changes` 增量写库：`Added` / `RenamedNew` 只 `upsert_row` 并就目录 `upsert_subtree`，`Modified` 只 `upsert_row`，`Removed` / `RenamedOld` 走 `remove_rows` 前缀删除子树；每一步同步修正 `meta` 中的 `files_count` / `dirs_count`，因此监听期间统计不需要 `COUNT(*)` 全表扫描。
- 新增两条关键性能 / 正确性保护：
  - `is_database_file` 过滤索引库自身（`fluidsearch.db` / `-wal` / `-shm`）：否则每批增量写库都会产生新的文件事件，形成自激反馈环并挤掉真实变更。
  - `remove_rows` 改用 `prefix_bounds` 的主键范围查询（`path >= lower AND path < upper`）替代带 `ESCAPE` 的 `LIKE`：实测 `EXPLAIN QUERY PLAN` 由全表扫描（1.6M 行约 317 ms/次）变为 `idx` 范围命中（约 6.6 ms/次）。
  - `Modified` 不再对目录调用 `upsert_subtree`：临时目录（约 32k 行）被整体重走约 11 秒，会阻塞监听线程并丢事件。
- 监听线程内按路径去重合并：`queued: HashMap<path, NotifyAction>`，等待时长取「500ms 切片 / 400ms 事件节流 / 250ms 合并窗口」三者最小值；`queued.len() >= 2000` 或窗口到期才 `apply_changes`，把整卷事件流（实测约 300 批/s 量级）的写放大压在可接受范围。
- 前端全局搜索页新增实时监听状态行：「实时监听中 · 已增量更新 N 次」/「实时监听未启动」+ 「开启实时监听」按钮 + 最近变更时间；监听异常时显示「监听错误：…」（`lastError`）。
- 真实运行验证（进程内探针，只读查询 SQLite，未使用 UI）：在 `%LOCALAPPDATA%\Temp\FileMindWatchTest-*` 内创建文件后库内立即出现（`('watch-probe.txt', 34, 0)`），重命名后旧路径消失、新路径出现（`('watch-probe-renamed.txt', 34, 0)`），追加内容后大小更新（`44`），删除后查询返回 `None`，新建目录入库为 `('FileMindWatchTest-…', 0, 1)`，删除目录后 `files_count` / `dirs_count` 同步回退（`1415521` / `232982`）。
- 验证：`cargo build` 无警告；`cargo test --lib` 14 passed（新增 `prefix_bounds_only_covers_children`、`database_files_are_ignored_by_watch`、`apply_changes_tracks_create_modify_remove`，临时目录为 `%LOCALAPPDATA%\Temp\FileMindIndexTest-*`，结束后删除）；`npm run typecheck`、`npm run test`（34 tests）、`npm run build` 通过。
- 明确未接入（不美化）：USN（`FSCTL_ENUM_USN_DATA`）/ MFT 快路径仍未接入，索引统计中的 `method` 仍为 `directory-walk`，全盘完整重建仍需约 23 分钟、库约 898 MB；界面与文档均不宣称使用 USN。
- 已知遗留：`search_files` 仍为 `LIKE` 匹配（1.6M 行约 300 ms/次），属后续性能优化项；监听为进程内线程，应用退出后期间的变更不会被补偿（重启后需重建索引或等待再次变更）。

### 2026-12-11 · V0.6.0 阶段四：FluidSearch 持久化索引与真实搜索

- 新增 `src-tauri/src/search_index.rs`：`rusqlite`（bundled）持久化文件名索引，库为 `app_data_dir()/fluidsearch.db`（本机实测 `C:\Users\<用户>\AppData\Roaming\app.filemind.desktop\fluidsearch.db`，`journal_mode=WAL`）；表 `files(path 主键, name, name_lower, ext, size, allocated, created_ms, modified_ms, is_dir, volume, parent, root)` + `meta(key, value)`，索引 `idx_files_name_lower`、`idx_files_root`。
- 命令：`index_build(roots)` / `index_cancel(taskId)` / `index_stats()` / `search_files(query, limit)`，事件 `index://progress`（每 150ms）/ `index://done`；取消复用 `scan.rs` 的 `ScanRegistry` + `ScanControl`（新增 `cancel()`），前端不直接 `invoke`。
- 枚举方式如实标注为 `directory-walk`（栈式目录遍历，跳过 `$RECYCLE.BIN` / `Recycler` / `System Volume Information` 与重解析点）；USN / MFT 快路径留待阶段五，界面明确写「目录遍历（USN 增量索引尚未接入）」。
- 重建幂等：每个 root 先 `DELETE FROM files WHERE root = ?1` 再写入；每 1000 行一个事务，错误上限 30 条。
- 检索：`%` / `_` / `\` 反斜杠转义后 `LIKE ... ESCAPE '\'`，排序「完全一致 → 前缀 → 包含」再「目录优先、修改时间倒序」；`limit` 默认 200、上限 500，返回真实 `elapsedMs` 与 `indexed`。
- 统计与检索改用只读连接（`SQLITE_OPEN_READ_ONLY`，不再执行建表 / `PRAGMA journal_mode`）：实测在**建索引写入进行中**也能读到最新统计与进度（896 MB 库 + 602 MB WAL 并存时读取不阻塞），不再与写连接争抢 WAL 锁。
- 统计读取提速：`index_build` 结束时把 `files_count` / `dirs_count` 写入 `meta`，`collect_stats` 优先读这两个键；旧库缺少这两个键时回退 `COUNT(*)` 全表扫描（向后兼容，1.41M 行约 6–8 秒），重建索引后统计读取立即返回，不再对 898 MB 表做两次全表计数。
- 前端：新增 `src/services/search.ts`、`src/store/search.ts`（单例订阅两个事件、按 taskId 过滤、`isDesktop` 守卫、建索引期间防重入）、`src/pages/Search.tsx`（索引状态徽标 / 建立 / 取消 / 进度 / 5 项统计 / 结果表 / 打开 / 定位 / 三种空态），`navigation.ts` 新增「全局搜索」路由，`App.tsx` 接入页面并给主内容区加 `overflow-x-hidden` 消除页面级横向滚动条。
- 读取状态占位：统计读取期间徽标显示「读取索引状态…」、内容区显示「正在读取索引状态…」，并禁用「建立索引」按钮，避免把「正在读取」误渲染成「未建立索引」而诱导用户重复建索引。
- 真实窗口验证（pid 28912，真实 Tauri 窗口）：全盘 C: / D: / E: 建立索引完成，**1,414,583 个文件 / 232,794 个目录 / 896 MB / 枚举耗时 1,369,107 ms（约 22.8 分钟）**；检索 `report` → 2543 项、显示 200 条、2149 ms；检索 `AGENTS.md` → 164 项、836 ms，命中含 `E:\新项目` 真实文件，大小 / 修改时间正确；点击「在资源管理器中定位」已由 Explorer 打开 `E:\新项目`；点击「取消索引」后按钮回到「重建索引」，显示「索引已取消 · 文件 0 个 · 目录 0 个 · 耗时 24,861 ms」，随后统计如实变为「索引不完整」并显示剩余 408,369 文件 / 53,717 目录（D: / E: 部分保留，C: 已按 root 清空）。
- 真实窗口二次验证（重启后 pid 7288，2026-12-11 13:57 完成的一次完整重建）：打开「全局搜索」首屏先显示「读取索引状态… / 正在读取索引状态…」（旧库无 `meta` 计数，走 `COUNT(*)` 回退），约 8 秒后变为「索引可用 / 1,415,148 文件 / 232,897 目录 / 898 MB / 建立时间 2026/12/11 13:57 / 枚举耗时 631,952 ms / 枚举方式＝目录遍历（USN 增量索引尚未接入）/ 索引范围 C:\ · D:\ · E:\」。说明重启后统计仍来自真实库，占位修复避免了误显示「未建立索引」。
- 已知代价（如实记录，未做美化）：`directory-walk` 全盘索引体积约 896–898 MB（1.4M 行约 1 KB/行），枚举期间持续写入使 C: 使用率由 68% 升到 69%；完整重建需要约 23 分钟（第二次完整重建实测 631,952 ms），属阶段五 USN/MFT 快路径要解决的问题。
- 验证：`cargo check` 通过；`cargo test --lib` 11 passed（新增 `build_index_is_idempotent_and_searchable`，临时目录 `%LOCALAPPDATA%\Temp\FileMindIndexTest-*`，结束后删除）；`npm run typecheck`、`npm run test`（34 tests）、`npm run build` 通过。

### 2026-12-11 · V0.6.0 阶段三：真实空间分析与文件分类

- 新增 `src-tauri/src/analysis.rs`：`analyze_directory(root)` 在 Rust 后端单次遍历完成全部聚合，返回顶层子项（`bytes` / `allocatedBytes` / `files` / `dirs`）、分类统计（`id` / `bytes` / `allocatedBytes` / `files` / `topExtensions`）、目录层级占用（最多 8 层）、最大 100 个文件、未识别文件（最多 50 个）以及 `hardlinkSavedBytes` / `hardlinkSkipped`；事件为 `analysis://progress`、`analysis://done`，沿用 `scan.rs` 的 `ScanControl`（暂停 / 继续 / 取消）与 `next_task_id`。
- 硬链接去重：每个文件以只读句柄 `CreateFileW`（`FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT`）+ `GetFileInformationByHandle` 读取「卷序列号 + 文件索引 + 链接数」，同一份数据只计字节一次但仍计文件数；稀疏 / 压缩文件用 `GetCompressedFileSizeW` 记录实际占用。
- 分类规则：`category_of` 按扩展名白名单归为 image / video / audio / document / archive / code / installer / font / database / binary / other；`"ts"` 归代码而非视频。前端 `src/lib/fileCategory.ts` 仅提供标签与说明，不参与判定。
- 有界传输：顶层子项超过 60 个时合并为「其他（合并显示）」（`path` 为空，保证各子项之和等于总量）；错误上限 50；每 150ms 推送一次进度。
- `src-tauri/src/scan.rs`：`ScanControl::new` / `wait` / `paused_now`、`next_task_id`、`millis` / `allocated_size` / `extension_of` / `is_reparse_point` 开放为 `pub(crate)` 供分析复用；`start_scan` 改用 `next_task_id("scan")`。`lib.rs` 注册 `analysis::analyze_directory`。
- 前端：`src/services/system.ts` 新增 `AnalyzeChild` / `AnalyzeCategory` / `AnalyzeDepth` / `AnalyzeResult` 与 `analyzeDirectory` / `onAnalysisProgress` / `onAnalysisDone`；新增 `src/store/analysis.ts`（栈式逐层下钻，`back()` 不重新扫描，`analyze` / `drill` / `cancel` / `togglePause` / `reset`）；`src/components/charts.tsx` 的 `EChart` 新增 `onEvents` 用于矩形树图交互。
- `src/pages/Space.tsx` 重写：真实卷选择 / 选择目录 / 暂停 / 继续 / 取消 / 重新分析；矩形树图点击目录下钻、点击文件资源管理器定位；分类明细、占用最大的目录（前 8）、最大文件（前 8）、目录层级占用均来自真实聚合；「存储空间增长趋势」标注「未接入（需要历史快照）」，不生成推算曲线。
- `src/pages/Categories.tsx` 重写：待归类视图展示真实未识别文件（名称 / 扩展名 / 路径 / 修改日期 / 大小 / 定位），空态区分「没有未识别文件」与「尚未执行空间分析」；分类规则视图展示各分类真实计数、占用与命中扩展名；AI 辅助分类标注「未接入」。
- 验证：`npm run typecheck`、`npm run test`（34 tests）、`npm run build` 通过；`cargo check` 通过；`cargo test --lib` 10 passed（新增 `analyze_aggregates_children_categories_and_hardlinks`，测试目录为 `%LOCALAPPDATA%\Temp\FileMindAnalysisTest-*`，结束后删除）。
- 未验证：空间分析与智能分类页尚未在真实 Tauri 窗口完成人工点击验收（卷分析、树图下钻、定位、暂停 / 取消），文档不宣称界面级验收通过。

### 2026-12-11 · V0.6.0 阶段二：真实设备、文件操作与动态侧边栏

- `src-tauri/src/disks.rs`：`VolumeInfo` 新增 `busType`（nvme/sata/usb/scsi/sas/mmc/virtual/network/unknown）、`mediaType`（ssd/hdd/removable/optical/network/unknown）与 `connected`；通过 `CreateFileW("\\\\.\\X:")` + `DeviceIoControl(IOCTL_STORAGE_QUERY_PROPERTY)` 只读读取 `STORAGE_DEVICE_DESCRIPTOR.BusType` 与 `StorageDeviceSeekPenaltyProperty`，查询被拒绝时一律返回 `unknown`，界面显示「介质未知 / 总线未知」，不做任何推断。
- 新增 `src-tauri/src/fileops.rs`：`guard` / `guard_name` 路径与名称安全校验（拒绝相对路径、`..`、盘符根、Windows / Program Files / ProgramData、回收站与卷信息目录、重解析点），命令 `open_path`、`reveal_path`（资源管理器 `/select,`）、`rename_entry`、`create_folder`、`copy_entries`、`move_entries`（跨卷移动为复制 + 删除源），复制/移动均不跟随符号链接与目录联接点。
- `src-tauri/src/cleanup.rs`：`Manifest` 新增向后兼容的 `origin` 字段（`cleanup` / `fileops`），`CleanupBatch` 暴露 `origin`；新增 `cleanup_trash_paths` 命令与 `trash_core`：文件管理页的删除只会把用户显式选择的**文件**移入 `<app_data_dir>/quarantine/<batchId>/`，文件夹、只读文件、系统目录、隔离区自身一律拒绝，永久删除仍需 `cleanup_purge(confirm=true)`。
- 前端 `src/services/system.ts` 扩展 `VolumeInfo` 并新增 `openPath` / `revealPath` / `renameEntry` / `createFolder` / `copyEntries` / `moveEntries`；`src/services/cleanup.ts` 新增 `trashPaths` 与批次 `origin`。
- 新增 `src/store/devices.ts`：真实卷为唯一数据源，窗口可见时 10s 轮询，失败不回退任何演示数据。
- `src/navigation.ts`：路由改为 `StaticRouteId | device:${volumeId}`，`routeMeta` 拆为 `staticRouteMeta` + `getRouteMeta(route, volumes)`；存储设备分组改由 `buildDeviceItems` 按真实卷生成（含使用率徽标与 NAS 入口），删除硬编码 C / D / 外部存储条目。
- `layout.tsx`：侧边栏渲染真实设备并新增「刷新设备」与「未检测到可用卷」提示；工具栏与命令面板改用 `getRouteMeta` / `buildAllNavItems`。`App.tsx` 支持 `device:` 路由并负责设备轮询（最小化/隐藏时暂停）。
- `src/pages/Disk.tsx`：按真实卷 ID 匹配，卷不存在时显示「设备 XX 未连接」，展示介质/总线类型与就绪状态。
- `src/components/RealFilesBrowser.tsx`：新增打开文件、资源管理器定位、复制路径、重命名、新建文件夹、复制到 / 移动到（系统目录选择器）、移入隔离区（二次确认）与隔离区对话框（恢复 / 永久删除需确认）；双击文件改为调用系统默认应用。
- 验证：`npm run typecheck`、`npm run test`、`npm run build` 通过；`cargo check` 通过；`cargo test --lib` 9 passed（新增 `trash_paths_quarantine_and_restore`、`copy_and_move_roundtrip_in_temp_dir`、`guard_rejects_system_and_relative_paths`、`guard_name_rejects_separators_and_dots`、`volumes_report_bus_and_media_types`），全部测试目录为 `%LOCALAPPDATA%\Temp\FileMind*Test-*`。
- 未验证：真实 Tauri 窗口内的写操作人工点击验收（新建文件夹、重命名、复制 / 移动、移入隔离区与恢复）；本机非管理员运行时 `IOCTL_STORAGE_QUERY_PROPERTY` 返回「拒绝访问」，因此介质/总线显示为 `unknown`，已如实展示而非猜测。
- 真实窗口已验证（`npm run tauri dev`）：侧边栏按真实卷生成「OS C: 67% / 应用 D: 69% / 新加卷 E: 24%」并带「刷新设备」入口；文件管理显示真实 `E:\` 43 项（40 个文件夹）、真实修改时间与大小，「真实数据」徽标、新建文件夹 / 隔离区 / 刷新当前目录按钮可见；详情面板显示真实路径、来源「真实磁盘」与写操作说明。同时修正标题栏「只读模式」为「本地模式」、底部版本行「本地只读版」为「本地优先版」，避免与实际写能力矛盾。

### 2026-12-11 · V0.6.0 阶段一：移除生产环境演示数据

- 删除 `src/data/mock.ts`（1228 行演示数据集）；新建 `src/data/types.ts`（仅领域类型 + `riskMeta`）与 `src/lib/appInfo.ts`（`APP_VERSION`）。
- 概览 / 磁盘详情：容量、使用率、文件系统、就绪状态改由真实 `list_volumes` 提供；新增文件、可清理空间、重复占用、类型分布、最近变化在能力接入前显示「未接入 / 暂无数据」，并说明缺少哪项能力。
- 文件管理：桌面端只渲染 `RealFilesBrowser`；为支持磁盘页嵌入新增 `rootPath` 与 `embedded` 两个可选 props；浏览器预览显示「未接入」说明，不提供演示文件。
- 缓存清理：删除 `scanCache` / `cleanupItems` 演示实现与 629 行演示页面，仅保留 Rust 隔离清理链路；浏览器预览提示需桌面端运行。
- AI 助手：删除演示会话、演示设备与虚构统计，空会话显示「暂无对话」；本地规则回答只引用真实卷数据，取不到时明确说明；真实调用、发送预览、脱敏、用量与额度能力保持不变。
- 空间分析 / 智能分类 / 重复文件 / 文件动态 / NAS：移除虚构树图、规则、重复组、活动记录与设备，改为「等待扫描 / 未接入 / 暂无数据」空状态；空间分析保留真实卷面板。
- 侧边栏移除硬编码容量与百分比；`PageHeader` 的「演示数据」徽标默认关闭；设置与帮助文案同步为真实能力描述。
- 验证：`npm run typecheck`、`npm run test`（34 tests）、`npm run build` 通过；浏览器逐页冒烟（11 页）无「演示数据」徽标、无伪造统计、控制台 error 0。

### 2026-12-11 · V0.5.0 真实清理与安全机制（阶段 C）

- 新增 `src-tauri/src/cleanup.rs`：`classify()` 保护规则、`discover_candidates()` 缓存发现、`cleanup_plan_inner()` 逐文件预览、`execute_roots_core()` 隔离移动、`restore_batch_core()` 恢复、`purge_batch_core()` 永久删除、`list_batches()` 批次列表；命令 `cleanup_scan` / `cleanup_plan` / `cleanup_execute` / `cleanup_batches` / `cleanup_restore` / `cleanup_purge` 已在 `lib.rs` 注册。
- 保护范围落地：系统目录（`%SystemRoot%`、`Program Files*`、`ProgramData`）、任意盘的回收站 / 卷信息 / Recovery / Boot / PerfLogs、用户个人目录与 `USERPROFILE` 根、`.git` / `.svn` / `.hg`、敏感文件名与扩展名（虚拟机磁盘、数据库、密钥证书）全部默认拒绝；只有路径包含缓存白名单组件（cache、temp、npm-cache、_cacache 等）才允许清理。
- 安全执行链：执行前重新枚举 + 逐文件复检保护规则（不信任前端传入列表）、拒绝含 `..` 的路径、`symlink_metadata` 不跟随重解析点、只读文件不改属性直接记失败、跨卷用「复制 + 校验大小 + 删除源」。
- 隔离与恢复：文件移入 `<app_data_dir>/quarantine/<batchId>/files/`，`manifest.json` 为操作日志兼恢复清单；恢复时原位置已存在则失败并保留副本；永久删除需 `confirm=true`，前端另设勾选确认。
- 结果区分 `quarantinedBytes`（可恢复）与 `freedBytes`（隔离恒为 0，仅永久删除计入），界面同时展示并说明「隔离不等于释放空间」。
- 事件 `cleanup://progress` 推送处理进度；新增 `src/components/RealCleanup.tsx` 承载扫描、逐项选择、预览、进度、结果、隔离区恢复与永久删除确认；`src/pages/Cache.tsx` 改为桌面端真实 / 浏览器演示分支。
- 新增 4 个 Rust 单元测试：`guard_allows_only_cache_directories`、`guard_blocks_sensitive_files`、`plan_execute_restore_and_purge_roundtrip`、`readonly_file_is_reported_and_kept`，测试目录固定为 `%LOCALAPPDATA%\Temp\FileMindCleanupTest-*`。

**验证**：`npm run typecheck` 通过；`npm run test -- --run` 通过（3 文件 34 tests）；`npm run build` 通过；`cargo test --lib cleanup::` 通过（4 passed）；版本号统一升至 0.5.0。

**未验证**：真实 Tauri 窗口内的人工端到端操作（在临时目录中走一遍扫描 → 预览 → 隔离 → 恢复 → 永久删除）尚未执行，文档不宣称界面级验收通过；未使用任何用户真实文件作为测试对象。

### 2026-12-11 · V0.4.0 AI 成本控制与隐私（阶段 B）

- 新增 `src/lib/aiPolicy.ts`（纯函数）：本地意图分类（容量 / 清理 / 重复 / 大文件 / 查找 / 报告 / 未知）、`isLocallyAnswerable`、`recommendRole`、缓存键（FNV-1a，含问题、Model ID、目录范围、脱敏状态、提示词版本）、`CACHE_TTL_MS`（30 分钟）与 `MAX_CACHE_ENTRIES`（60）、`maskSensitiveText`（用户名、`C:\Users\<名>`、邮箱）、`estimateTokens`、`computeCost` / `formatCost`、`localDayKey` / `quotaState`、`backoffDelayMs`、`groupQuestionsByIntent`。
- 新增 `src/lib/aiPolicy.test.ts`：22 个用例覆盖上述纯函数。
- `src/store/ai.ts`：新增 `usage`（最多 500 条）、`quota`（默认 50 次/日）、`prices`、`privacy`（默认脱敏、目录范围为空）、`cache` 状态与 `recordUsage` / `clearUsage` / `setQuota` / `setPrice` / `setPrivacy` / `putCache` / `clearCache`；persist 升级 `version: 2`，持久化用量最近 200 条。
- `src/pages/AIAssistant.tsx` 重写：先本地判定再决定是否调用模型；未配置 / 浏览器预览 / 额度超限 / 缓存命中 / 失败取消各有独立路径；消息标注「演示会话 / 模型回答 / 缓存结果 / 本地规则」；新增「发送预览」「用量与额度」两个对话框与快速/深度切换。
- 本地规则回答改由 `buildLocalAnswer` 生成：桌面端容量使用真实 `listVolumes`，其余基于演示数据并明确标注「本地规则结果 · 未调用大模型」。

**验证**：`npm run typecheck` 通过；`npm run test` 通过（3 文件 34 tests）；`npm run build` 通过。浏览器预览（1440×900）验证：发送「哪些缓存可以清理」返回本地规则徽标与「未调用大模型」说明；配置 Ollama + llama3.2 后仍不触发模型调用；额度面板可添加允许目录 `D:\Projects`、保存价格 2/8 CNY 并持久化；发送预览展示系统提示词与目录范围；控制台 0 error 0 warning。

**未验证**：真实模型调用需要用户自己的 API Key，本轮未取得有效凭据，因此未在真实 Tauri 窗口完成端到端对话验证，文档不宣称调用质量或性能结论。

### 2026-12-11 · V0.3.0 大模型 Provider Adapter（阶段 A）

- 移除设置页固定模型列表（GPT-4.1 / Claude Sonnet / Qwen Max / Ollama 演示项），新增 `src/components/AiProviderSettings.tsx`：服务商列表、协议与 Base URL、密钥保存/删除、连接测试、模型目录、快速/深度分工、配置导入导出。
- 新增 `src-tauri/src/ai.rs`：`reqwest` 实现 OpenAI / OpenAI Compatible / Anthropic / Gemini / Ollama 五类协议，命令 `ai_list_models`、`ai_test_connection`、`ai_chat`、`ai_cancel`、`ai_new_request_id`、凭据读写与状态查询；支持 `extraBody`、超时 clamp、429/5xx 重试退避、错误脱敏与取消。
- 新增 `src/data/providers.ts`：19 个服务商预设（国际 / 国内 / 本地 / 自建），标注协议、区域、发现方式与隐私级别；种子模型仅收录经官方文档核实的 ID，其余依赖 Models API。
- 新增 `src/services/ai.ts` 与 `src/store/ai.ts`：桌面端真实调用，浏览器端明确报错；模型目录持久化，刷新时保留手动模型与收藏，导入配置返回新增/更新/跳过统计。
- 新增 `docs/security.md`：凭据存储、网络边界、隐私默认值、只读约束与阶段 C 清理前置规则。
- 版本升级 0.3.0（package.json / package-lock / tauri.conf.json / Cargo.toml / `APP_VERSION`）。

**验证**：`npm run typecheck` 通过；`npm run test` 通过（12 tests）；`npm run build` 通过；`cargo check` 通过（退出码 0）。真实窗口中的模型列表、连接测试与对话尚未逐一实测，阶段 B 接入 AI 助手页面时统一验收。

**未完成（阶段 B / C）**：成本控制、数据预览与目录范围控制、AI 助手真实对话已在 V0.4.0（阶段 B）落地；真实清理仍待阶段 C。

### 2026-12-10 · V0.2.0 真实只读磁盘能力

- 新增 `src-tauri/src/disks.rs`：Windows API 只读枚举卷（盘符、文件系统、总量/可用/已用、类型）。
- 新增 `src-tauri/src/scan.rs`：递归扫描目录，返回文件/目录数、体积、类别、最大文件与错误；支持暂停、继续、取消与错误上限。
- 新增 `src-tauri/src/fs_browse.rs`：单层目录浏览，`symlink_metadata` 不跟随重解析点。
- 新增 `src/services/system.ts` 与 `src/components/RealStoragePanel.tsx`；真实扫描面板挂载到空间分析页。
- 存储概览「磁盘容量」改为真实本机卷合计；本地磁盘页展示真实容量/文件系统/可用空间，健康、碎片化、温度标注「尚未接入」。
- 文件管理桌面端改为真实只读浏览（卷、面包屑、上级、搜索、排序、列表/网格、详情）；浏览器端保留演示并标注。
- 版本升级 0.2.0；`tauri.conf.json` 使用 NSIS 产出 EXE 安装包。

**验证（真实 Tauri 窗口）**：卷枚举识别 C/D/E，容量与系统一致；`E:\新项目\src\data` 扫描 1 文件/1 目录；`E:\新项目` 扫描 15,071 文件/3,208 目录；`C:\Program Files` 扫描中暂停冻结于 69,731 文件，继续至 79,201，取消返回 81,515 文件的部分结果并记录 1 项错误；本地磁盘页显示 C: 真实 NTFS、326.8 GB、已用 66.0%；文件管理页 `C:\` 显示 22 项/16 文件夹，`E:\` 显示 43 项/40 文件夹，重解析点标注「不进入」；打包 EXE 中双击 `D:\DingDing\main` 成功进入子目录（4 项/4 文件夹，面包屑 `D: › DingDing › main`）。

**打包产物（2026-12-11 00:13）**：`src-tauri/target/release/filemind.exe`（10,669,056 B）与 `src-tauri/target/release/bundle/nsis/FileMind_0.2.0_x64-setup.exe`（2,599,331 B）。打包 EXE 验证：存储概览显示真实容量合计 1858.3 GB / 已用 54%；文件管理页「此电脑 3 个卷」与真实卷列表一致。

### 2026-12-10 · 全局动效升级（FluidMotion）

- 新增 `src/motion/`：`tokens.ts`（时长/缓动/弹簧/位移/缩放/交错）、`engine.ts`（偏好读取、`animateTo` / `animateFromTo` / `animateNumber` / `setInstant` / 资源回收）、`hooks.ts`（presence / layer / press）、`layout.ts`（自研 FLIP）、`AnimatedNumber.tsx`。
- 页面过渡统一为轻微位移 + 透明度 + 弹簧（约 260ms），支持打断；侧栏、工具栏不参与位移，无白屏闪烁。
- 数据过渡：指标数字、磁盘容量、分类占比、进度条（`scaleX`）、热力图、ECharts 更新动画；首次加载与后续更新使用不同策略。
- 组件动效：按钮按压、Segmented 指示器、Switch、Dialog、Toast、CustomSelect、右键菜单、侧栏分组展开折叠。
- 缓存清理重写为六态状态机：扫描进度来自实际枚举条目，清理逐项返回结果，行淡出后列表 FLIP 重排，成功圆环 + 对勾绘制，部分失败展示原因。
- 设置新增「界面动画」开关；`data-motion="off"` 与 `data-reduced-motion="true"` 均兜底压零。
- 移除 `motion`（Motion for React）依赖与 `components/ui/motion.ts`。

**验证（Chromium 1440×900）**：10 页标题与渲染正常；快速连续切页终态 `opacity=1 / transform=none`；页面过渡帧间隔 avg 6.54ms、p95 6.4ms、max 20.94ms；开启「减少动态效果」后 `data-reduced-motion="true"`，数字直接跳到目标值（无中间帧）；清理全流程（扫描 0→11、进度 0→80%、清理 11→2 行、部分成功 + 失败 2 项、释放 18.6 GB）；控制台无错误。

### 2026-12-10 · 仓库与 CI

- 建立私有仓库并完成首次推送。
- 新增 `.gitignore`、`README.md`、`AGENTS.md`、`CHANGELOG.md` 与 `docs/`。
- 新增 GitHub Actions：类型检查、前端构建、单元测试、Rust 编译检查。

### 2026-12-10 · UI 基础组件

- 新增 `src/components/ui/CustomSelect.tsx`：图标 + 主副标题、搜索高亮、键盘导航、Portal、边缘翻转、焦点管理与 ARIA。
- 新增 `src/components/ui/motion.ts`：`FluidMotionAdapter` 接口与 CSS Transition 默认实现，可全局替换。
- 将 `components/ui.tsx` 迁移为 `components/ui/primitives.tsx`，删除原生 `Select`。
- 替换 Settings（模型/扫描频率/建议风格）、Space（设备）、Files（排序）中的原生 select。

**验证**：`select` 数量 0；搜索过滤、空状态、↑↓ + Enter、Esc、点击外部、上下翻转均通过；深浅主题截图正常；控制台无报错。

### 2026-12-10 · 桌面工程与收尾

- 新增 `src-tauri`：`Cargo.toml`、`tauri.conf.json`、`main.rs`、`lib.rs`、capabilities、自绘图标。
- 标题栏加入 `data-tauri-drag-region`。
- ECharts 按需注册，chunk 1,036 kB → 508 kB。
- favicon 内联 SVG，消除 404。

### 2026-12-10 · 设备页修复

- 外部存储 / NAS 改用 `deviceFolders` / `deviceFiles`，不再复用 C:/D: 数据。
- NAS「连接」按钮不再被输入框挤压。

## 验证记录

| 项目 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run build` | 通过，无告警 |
| 1440×900 全页面截图 | 通过，无横向溢出 |
| 1280×800 全页面截图 | 通过，表格无换行 |
| 深色主题 | 通过（首页、设置、空间分析） |
| 控制台错误 | 无 |
| CustomSelect 交互用例 | 通过（见上文） |
| 动效：页面过渡 / 数据过渡 / 清理状态机 | 通过（Chromium 观察值） |
| `npm run test` | 通过（3 文件 34 tests） |
| GitHub Actions | 通过（Typecheck · Build · Test 41s；Rust compile check 3m43s） |
| Tauri 真实窗口 | 通过（V0.2.0：卷枚举、目录浏览、扫描暂停/继续/取消） |
| Windows 打包 | 通过（filemind.exe + NSIS 安装包；打包后真实窗口复验容量与目录） |
| 真实磁盘只读性 | 通过（未跟随重解析点；无写操作命令） |
| `cargo check`（V0.3.0 AI 适配层） | 通过（退出码 0） |
| AI 本地优先 / 缓存 / 额度 / 脱敏（V0.4.0 浏览器验证） | 通过（控制台无错误；真实模型调用待用户凭据验证） |
| `cargo test --lib cleanup::`（V0.5.0） | 通过（4 tests；仅使用 `%TEMP%\FileMindCleanupTest-*` 临时目录） |
| `cargo test --lib`（V0.6.0 阶段三） | 通过（10 tests；含硬链接去重与分类聚合，目录为 `%TEMP%\FileMindAnalysisTest-*`） |
| `cargo test --lib`（V0.6.0 阶段四） | 通过（11 tests；新增索引幂等 / 精确 / 前缀 / 包含 / 目录命中 / `%` 非通配符，目录为 `%TEMP%\FileMindIndexTest-*`） |
| `cargo build`（V0.6.0 阶段五） | 通过，无警告 |
| `cargo test --lib`（V0.6.0 阶段五） | 通过（14 tests；新增前缀范围、索引库自过滤、增量写库三例，目录为 `%LOCALAPPDATA%\Temp\FileMindIndexTest-*`） |
| 实时增量索引真实运行（V0.6.0 阶段五） | 通过：探针在临时目录创建 / 重命名 / 追加 / 删除后，索引库记录与 `files_count` / `dirs_count` 均同步正确（探针只读查询 SQLite，未占用 UI） |
| `cargo build`（V0.6.0 阶段六） | 通过，无警告 |
| `cargo test --lib`（V0.6.0 阶段六） | 通过（15 tests；新增 `filters_restrict_by_kind_size_and_time`） |
| `npm run test`（V0.6.0 阶段六） | 通过（4 文件 45 tests；新增 11 个 `nlQuery` 用例） |
| Alt+Space 浮窗（V0.6.0 阶段六，真实窗口） | 通过：`keybd_event` 发送 Alt+Space 键序后浮窗 760×420 显示并聚焦输入框；输入 `filemind` 返回「557 条结果 · 1815 ms」；Esc 后 `IsWindowVisible=false`；未配置模型时「AI 解析」禁用 |
| `cargo test --lib`（V0.6.0 阶段七-A） | 通过（17 tests；新增 `groups_identical_content_only` / `reports_empty_when_no_candidates`，仅在临时目录创建文件） |
| `npm run test` / `npm run build`（V0.6.0 阶段七-A） | 通过（45 tests；构建成功） |
| 重复文件识别界面（V0.6.0 阶段七-A，真实窗口） | 通过：临时目录 3 份相同 1 MiB PDF → 1 组 / 2 副本 / 可回收 2.0 MB；「选中多余副本」→ 二次确认 → 移入隔离区，Shell 核实文件进入 `quarantine\fileops-1796973949367\files\` 与 `manifest.json`；临时目录已删除 |
| `cargo test --lib`（V0.6.0 阶段七-B） | 通过（18 tests；新增 `include_filter_moves_only_selected_files`，仅在临时目录创建文件） |
| `npm run test` / `npm run build`（V0.6.0 阶段七-B） | 通过（45 tests；构建成功） |
| 清理预览逐文件勾选与隔离区容量（V0.6.0 阶段七-B，真实窗口） | 通过：扫描 32 个位置 6.57 GB（安全 2.37 GB / 需确认 4.20 GB / 受保护 0），逐行勾选后按钮与底部统计同步为「隔离选中 · 633 MB」；隔离区面板显示「2 MB / 上限 20.00 GB、2 个文件 · 3 个批次」；点「恢复全部」后文件回到原路径、批次显示「已恢复 2」且占用归零。未对本机真实缓存执行隔离 / 删除 |
| 动效运行时核查（V0.6.0 阶段八，浏览器预览） | 通过：页面容器 opacity 逐帧单调上升，无白闪、无错误遮罩、控制台无 error / warning；真实窗口帧级数据未测 |
| 性能实测（V0.6.0 阶段八，release） | 通过：目录分析 3000 文件 161.9 ms、索引 3000 文件 151.9 ms + 查询 0.61 ms/次、重复文件指纹 735.6 MiB/s（临时目录，测后删除） |
| release 构建与打包（V0.6.0） | 通过：`filemind.exe` 与 `FileMind_0.6.0_x64-setup.exe`（4.04 MiB，NSIS/x64）；NSIS 已停用，改用 `installer/scripts/Build.ps1` 产出的 `Setup.exe` |
| 新版安装器构建（V0.6.0） | 通过：`Setup.exe` 约 305 MB（perUser / perMachine 两套 MSI + WebView2 1.3.327.23 离线包），`Setup.exe.json` 记录 version 0.6.0 / x64 / payload 与 WebView2 SHA-256 / `authenticode: NotSigned` |
| 安装 → 启动 → 卸载（真实窗口，V0.6.0） | 通过：自定义目录 `E:\FileMindAccept`、仅当前用户、桌面 + 开始菜单 → 完成页「FileMind 已安装 / 0.6.0 已就绪」→ 启动成功；卸载默认保留数据，目录 / 快捷方式 / 注册表项移除而 `%APPDATA%\app.filemind.desktop` 保留；重装走 `%LOCALAPPDATA%\FileMind` 成功 |
| 首屏耗时（真实窗口，V0.6.0 安装包） | 通过（有限口径）：进程启动 → 主窗口外壳 43 / 51 / 80 ms；→ WebView2 内容宿主 378 / 394 / 394 ms；热启动 3 次采样，未含首帧绘制与交互就绪，帧级 FPS 未测 |
| 全局搜索真实窗口（V0.6.0 阶段四） | 通过：全盘索引 1,414,583 文件 / 232,794 目录 / 896 MB / 枚举 1,369,107 ms；`report` 2543 项 2149 ms；`AGENTS.md` 164 项 836 ms 并命中 `E:\新项目`；「在资源管理器中定位」已打开 `E:\新项目`；取消索引后按钮与统计如实回退（索引不完整 408,369 文件） |
| 全局搜索重启后读取统计（V0.6.0 阶段四） | 通过：13:57 重建库（1,415,148 文件 / 232,897 目录 / 898 MB / 631,952 ms）重启后先显示「读取索引状态…」，约 8 秒后显示「索引可用」与上述真实统计；旧库无 `meta` 计数时走 `COUNT(*)` 回退 |
| release 构建与打包（V0.5.0） | 通过：`filemind.exe` 与 `FileMind_0.5.0_x64-setup.exe`（3.23 MiB，NSIS/x64） |
| 远程 CI（`0c0be43`） | 通过：Typecheck/Build/Test 40s + Rust compile check 4m58s（Windows 运行器） |
| 真实清理界面（V0.5.0） | 待验证（需在真实 Tauri 窗口用临时目录人工走一遍；未使用用户真实文件） |

## 下一步

1. 用有效的服务商凭据在真实 Tauri 窗口完成端到端对话验证（当前无凭据，链路只能验证到「未配置 / 连接失败如实提示」），并补充流式输出。
2. 将同类文件聚合问题合并为单次批量请求，减少重复上下文开销。
3. 接入 USN（`FSCTL_ENUM_USN_DATA`）/ MFT 快路径，替代 `directory-walk` 全盘重建（当前 1.4M 行约 898 MB、完整重建约 23 分钟），并优化 `search_files` 的 `LIKE` 扫描。
4. 接入 SMART 只读接口，替换磁盘页「尚未接入」项。
5. 补齐 Windows 发布流水线：代码签名证书（当前 `authenticode: NotSigned`）、带签名的自动构建与发布。
6. 安装器剩余人工验收：干净机首次安装、所有用户（perMachine，需 UAC）、旧 NSIS 0.5.0 / 0.6.0 升级迁移、「彻底删除当前账户数据」选项。
7. 增加「退出应用」入口：主窗口关闭后进程驻留（QuickLauncher 需保持热键），当前卸载前必须先结束进程，属已知交互缺口。
8. 在真实窗口补齐帧级性能（FPS / 长任务）数据，并明确首屏口径到「首帧绘制完成」。
