# 开发进度

> 最后更新：2026-12-10 · v0.1.0
> 每次完成功能/修复后更新本文件，并与代码一起提交。

## 仓库

| 项目 | 值 |
| --- | --- |
| 远程仓库 | https://github.com/linsion07/FileMind （Private） |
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
| P9 | Tauri 2 工程骨架 | 已完成（未编译验证） |
| P10 | 仓库与持续版本管理（Git + CI） | 已完成 |
| P11 | FluidMotion 动效系统与 Motion Tokens | 已完成 |
| P12 | 缓存清理状态机与数据过渡 | 已完成 |
| P13 | Tauri 真实文件索引能力 | 未开始 |
| P14 | 大模型 API 对接 | 未开始 |
| P15 | Windows EXE 打包与发布 | 未开始 |

## 近期完成（倒序）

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
| 动效：页面过渡 / 数据过渡 / 清理状态机 | 通过（Chromium 观察值，非 Tauri 实测） |
| `npm run test` | 通过（12 tests） |
| GitHub Actions | 通过（Typecheck · Build · Test 41s；Rust compile check 3m43s） |
| Tauri 真实窗口 | 未验证（本机无 Rust 工具链） |

## 下一步

1. 安装 Rust + MSVC 后在真实 Tauri 窗口复核标题栏、下拉框与动效表现（含高刷与 WebView2）。
2. Tauri 端实现只读文件索引命令（`scan_directory`），保留演示数据开关。
3. 将 `src/services/cleanup.ts` 的扫描/清理契约接到 Rust 命令，用真实结果替换演示结果。
4. 接入模型 API 前先完成密钥安全存储方案（系统钥匙串）。
