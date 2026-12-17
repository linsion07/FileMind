# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [未发布] - V0.6.0 开发中

### 新增（C 盘近期缓存增长）

- 缓存清理页后台检查已识别的 C 盘缓存位置，按应用展示近 24 小时仍存在的新文件与原有文件增长，可以展开明细并打开清理预览。
- AI 助手可在本地回答近期缓存增长问题。只有用户选择允许分析的目录并在预览中确认后，才会把文件数量与大小变化按缓存类别汇总发给所选模型。

### 修复（多次点击与磁盘分析时界面未响应）

- 根因：Tauri 2 的同步命令在窗口主线程执行，卷枚举、目录读取、清理扫描 / 执行 / 恢复、索引统计与检索、分析 / 重复文件启动、文件打开 / 定位 / 复制 / 移动等阻塞操作会卡住 Win32 消息循环；磁盘繁忙与多次点击并发时表现为 Windows「未响应」。
- `src-tauri/src/`：`disks.rs`、`fs_browse.rs`、`scan.rs`、`analysis.rs`、`duplicates.rs`、`cleanup.rs`、`search_index.rs`、`fileops.rs` 中的阻塞命令统一改为 `async` + `tauri::async_runtime::spawn_blocking`，原阻塞逻辑抽为 `*_sync` 私有函数，功能语义与安全保护规则不变。
- 前端：`RealFilesBrowser.tsx` 增加加载令牌丢弃过期目录响应；`store/devices.ts` 复用并发卷读取 Promise，`pages/Overview.tsx` 改为复用 `useVolumes()` 与 `refresh`；`RealStoragePanel.tsx`、`RealCleanup.tsx` 增加 `useRef` 守卫阻止重复点击启动并发任务；`store/search.ts` 只接受最后一次检索结果并复用统计刷新请求。

### 变更（安装器替换为 WPF + WiX Setup.exe）

- 接入新版安装器工程到 `installer/`：WPF 外壳 `Setup.exe`（.NET Framework 4.8，x64）+ WiX 3.14.1 编译的 `User.msi`（仅当前用户）/ `Machine.msi`（所有用户）+ 内嵌 WebView2 离线包；构建入口 `installer/scripts/Build.ps1`（必填 `-FileMindRoot`、`-WixBin`，可选 `-BuildApp`、`-WebView2Installer`、`-SignTool`），产物为 `Setup.exe` 与记录版本 / 架构 / payload 与 WebView2 SHA-256 / 签名状态的 `Setup.exe.json`。
- `src-tauri/tauri.conf.json` 的 `bundle.targets` 由 `["nsis"]` 改为 `[]`：`npm run tauri build` 现在只产出 `filemind.exe`，正式安装包统一由 `installer/scripts/Build.ps1` 产出，不再同时维护 NSIS 与 MSI 两条安装链路。
- 构建契约：tauri 版本必须为 `X.Y.Z` 且在 Windows Installer 版本上限内、`identifier = app.filemind.desktop`、`package.json` 版本一致、`bundle.resources` / `externalBin` 为空、payload 必须是 `ProductVersion` 与版本一致的 x64 PE；WebView2 离线包需 Authenticode `Valid` + `CN=Microsoft Corporation` + ≥50 MB。
- 安装器行为：仅当前用户默认装到 `%LOCALAPPDATA%\FileMind`（所有用户为 `%ProgramFiles%\FileMind`），自定义目录必须是 NTFS 固定盘、为空或不存在、不含目录联接 / 符号链接且不在 Program Files / Windows / 用户配置目录；日志与 MSI 包缓存写入 `%LOCALAPPDATA%\FileMind Setup\`；卸载默认保留应用数据。
- 新增手动触发工作流 `.github/workflows/setup.yml`（`windows-latest`，校验 WiX SHA-256 后调用 `Build.ps1` 并上传 `installer/dist` 产物）；`installer/dist/` 加入 `.gitignore`，避免构建产物被 vite 监视导致 `EBUSY`。
- `AGENTS.md` 命令表改用新安装器入口，并在已知限制中记录：安装包未签名、旧 NSIS 版本迁移未验证、所有用户（UAC）与干净机安装未验证、关闭主窗口后进程驻留且无「退出应用」入口。

### 修复（空间分析）

- 矩形树图悬浮提示在部分节点显示 `undefined · undefined`：tooltip formatter 改为兼容 ECharts 传入数组、并从 `data.name` / `data.path` 与 `data.value` 回退取值，体积缺失时只显示名称。

### 变更（阶段八：动效核查、性能实测与 EXE 构建）

- 版本号统一升到 `0.6.0`（`package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/lib/appInfo.ts`）。
- 动效核查：页面过渡使用 `motionDuration.normal = 200 ms`（AGENTS 要求 180–250 ms），导航与悬停使用 `--motion-fast`（120–180 ms）；`reducedMotion` 在引擎层短路位移 / 淡入，CSS 侧保留 `prefers-reduced-motion` 与 `data-reduced-motion` 兜底；`src/motion/tokens.test.ts` 4 项断言通过。浏览器运行时实测页面容器 opacity 逐帧单调上升，无白闪、无错误遮罩、控制台无 error / warning。
- 性能实测：新增 3 个 `#[ignore]` 性能测试（目录分析 / 索引建立与查询 / 重复文件指纹），只在 `%LOCALAPPDATA%\Temp\FileMind*Test-perf-*` 临时目录生成数据并在测后删除；release 档案本机结果：3000 文件分析 161.9 ms（≈18,530 文件/秒）、3000 文件建索引 151.9 ms + 查询 0.61 ms/次、120 MiB 指纹 163.1 ms（≈735.6 MiB/s）。
- 发布构建：`npm run tauri build` 成功，release 编译 49.65 s，产出 `FileMind_0.6.0_x64-setup.exe`（NSIS/x64，4.04 MiB）与 `filemind.exe`；前端主包 566.05 kB（gzip 165.93 kB）、ECharts 507.71 kB（gzip 170.37 kB）。
- 未完成（已在 `docs/progress.md` 标注）：真实 Tauri 窗口的帧级性能与动效流畅度未测；安装包「安装 → 启动 → 卸载」未人工验收；EXE 未签名。

### 新增（阶段七-B：清理预览逐文件勾选与隔离区容量）

- `cleanup.rs` 的 `execute_roots_core` 增加 `include` 白名单参数：只有用户在预览中显式勾选的路径才会被移动，未勾选文件计入 `skippedFiles` 并保留在原位置；执行时仍逐项复检保护规则与重解析点，保持「预览先行、默认隔离、不永久删除」。
- `cleanup_execute` 新增可选 `include`：空数组直接返回「未选择任何文件，已取消执行」，避免误触发全量隔离。
- 新增隔离区容量上限（20 GiB）与只读命令 `cleanup_quarantine_usage`（占用 / 上限 / 批次数 / 文件数，只累计 `manifest.json` 中仍处于 `quarantined` 状态的占用）；达到上限时拒绝新的清理并提示先恢复或永久删除，不做自动清理。
- `src/services/cleanup.ts` 新增 `cleanupExecute(roots, include?)` 与 `cleanupQuarantineUsage()`；页面仍不直接调用 `invoke`。
- `src/components/RealCleanup.tsx` 预览对话框改为逐文件勾选：默认全选可隔离文件、支持全选 / 取消全选、实时显示已选数量与体积、受保护文件不可勾选并标注原因；预览超过 200 行时说明未显示行沿用当前勾选状态，清单被后端截断时明确提示未列出文件本次不会移动。
- 隔离区面板新增容量行（占用 / 上限、文件数、批次数与占用进度条）：达到 80% 显示警告，达到上限显示「新的清理会被拒绝」；隔离、恢复、永久删除后自动刷新；浏览器预览环境显示「占用统计不可用（需要桌面端）」，不填充假数据。
- 新增 Rust 单测 `include_filter_moves_only_selected_files`：在 `%LOCALAPPDATA%\Temp\FileMindCleanupTest-*` 临时目录验证勾选 1/2 文件后只移动 1 个、未勾选文件仍在原位置、隔离区统计为 1 批次 / 1 文件、恢复后占用归零。

### 新增（阶段七-A：真实重复文件识别）

- 新增 `src-tauri/src/duplicates.rs`：只读遍历（不跟随重解析点、跳过 `$RECYCLE.BIN` 与 `System Volume Information`、忽略空文件与小于阈值文件），按体积分桶后对同体积候选以 1 MiB 分块流式计算 SHA-256 内容指纹，指纹完全一致才成组；新增依赖 `sha2 = "0.10"`（纯 Rust，无需 NASM）。
- 报告按可回收空间降序，最多 300 组、每组最多 50 个副本并如实标记 `truncated`；组内按修改时间升序建议保留最早一份，`wastedBytes` 只统计除保留项外的副本占用，附带 `hashedBytes`（比对内容量）与 `elapsedMs`，不把隔离操作算作已释放空间。
- 新增命令 `duplicates_scan`（复用 `ScanRegistry` 的暂停 / 取消），事件 `duplicates://progress`（读取数 / 待比对 / 已比对 / 组数 / 可回收 / 当前路径 / 错误数 / 暂停态）与 `duplicates://done`（完整报告）；取消时返回部分结果并标记 `cancelled`。
- 新增 `src/services/duplicates.ts` 与 `src/store/duplicates.ts`：页面不直接调用 `invoke`，事件按任务 ID 过滤，避免上一任务结果串台。
- 重写 `src/pages/Duplicates.tsx`：目录选择 + 最小体积阈值、进度条与暂停 / 取消、完成统计（组数 / 冗余副本 / 可回收空间 / 已比对内容）、可展开副本明细（体积、占用、修改时间、打开、资源管理器定位）、「选中多余副本」与二次确认后经 `cleanup_trash_paths` 移入隔离区；默认不勾选任何文件，界面注明隔离区占用不等于已释放，永久删除仍需在「清理」页显式确认。
- 新增 Rust 单测 `groups_identical_content_only` / `reports_empty_when_no_candidates`：只在 `%LOCALAPPDATA%\Temp\FileMindDuplicatesTest-*` 临时目录创建文件，验证内容一致成组、同体积不同内容不误判、空文件与小文件被忽略，结束后清理临时目录。

### 新增（阶段六：Alt+Space 浮窗与自然语言搜索）

- 新增 `src-tauri/src/quicklaunch.rs`：`RegisterHotKey(null, id, MOD_ALT | MOD_NOREPEAT, VK_SPACE)` 注册全局热键，专用线程 `GetMessageW` 消息循环处理 `WM_HOTKEY`，退出时 `UnregisterHotKey`；`QuickState` 记录注册结果，`QuickStatus { hotkey, registered, error }` 供界面如实展示失败原因（热键被其他程序占用时不静默）。
- 浮窗为独立第二窗口（label `quick`，`index.html?window=quick`）：760×420、无边框、不可缩放、置顶、不占任务栏、启动时隐藏创建以消除首次唤起延迟；`CloseRequested` 转为隐藏、`Focused(false)` 自动隐藏；显示时 `emit_to("quick", "quick://show", ())` 通知前端重置状态。新增命令 `quick_hide` / `quick_status`，`capabilities/default.json` 的 `windows` 增加 `"quick"`。
- `search_files` 新增可选 `filters`（`SearchFilters`：扩展名 / 类型大类 / 最小最大体积 / 修改时间区间 / 仅文件夹 / 仅文件 / 根目录 / 排序），动态拼装 WHERE、ORDER BY 与 LIMIT，参数走 `params_from_iter` 绑定；`filters` 缺省时与旧版纯关键词检索行为一致，空关键词且无条件时返回空结果而非全表返回。
- 新增 `src/lib/nlQuery.ts` 本地解析器（纯函数）：支持体积（`大于 100MB`、`500MB 以内`）、时间（今天 / 昨天 / 本周 / 上月 / 最近 N 天 / 中文数字）、扩展名（`.pdf` 与 `pdf 文件` 两种写法）、类型大类、仅文件夹 / 仅文件与排序偏好，剩余文本作为关键词；`describePlan` 生成界面条件描述，`parseAiFilters` 严格校验 AI 返回 JSON 并对缺失字段回退本地结果。
- 新增 `src/pages/QuickLauncher.tsx` 浮窗界面：输入即搜（150ms 防抖 + `requestToken` 丢弃过期响应），↑↓ 选择、Enter 打开、Ctrl+Enter 资源管理器定位、Esc 隐藏；「AI 解析」仅在用户显式点击时请求快速模型（Key / 每日额度 / 脱敏校验，只发送检索语句不含路径，并记录 token 用量与费用），未配置模型时明确回退本地规则结果。
- 新增 `src/services/search.ts` 的 `SearchFilters` 类型与 `quickStatus` / `quickHide` / `onQuickShow`；`src/store/search.ts` 记录 `lastQuery` 并传递结构化条件；`src/pages/Search.tsx` 展示解析出的条件徽标与 Alt+Space 提示；`kindOfExtension` 迁入 `src/components/fileIcons.tsx` 复用。
- 新增 `src/lib/nlQuery.test.ts`（11 个用例，固定时间基准 2026-12-11 15:30）：覆盖纯关键词、口令前缀剥离、类型 + 体积下限、相对天数 + 后缀体积上限、中文数字、固定区间、点号扩展名、`pdf 文件` 写法、仅文件夹 / 排序、条件与关键词并存、无法识别内容保持原样。
- 新增 Rust 单测 `filters_restrict_by_kind_size_and_time`：验证类型 / 体积 / 修改时间 / 仅目录与关键词的组合筛选，以及空条件不返回全表。

### 修复（阶段六）

- 条件被取走后残留的虚词会污染关键词：`大于 100MB 的图片` 曾得到关键词 `的`、`最近一个月 大于 2GB 的备份` 曾得到 `的备份`、`最近的 pdf 文件` 曾得到 `最近的`。现在解析器会剥离条件连接词、单独成词的虚词与「最近的」这类无法定位区间的修饰；同时把「最近 7 天内」的「内 / 以内 / 之内 / 以来」并入时间表达式，不再残留 `内`。

### 新增（阶段五：实时增量索引）

- `src-tauri/src/search_index.rs` 新增索引根目录的实时监听：每个根目录一个 `ReadDirectoryChangesW` 递归监听线程（`FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OVERLAPPED`，256 KB 缓冲区），`CreateEventW` + `WaitForSingleObject` 500ms 切片等待以便及时响应停止，退出时 `CancelIo` + `CloseHandle`；监听循环用 `catch_unwind` 包裹，panic 时记录到 `last_error`。
- 新增 `IndexWatchRegistry` 与 `IndexWatchStatus`（`active` / `roots` / `changes` / `lastEventMs` / `lastError`），应用启动时对已有索引的根目录自动开启监听。
- 新增命令 `index_watch_start` / `index_watch_stop` / `index_watch_status` 与事件 `index://changed`（节流 400ms），前端经 `src/services/search.ts` 调用，不直接 `invoke`。
- 新增 `apply_changes` 增量写库：新增 / 重命名写入单行（目录再补子树），修改只更新单行，删除按主键前缀删除子树，并同步修正 `meta` 中的 `files_count` / `dirs_count`。
- 前端全局搜索页新增实时监听状态：「实时监听中 · 已增量更新 N 次」/「实时监听未开启」+ 开启按钮、最近变更时间、监听错误提示。
- 新增 3 个 Rust 单测：`prefix_bounds_only_covers_children`、`database_files_are_ignored_by_watch`、`apply_changes_tracks_create_modify_remove`（临时目录 `%LOCALAPPDATA%\Temp\FileMindIndexTest-*`，结束后删除）。

### 变更（阶段五）

- `remove_rows` 改为按主键范围查询（`path >= lower AND path < upper`）删除子树：原实现使用带 `ESCAPE` 的 `LIKE` 导致全表扫描（1.6M 行约 317 ms/次），改后命中索引约 6.6 ms/次。
- 监听线程内按路径去重合并（250ms 窗口、单次上限 2000 条），把整卷事件流的写放大压到可接受范围。
- 目录 `MODIFIED` 事件不再重走整棵子树（原实现会在大目录上阻塞监听线程十余秒），只更新目录自身行。
- 过滤索引库自身文件（`fluidsearch.db` / `-wal` / `-shm`），避免增量写库产生新事件形成自激反馈环。
- 真实运行验证：临时目录内创建 / 重命名 / 追加 / 删除文件与目录后，索引库记录与 `meta` 计数均同步正确（探针只读查询 SQLite，未占用 UI）。
- 未接入说明：USN（`FSCTL_ENUM_USN_DATA`）/ MFT 快路径仍未实现，索引统计的枚举方式继续如实标注 `directory-walk`，不宣称使用 MFT。

### 新增（阶段四：FluidSearch 持久化索引与真实搜索）

- 新增 `src-tauri/src/search_index.rs`：基于 `rusqlite`（bundled SQLite）的持久化文件名索引，库文件位于 `app_data_dir()/fluidsearch.db`，开启 `journal_mode=WAL`；表 `files(path 主键, name, name_lower, ext, size, allocated, created_ms, modified_ms, is_dir, volume, parent, root)` 与 `meta(key, value)`，并对 `name_lower`、`root` 建索引。
- 索引命令：`index_build(roots)` / `index_cancel(taskID)` / `index_stats()` / `search_files(query, limit)`；进度事件 `index://progress`、完成事件 `index://done`，取消复用 `scan.rs` 的 `ScanRegistry` + `ScanControl`，前端不直接调用 `invoke`。
- 枚举方式如实标注为 `directory-walk`（栈式遍历，跳过 `$RECYCLE.BIN` / `Recycler` / `System Volume Information` 与重解析点），USN / MFT 快路径留待阶段五；每 1000 行一个 `INSERT OR REPLACE` 事务，错误上限 30 条，每 150ms 推送一次进度。
- 重建幂等：每次建索引先按 `root` 删除旧行再写入，重复建立不会产生重复记录。
- 检索：关键词按 `%` / `_` 字面量转义后 LIKE 匹配，命中排序为「完全一致 → 前缀 → 包含」，再按「目录优先、修改时间倒序」；`limit` 默认 200、上限 500，返回真实 `elapsedMs` 与 `indexed` 状态。
- 新增 `src/services/search.ts`（`indexStats` / `indexBuild` / `indexCancel` / `searchFiles` / `onIndexProgress` / `onIndexDone`）与 `src/store/search.ts`（`stats` / `building` / `progress` / `buildResult` / `query` / `response` / `searching` / `error`，单例订阅两个事件，全部经 `isDesktop` 守卫）。
- 新增 `src/pages/Search.tsx` 全局搜索页：索引状态徽标（可用 / 未建立 / 不完整）、建立 / 取消索引、进度条（文件数 / 目录数 / 当前路径）、5 项索引统计（文件数 / 目录数 / 索引大小 / 建立时间 / 枚举耗时）、结果表（文件名 / 所在位置 / 大小 / 修改时间 / 打开 / 定位），空态区分「尚未建立索引」「索引中没有匹配项」「输入关键词开始检索」。
- `src/navigation.ts` 新增 `search` 路由（工作空间分组「全局搜索」），`App.tsx` 接入页面。
- 新增 Rust 单元测试 `build_index_is_idempotent_and_searchable`：在 `%LOCALAPPDATA%\Temp\FileMindIndexTest-*` 临时目录验证文件 / 目录入库、精确 / 前缀 / 包含匹配、目录可命中、`%` 不作通配符、重建索引不产生重复行，结束后删除临时目录。

### 变更（阶段四）

- 索引统计与检索改用只读连接（`SQLITE_OPEN_READ_ONLY`，不再执行建表与 `PRAGMA journal_mode`）：实测建索引写入进行中（896 MB 库 + 602 MB WAL）也能读到最新统计，不再与写连接争抢 WAL 锁。
- 建索引结束时把 `files_count` / `dirs_count` 写入 `meta`，`index_stats` 优先读取这两个计数，不再对 1.41M 行（约 898 MB）的表做两次 `COUNT(*)`；旧库缺少这两个键时自动回退 `COUNT(*)`，重建索引后生效。
- 全局搜索页新增读取状态占位：统计读取期间徽标显示「读取索引状态…」、内容区显示「正在读取索引状态…」并禁用「建立索引」，避免把「正在读取」误显示为「未建立索引」。
- 主内容区增加 `overflow-x-hidden`，消除页面级横向滚动条（内容超宽时由表格自身的 `overflow-auto` 容器滚动）。
- 全局搜索页在建立索引期间禁用空状态中的「建立索引」按钮，避免重复触发。
- 真实窗口复验：重启后打开全局搜索，13:57 重建的索引库显示「索引可用 / 1,415,148 文件 / 232,897 目录 / 898 MB / 枚举耗时 631,952 ms / 索引范围 C:\ · D:\ · E:\」，枚举方式如实标注目录遍历。

### 新增（阶段三：真实空间分析与文件分类）

- 新增 `src-tauri/src/analysis.rs`：`analyze_directory(root)` 在 Rust 后端单次遍历完成聚合，返回顶层子项（逻辑大小 / 实际占用 / 文件数 / 目录数）、扩展名分类统计（含每类前 5 个扩展名）、目录层级占用、最大 100 个文件与未识别文件（最大 50 个），全部字段 camelCase 序列化。
- 硬链接去重：对每个文件以只读句柄调用 `CreateFileW` + `GetFileInformationByHandle`，按「卷序列号 + 文件索引」识别同一份数据，仅在首次出现时计入字节数，同时返回 `hardlinkSavedBytes` 与 `hardlinkSkipped`；稀疏 / 压缩文件同时记录 `allocatedBytes`（`GetCompressedFileSizeW`）。
- 分类规则在 Rust 侧按扩展名白名单归类为图片 / 视频 / 音频 / 文档 / 压缩包 / 代码 / 安装包 / 字体 / 数据库 / 二进制 / 未识别，`"ts"` 归代码而非视频；前端 `src/lib/fileCategory.ts` 仅提供展示文案。
- 有界传输：顶层子项超过 60 个时合并为「其他（合并显示）」且保证汇总口径一致；扫描进度沿用 `ScanControl`（暂停 / 继续 / 取消），事件为 `analysis://progress` 与 `analysis://done`。
- 前端新增 `src/services/system.ts` 的 `analyzeDirectory` / `onAnalysisProgress` / `onAnalysisDone` 与 `src/store/analysis.ts`（栈式逐层下钻，返回上级无需重新扫描）。
- `src/components/charts.tsx` 的 `EChart` 新增 `onEvents`，用于矩形树图点击进入子目录或定位文件。
- 空间分析页（`Space.tsx`）重写为真实数据页：卷选择 / 选择目录 / 暂停 / 继续 / 取消、矩形树图（点击目录下钻、点击文件在资源管理器定位）、分类明细、占用最大的目录、最大文件、目录层级占用；存储空间增长趋势标注「未接入（需要历史快照）」，不生成推算数据。
- 智能分类页（`Categories.tsx`）重写：待归类视图展示真实未识别文件（名称 / 扩展名 / 路径 / 修改日期 / 大小 / 定位），分类规则视图展示各分类真实计数、占用与命中扩展名，AI 辅助分类标注「未接入」。
- 新增 Rust 单元测试 `analyze_aggregates_children_categories_and_hardlinks`：在 `%LOCALAPPDATA%\Temp\FileMindAnalysisTest-*` 临时目录验证硬链接去重、分类聚合、层级深度与错误为空。

### 新增（阶段二：真实设备识别、动态磁盘列表与文件操作）

- 设备识别：`src-tauri/src/disks.rs` 为 `VolumeInfo` 新增 `busType`（nvme / sata / usb / scsi / sas / mmc / virtual / network / unknown）与 `mediaType`（ssd / hdd / removable / optical / network / unknown），并补充 `connected`；通过 `CreateFileW("\\\\.\\X:")` + `DeviceIoControl(IOCTL_STORAGE_QUERY_PROPERTY)` 只读读取 `STORAGE_DEVICE_DESCRIPTOR` 的 BusType、RemovableMedia 与 `StorageDeviceSeekPenaltyProperty`，查询失败一律返回 `unknown`，不做推断。
- 文件操作后端 `src-tauri/src/fileops.rs`：`guard` / `guard_name` 路径与名称安全校验（拒绝相对路径、`..`、盘符根、Windows / Program Files / ProgramData、回收站与卷信息目录、重解析点），命令 `open_path`、`reveal_path`（资源管理器 `/select,`）、`rename_entry`、`create_folder`、`copy_entries`、`move_entries`；复制与移动不跟随符号链接与目录联接点，跨卷移动为复制后删除源。
- 文件删除入隔离区：`cleanup.rs` 新增 `cleanup_trash_paths` 与 `trash_core`，只把用户显式选择的**文件**移入 `<app_data_dir>/quarantine/<batchId>/files/`；文件夹、只读文件、系统目录、隔离区自身一律拒绝；`Manifest` 新增向后兼容的 `origin` 字段（`cleanup` / `fileops`），永久删除仍只能 `cleanup_purge(confirm=true)`。
- 新增 `src/store/devices.ts`：真实卷为唯一数据源，窗口可见时每 10s 刷新，失败只记录错误，不回退任何演示数据。
- `src/navigation.ts`：路由改为 `StaticRouteId | device:${volumeId}`；存储设备分组由 `buildDeviceItems` 按真实卷生成（使用率徽标、未就绪状态、固定 NAS 入口），删除硬编码 C / D / 外部存储条目；`getRouteMeta(route, volumes)` 提供真实标题，卷不存在时显示「该设备当前未连接」。
- 前端文件管理（`RealFilesBrowser.tsx`）：双击文件用系统默认应用打开、资源管理器定位、复制路径、重命名、新建文件夹、复制到 / 移动到（系统目录选择器）、移入隔离区（二次确认）、隔离区对话框（恢复 / 永久删除需确认）。
- 设备页（`Disk.tsx`）按真实卷匹配，展示介质·总线·就绪状态；SMART 健康状态仍标注「尚未接入」。

### 变更（阶段一：移除生产环境演示数据）

- 删除 `src/data/mock.ts`（1228 行演示数据集），领域类型与展示映射迁至 `src/data/types.ts`，版本号迁至 `src/lib/appInfo.ts`；生产代码中不再存在虚构磁盘、文件、容量、趋势、建议、NAS、扫描与清理结果。
- 概览：容量、已用与可用全部来自真实 `list_volumes`；新增文件、可清理空间、重复占用、活动热力图、分类分布、最近变化、AI 建议在真实能力接入前显示「未接入 / 暂无数据」，不再显示伪造统计。
- 磁盘详情：按真实卷匹配设备，容量、文件系统、就绪状态取真实值；无匹配卷时显示「设备未连接」；目录浏览接入 `RealFilesBrowser`（新增 `rootPath` / `embedded` 支持），类型分布与最近变化改为空状态。
- 文件管理：删除演示文件树与文件表，桌面端直接使用真实只读浏览器，浏览器预览显示未接入说明。
- 空间分析：保留真实卷面板，树图、分类明细、目录与文件排行改为「等待扫描」空状态。
- 缓存清理：删除演示扫描与假清理结果（`scanCache` / `cleanupItems` 一并移除），页面只保留真实 Rust 隔离清理链路；浏览器预览提示需桌面端运行。
- AI 助手：删除演示会话与演示设备，会话列表为空时显示「暂无对话」；本地规则回答只使用真实卷数据，取不到时明确说明未获取到真实数据，真实调用、预览、脱敏、用量与额度能力保持不变。
- 智能分类、重复文件、文件动态、NAS：移除虚构规则、重复组、活动记录与设备，改为「未接入 / 等待扫描 / 暂无数据」空状态与连接引导。
- 侧边栏：移除硬编码容量与百分比（缓存 24.6G、重复 8.4G、C/D/外置/NAS 百分比），不再与真实空状态自相矛盾。
- `PageHeader` 的「演示数据」徽标默认关闭；设置与帮助文案改为真实能力描述（本地索引标注「尚未接入」）。
- 动画仍基于真实状态：无数据时热力图渲染空网格与「暂无活动记录」，不提前播放完成动画。

## [0.5.0] - 2026-12-11

### 新增

- 真实清理后端 `src-tauri/src/cleanup.rs`（Rust，唯一执行者）：新增命令 `cleanup_scan` / `cleanup_plan` / `cleanup_execute` / `cleanup_batches` / `cleanup_restore` / `cleanup_purge`。
- 缓存位置发现：只识别明确的缓存与临时目录（`%TEMP%`、npm / pip / Yarn / pnpm 缓存、Chrome / Edge / Brave / Chromium 的 Cache 系列、Firefox cache2，以及 `LOCALAPPDATA` / `APPDATA` 下深度 3 内的缓存组件），上限 32 个位置，按实际占用排序。
- 保护规则 `classify()`：仅接受盘符绝对路径且拒绝 `..`；`%SystemRoot%`、`Program Files*`、`ProgramData` 默认拒绝；任意盘的 `$Recycle.Bin` / `System Volume Information` / `Recovery` / `Boot` / `PerfLogs` 拒绝；用户个人目录与 `USERPROFILE` 根拒绝；`.git` / `.svn` / `.hg` 拒绝；敏感文件名（`pagefile.sys`、`Login Data`、`Cookies`、`key4.db` 等）与扩展名（vhd / vhdx / vmdk / qcow2 / vdi、db / sqlite / mdb / accdb、kdbx / pfx / p12 / pem / key）拒绝；最后要求路径必须包含缓存白名单组件才允许清理。
- 清理前完整预览：`cleanup_plan(roots)` 逐文件返回路径、逻辑大小、受保护原因与截断标记，不移动任何文件。
- 隔离区：文件默认移动到 `<app_data_dir>/quarantine/<batchId>/files/`，`manifest.json` 同时作为操作日志与恢复清单（记录原始路径、隔离路径、大小、实际占用、移动时间与状态）。
- 恢复与撤销：`cleanup_restore(batchId)` 按清单还原；原位置已存在则该项失败并保留隔离副本，不做覆盖；隔离路径经 canonicalize 校验必须位于批次目录内。
- 永久删除：仅 `cleanup_purge(batchId, confirm=true)` 执行，前端必须勾选确认才可触发；未传 `confirm` 时命令直接报错。
- 区分隔离与释放：报告同时返回 `quarantinedBytes`（可恢复）与 `freedBytes`；隔离操作 `freedBytes` 恒为 0，只有永久删除才计入实际释放。
- 部分失败与占用处理：只读文件不修改属性、不移动，按权限失败记录；`raw_os_error` 映射为中文原因，失败项保留在原位置并在结果卡片列出。
- 二次校验：执行时重新枚举并逐文件复检保护规则，避免预览列表截断导致漏检；不跟随重解析点（`FILE_ATTRIBUTE_REPARSE_POINT`）。
- 进度反馈：事件 `cleanup://progress` 推送批次、已处理/总数、当前路径、已隔离体积与失败数。
- 前端新增 `src/components/RealCleanup.tsx`：扫描 / 筛选 / 逐项选择（受保护项不可选）/ 清理前预览（统计、前 80 条文件明细、受保护跳过示例、隔离不释放空间提示）/ 执行进度 / 结果卡（批次、已隔离、实际释放、失败清单、日志路径）/ 隔离区面板（恢复全部、永久删除二次确认）。
- `src/services/cleanup.ts` 新增真实 API 契约与 `onCleanupProgress` 订阅；页面仍不直接调用 `invoke`。
- 新增 4 个 Rust 单元测试（保护规则白名单、敏感文件拦截、预览→隔离→恢复→永久删除全流程、只读文件失败保留），全部在 `%LOCALAPPDATA%\Temp\FileMindCleanupTest-*` 临时目录执行。
- 版本升级至 0.5.0。

### 变更

- 缓存清理页改为环境分支：桌面端渲染 `RealCleanup`（真实预览 / 选择 / 隔离 / 恢复），浏览器预览保留演示状态机并继续标注「演示模式」。
- `AGENTS.md`、`README.md`、`docs/architecture.md`、`docs/security.md`、`docs/progress.md` 同步真实清理边界。

### 安全

- 禁止默认永久删除：清理动作固定为「移入可恢复隔离区」；永久删除需单独勾选确认且不可撤销。
- 系统目录默认拒绝，仅允许经保护规则验证的缓存子目录；用户个人文档、Git 仓库、项目源码、虚拟机磁盘、数据库与凭据文件一律拒绝。
- 自动化测试只使用专门创建的临时目录，未以任何用户真实文件作为删除对象。
- 跨卷移动使用「复制 + 校验大小 + 删除源」，失败时保留源文件。

### 已知限制

- Rust 单元测试已在临时目录通过；真实 Tauri 窗口内的人工端到端验收（扫描 → 预览 → 隔离 → 恢复 → 永久删除）尚未执行，因此不对界面级行为作验收结论。
- 隔离区位于应用数据目录，不写入 Windows 回收站；恢复依赖 `manifest.json`，若手工删除该文件将无法恢复。
- 清理粒度是「缓存位置根目录」（逐项选择），不支持在预览中单独勾选某一个文件。
- 文件删除仍走 `fs::remove_file`，不做扇区级擦除。

## [0.4.0] - 2026-12-11

### 新增

- AI 调用成本控制：新增 `src/lib/aiPolicy.ts`，本地规则优先判定容量统计、缓存清理、重复文件、大文件与文件查找等意图，命中时直接返回本地结果、不调用云端模型；仅「生成分析报告」与未知问题走模型。
- 分析结果缓存：按「问题 + Model ID + 目录范围 + 脱敏状态 + 提示词版本」生成缓存键，TTL 30 分钟、最多 60 条；命中缓存不消耗额度并记录 0 Token。
- Token 与费用统计：记录每次调用的输入/输出/总 Token、耗时、重试次数与来源（云端 / 缓存 / 本地规则）；模型价格按每百万 Token 自定义（CNY / USD），未配置价格显示「未配置」。
- 每日调用额度：按本地日期（`YYYY-MM-DD`）重置，默认 50 次/日，0 表示不限额；超限时提示并降级为本地规则，不发起请求。
- 快速 / 深度模型分工落地到 AI 助手：顶部可切换分工，回答气泡显示所用模型、Token、耗时与重试次数。
- 隐私控制：发送前默认脱敏 `C:\Users\<用户名>`、自定义用户名与邮箱；「发送预览」展示实际发送的系统提示词与用户问题；用户显式添加允许分析的目录范围。
- AI 助手真实调用：桌面端走 `ai_chat`，支持请求取消、失败重试（延续 429/5xx/网络错误退避策略）；未配置服务商、浏览器预览或额度超限时明确提示并降级为本地规则。
- 用量与额度面板：今日调用数与额度、Token 合计、每日额度设置、脱敏开关、允许目录管理、模型价格、本会话问题聚合、清空缓存与用量。
- 新增 `src/lib/aiPolicy.test.ts`（22 个用例）：意图分类、脱敏、Token 估算、缓存键与 TTL、成本计算、额度状态、本地日期、退避与问题聚合。
- 版本升级至 0.4.0。

### 变更

- `src/store/ai.ts` 新增 `usage`、`quota`、`prices`、`privacy`、`cache` 状态与对应 actions；persist 升级到 `version: 2` 并提供迁移，用量最多持久化最近 200 条。
- AI 助手页消息区分「演示会话 / 模型回答 / 缓存结果 / 本地规则」来源徽标，演示数据与真实调用不再混排而不标注。

### 安全

- 演示数据中的用户目录与标题栏用户名改为通用占位（`C:\Users\Demo` / 「本地设备」），提交内容不再包含真实用户名。
- AI 请求默认脱敏用户目录、自定义用户名与邮箱；发送前可通过「发送预览」核对内容。

### 已知限制

- 真实模型调用需用户自行配置服务商与密钥，尚未在真实 Tauri 窗口内用有效凭据完成端到端验证，因此不对调用质量作结论。
- 不支持流式输出；对话为单轮请求，不发送历史对话正文。
- 同类文件聚合分析目前仅在前端按意图聚合问题，未合并为单次批量请求。

## [0.3.0] - 2026-12-11

### 新增

- 大模型配置重构为可扩展 Provider Adapter：移除 GPT-4.1 / Claude Sonnet / Qwen Max 等固定模型下拉列表，改为「服务商 → 协议 → 模型目录」三层配置。
- 新增 `src-tauri/src/ai.rs`：`reqwest` 实现五类协议适配（OpenAI、OpenAI Compatible、Anthropic、Gemini、Ollama），统一模型列表、连接测试、对话与取消命令；错误信息脱敏与截断，429/5xx/网络错误最多重试 2 次并指数退避，超时默认 60s（可配置 5s–300s）。
- 新增 `src/data/providers.ts`：19 个服务商预设（OpenAI、Anthropic、Gemini、xAI、Mistral、OpenRouter、DeepSeek、MiniMax、Moonshot、阿里百炼、智谱、火山方舟、百度千帆、腾讯混元、华为云 MaaS、Ollama、LM Studio、自定义 OpenAI Compatible、自建服务），标注协议、区域、发现方式与隐私级别。
- 动态模型发现：官方 Models API 优先，兼容接口走 `/models`，不支持自动发现的服务商回退到可更新模型目录；支持手动 Model ID、刷新、搜索、收藏、启用/停用与能力推断。
- 新增 `src/components/AiProviderSettings.tsx`：「大模型连接」设置页支持协议与 Base URL、密钥保存/删除、连接测试、模型目录管理、快速/深度模型分工、配置导入导出（不含密钥）。
- 新增 `src/store/ai.ts`：服务商与模型状态持久化（`filemind.ai`），刷新模型时保留手动模型与收藏；导入配置校验 `kind` 并返回新增/更新/跳过数量。
- 版本升级至 0.3.0。

### 安全

- API Key 经 `keyring` 写入 Windows 凭据管理器（`FileMind / ai:<providerId>`），前端仅保存 `hasCredential` 布尔值；不进入 localStorage、导出配置、日志或错误信息。
- 浏览器预览不发起任何真实网络请求，界面明确提示仅在桌面版可用。
- 请求错误统一脱敏：替换密钥原文与 `sk-` 前缀片段，响应体截断 300 字符。

### 已知限制

- 模型目录仅收录经官方文档核实的 ID，其余需刷新获取；厂商新增模型可直接通过 Models API 或手动 ID 使用。
- AI 助手页面尚未接入真实对话，成本控制、用量统计、每日额度与分析缓存尚未实现（阶段 B）。
- 不支持流式输出；对话结果一次性返回。

## [0.2.0] - 2026-12-10

### 新增

- 真实只读磁盘能力（Tauri / Rust）：`list_volumes` 枚举本机卷容量与文件系统，`list_directory` 单层目录浏览，`start_scan` / `set_scan_paused` / `cancel_scan` 目录扫描（进度事件、暂停、取消、错误跳过与上限）。
- 存储概览「磁盘容量」接入真实本机卷合计已用/总量/可用/使用率；本地磁盘页展示真实容量、文件系统与可用空间。
- 文件管理桌面端切换为真实只读目录浏览：卷列表、面包屑、上级目录、搜索、排序、列表/网格、详情面板；浏览器端保留演示数据并标注。
- 空间分析页新增真实扫描面板：选择目录、实时进度、暂停/继续/取消、错误计数与扫描摘要。
- 版本升级至 0.2.0，NSIS 打包产出 Windows 安装程序（EXE）。

### 安全

- 所有磁盘命令只读；目录浏览只读一层元数据，扫描使用 `symlink_metadata`，不跟随符号链接与目录联接点，不提供删除/移动/清理命令。

### 新增（动效）

- 接入自研 FluidMotion SDK（`@fluid-motion/core` 0.1.0），新增 `src/motion/`：Motion Tokens、统一动画适配层、React hooks、FLIP 布局过渡与 `AnimatedNumber`。
- 全局页面过渡：10 个页面统一轻微位移 + 透明度 + 弹簧，支持快速切页打断且终态稳定。
- 数据变化动画：指标数字、磁盘容量、分类占比、进度条、热力图与 ECharts 更新过渡。
- 缓存清理完整状态机：待扫描 → 扫描中 → 扫描完成 → 确认 → 清理中 → 清理结果；真实枚举进度、逐项清理、已处理行淡出与列表平滑重排、成功圆环与对勾绘制、部分失败详情。
- 设置新增「界面动画」全局开关，与「减少动态效果」共同控制动效与图表动画。

### 变更

- 基础组件动效统一走 `src/motion`：按钮按压、Segmented 指示器、Switch、Dialog、Toast、CustomSelect、右键菜单、侧栏折叠。
- 移除 `motion`（Motion for React）依赖与 `components/ui/motion.ts`，不再使用 `AnimatePresence`。

### 修复

- 清理结果区分「全部成功」与「部分成功」，失败项展示原因，不把演示结果冒充真实清理。

### 性能

- 动画优先使用 `transform` / `opacity`，列表 FLIP 最多处理 40 个元素，避免为大列表创建动画实例。
- ECharts 首次初始化与后续更新采用不同策略，复用内置更新动画，避免重复驱动同一属性。

### 计划中

- 真实清理能力（删除前二次确认、回收站与权限校验）
- 持久化文件索引数据库与增量扫描
- 本地模型 API 对接与流式回答
- Windows EXE 自动构建与版本发布流水线

## [0.1.0] - 2026-12-10

首个可运行的演示版本：完成全部 14 个路由页面、设计系统与桌面工程骨架。

### 新增

- 自定义 Windows 标题栏（40px）、侧边栏（224px / 折叠 64px）、工具栏（52px）、命令面板（Ctrl+K）。
- 存储概览：连续式四列指标、方块矩阵热力图、分时活动柱状图、磁盘容量分段条、最近文件变化、AI 存储分析。
- 文件管理：树形目录、列表/网格切换、面包屑、排序、搜索、右键菜单、详情面板。
- 文件动态：点阵式柱状图、类型构成、设备来源、可筛选事件表。
- 智能分类、缓存清理、重复文件、空间分析（ECharts 矩形树图）。
- 设备页：本地磁盘 C:/D:、外部存储、NAS（含远程目录树与传输任务）。
- 设置（主题/减少动效/扫描规则/隐私/大模型连接）、帮助与反馈。
- 深浅双主题、减少动效支持、Toast、Dialog、Tooltip、骨架屏。
- 自研 `CustomSelect`：搜索、键盘导航、Portal、边缘翻转、无障碍、FluidMotion 适配接口。
- Tauri 2 工程骨架（配置、入口、最小权限、自绘图标）。
- GitHub Actions：类型检查、构建、单元测试、Rust 编译检查。

### 修复

- 1280×800 下文件表格列换行与详情面板挤压。
- 外部存储 / NAS 设备页复用本地磁盘目录数据的问题。
- NAS 添加连接按钮被输入框挤压截断。

### 性能

- ECharts 改为按需注册，图表 chunk 从 1,036 kB 降至 508 kB。
