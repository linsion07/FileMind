# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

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
