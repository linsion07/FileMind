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
| 数据层 | `src/data/mock.ts` | 全部演示数据与类型；唯一数据源 |
| 服务层 | `src/services` | `system.ts`：真实只读磁盘契约（卷、目录、扫描）；`window.ts`：窗口控制；`cleanup.ts`：缓存清理契约（演示）；浏览器下降级 |
| 基础设施 | `src/lib`、`src/hooks` | 格式化、className 合并、主题解析、图表配色 |
| 设计系统 | `src/styles/index.css` | CSS 变量令牌、`.panel`、`.fm-menu`、滚动条、动效规则 |

## 3. 路由

- 无路由库：`RouteId` 联合类型 + `useAppStore.route` 驱动渲染（`src/App.tsx`）。
- `navigation.ts` 是导航与页面元信息的单一事实来源（分组、标签、图标、副标题）。
- 页面切换由 `src/App.tsx` 中的 `useLayoutEffect` + FluidMotion 驱动：进入使用页面弹簧（约 260ms），快速切换时对旧视图 `animateTo` 打断并收敛到终态，避免跳变与白屏。
- 设备页复用 `Pages/Disk.tsx`，通过 `deviceId` 区分 `disk-c` / `disk-d` / `external` / `nas`。

## 4. 数据流

```
真实路径（桌面端）：
services/system.ts ──invoke──► Rust 命令（list_volumes / list_directory / start_scan）
        ▲                              │
        └── scan://progress / scan://done 事件

演示路径（浏览器端 / 未接入模块）：
mock.ts ──► pages ──► components/ui
                │
                └──► useAppStore（跨页状态：导航、主题、侧栏、Toast）
```

- 真实数据与演示数据在界面分别标注：容量、目录浏览、扫描结果来自真实磁盘；热力图、变化、分类、清理、AI 建议仍是静态快照。
- 用户操作（删除、清理、归档、提问）只更新本地状态并弹出 Toast，不触达真实系统。
- `isDesktop`（检测 `__TAURI_INTERNALS__`）决定走真实服务还是演示数据；同一页面不得混用两者而不标注。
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
- 命令清单（全部只读）：
  - `list_volumes`：Windows API 枚举卷（盘符、文件系统、容量、可移动/网络类型）。
  - `list_directory(path)`：只读取一层目录元数据；`symlink_metadata` 不跟随链接，重解析点仅标记不进入。
  - `start_scan(root)` / `set_scan_paused(taskId, paused)` / `cancel_scan(taskId)`：递归扫描，事件 `scan://progress`、`scan://done`，支持暂停、取消、错误上限与最大文件列表。
- 体积统一按 1024³ 换算；`VolumeInfo.id` 形如 `C:`，`mount` 形如 `C:\`。
- 不提供删除、移动、重命名、清理等写操作命令。

## 8. 构建与 CI

- Vite 6，端口 1420 固定；`manualChunks` 拆分 echarts 与 react。
- `npm run build` = `tsc --noEmit && vite build`。
- GitHub Actions：`verify`（类型检查 → 构建 → 单测）、`rust`（前端构建后 `cargo check`）。
- `npm run tauri build` 产出 `src-tauri/target/release/filemind.exe` 与 `bundle/nsis/FileMind_0.2.0_x64-setup.exe`。
- 版本发布流水线暂未启用。

## 9. FluidMotion 能力边界与反馈

使用 `@fluid-motion/core` 0.1.0 时确认的边界（不改其核心引擎，仅在上层适配）：

- **无 React 适配器**：SDK 直接操作 DOM，因此项目自行实现 hooks 与首帧策略。
- **无可动画化属性**：仅支持 `opacity`、`x/y/z`、`translateX/Y/Z`、`scale/scaleX/scaleY`、`rotate/rotateX/rotateY`、`borderRadius`、`color`、`backgroundColor`、`width`、`height`、`boxShadow`。
- **不支持**：SVG `stroke-dashoffset`、`filter`、`clip-path`、CSS 变量、`height: auto`、`calc()`。
- **无 FLIP / Timeline / 手势**：列表重排由项目在 `motion/layout.ts` 自研实现。
- **无 WAAPI 集成**：同一属性若已有 CSS `transition` 会被重复驱动，因此 `.fm-menu` 等表面移除了同属性过渡。
- **性能注意**：`width` / `height` 会触发布局，进度条改用 `scaleX`；弹簧静止阈值为绝对值，项目改为按位移归一化的相对阈值。
- **环境限制**：ESM-only；非活动 `document` 下动画不可用。
- **未在真实 Tauri / WebView2 窗口实测**：性能数据仅来自 Chromium，不能作为桌面端结论。

## 10. 缓存清理服务契约

- `src/services/cleanup.ts` 定义 `ScanProgress`、`ScanResult`、`CleanupReport` 等类型，并提供演示实现：扫描逐条枚举 `cacheItems`，清理逐项返回 `ok/error`。
- 页面只依赖该契约，不直接读取 mock 数组；正式版由 Rust 命令按同一契约返回真实结果。
- 演示项可通过 `CacheItem.demoBlocked` 模拟文件占用失败，用于展示「部分成功」与失败详情。
- 真实扫描已通过 `services/system.ts` 接入（见第 7 节）；清理写操作尚未接入，页面明确标注。
