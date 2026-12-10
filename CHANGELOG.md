# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### 新增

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

- Tauri 真实文件系统能力（只读索引）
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
