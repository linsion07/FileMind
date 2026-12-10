# FileMind

FileMind 是一款面向 Windows 的 AI 智能文件与存储管理桌面应用。它把磁盘容量、文件动态、重复文件、缓存清理、空间分析、NAS 与 AI 建议收敛到一个极简、高信息密度的工作台中。

> 当前版本为**前端演示阶段**：所有数据来自 `src/data/mock.ts` 的本地快照，页面明确标注「演示数据」。不会执行真实文件删除、磁盘清理或大模型 API 请求。

## 功能模块

| 分组 | 页面 | 说明 |
| --- | --- | --- |
| 工作空间 | 存储概览 | 连续式指标、文件活动热力图、容量构成、最近变化、AI 建议 |
| 工作空间 | AI 助手 | 会话历史、快捷提问、Markdown 回答、分析报告 |
| 工作空间 | 文件管理 | 树形目录、列表/网格、面包屑、排序、右键菜单、详情面板 |
| 工作空间 | 文件动态 | 点阵式柱状图、类型构成、设备来源、可筛选事件表 |
| 智能管理 | 智能分类 | 分类规则、待归类队列、置信度、批量确认 |
| 智能管理 | 缓存清理 | 扫描/清理状态机、风险分级、多选、实时进度与部分成功结果 |
| 智能管理 | 重复文件 | 重复组列表、文件对比、保留副本选择 |
| 智能管理 | 空间分析 | 矩形树图、分类明细、最大目录与大文件 |
| 存储设备 | 本地磁盘 C: / D: | 容量、健康状态、类型分布、占用目录 |
| 存储设备 | 外部存储 / NAS | 设备容量、连接状态、远程目录树、传输任务 |
| 偏好设置 | 设置 | 主题、减少动效、扫描规则、隐私、大模型连接 |
| 偏好设置 | 帮助与反馈 | FAQ、快捷键、版本信息、反馈表单 |

## 技术栈

- **桌面容器**：Tauri 2（`src-tauri/`，仅骨架，需本机 Rust 工具链）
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
npm run tauri dev
```

## 目录结构

```
src/
├── components/
│   ├── ui/              # 统一基础组件库（Button / Dialog / CustomSelect …）
│   ├── charts.tsx       # ECharts 封装、热力图、Sparkline、分段进度条
│   ├── fileIcons.tsx    # 文件类型图标
│   └── layout.tsx       # 标题栏、侧边栏、工具栏、命令面板、页面头部
├── motion/              # Motion Tokens、动画适配层、React hooks、FLIP 布局过渡、AnimatedNumber
├── pages/               # 14 个路由页面
├── data/mock.ts         # 模拟数据层（唯一数据源）
├── services/window.ts   # Tauri 窗口控制服务
├── services/cleanup.ts  # 缓存扫描/清理服务契约（演示实现，正式版由 Rust 返回）
├── store/app.ts         # 应用状态与 Toast
├── hooks/               # 主题与图表配色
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
- [CHANGELOG.md](./CHANGELOG.md) — 版本变更

## 安全

仓库不包含任何密钥、凭据、用户文件或索引数据。`.gitignore` 已排除 `node_modules`、`dist`、Rust `target`、`.env`、本地数据库与日志。若需配置真实模型 API，请使用未入库的 `.env.local`。

## 许可

私有项目，未经授权不得分发。
