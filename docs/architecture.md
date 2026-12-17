# 架构说明

## 1. 总览

```
┌─────────────────────────────────────────────────────────────┐
│ Tauri 2 窗口（无系统边框，1440×900，最小 1180×720）           │
│  ├─ TitleBar 40px   （data-tauri-drag-region + 窗口控制）     │
│  ├─ Toolbar 52px    （面包屑 / 命令面板入口 / 操作）          │
│  ├─ Sidebar 224px   （分组导航，可折叠至 64px）               │
│  └─ Page Router     （14 个页面 + FluidMotion 页面过渡）      │
└─────────────────────────────────────────────────────────────┘
```

## 2. 分层

| 层 | 目录 | 职责 |
| --- | --- | --- |
| 页面模块 | `src/pages` | 组合组件、处理局部交互；不直接写死业务数据 |
| 组件库 | `src/components/ui` | 无业务语义的基础组件（按钮、对话框、下拉框…） |
| 领域组件 | `src/components` | 图表、文件图标、布局框架 |
| 状态 | `src/store/app.ts` | 路由、侧栏、主题、界面动画、减少动效、命令面板、Toast |
| 动效 | `src/motion` | Motion Tokens、动画适配层、React hooks、FLIP 布局过渡、数字动画 |
| 数据层 | `src/data/types.ts` | 领域类型与展示映射（`riskMeta`）；不含任何业务数据 |
| 数据层 | `src/data/providers.ts` | 服务商预设、协议标签、区域与模型目录元数据（来源 / 更新日期） |
| 服务层 | `src/services` | `system.ts`：真实只读磁盘契约（卷、目录、扫描）；`ai.ts`：模型列表、连接测试、对话与凭据；`window.ts`：窗口控制；`cleanup.ts`：真实清理契约（全部由 Rust 执行）；浏览器环境只做能力守卫，不提供演示替代 |
| 状态 | `src/store/devices.ts` | 真实卷列表（`listVolumes`）唯一数据源：初次加载、窗口可见时 10s 刷新；失败只记 error，不回退演示数据 |
| 状态 | `src/store/ai.ts` | 服务商、模型目录、请求参数、快速/深度分工、用量记录、每日额度、模型价格、隐私配置与分析缓存（persist `filemind.ai`，version 2） |
| 基础设施 | `src/lib`、`src/hooks` | 格式化、className 合并、主题解析、图表配色；`aiPolicy.ts` 为成本控制与隐私纯函数（意图分类、缓存键、脱敏、费用与额度） |
| 设计系统 | `src/styles/index.css` | CSS 变量令牌、`.panel`、`.fm-menu`、滚动条、动效规则 |

## 3. 路由

- 无路由库：`RouteId` 联合类型 + `useAppStore.route` 驱动渲染（`src/App.tsx`）。
- `RouteId = StaticRouteId | device:${volumeId}`：静态路由（概览、文件管理、空间分析、智能分类、缓存清理、重复文件、文件动态、AI 助手、设置、帮助、NAS）写在 `staticNavGroups`，磁盘路由由 `buildDeviceItems(volumes)` 按真实卷生成。
- `navigation.ts` 是导航与页面元信息的单一事实来源（分组、标签、图标、副标题）；`getRouteMeta(route, volumes)` 负责解析 `device:` 路由的真实标题，卷不存在时显示「该设备当前未连接」。
- 页面切换由 `src/App.tsx` 中的 `useLayoutEffect` + FluidMotion 驱动：进入使用页面弹簧（约 260ms），快速切换时对旧视图 `animateTo` 打断并收敛到终态，避免跳变与白屏。
- 设备页复用 `pages/Disk.tsx`，通过 `deviceId` 匹配真实卷 `C:` / `D:` / …，不存在的卷不做任何回退。

## 4. 数据流

```
真实路径（桌面端）：
services/system.ts ──invoke──► Rust 命令（list_volumes / list_directory / start_scan）
        ▲                              │
        └── scan://progress / scan://done 事件

services/cleanup.ts ──invoke──► cleanup.rs（cleanup_scan / plan / execute / restore / purge / trash_paths）
        ▲                              │
        └── cleanup://progress 事件 ────┘

设备与文件操作（桌面端）：
store/devices.ts ──► services/system.ts ──invoke──► disks.rs（list_volumes，含 busType / mediaType）
RealFilesBrowser ──► services/system.ts ──invoke──► fileops.rs（open_path / reveal_path / rename_entry /
                                                    create_folder / copy_entries / move_entries）

空状态路径（浏览器端 / 未接入模块）：
未接入能力 ──► pages 渲染「未接入 / 等待扫描 / 暂无数据」 ──► components/ui
                │
                └──► useAppStore（跨页状态：导航、主题、侧栏、Toast）
```

- V0.6.0 阶段一起，生产代码不内置演示数据：容量、目录浏览、扫描结果、清理链路全部来自真实后端；索引、分类、重复文件、文件动态、NAS 在接入前显示空状态，并说明缺少哪项能力。
- 真实接口失败时只提示错误并保留空/上一轮真实状态，禁止回退到硬编码数据。
- `isDesktop`（检测 `__TAURI_INTERNALS__`）只用于能力守卫：浏览器预览下不执行真实命令，也不伪造数据。
- 切换主题写入 `filemind.app`（Zustand persist），`index.html` 内联脚本读取 `filemind.theme` 以避免首屏闪烁。

## 5. 动效

分层结构：

| 文件 | 职责 |
| --- | --- |
| `motion/tokens.ts` | 全局唯一的时长、缓动、弹簧、位移、缩放、交错参数；页面/组件不得自行定义 |
| `motion/engine.ts` | 读取偏好（`motionEnabled` / `reducedMotion` / 系统查询）、`animateTo`、`animateFromTo`、`animateNumber`、`setInstant`、`will-change` 与资源回收 |
| `motion/hooks.ts` | `usePresenceMotion`（进出场）、`useLayerMotion`（浮层）、`usePressMotion`（按压） |
| `motion/layout.ts` | 自研 FLIP：基于 `[data-motion-key]` 的 `offsetLeft/offsetTop`，最多 40 个元素 |
| `motion/AnimatedNumber.tsx` | 帧内直接写 `textContent`；首次不播动画，后续平滑过渡 |

- 页面与浮层进入、数据更新、组件反馈全部通过上述封装调用 FluidMotion，禁止在页面内重复实现动画逻辑。
- 统一时长：Instant 80 / Fast 120 / Normal 200 / Smooth 280 / Slow 400 / Success 700（ms）；CSS 侧读取 `--motion-*` 同名变量，数值由 `tokens.test.ts` 校验一致。
- 弹簧使用「相对静止阈值」（`restDelta` / `restSpeed` 按本次位移归一化），保证不同幅度下收敛时间稳定。
- 首帧直接到位（`setInstant`），后续变化才过渡；避免首屏入场时出现从 0 开始的重播。
- ECharts：首次 `setOption(option, true)` 初始化，后续 `setOption(option)` 合并并复用内置更新动画；`animation` 受全局开关与减少动效控制。
- 全局开关：设置中的「界面动画」写入 `motionEnabled`，「减少动态效果」写入 `reducedMotion`；`App.tsx` 同步 `documentElement.dataset.motion` / `dataset.reducedMotion`，CSS 三处兜底将 animation/transition 压到 0.01ms。
- FluidMotion 不支持 SVG 描边属性，清理成功圆环与对勾改用 CSS `stroke-dashoffset` 关键帧，时长同样取自 `--motion-*`。

## 6. 图表

- `charts.tsx` 统一封装 `EChart`：`echarts/core` + 按需注册（Bar / Scatter / Treemap / Grid / Tooltip / Canvas）。
- 新增图表类型必须在 `echarts.use([...])` 中注册。
- 热力图、Sparkline、分段进度条为自绘 DOM/SVG，不依赖图表库。
- 配色通过 `useChartTheme()` 读取当前主题令牌。

## 7. Tauri

- `src-tauri/tauri.conf.json`：`decorations: false`、窗口尺寸与底色、`bundle.icon`、NSIS 打包目标。
- `capabilities/default.json`：`core:default` + 窗口最小化/最大化/关闭/拖拽权限 + `dialog:default`（目录选择）。
- 前端通过 `isDesktop`（检测 `__TAURI_INTERNALS__`）判断运行环境；浏览器预览时窗口与磁盘操作降级。
- 命令清单（磁盘类默认只读，写命令仅清理隔离链路与文件操作）：
  - `list_volumes`：Windows API 枚举卷（盘符、文件系统、容量、可移动/网络类型），并通过 `DeviceIoControl` 补充总线与介质类型（查询被拒绝时为 `unknown`）。
  - `list_directory(path)`：只读取一层目录元数据；`symlink_metadata` 不跟随链接，重解析点仅标记不进入。
  - `start_scan(root)` / `set_scan_paused(taskId, paused)` / `cancel_scan(taskId)`：递归扫描，事件 `scan://progress`、`scan://done`，支持暂停、取消、错误上限与最大文件列表。
  - `open_path(path)` / `reveal_path(path)`：用系统默认应用打开、在资源管理器中定位（只读旁路）。
  - `rename_entry(path, newName)` / `create_folder(parent, name)` / `copy_entries(paths, target)` / `move_entries(paths, target)`：写操作，全部先经 `fileops::guard` / `guard_name` 校验，单次上限 500 项，同名拒绝，不跟随重解析点。
  - `cleanup_scan()` / `cleanup_plan(roots)`：发现缓存位置、逐文件预览（不移动文件）。
  - `cleanup_execute(roots)` / `cleanup_batches()` / `cleanup_restore(batchId)` / `cleanup_purge(batchId, confirm)` / `cleanup_trash_paths(paths)`：隔离、批次列表、恢复与永久删除；文件管理页删除即 `cleanup_trash_paths`（仅文件，`origin="fileops"`）；永久删除必须 `confirm=true`。
  - AI 命令见第 8 节（网络调用，不触碰本地文件）。
- 体积统一按 1024³ 换算；`VolumeInfo.id` 形如 `C:`，`mount` 形如 `C:\`。
- `src-tauri/src/cleanup.rs` 是唯一可写文件的模块，写入范围限于隔离区与缓存白名单内文件；保护规则（系统目录、个人目录、Git、数据库、虚拟机磁盘、凭据文件）在预览与执行两处各校验一次。
- `src-tauri/src/fileops.rs` 负责重命名 / 新建 / 复制 / 移动的路径校验与执行，所有写路径必须先过 `guard`；删除入口不复用该模块，统一走 `cleanup.rs` 的隔离链路（`cleanup_trash_paths`），保证默认不永久删除。

## 8. AI 适配层

```
AiProviderSettings ──► store/ai.ts（服务商 / 模型 / 分工 / 请求参数）
        │                     │
        │                     ├─ persist: filemind.ai（不含密钥）
        │                     └─ 导入导出 JSON（kind="ai-providers"，剔除密钥）
        ▼
services/ai.ts ──invoke──► src-tauri/src/ai.rs
                                  ├─ keyring ──► Windows 凭据管理器（FileMind / ai:<id>）
                                  └─ reqwest ──► 厂商 API
```

### 8.1 协议适配

| 协议 | 模型列表 | 对话 | 鉴权 |
| --- | --- | --- | --- |
| `openai` / `openai-compatible` | `GET {base}/models` | `POST {base}/chat/completions` | `Authorization: Bearer` |
| `anthropic` | `GET {base}/models` | `POST {base}/messages` | `x-api-key` + `anthropic-version: 2023-06-01` |
| `gemini` | `GET {base}/models` | `POST {base}/models/{model}:generateContent` | `x-goog-api-key` |
| `ollama` | `GET {base}/api/tags` | `POST {base}/api/chat` | 无 |

- 协议差异集中在 `build_chat_request` / `parse_model_list` / `extract_chat` 三个函数，新增协议只需补分支与前端 `AiProtocol` 联合类型。
- `extraBody` 会浅合并进请求体，用于厂商特有参数（如 `thinking`、`reasoning_effort`），不覆盖标准字段。
- 模型能力（视觉 / 推理 / 函数调用）由 `capability_of` 按 Model ID 子串推断，仅作展示提示，不作为调用依据。

### 8.2 命令

| 命令 | 说明 |
| --- | --- |
| `ai_list_models(request)` | 拉取模型列表，返回模型、来源与耗时 |
| `ai_test_connection(request)` | 调用模型列表端点探测连通性，返回是否成功、样本与错误信息 |
| `ai_chat(request)` | 发起对话，返回内容、Token 统计、耗时与重试次数 |
| `ai_cancel(requestId)` | 通过 `oneshot` 中止进行中的请求 |
| `ai_new_request_id()` | 生成请求 ID，供取消使用 |
| `ai_save_credential` / `ai_load_credential` / `ai_delete_credential` | 凭据写入 / 读取 / 删除 |
| `ai_credential_status(providerIds)` | 批量返回已保存密钥的服务商 ID |

### 8.3 运行时策略

- 超时默认 60s，clamp 到 5s–300s；重试仅针对 429 / 5xx / 网络错误，最多 2 次，退避 `500ms × 3^attempt`。
- 错误信息提取 `/error/message`、`/message`、`/msg`，先脱敏（替换密钥与 `sk-` 片段）再截断 300 字符。
- 取消使用 `tokio::select!` 与 `oneshot`，取消返回「请求已取消」，与网络错误区分。
- 浏览器端 `services/ai.ts` 在发起真实请求前抛错，界面显示「仅桌面版可用」，不伪造结果。

### 8.4 模型目录

- 发现方式分 `official`（有官方 Models API）、`compatible`（OpenAI 兼容 `/models`）、`manual`（仅手动 Model ID）。
- 种子模型只收录经官方文档核实的 ID；未核实的一律留空并提示刷新，避免编造模型名。
- 目录来源与更新日期由 `MODEL_CATALOG_SOURCE` / `MODEL_CATALOG_UPDATED_AT` 展示，刷新后覆盖 `modelsSource` / `modelsUpdatedAt`，同时保留手动添加的模型与收藏状态。

### 8.5 成本控制与隐私

```
用户问题
  │
  ├─ classifyLocalIntent（aiPolicy.ts）
  │     ├─ 容量 / 清理 / 重复 / 大文件 / 查找 → buildLocalAnswer，不调用模型
  │     └─ 报告 / 未知 → 继续
  ├─ 未配置 / 浏览器预览 / 额度超限 → 提示 + 本地规则降级
  ├─ 缓存命中（TTL 30 分钟，最多 60 条）→ 直接返回，记录 0 Token
  └─ ai_chat（快速或深度模型）→ 记录用量、写入缓存
```

- **本地优先**：`classifyLocalIntent` 为纯函数，覆盖 `capacity` / `cleanup` / `duplicates` / `large-files` / `search` / `report` / `unknown`；除「生成分析报告」与未知问题外一律本地作答。桌面端容量回答使用真实 `listVolumes`，取不到真实数据时明确说明，不复述演示数值。
- **缓存键**：`FNV-1a(问题 + Model ID + 目录范围 + 脱敏状态 + 提示词版本)` → `ai-cache-xxxxxxxx`，避免不同范围或不同提示词版本复用同一答案；缓存存放在 persist 的 `cache` 字段。
- **用量与费用**：每次调用记录 `providerId`、`modelId`、`role`、来源（cloud / cache）、输入/输出/总 Token、耗时、成本与币种；最多保留 500 条，持久化最近 200 条。价格按每百万 Token 自定义（CNY / USD），未配置显示「未配置」而不猜测。
- **每日额度**：按本地日期 `YYYY-MM-DD` 统计，默认 50 次/日（0 = 不限额）；超限不发请求，降级为本地规则并提示。
- **隐私**：默认脱敏 `C:\Users\<用户名>`、自定义用户名与邮箱；只有用户显式添加的目录进入分析范围。「发送预览」展示实际发送的系统提示词与用户问题，不发送历史对话正文与文件正文。
- **失败路径**：网络错误 / 429 / 5xx 沿用 `ai.rs` 的重试与退避；用户取消与网络错误分开提示；失败消息保留「重试」入口。
- **降级约束**：AI 服务不可用、未配置密钥或浏览器预览时，文件浏览、扫描与容量统计等本地功能不受影响。

## 9. 构建与 CI

- Vite 6，端口 1420 固定；`manualChunks` 拆分 echarts 与 react。
- `npm run build` = `tsc --noEmit && vite build`。
- GitHub Actions：`verify`（类型检查 → 构建 → 单测）、`rust`（前端构建后 `cargo check`）。
- `npm run tauri build` 产出 `src-tauri/target/release/filemind.exe` 与 `bundle/nsis/FileMind_0.5.0_x64-setup.exe`。
- 版本发布流水线暂未启用。

## 10. FluidMotion 能力边界与反馈

使用 `@fluid-motion/core` 0.1.0 时确认的边界（不改其核心引擎，仅在上层适配）：

- **无 React 适配器**：SDK 直接操作 DOM，因此项目自行实现 hooks 与首帧策略。
- **无可动画化属性**：仅支持 `opacity`、`x/y/z`、`translateX/Y/Z`、`scale/scaleX/scaleY`、`rotate/rotateX/rotateY`、`borderRadius`、`color`、`backgroundColor`、`width`、`height`、`boxShadow`。
- **不支持**：SVG `stroke-dashoffset`、`filter`、`clip-path`、CSS 变量、`height: auto`、`calc()`。
- **无 FLIP / Timeline / 手势**：列表重排由项目在 `motion/layout.ts` 自研实现。
- **无 WAAPI 集成**：同一属性若已有 CSS `transition` 会被重复驱动，因此 `.fm-menu` 等表面移除了同属性过渡。
- **性能注意**：`width` / `height` 会触发布局，进度条改用 `scaleX`；弹簧静止阈值为绝对值，项目改为按位移归一化的相对阈值。
- **环境限制**：ESM-only；非活动 `document` 下动画不可用。
- **未在真实 Tauri / WebView2 窗口实测**：性能数据仅来自 Chromium，不能作为桌面端结论。

## 11. 清理服务契约

- `src/services/cleanup.ts` 只定义真实契约（演示实现已删除）：
  - `CleanupCandidate`、`CleanupPlan` / `PlanRoot` / `PlanFile` / `PlanProtected`、`RealCleanupReport`（`quarantinedBytes` / `freedBytes`）、`CleanupBatch`、`RestoreReport`、`PurgeReport`，对应 Rust 命令与 `cleanup://progress` 事件。
- 执行单元是「缓存位置根目录」：预览按文件展开（最多列出前 80 条并标记截断），执行时重新枚举并二次复检保护规则。
- 隔离区 `<app_data_dir>/quarantine/<batchId>/files/` + `manifest.json`（操作日志兼恢复清单）；恢复时原位置已存在则该项失败并保留副本。
- 隔离操作不改变磁盘可用空间，`freedBytes` 恒为 0；只有 `cleanup_purge(confirm=true)` 才统计实际释放。
- 浏览器端 `Cache.tsx` 只展示「需在桌面端运行」说明，不提供演示状态机；桌面端渲染 `RealCleanup.tsx`，页面不直接调用 `invoke`。

### 11.1 近期缓存增长

- `cache_growth.rs` 与清理扫描共用位置发现和保护规则。后台线程串行采样 C 盘已识别目录，每 5 分钟或在手动刷新、隔离、恢复后唤醒。每次最多尝试 32 个位置，限制文件目录条目数和扫描时长。
- 当前文件大小和近期变化保存于应用数据目录的 `cache-growth.db`。首次比较前建立基线。按近 24 小时内首次观察到的变更前大小与当前大小比较。已离开原位置的文件不计入汇总，读取不完整的位置不更新基线。
- `cleanup_cache_growth` 返回最新状态，`cleanup_refresh_cache_growth` 请求刷新，`cleanup://cache-growth` 通知主窗口。清理预览、隔离和恢复沿用现有命令。
