# 架构说明

## 1. 总览

```
┌─────────────────────────────────────────────────────────────┐
│ Tauri 2 窗口（无系统边框，1440×900，最小 1180×720）           │
│  ├─ TitleBar 40px   （data-tauri-drag-region + 窗口控制）     │
│  ├─ Toolbar 52px    （面包屑 / 命令面板入口 / 操作）          │
│  ├─ Sidebar 224px   （分组导航，可折叠至 64px）               │
│  └─ Page Router     （14 个页面 + AnimatePresence 过渡）      │
└─────────────────────────────────────────────────────────────┘
```

## 2. 分层

| 层 | 目录 | 职责 |
| --- | --- | --- |
| 页面模块 | `src/pages` | 组合组件、处理局部交互；不直接写死业务数据 |
| 组件库 | `src/components/ui` | 无业务语义的基础组件（按钮、对话框、下拉框…） |
| 领域组件 | `src/components` | 图表、文件图标、布局框架 |
| 状态 | `src/store/app.ts` | 路由、侧栏、主题、减少动效、命令面板、Toast |
| 数据层 | `src/data/mock.ts` | 全部演示数据与类型；唯一数据源 |
| 服务层 | `src/services` | Tauri 能力封装（窗口控制），浏览器下自动降级 |
| 基础设施 | `src/lib`、`src/hooks` | 格式化、className 合并、主题解析、图表配色 |
| 设计系统 | `src/styles/index.css` | CSS 变量令牌、`.panel`、`.fm-menu`、滚动条、动效规则 |

## 3. 路由

- 无路由库：`RouteId` 联合类型 + `useAppStore.route` 驱动渲染（`src/App.tsx`）。
- `navigation.ts` 是导航与页面元信息的单一事实来源（分组、标签、图标、副标题）。
- 页面切换使用 `AnimatePresence`（180–250ms，遵循减少动效）。
- 设备页复用 `Pages/Disk.tsx`，通过 `deviceId` 区分 `disk-c` / `disk-d` / `external` / `nas`。

## 4. 数据流

```
mock.ts ──► pages ──► components/ui
                │
                └──► useAppStore（跨页状态：导航、主题、侧栏、Toast）
```

- 所有数字、文件、设备、会话均为静态快照，带「演示数据」标识。
- 用户操作（删除、清理、归档、提问）只更新本地状态并弹出 Toast，不触达真实系统。
- 切换主题写入 `filemind.app`（Zustand persist），`index.html` 内联脚本读取 `filemind.theme` 以避免首屏闪烁。

## 5. 动效

- 页面/布局：Motion for React。
- 浮层：`ui/motion.ts` 定义 `FluidMotionAdapter`（`name`、`duration`、`resolve`），默认 `cssTransitionMotion` 输出 `.fm-menu` + `data-state` / `data-placement`，由 CSS Transition 执行。
- 接入自研 FluidMotion：实现同一接口并调用 `registerMotionAdapter()`，或通过 `CustomSelect` 的 `motion` 属性局部覆盖。
- `data-reduced-motion="true"` 与 `prefers-reduced-motion` 会把过渡时长压到 0。

## 6. 图表

- `charts.tsx` 统一封装 `EChart`：`echarts/core` + 按需注册（Bar / Scatter / Treemap / Grid / Tooltip / Canvas）。
- 新增图表类型必须在 `echarts.use([...])` 中注册。
- 热力图、Sparkline、分段进度条为自绘 DOM/SVG，不依赖图表库。
- 配色通过 `useChartTheme()` 读取当前主题令牌。

## 7. Tauri

- `src-tauri/tauri.conf.json`：`decorations: false`、窗口尺寸与底色、`bundle.icon`。
- `capabilities/default.json`：仅 `core:default` + 窗口最小化/最大化/关闭/拖拽权限。
- 前端通过 `isTauri()`（检测 `__TAURI_INTERNALS__`）判断运行环境；浏览器预览时窗口操作降级为 Toast。
- 当前未实现自定义命令，文件系统能力仍为模拟。

## 8. 构建与 CI

- Vite 6，端口 1420 固定；`manualChunks` 拆分 echarts 与 react。
- `npm run build` = `tsc --noEmit && vite build`。
- GitHub Actions：`verify`（类型检查 → 构建 → 单测）、`rust`（前端构建后 `cargo check`）。
- 版本发布流程暂未启用。
