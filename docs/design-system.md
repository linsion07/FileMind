# 设计系统

FileMind 的设计目标是「极简 SaaS Dashboard + macOS 桌面应用质感」：暖灰背景、细边框、克制用色、高信息密度。**所有页面必须复用本文件中的令牌与组件，不得单独定义颜色、间距、圆角。**

## 1. 色彩令牌

定义位置：`src/styles/index.css`（`:root` 与 `[data-theme="dark"]`）。

| 语义 | Light | Dark | CSS 变量 |
| --- | --- | --- | --- |
| 应用背景 | `#F5F5F4` | `#101010` | `--c-app` |
| 侧边栏 | `#F3F3F2` | `#151514` | `--c-sidebar` |
| 主内容面板 | `#FFFFFF` | `#1A1A19` | `--c-panel` |
| 次级面板 | `#FAFAF9` | `#1F1F1E` | `--c-panel-alt` |
| 主文字 | `#18181B` | `#FAFAF9` | `--c-ink` |
| 次级文字 | `#71717A` | `#A1A1AA` | `--c-ink-2` |
| 辅助文字 | `#A1A1AA` | `#6F6F76` | `--c-ink-3` |
| 边框 | `#E5E5E5` | `#2B2B29` | `--c-line` |
| 弱分隔线 | `#EEEEED` | `#232322` | `--c-line-soft` |
| 悬停背景 | `#EFEFEE` | `#232322` | `--c-hover` |
| 选中背景 | `#EAEAE9` | `#2C2C2A` | `--c-active` |
| 品牌色 | `#315CFD` | `#6B86FF` | `--c-brand` |
| 成功 | `#16A34A` | `#4ADE80` | `--c-success` |
| 警告 | `#D97706` | `#FBBF24` | `--c-warning` |
| 危险 | `#DC2626` | `#F87171` | `--c-danger` |

**用色规则**：品牌色只用于关键操作、图表强调与重要状态；导航选中使用 `--c-active`（灰），不使用品牌色填充。

## 2. 排版

| 用途 | 字号 / 行高 | 字重 |
| --- | --- | --- |
| 页面标题 | 26px / 32 | 600，字距 -0.02em |
| 面板标题 | 13px | 600 |
| 核心数据 | 28–36px | 600，`tabular-nums` |
| 正文 / 控件 | 13px | 400–500 |
| 次级说明 | 11.5–12.5px | 400 |
| 辅助 / 表头 | 10.5–11px | 400–500 |

字体栈：`Inter Variable` → `Segoe UI Variable Text` → `PingFang SC` → `Microsoft YaHei UI`。数值一律加 `.num`（`tabular-nums` + 负字距）。

## 3. 尺寸与间距

| 项目 | 值 |
| --- | --- |
| 标题栏 / 工具栏 / 侧边栏 | 40px / 52px / 224px（折叠 64px） |
| 导航项 | 36px；图标 16–20px |
| 常规圆角 / 容器圆角 | 6–8px / 10–12px |
| 边框 | 1px |
| 间距梯度 | 4 / 8 / 12 / 16 / 24 / 32 |

阴影仅两档：控件 `0 1px 1px rgb(0 0 0 / 0.06)`，浮层 `--shadow-pop`。

## 4. 组件清单

| 组件 | 位置 | 说明 |
| --- | --- | --- |
| Button | `ui/primitives.tsx` | `primary`（墨色）/ `brand` / `outline` / `ghost` / `danger`，`sm` / `md` |
| IconButton | 同上 | 24–28px 方形，`data-tip` 提供悬停提示 |
| Segmented | 同上 | 分段切换，选中项白底细阴影 |
| Badge | 同上 | `neutral` / `brand` / `success` / `warning` / `danger`，20px 高 |
| Switch / Checkbox | 同上 | 品牌色填充，150ms 过渡 |
| Progress | 同上 | 4–8px 高，支持 5 种 tone |
| Panel / PanelHeader | 同上 | `.panel`：白底 + 1px 边框 + 10px 圆角 |
| TextInput | 同上 | 32px 高，聚焦时品牌色边框 |
| Dialog | 同上 | Portal + 遮罩，`shadow-pop`，200ms 进出场 |
| Toast / ContextMenu | 同上 | 右下角堆叠 / 右键菜单 196px，进出场与列表重排走 FluidMotion |
| **CustomSelect** | `ui/CustomSelect.tsx` | 图标 + 主副标题 + 对勾、搜索高亮、键盘导航、Portal、边缘翻转、ARIA |
| **Motion 系统** | `src/motion` | Tokens、`animateTo/FromTo`、presence/layer/press hooks、FLIP、AnimatedNumber |
| EChart | `components/charts.tsx` | ECharts 封装，ResizeObserver 自适应 |
| ActivityHeatmap | 同上 | 7×24 方块矩阵，悬停显示时段与次数 |
| SegmentedBar | 同上 | 分段容量条，段间 1px 间隙 |

## 5. 交互规范

| 场景 | 时长 / 曲线 |
| --- | --- |
| 导航项、按钮悬停 | 120–150ms，`ease` |
| 页面切换 | 弹簧约 260ms（落在 180–280ms 区间） |
| 下拉/右键菜单 | 进 200ms / 出 120ms，透明度 + 4px 位移 + 0.985 缩放 |
| 侧边栏折叠 | 200ms，宽度过渡 |
| 数字变化 | 200ms，帧内直接写 `textContent` |
| 列表重排（FLIP） | 200ms，最多 40 个元素 |
| Toast 进出场 | 进 200ms / 出 120ms |
| 清理成功标记 | 圆环 640ms + 对勾 280ms（延迟 360ms），弹簧过冲约 5% |

### 5.1 Motion Tokens

唯一来源：`src/motion/tokens.ts`；CSS 同名变量在 `src/styles/index.css`，由 `tokens.test.ts` 校验一致。

| 令牌 | 值 |
| --- | --- |
| Instant / Fast / Normal / Smooth / Slow / Success | 80 / 120 / 200 / 280 / 400 / 700 ms |
| 缓动 standard | `cubic-bezier(0.2, 0.8, 0.2, 1)` |
| 缓动 exit | `cubic-bezier(0.4, 0, 1, 1)` |
| 弹簧 page | stiffness 700 / damping 53 / mass 1 |
| 弹簧 success | stiffness 300 / damping 24 / mass 1 |
| 位移 none / xs / sm / md / lg | 0 / 2 / 4 / 6 / 10 px |
| 缩放 press / enter / exit | 0.98 / 0.985 / 0.99 |
| 交错 tight / base / loose | 12 / 24 / 40 ms |

- 禁止页面自定义时长、缓动、位移或缩放；新增动效先复用令牌，不足时在 Tokens 中扩展并同步 CSS 与测试。
- 禁止弹跳、漂浮、无限循环动画；禁止彩带、烟花、大面积发光。
- 必须响应 `reducedMotion` 与系统 `prefers-reduced-motion`。
- 键盘可达：所有可点击元素有 `aria-label` 或可见文本；焦点环为品牌色 2px。

## 6. 图表规范

- 优先使用：方块热力图、点阵柱状图、分段进度条、微型折线、矩形树图、紧凑表格。
- 弱化坐标轴与网格线（`--chart-grid`），不显示多余图例。
- Tooltip 统一 `chartTooltip(dark)`：浅色主题深底、深色主题浅底，6px 圆角。
- 分类色板：`#315CFD` → `#7C93F8` → `#9AAAF3` → `#B8C2E8` → `#8A8A93` → `#C7C7CC` → `#D6D6DA`。

## 7. 禁止项

- 大面积渐变、玻璃拟态、蓝紫发光背景。
- 夸张大圆角卡片、巨型欢迎横幅、无意义装饰图形。
- Emoji 作为功能图标、移动端底部导航。
- 页面内自定义色值/间距（必须走令牌）。
- 原生 `<select>` 等默认外观控件。
