# 开发进度

> 最后更新：2026-12-10 · v0.2.0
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
| P9 | Tauri 2 工程骨架 | 已完成（真实窗口已验证） |
| P10 | 仓库与持续版本管理（Git + CI） | 已完成 |
| P11 | FluidMotion 动效系统与 Motion Tokens | 已完成 |
| P12 | 缓存清理状态机与数据过渡 | 已完成 |
| P13 | Tauri 真实只读磁盘能力（卷、目录、扫描） | 已完成 |
| P14 | 大模型 API 对接 | 未开始 |
| P15 | Windows EXE 打包与发布 | 已完成（NSIS EXE 已产出并验证） |

## 近期完成（倒序）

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
| `npm run test` | 通过（12 tests） |
| GitHub Actions | 通过（Typecheck · Build · Test 41s；Rust compile check 3m43s） |
| Tauri 真实窗口 | 通过（V0.2.0：卷枚举、目录浏览、扫描暂停/继续/取消） |
| Windows 打包 | 通过（filemind.exe + NSIS 安装包；打包后真实窗口复验容量与目录） |
| 真实磁盘只读性 | 通过（未跟随重解析点；无写操作命令） |

## 下一步

1. 将 `src/services/cleanup.ts` 的清理契约接到 Rust 命令：删除前二次确认、回收站与权限校验，逐项返回真实结果。
2. 引入持久化索引数据库，支持增量扫描与跨会话统计。
3. 接入 SMART 只读接口，替换磁盘页「尚未接入」项。
4. 接入模型 API 前先完成密钥安全存储方案（系统钥匙串）。
5. 补齐 Windows 发布流水线（签名、版本号、自动构建 EXE）。
