# FileMind

FileMind 是一款面向 Windows 的 AI 智能文件与存储管理桌面应用。它把磁盘容量、文件动态、重复文件、缓存清理、空间分析、NAS 与 AI 建议收敛到一个极简、高信息密度的工作台中。

> 当前版本 **V0.5.0**：新增**真实清理与安全机制**——缓存清理改由 Rust 后端执行，支持清理前逐文件预览、逐项选择、保护规则二次校验、进度反馈、可恢复隔离区、恢复与撤销、永久删除二次确认、部分失败与占用处理；隔离体积与实际释放空间分开统计。此前 V0.4.0 的成本控制与隐私（本地规则优先、缓存、Token/费用、每日额度、脱敏与发送预览）与 V0.3.0 的可扩展 Provider Adapter（多协议、动态模型发现、Windows 凭据管理器）保持不变。除清理隔离链路外的磁盘操作仍为只读；智能分类与重复文件整理仍为演示。

## 功能模块

| 分组 | 页面 | 说明 |
| --- | --- | --- |
| 工作空间 | 存储概览 | 真实本机容量合计 + 演示热力图、变化与 AI 建议 |
| 工作空间 | AI 助手 | 本地规则优先 + 真实模型对话（桌面端）、缓存与用量、发送预览与额度控制 |
| 工作空间 | 文件管理 | 桌面端真实只读目录浏览；浏览器端保留演示树形目录、列表/网格、排序、详情 |
| 工作空间 | 文件动态 | 点阵式柱状图、类型构成、设备来源、可筛选事件表（演示） |
| 智能管理 | 智能分类 | 分类规则、待归类队列、置信度、批量确认（演示） |
| 智能管理 | 缓存清理 | 桌面端真实清理：扫描缓存位置、逐文件预览、逐项选择、移入可恢复隔离区、恢复与永久删除（需二次确认）；浏览器端保留演示状态机并标注「演示模式」 |
| 智能管理 | 重复文件 | 重复组列表、文件对比、保留副本选择（演示） |
| 智能管理 | 空间分析 | 真实只读目录扫描（进度 / 暂停 / 取消 / 大文件）+ 演示矩形树图 |
| 存储设备 | 本地磁盘 C: / D: | 真实容量与文件系统；健康状态、碎片化、温度标注「尚未接入」 |
| 存储设备 | 外部存储 / NAS | 设备容量、连接状态、远程目录树、传输任务 |
| 偏好设置 | 设置 | 主题、减少动效、扫描规则、隐私；大模型连接支持多协议服务商、动态模型发现、密钥安全存储 |
| 偏好设置 | 帮助与反馈 | FAQ、快捷键、版本信息、反馈表单 |

## 技术栈

- **桌面容器**：Tauri 2（`src-tauri/`，含只读卷枚举、目录浏览、目录扫描命令、清理隔离链路与 AI Provider Adapter 网络层，需 Rust + MSVC + WebView2）
- **AI 适配**：Rust 侧 `reqwest` 实现 OpenAI / OpenAI Compatible / Anthropic / Gemini / Ollama 五类协议；密钥经 `keyring` 存入 Windows 凭据管理器
- **前端**：React 19 + TypeScript 5.8（strict）+ Vite 6
- **样式**：Tailwind CSS v4 + CSS Variables 设计令牌
- **状态**：Zustand 5（含 persist）
- **动效**：自研 FluidMotion SDK（`@fluid-motion/core` 0.1.0）+ 统一 Motion Tokens（`src/motion`）
- **图标**：Lucide React
- **图表**：ECharts 5（按需求模块注册）

## 本地开发

```bash
npm install
npm run dev        # http://127.0.0.1:1420
npm run build      # tsc --noEmit && vite build
npm run test       # vitest run
npm run preview
```

桌面窗口（需安装 Rust + MSVC 构建工具与 WebView2）：

```bash
npm run tauri dev     # 真实桌面窗口
npm run tauri build   # 生成 EXE 安装包与可执行文件
```

构建产物：

- 可执行文件：`src-tauri/target/release/filemind.exe`
- 安装包：`src-tauri/target/release/bundle/nsis/FileMind_0.5.0_x64-setup.exe`

## 目录结构

```
src/
├── components/
│   ├── ui/              # 统一基础组件库（Button / Dialog / CustomSelect …）
│   ├── AiProviderSettings.tsx # 大模型服务商配置、模型目录与分工
│   ├── charts.tsx       # ECharts 封装、热力图、Sparkline、分段进度条
│   ├── fileIcons.tsx    # 文件类型图标
│   └── layout.tsx       # 标题栏、侧边栏、工具栏、命令面板、页面头部
├── motion/              # Motion Tokens、动画适配层、React hooks、FLIP 布局过渡、AnimatedNumber
├── pages/               # 14 个路由页面
├── data/types.ts        # 领域类型与展示映射（不含任何业务数据）
├── data/providers.ts    # 服务商预设、协议说明与模型目录元数据
├── services/window.ts   # Tauri 窗口控制服务
├── services/system.ts   # 真实磁盘契约：卷枚举、目录浏览、只读扫描（Tauri）
├── services/ai.ts       # AI 契约：模型列表、连接测试、对话、凭据（Tauri）
├── services/cleanup.ts  # 清理契约：缓存位置扫描、预览、隔离、恢复、永久删除
├── store/app.ts         # 应用状态与 Toast
├── store/ai.ts          # 服务商、模型目录、分工、用量、额度、价格、隐私与缓存
├── hooks/               # 主题与图表配色
├── lib/aiPolicy.ts      # 本地意图判定、缓存键、脱敏、Token/费用与额度纯函数
├── lib/                 # 格式化与工具函数
├── navigation.ts        # 路由与导航定义
└── styles/index.css     # 设计令牌与全局样式
src-tauri/               # Tauri 2 工程骨架
docs/                    # 架构、设计系统与进度文档
```

## 文档

- [AGENTS.md](./AGENTS.md) — 面向 AI/新成员的开发规则与上下文恢复入口
- [docs/architecture.md](./docs/architecture.md) — 分层架构与数据流
- [docs/design-system.md](./docs/design-system.md) — 设计令牌与组件规范
- [docs/progress.md](./docs/progress.md) — 开发进度与验证记录
- [docs/security.md](./docs/security.md) — 凭据存储、隐私边界与只读约束
- [CHANGELOG.md](./CHANGELOG.md) — 版本变更

## 安全

仓库不包含任何密钥、凭据、用户文件或索引数据。`.gitignore` 已排除 `node_modules`、`dist`、Rust `target`、`.env`、本地数据库与日志。

大模型 API Key 不在配置文件、前端状态、导入导出文件或日志中保存：桌面端通过 `keyring` 写入 **Windows 凭据管理器**（条目前缀 `FileMind / ai:<providerId>`），前端只记录「是否已保存」布尔值。配置导出会主动剔除任何密钥字段。

真实磁盘能力默认只读：卷枚举走 Windows API，目录浏览只读取一层元数据，扫描使用 `symlink_metadata` 且**不跟随符号链接与目录联接点**。唯一的写链路是清理隔离：文件先移动到应用数据目录下的可恢复隔离区（`manifest.json` 作为操作日志与恢复清单），永久删除必须显式确认；系统目录、Program Files、用户个人目录、Git 仓库、项目源码、虚拟机磁盘、数据库与凭据文件均被保护规则拒绝，且执行前会二次校验。

AI 请求默认不上传文件正文，发送前脱敏用户目录与邮箱；本地规则可回答的问题（容量、清理、重复、大文件、查找）不调用云端模型；用户可通过「发送预览」核对实际发送内容，并按每日额度与自定义价格控制成本。

## 许可

私有项目，未经授权不得分发。
