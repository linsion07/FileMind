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
| P11 | Tauri 真实文件索引能力 | 未开始 |
| P12 | 大模型 API 对接 | 未开始 |
| P13 | Windows EXE 打包与发布 | 未开始 |

## 近期完成（倒序）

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
| GitHub Actions | 通过（Typecheck · Build · Test 41s；Rust compile check 3m43s） |
| Tauri 真实窗口 | 未验证（本机无 Rust 工具链） |

## 下一步

1. 安装 Rust + MSVC 后在真实 Tauri 窗口复核标题栏与下拉框。
2. 增加 Vitest 覆盖核心纯函数与组件行为（当前仅格式化函数）。
3. Tauri 端实现只读文件索引命令（`scan_directory`），保留演示数据开关。
4. 接入模型 API 前先完成密钥安全存储方案（系统钥匙串）。
