import type { RouteId } from "@/navigation";

export const APP_VERSION = "0.2.0";

/* ------------------------------------------------------------------ */
/* Storage devices                                                     */
/* ------------------------------------------------------------------ */

export type DeviceKind = "local" | "external" | "nas";

export interface StorageDevice {
  id: string;
  name: string;
  mount: string;
  kind: DeviceKind;
  totalGB: number;
  usedGB: number;
  fileSystem: string;
  health: "良好" | "注意" | "离线";
  note: string;
}

export const devices: StorageDevice[] = [
  {
    id: "disk-c",
    name: "本地磁盘 C:",
    mount: "C:\\",
    kind: "local",
    totalGB: 512,
    usedGB: 386.2,
    fileSystem: "NTFS",
    health: "良好",
    note: "系统盘 · Windows 11",
  },
  {
    id: "disk-d",
    name: "本地磁盘 D:",
    mount: "D:\\",
    kind: "local",
    totalGB: 1024,
    usedGB: 634.2,
    fileSystem: "NTFS",
    health: "良好",
    note: "数据盘 · 项目与素材",
  },
  {
    id: "external",
    name: "外部存储",
    mount: "E:\\",
    kind: "external",
    totalGB: 2048,
    usedGB: 812.6,
    fileSystem: "exFAT",
    health: "注意",
    note: "Samsung T7 Shield · USB 3.2",
  },
  {
    id: "nas",
    name: "NAS 设备",
    mount: "\\\\FileMind-NAS",
    kind: "nas",
    totalGB: 8192,
    usedGB: 4612.8,
    fileSystem: "Btrfs",
    health: "良好",
    note: "群晖 DS923+ · 千兆局域网",
  },
];

export const localDisks = devices.filter((device) => device.kind === "local");
export const localTotalGB = localDisks.reduce((sum, d) => sum + d.totalGB, 0);
export const localUsedGB = Number(
  localDisks.reduce((sum, d) => sum + d.usedGB, 0).toFixed(1),
);
export const localUsedPercent = (localUsedGB / localTotalGB) * 100;

/* ------------------------------------------------------------------ */
/* Categories                                                          */
/* ------------------------------------------------------------------ */

export interface CategorySlice {
  id: string;
  name: string;
  sizeGB: number;
  count: number;
  color: string;
}

export const categories: CategorySlice[] = [
  { id: "video", name: "视频", sizeGB: 268.9, count: 4820, color: "#315CFD" },
  { id: "document", name: "文档", sizeGB: 214.6, count: 48213, color: "#7C93F8" },
  { id: "image", name: "图片", sizeGB: 186.3, count: 92640, color: "#9AAAF3" },
  { id: "archive", name: "压缩包", sizeGB: 132.4, count: 3182, color: "#B8C2E8" },
  { id: "app", name: "应用", sizeGB: 96.8, count: 1842, color: "#8A8A93" },
  { id: "other", name: "其他", sizeGB: 73.2, count: 12406, color: "#C7C7CC" },
  { id: "audio", name: "音频", sizeGB: 48.2, count: 6841, color: "#D6D6DA" },
];

export const categoryTotalGB = Number(
  categories.reduce((sum, c) => sum + c.sizeGB, 0).toFixed(1),
);

/* ------------------------------------------------------------------ */
/* Overview metrics                                                    */
/* ------------------------------------------------------------------ */

export interface Metric {
  id: string;
  label: string;
  value: string;
  unit: string;
  delta: string;
  deltaTone: "up" | "down" | "flat" | "positive";
  note: string;
  spark: number[];
}

export const overviewMetrics: Metric[] = [
  {
    id: "used",
    label: "磁盘使用空间",
    value: "1,020.4",
    unit: "GB",
    delta: "+2.1%",
    deltaTone: "up",
    note: `共 ${localTotalGB} GB · 已使用 ${localUsedPercent.toFixed(0)}%`,
    spark: [58, 60, 59, 62, 63, 65, 66],
  },
  {
    id: "new",
    label: "今日新增文件",
    value: "1,284",
    unit: "个",
    delta: "+12.4%",
    deltaTone: "up",
    note: "较昨日 · 主要为设计素材",
    spark: [42, 58, 46, 71, 63, 88, 96],
  },
  {
    id: "cleanable",
    label: "潜在可清理空间",
    value: "24.6",
    unit: "GB",
    delta: "−3.2 GB",
    deltaTone: "positive",
    note: "缓存 12.8 GB · 临时文件 6.4 GB",
    spark: [82, 78, 74, 71, 69, 66, 62],
  },
  {
    id: "duplicate",
    label: "重复文件占用",
    value: "8.4",
    unit: "GB",
    delta: "−1.1 GB",
    deltaTone: "positive",
    note: "38 组重复 · 影响 312 个文件",
    spark: [64, 62, 60, 58, 52, 48, 45],
  },
];

/* ------------------------------------------------------------------ */
/* Heatmap: weekday × hour                                             */
/* ------------------------------------------------------------------ */

export const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
export const heatHours = Array.from({ length: 24 }, (_, i) => i);

function heatValue(day: number, hour: number): number {
  const workday = day < 5;
  let base = 0;
  if (workday) {
    if (hour >= 9 && hour <= 19) base = 62;
    else if (hour >= 7 && hour <= 23) base = 22;
    else base = 5;
  } else {
    if (hour >= 10 && hour <= 22) base = 30;
    else base = 7;
  }
  const wave = Math.sin(((hour - 8) / 11) * Math.PI) * (workday ? 30 : 18);
  const noise = ((day * 37 + hour * 17) % 11) - 4;
  return Math.max(2, Math.min(100, Math.round(base + Math.max(wave, 0) + noise)));
}

export const heatmap: number[][] = weekdays.map((_, day) =>
  heatHours.map((hour) => heatValue(day, hour)),
);

export const heatmapTotal = 18736;

/* ------------------------------------------------------------------ */
/* Trends                                                              */
/* ------------------------------------------------------------------ */

export interface TrendPoint {
  label: string;
  files: number;
  bytesGB: number;
}

export const trend30: TrendPoint[] = Array.from({ length: 30 }, (_, i) => {
  const day = 11 + i;
  const date = day <= 30 ? `11-${String(day).padStart(2, "0")}` : `12-${String(day - 30).padStart(2, "0")}`;
  const wave = Math.sin(i / 3.4) * 260 + Math.cos(i / 1.8) * 120;
  const files = Math.round(860 + wave + ((i * 53) % 180));
  return { label: date, files, bytesGB: Number((files * 0.0118).toFixed(1)) };
});

export const trend14 = trend30.slice(-14);

export const rangeData: Record<string, { label: string; files: number }[]> = {
  "7d": trend30.slice(-7).map((p) => ({ label: p.label, files: p.files })),
  "30d": trend30.map((p) => ({ label: p.label, files: p.files })),
  "90d": Array.from({ length: 13 }, (_, i) => ({
    label: `第 ${i + 1} 周`,
    files: 6800 + Math.round(Math.sin(i / 1.6) * 1200 + i * 95),
  })),
};

/* ------------------------------------------------------------------ */
/* Recent file changes                                                 */
/* ------------------------------------------------------------------ */

export type ChangeType = "新增" | "修改" | "移动" | "删除" | "下载";

export interface RecentChange {
  id: string;
  name: string;
  kind: FileKind;
  app: string;
  type: ChangeType;
  sizeMB: number;
  time: string;
  path: string;
}

export const recentChanges: RecentChange[] = [
  {
    id: "rc-1",
    name: "Q4 品牌视觉方案.fig",
    kind: "design",
    app: "Figma",
    type: "修改",
    sizeMB: 128.4,
    time: "2 分钟前",
    path: "D:\\Projects\\品牌升级\\Q4 品牌视觉方案.fig",
  },
  {
    id: "rc-2",
    name: "产品路线图 2026.docx",
    kind: "doc",
    app: "Word",
    type: "新增",
    sizeMB: 2.4,
    time: "18 分钟前",
    path: "C:\\Users\\ASUS\\Documents\\产品路线图 2026.docx",
  },
  {
    id: "rc-3",
    name: "屏幕录制 2026-12-10.mp4",
    kind: "video",
    app: "OBS Studio",
    type: "新增",
    sizeMB: 842,
    time: "42 分钟前",
    path: "C:\\Users\\ASUS\\Videos\\屏幕录制 2026-12-10.mp4",
  },
  {
    id: "rc-4",
    name: "客户资料备份.zip",
    kind: "archive",
    app: "资源管理器",
    type: "移动",
    sizeMB: 4915,
    time: "1 小时前",
    path: "D:\\Archive\\客户资料备份.zip",
  },
  {
    id: "rc-5",
    name: "设计规范 v3.pdf",
    kind: "doc",
    app: "Chrome",
    type: "下载",
    sizeMB: 18.2,
    time: "2 小时前",
    path: "C:\\Users\\ASUS\\Downloads\\设计规范 v3.pdf",
  },
  {
    id: "rc-6",
    name: "旧版本构建产物",
    kind: "archive",
    app: "系统",
    type: "删除",
    sizeMB: 6349,
    time: "3 小时前",
    path: "D:\\Projects\\FileMind\\dist-old",
  },
  {
    id: "rc-7",
    name: "团队周报-第 48 周.md",
    kind: "doc",
    app: "Notion",
    type: "修改",
    sizeMB: 0.024,
    time: "今天 09:12",
    path: "D:\\Projects\\团队周报-第 48 周.md",
  },
];

/* ------------------------------------------------------------------ */
/* AI suggestions                                                      */
/* ------------------------------------------------------------------ */

export interface Suggestion {
  id: string;
  severity: "high" | "medium" | "low";
  title: string;
  body: string;
  impact: string;
  route: RouteId;
  action: string;
}

export const aiSuggestions: Suggestion[] = [
  {
    id: "s-1",
    severity: "high",
    title: "应用缓存持续增长",
    body: "Chrome 与 Figma 缓存本月增加 4.2 GB，其中 68% 超过 30 天未访问。",
    impact: "可释放 4.2 GB",
    route: "cache",
    action: "查看缓存",
  },
  {
    id: "s-2",
    severity: "medium",
    title: "长期未使用的文件",
    body: "1,214 个文件超过 180 天未打开，多为旧版设计稿与导出素材。",
    impact: "可归档 18.6 GB",
    route: "space",
    action: "查看文件",
  },
  {
    id: "s-3",
    severity: "medium",
    title: "38 组重复文件",
    body: "设计素材与安装包存在多份副本，内容指纹一致，可安全保留一份。",
    impact: "可释放 8.4 GB",
    route: "duplicates",
    action: "处理重复",
  },
  {
    id: "s-4",
    severity: "low",
    title: "建议归档 2024 年项目",
    body: "最近 90 天未访问的 2024 年项目资料，适合迁移至 NAS 长期保存。",
    impact: "涉及 76.3 GB",
    route: "nas",
    action: "查看归档",
  },
];

/* ------------------------------------------------------------------ */
/* Files                                                               */
/* ------------------------------------------------------------------ */

export type FileKind =
  | "folder"
  | "doc"
  | "sheet"
  | "slide"
  | "image"
  | "video"
  | "audio"
  | "archive"
  | "code"
  | "design"
  | "app";

export interface FolderNode {
  id: string;
  name: string;
  children?: FolderNode[];
}

export const fileTree: FolderNode[] = [
  {
    id: "all",
    name: "全部文件",
  },
  {
    id: "projects",
    name: "项目资料",
    children: [
      { id: "filemind", name: "FileMind 2.0" },
      { id: "client", name: "客户项目" },
    ],
  },
  {
    id: "design",
    name: "设计资源",
    children: [
      { id: "brand", name: "品牌素材" },
      { id: "icons", name: "图标库" },
    ],
  },
  { id: "docs", name: "文档归档" },
  { id: "media", name: "图片素材" },
  { id: "videos", name: "视频项目" },
  { id: "downloads", name: "下载" },
];

export const folderNames: Record<string, string> = {
  all: "全部文件",
  projects: "项目资料",
  filemind: "FileMind 2.0",
  client: "客户项目",
  design: "设计资源",
  brand: "品牌素材",
  icons: "图标库",
  docs: "文档归档",
  media: "图片素材",
  videos: "视频项目",
  downloads: "下载",
};

export interface FileItem {
  id: string;
  name: string;
  kind: FileKind;
  sizeMB: number;
  modified: string;
  modifiedFull: string;
  tag: string;
  folderId: string;
  path: string;
  aiNote: string;
  owner: string;
}

export const files: FileItem[] = [
  {
    id: "f-1",
    name: "Q4 品牌视觉方案.fig",
    kind: "design",
    sizeMB: 128.4,
    modified: "10 分钟前",
    modifiedFull: "2026-12-10 15:42",
    tag: "进行中",
    folderId: "brand",
    path: "D:\\Projects\\品牌升级\\Q4 品牌视觉方案.fig",
    aiNote: "与「品牌升级」项目相关的第 3 版设计稿。",
    owner: "我",
  },
  {
    id: "f-2",
    name: "FileMind 产品需求文档 v2.4.docx",
    kind: "doc",
    sizeMB: 3.8,
    modified: "今天 14:08",
    modifiedFull: "2026-12-10 14:08",
    tag: "重要",
    folderId: "filemind",
    path: "D:\\Projects\\FileMind\\FileMind 产品需求文档 v2.4.docx",
    aiNote: "包含存储分析与 AI 助手的验收标准。",
    owner: "我",
  },
  {
    id: "f-3",
    name: "存储分析原型.fig",
    kind: "design",
    sizeMB: 64.2,
    modified: "今天 11:36",
    modifiedFull: "2026-12-10 11:36",
    tag: "设计",
    folderId: "filemind",
    path: "D:\\Projects\\FileMind\\存储分析原型.fig",
    aiNote: "5 个画板，最近一次编辑来自 Figma。",
    owner: "我",
  },
  {
    id: "f-4",
    name: "接口定义.yaml",
    kind: "code",
    sizeMB: 0.18,
    modified: "昨天 18:20",
    modifiedFull: "2026-12-09 18:20",
    tag: "开发",
    folderId: "filemind",
    path: "D:\\Projects\\FileMind\\api\\接口定义.yaml",
    aiNote: "OpenAPI 3.1 描述文件，共 42 个端点。",
    owner: "我",
  },
  {
    id: "f-5",
    name: "品牌规范手册.pdf",
    kind: "doc",
    sizeMB: 22.6,
    modified: "12 月 8 日",
    modifiedFull: "2026-12-08 09:12",
    tag: "归档",
    folderId: "brand",
    path: "D:\\Projects\\品牌升级\\品牌规范手册.pdf",
    aiNote: "与 3 个设计源文件重复度较高。",
    owner: "我",
  },
  {
    id: "f-6",
    name: "客户提案终版-2026.pptx",
    kind: "slide",
    sizeMB: 46.1,
    modified: "12 月 7 日",
    modifiedFull: "2026-12-07 16:44",
    tag: "重要",
    folderId: "client",
    path: "D:\\Projects\\客户项目\\客户提案终版-2026.pptx",
    aiNote: "共 34 页，含 3 个嵌入视频。",
    owner: "我",
  },
  {
    id: "f-7",
    name: "团队周报-第 48 周.md",
    kind: "doc",
    sizeMB: 0.024,
    modified: "今天 09:12",
    modifiedFull: "2026-12-10 09:12",
    tag: "团队",
    folderId: "docs",
    path: "D:\\Projects\\团队周报-第 48 周.md",
    aiNote: "Markdown 文档，由 Notion 同步。",
    owner: "我",
  },
  {
    id: "f-8",
    name: "产品截图-深色模式.png",
    kind: "image",
    sizeMB: 4.6,
    modified: "12 月 9 日",
    modifiedFull: "2026-12-09 20:02",
    tag: "素材",
    folderId: "media",
    path: "D:\\Media\\产品截图\\产品截图-深色模式.png",
    aiNote: "2560×1600 · 适合用于发布说明。",
    owner: "我",
  },
  {
    id: "f-9",
    name: "屏幕录制 2026-12-10.mp4",
    kind: "video",
    sizeMB: 842,
    modified: "42 分钟前",
    modifiedFull: "2026-12-10 15:10",
    tag: "待整理",
    folderId: "videos",
    path: "C:\\Users\\ASUS\\Videos\\屏幕录制 2026-12-10.mp4",
    aiNote: "4K 屏幕录制，建议压缩后归档。",
    owner: "我",
  },
  {
    id: "f-10",
    name: "客户资料备份.zip",
    kind: "archive",
    sizeMB: 4915,
    modified: "1 小时前",
    modifiedFull: "2026-12-10 14:31",
    tag: "归档",
    folderId: "docs",
    path: "D:\\Archive\\客户资料备份.zip",
    aiNote: "包含 2,418 个文件，压缩率 38%。",
    owner: "我",
  },
  {
    id: "f-11",
    name: "图标库-线性图标.sketch",
    kind: "design",
    sizeMB: 38.9,
    modified: "12 月 6 日",
    modifiedFull: "2026-12-06 13:28",
    tag: "素材",
    folderId: "icons",
    path: "D:\\Design\\图标库\\图标库-线性图标.sketch",
    aiNote: "与「图标库-填充图标」共用同一套命名。",
    owner: "我",
  },
  {
    id: "f-12",
    name: "设计规范 v3.pdf",
    kind: "doc",
    sizeMB: 18.2,
    modified: "2 小时前",
    modifiedFull: "2026-12-10 13:44",
    tag: "下载",
    folderId: "downloads",
    path: "C:\\Users\\ASUS\\Downloads\\设计规范 v3.pdf",
    aiNote: "来自 linear.app 的设计规范文档。",
    owner: "我",
  },
  {
    id: "f-13",
    name: "预算表-2027.xlsx",
    kind: "sheet",
    sizeMB: 1.2,
    modified: "12 月 5 日",
    modifiedFull: "2026-12-05 10:02",
    tag: "财务",
    folderId: "docs",
    path: "D:\\Documents\\财务\\预算表-2027.xlsx",
    aiNote: "包含 6 个工作表与 14 个公式。",
    owner: "我",
  },
  {
    id: "f-14",
    name: "访谈录音-1208.m4a",
    kind: "audio",
    sizeMB: 86.4,
    modified: "12 月 8 日",
    modifiedFull: "2026-12-08 16:20",
    tag: "待整理",
    folderId: "docs",
    path: "D:\\Documents\\研究\\访谈录音-1208.m4a",
    aiNote: "约 74 分钟，尚未转写。",
    owner: "我",
  },
  {
    id: "f-15",
    name: "FileMind-0.1.0.dmg",
    kind: "app",
    sizeMB: 96.8,
    modified: "12 月 4 日",
    modifiedFull: "2026-12-04 20:10",
    tag: "安装包",
    folderId: "downloads",
    path: "C:\\Users\\ASUS\\Downloads\\FileMind-0.1.0.dmg",
    aiNote: "安装包，存在 2 个重复副本。",
    owner: "我",
  },
  {
    id: "f-16",
    name: "首页布局-参考收集.fig",
    kind: "design",
    sizeMB: 74.8,
    modified: "12 月 3 日",
    modifiedFull: "2026-12-03 17:30",
    tag: "参考",
    folderId: "design",
    path: "D:\\Design\\参考\\首页布局-参考收集.fig",
    aiNote: "包含 18 张参考截图与标注。",
    owner: "我",
  },
];

/* ------------------------------------------------------------------ */
/* Cache cleanup                                                       */
/* ------------------------------------------------------------------ */

export type RiskLevel = "safe" | "caution" | "risky";

export interface CacheItem {
  id: string;
  path: string;
  software: string;
  sizeGB: number;
  risk: RiskLevel;
  lastUsed: string;
  suggestion: string;
  /** 演示数据：标记该项在模拟清理时失败的原因 */
  demoBlocked?: string;
}

export const cacheItems: CacheItem[] = [
  {
    id: "c-1",
    path: "AppData\\Local\\Google\\Chrome\\User Data\\Default\\Cache",
    software: "Google Chrome",
    sizeGB: 3.8,
    risk: "safe",
    lastUsed: "今天",
    suggestion: "浏览器缓存，可安全清理，不影响书签与密码。",
  },
  {
    id: "c-2",
    path: "AppData\\Roaming\\Figma\\Desktop\\cache",
    software: "Figma",
    sizeGB: 2.9,
    risk: "safe",
    lastUsed: "今天",
    suggestion: "设计文件缩略图缓存，下次打开时自动重建。",
  },
  {
    id: "c-3",
    path: "AppData\\Roaming\\Adobe\\Premiere Pro\\24.0\\Media Cache",
    software: "Adobe Premiere",
    sizeGB: 5.6,
    risk: "caution",
    lastUsed: "3 天前",
    suggestion: "媒体缓存清理后，旧项目首次打开会变慢。",
    demoBlocked: "Premiere Pro 正在运行，文件被占用（演示）",
  },
  {
    id: "c-4",
    path: "C:\\Windows\\SoftwareDistribution\\Download",
    software: "Windows Update",
    sizeGB: 2.4,
    risk: "safe",
    lastUsed: "7 天前",
    suggestion: "已安装更新的安装包残留，可安全移除。",
  },
  {
    id: "c-5",
    path: "AppData\\Roaming\\npm-cache\\_cacache",
    software: "npm",
    sizeGB: 1.6,
    risk: "safe",
    lastUsed: "昨天",
    suggestion: "包管理器缓存，清理后首次安装依赖会重新下载。",
  },
  {
    id: "c-6",
    path: "AppData\\Local\\Docker\\wsl\\data\\cache",
    software: "Docker Desktop",
    sizeGB: 3.2,
    risk: "caution",
    lastUsed: "2 天前",
    suggestion: "镜像层缓存，若近期仍需构建镜像请保留。",
  },
  {
    id: "c-7",
    path: "C:\\Users\\ASUS\\AppData\\Local\\Temp",
    software: "系统临时文件",
    sizeGB: 1.9,
    risk: "safe",
    lastUsed: "今天",
    suggestion: "临时目录中超过 7 天的文件，可安全清理。",
  },
  {
    id: "c-8",
    path: "C:\\$Recycle.Bin",
    software: "回收站",
    sizeGB: 1.3,
    risk: "risky",
    lastUsed: "今天",
    suggestion: "包含 186 个已删除文件，清理后不可恢复。",
  },
  {
    id: "c-9",
    path: "AppData\\Roaming\\Code\\Cache",
    software: "Visual Studio Code",
    sizeGB: 0.9,
    risk: "safe",
    lastUsed: "今天",
    suggestion: "编辑器缓存，可安全清理。",
  },
  {
    id: "c-10",
    path: "AppData\\Local\\Microsoft\\Windows\\Explorer\\thumbcache",
    software: "缩略图缓存",
    sizeGB: 0.4,
    risk: "safe",
    lastUsed: "今天",
    suggestion: "缩略图缓存，清理后浏览图片时会重新生成。",
    demoBlocked: "缩略图缓存被资源管理器占用（演示）",
  },
  {
    id: "c-11",
    path: "C:\\Windows\\Logs\\CBS",
    software: "系统日志",
    sizeGB: 0.6,
    risk: "caution",
    lastUsed: "14 天前",
    suggestion: "组件安装日志，排查系统问题时可保留。",
  },
];

export const riskMeta: Record<RiskLevel, { label: string; tone: "success" | "warning" | "danger" }> = {
  safe: { label: "安全", tone: "success" },
  caution: { label: "谨慎", tone: "warning" },
  risky: { label: "高风险", tone: "danger" },
};

/* ------------------------------------------------------------------ */
/* Duplicates                                                          */
/* ------------------------------------------------------------------ */

export interface DuplicateFile {
  id: string;
  name: string;
  path: string;
  sizeGB: number;
  modified: string;
  keep?: boolean;
}

export interface DuplicateGroup {
  id: string;
  name: string;
  kind: FileKind;
  files: DuplicateFile[];
  reclaimGB: number;
  similarity: number;
}

export const duplicateGroups: DuplicateGroup[] = [
  {
    id: "d-1",
    name: "品牌提案终版.fig",
    kind: "design",
    files: [
      { id: "d1-1", name: "品牌提案终版.fig", path: "D:\\Projects\\品牌升级\\品牌提案终版.fig", sizeGB: 2.0, modified: "2026-11-28", keep: true },
      { id: "d1-2", name: "品牌提案终版 副本.fig", path: "D:\\Design\\备份\\品牌提案终版 副本.fig", sizeGB: 2.0, modified: "2026-11-28" },
      { id: "d1-3", name: "品牌提案终版 (1).fig", path: "C:\\Users\\ASUS\\Downloads\\品牌提案终版 (1).fig", sizeGB: 2.0, modified: "2026-11-29" },
    ],
    reclaimGB: 4.0,
    similarity: 100,
  },
  {
    id: "d-2",
    name: "FileMind-0.1.0.dmg",
    kind: "app",
    files: [
      { id: "d2-1", name: "FileMind-0.1.0.dmg", path: "C:\\Users\\ASUS\\Downloads\\FileMind-0.1.0.dmg", sizeGB: 0.6, modified: "2026-12-04", keep: true },
      { id: "d2-2", name: "FileMind-0.1.0 (2).dmg", path: "D:\\Archive\\安装包\\FileMind-0.1.0 (2).dmg", sizeGB: 0.6, modified: "2026-12-04" },
    ],
    reclaimGB: 0.6,
    similarity: 100,
  },
  {
    id: "d-3",
    name: "发布会背景-主视觉.mp4",
    kind: "video",
    files: [
      { id: "d3-1", name: "发布会背景-主视觉.mp4", path: "D:\\Media\\发布会\\发布会背景-主视觉.mp4", sizeGB: 0.9, modified: "2026-10-12", keep: true },
      { id: "d3-2", name: "发布会背景-主视觉_导出.mp4", path: "D:\\Media\\发布会\\导出\\发布会背景-主视觉_导出.mp4", sizeGB: 0.9, modified: "2026-10-12" },
      { id: "d3-3", name: "主视觉-最终.mp4", path: "E:\\备份\\发布会\\主视觉-最终.mp4", sizeGB: 0.9, modified: "2026-10-13" },
      { id: "d3-4", name: "主视觉-最终 副本.mp4", path: "E:\\备份\\发布会\\主视觉-最终 副本.mp4", sizeGB: 0.9, modified: "2026-10-13" },
    ],
    reclaimGB: 2.7,
    similarity: 100,
  },
  {
    id: "d-4",
    name: "产品图-白底-01.jpg",
    kind: "image",
    files: [
      { id: "d4-1", name: "产品图-白底-01.jpg", path: "D:\\Media\\产品图\\产品图-白底-01.jpg", sizeGB: 0.05, modified: "2026-09-18", keep: true },
      { id: "d4-2", name: "产品图-白底-01 副本.jpg", path: "D:\\Media\\产品图\\副本\\产品图-白底-01 副本.jpg", sizeGB: 0.05, modified: "2026-09-18" },
      { id: "d4-3", name: "产品图-白底-01 (1).jpg", path: "C:\\Users\\ASUS\\Pictures\\产品图-白底-01 (1).jpg", sizeGB: 0.05, modified: "2026-09-19" },
      { id: "d4-4", name: "产品图-白底-01 (2).jpg", path: "C:\\Users\\ASUS\\Pictures\\产品图-白底-01 (2).jpg", sizeGB: 0.05, modified: "2026-09-19" },
      { id: "d4-5", name: "产品图-白底-01 (3).jpg", path: "E:\\素材\\产品图-白底-01 (3).jpg", sizeGB: 0.05, modified: "2026-09-20" },
      { id: "d4-6", name: "产品图-白底-01 (4).jpg", path: "E:\\素材\\产品图-白底-01 (4).jpg", sizeGB: 0.05, modified: "2026-09-20" },
    ],
    reclaimGB: 0.25,
    similarity: 100,
  },
];

export const duplicateTotalGB = duplicateGroups.reduce((sum, g) => sum + g.reclaimGB, 0);

/* ------------------------------------------------------------------ */
/* Space analysis                                                      */
/* ------------------------------------------------------------------ */

export interface SpaceNode {
  name: string;
  value: number;
  color?: string;
  children?: SpaceNode[];
}

export const spaceTree: SpaceNode[] = [
  {
    name: "视频",
    value: 268.9,
    color: "#315CFD",
    children: [
      { name: "发布会录屏", value: 96.4, color: "#315CFD" },
      { name: "屏幕录制", value: 74.2, color: "#4A6EF5" },
      { name: "项目成片", value: 58.8, color: "#5B7CFF" },
      { name: "其他视频", value: 39.5, color: "#6E8BFF" },
    ],
  },
  {
    name: "文档",
    value: 214.6,
    color: "#7C93F8",
    children: [
      { name: "项目文档", value: 84.2, color: "#7C93F8" },
      { name: "归档 PDF", value: 62.8, color: "#8AA0F9" },
      { name: "办公文件", value: 43.6, color: "#99ADFA" },
      { name: "其他文档", value: 24.0, color: "#A8BAFB" },
    ],
  },
  {
    name: "图片",
    value: 186.3,
    color: "#9AAAF3",
    children: [
      { name: "产品图", value: 68.4, color: "#9AAAF3" },
      { name: "设计素材", value: 62.1, color: "#A6B5F4" },
      { name: "截图", value: 32.6, color: "#B2C0F5" },
      { name: "照片", value: 23.2, color: "#BECBF6" },
    ],
  },
  {
    name: "压缩包",
    value: 132.4,
    color: "#B8C2E8",
    children: [
      { name: "客户资料", value: 58.4, color: "#B8C2E8" },
      { name: "安装包", value: 42.6, color: "#C1CAEA" },
      { name: "备份", value: 31.4, color: "#CAD2EC" },
    ],
  },
  {
    name: "应用",
    value: 96.8,
    color: "#8A8A93",
    children: [
      { name: "Program Files", value: 62.4, color: "#8A8A93" },
      { name: "应用数据", value: 34.4, color: "#9898A1" },
    ],
  },
  {
    name: "其他",
    value: 73.2,
    color: "#C7C7CC",
  },
  { name: "音频", value: 48.2, color: "#D6D6DA" },
];

export interface LargeFolder {
  path: string;
  name: string;
  sizeGB: number;
  files: number;
  delta: string;
  category: string;
}

export const largestFolders: LargeFolder[] = [
  { path: "C:\\Users\\ASUS\\AppData", name: "AppData", sizeGB: 186.4, files: 84210, delta: "+4.2 GB", category: "应用数据" },
  { path: "D:\\Projects", name: "Projects", sizeGB: 142.8, files: 12084, delta: "+1.8 GB", category: "项目" },
  { path: "D:\\Media", name: "Media", sizeGB: 128.6, files: 4820, delta: "+6.4 GB", category: "素材" },
  { path: "C:\\Program Files", name: "Program Files", sizeGB: 96.2, files: 62840, delta: "0", category: "应用" },
  { path: "D:\\Archive", name: "Archive", sizeGB: 88.4, files: 3182, delta: "−0.6 GB", category: "归档" },
  { path: "C:\\Windows", name: "Windows", sizeGB: 64.2, files: 112400, delta: "+0.4 GB", category: "系统" },
  { path: "D:\\Design", name: "Design", sizeGB: 58.8, files: 9420, delta: "+2.1 GB", category: "设计" },
];

export interface LargeFile {
  id: string;
  name: string;
  kind: FileKind;
  sizeGB: number;
  path: string;
  lastUsed: string;
}

export const largestFiles: LargeFile[] = [
  { id: "lf-1", name: "屏幕录制 2026-12-10.mp4", kind: "video", sizeGB: 0.84, path: "C:\\Users\\ASUS\\Videos", lastUsed: "今天" },
  { id: "lf-2", name: "客户资料备份.zip", kind: "archive", sizeGB: 4.8, path: "D:\\Archive", lastUsed: "1 小时前" },
  { id: "lf-3", name: "发布会背景-主视觉.mp4", kind: "video", sizeGB: 2.7, path: "D:\\Media\\发布会", lastUsed: "32 天前" },
  { id: "lf-4", name: "Q4 品牌视觉方案.fig", kind: "design", sizeGB: 0.13, path: "D:\\Projects\\品牌升级", lastUsed: "10 分钟前" },
  { id: "lf-5", name: "Premiere 媒体缓存", kind: "archive", sizeGB: 5.6, path: "C:\\Users\\ASUS\\AppData", lastUsed: "3 天前" },
  { id: "lf-6", name: "产品演示-完整版.mov", kind: "video", sizeGB: 3.4, path: "E:\\备份\\发布会", lastUsed: "96 天前" },
];

export const deviceFolders: Record<string, LargeFolder[]> = {
  "disk-c": largestFolders.filter((folder) => folder.path.startsWith("C:\\")),
  "disk-d": largestFolders.filter((folder) => folder.path.startsWith("D:\\")),
  external: [
    { path: "E:\\PhotoBackup", name: "PhotoBackup", sizeGB: 286.4, files: 12840, delta: "+12.4 GB", category: "照片" },
    { path: "E:\\VideoProjects", name: "VideoProjects", sizeGB: 214.8, files: 3182, delta: "+8.6 GB", category: "视频" },
    { path: "E:\\Deliverables", name: "Deliverables", sizeGB: 118.2, files: 846, delta: "0", category: "交付" },
    { path: "E:\\RAWArchive", name: "RAWArchive", sizeGB: 96.4, files: 2410, delta: "−2.1 GB", category: "归档" },
    { path: "E:\\Misc", name: "Misc", sizeGB: 52.1, files: 1240, delta: "+0.4 GB", category: "其他" },
  ],
  nas: [
    { path: "\\\\FileMind-NAS\\projects", name: "项目归档", sizeGB: 1286.4, files: 48210, delta: "+24.6 GB", category: "项目" },
    { path: "\\\\FileMind-NAS\\media", name: "影视素材", sizeGB: 1024.8, files: 12840, delta: "+6.2 GB", category: "素材" },
    { path: "\\\\FileMind-NAS\\team", name: "团队共享", sizeGB: 742.2, files: 9260, delta: "+1.8 GB", category: "协作" },
    { path: "\\\\FileMind-NAS\\snapshots", name: "备份快照", sizeGB: 618.6, files: 3182, delta: "0", category: "备份" },
    { path: "\\\\FileMind-NAS\\archive-2024", name: "2024 项目", sizeGB: 486.3, files: 12406, delta: "−4.8 GB", category: "归档" },
  ],
};

export const deviceFiles: Record<string, LargeFile[]> = {
  "disk-c": largestFiles.filter((file) => file.path.startsWith("C:\\")),
  "disk-d": largestFiles.filter((file) => file.path.startsWith("D:\\")),
  external: [
    { id: "ef-1", name: "Photo Backup 2026.tar", kind: "archive", sizeGB: 42.8, path: "E:\\PhotoBackup", lastUsed: "2 天前" },
    { id: "ef-2", name: "发布会背景-完整版.mov", kind: "video", sizeGB: 18.6, path: "E:\\VideoProjects", lastUsed: "12 天前" },
    { id: "ef-3", name: "品牌交付物-终稿.zip", kind: "archive", sizeGB: 9.4, path: "E:\\Deliverables", lastUsed: "1 小时前" },
    { id: "ef-4", name: "产品演示-完整版.mov", kind: "video", sizeGB: 3.4, path: "E:\\VideoProjects", lastUsed: "96 天前" },
  ],
  nas: [
    { id: "nf-1", name: "2026 全量备份.tar", kind: "archive", sizeGB: 186.4, path: "\\\\FileMind-NAS\\snapshots", lastUsed: "今天" },
    { id: "nf-2", name: "发布会主视频-4K.mov", kind: "video", sizeGB: 96.8, path: "\\\\FileMind-NAS\\media", lastUsed: "3 天前" },
    { id: "nf-3", name: "项目归档-2025.zip", kind: "archive", sizeGB: 42.2, path: "\\\\FileMind-NAS\\archive-2024", lastUsed: "18 天前" },
    { id: "nf-4", name: "品牌视觉源文件.fig", kind: "design", sizeGB: 0.86, path: "\\\\FileMind-NAS\\projects", lastUsed: "5 小时前" },
  ],
};

/* ------------------------------------------------------------------ */
/* Activity                                                            */
/* ------------------------------------------------------------------ */

export interface ActivityEvent {
  id: string;
  time: string;
  date: string;
  name: string;
  kind: FileKind;
  action: ChangeType;
  sizeMB: number;
  app: string;
  device: string;
}

export const activityEvents: ActivityEvent[] = [
  { id: "a-1", time: "15:42", date: "今天", name: "Q4 品牌视觉方案.fig", kind: "design", action: "修改", sizeMB: 128.4, app: "Figma", device: "D:" },
  { id: "a-2", time: "15:10", date: "今天", name: "屏幕录制 2026-12-10.mp4", kind: "video", action: "新增", sizeMB: 842, app: "OBS Studio", device: "C:" },
  { id: "a-3", time: "14:31", date: "今天", name: "客户资料备份.zip", kind: "archive", action: "移动", sizeMB: 4915, app: "资源管理器", device: "D:" },
  { id: "a-4", time: "14:08", date: "今天", name: "FileMind 产品需求文档 v2.4.docx", kind: "doc", action: "修改", sizeMB: 3.8, app: "Word", device: "D:" },
  { id: "a-5", time: "13:44", date: "今天", name: "设计规范 v3.pdf", kind: "doc", action: "下载", sizeMB: 18.2, app: "Chrome", device: "C:" },
  { id: "a-6", time: "12:02", date: "今天", name: "旧版本构建产物", kind: "archive", action: "删除", sizeMB: 6349, app: "系统", device: "D:" },
  { id: "a-7", time: "09:12", date: "今天", name: "团队周报-第 48 周.md", kind: "doc", action: "修改", sizeMB: 0.024, app: "Notion", device: "D:" },
  { id: "a-8", time: "18:20", date: "昨天", name: "接口定义.yaml", kind: "code", action: "修改", sizeMB: 0.18, app: "VS Code", device: "D:" },
  { id: "a-9", time: "16:44", date: "昨天", name: "客户提案终版-2026.pptx", kind: "slide", action: "新增", sizeMB: 46.1, app: "PowerPoint", device: "D:" },
  { id: "a-10", time: "11:28", date: "昨天", name: "产品截图-深色模式.png", kind: "image", action: "新增", sizeMB: 4.6, app: "截图工具", device: "D:" },
  { id: "a-11", time: "20:02", date: "12 月 8 日", name: "访谈录音-1208.m4a", kind: "audio", action: "新增", sizeMB: 86.4, app: "录音机", device: "D:" },
  { id: "a-12", time: "09:12", date: "12 月 8 日", name: "品牌规范手册.pdf", kind: "doc", action: "修改", sizeMB: 22.6, app: "Acrobat", device: "D:" },
];

/* ------------------------------------------------------------------ */
/* NAS                                                                 */
/* ------------------------------------------------------------------ */

export interface NasDevice {
  id: string;
  name: string;
  model: string;
  address: string;
  status: "online" | "syncing" | "offline";
  totalGB: number;
  usedGB: number;
  protocol: string;
  speed: string;
}

export const nasDevices: NasDevice[] = [
  { id: "nas-1", name: "FileMind NAS", model: "Synology DS923+", address: "192.168.1.20", status: "online", totalGB: 8192, usedGB: 4612.8, protocol: "SMB 3.1.1", speed: "2.5 Gbps" },
  { id: "nas-2", name: "家庭媒体库", model: "QNAP TS-464", address: "192.168.1.31", status: "syncing", totalGB: 4096, usedGB: 2318.4, protocol: "SMB 3.0", speed: "1 Gbps" },
  { id: "nas-3", name: "异地备份节点", model: "Synology DS220+", address: "10.8.0.12", status: "offline", totalGB: 2048, usedGB: 1602.2, protocol: "WebDAV", speed: "—" },
];

export const nasTree: FolderNode[] = [
  {
    id: "nas-root",
    name: "FileMind NAS",
    children: [
      {
        id: "nas-media",
        name: "媒体库",
        children: [
          { id: "nas-media-movie", name: "影片" },
          { id: "nas-media-photo", name: "照片" },
        ],
      },
      {
        id: "nas-projects",
        name: "项目归档",
        children: [
          { id: "nas-projects-2024", name: "2024 年项目" },
          { id: "nas-projects-2025", name: "2025 年项目" },
        ],
      },
      { id: "nas-backup", name: "设备备份" },
      { id: "nas-share", name: "团队共享" },
    ],
  },
];

export interface TransferTask {
  id: string;
  name: string;
  direction: "上传" | "下载";
  target: string;
  sizeGB: number;
  progress: number;
  speed: string;
  status: "running" | "paused" | "done";
}

export const transferTasks: TransferTask[] = [
  { id: "t-1", name: "2024 年项目归档", direction: "上传", target: "FileMind NAS / 项目归档", sizeGB: 76.3, progress: 62, speed: "84.2 MB/s", status: "running" },
  { id: "t-2", name: "发布会成片-4K.mov", direction: "下载", target: "D:\\Media\\发布会", sizeGB: 3.4, progress: 28, speed: "46.8 MB/s", status: "running" },
  { id: "t-3", name: "家庭照片备份", direction: "上传", target: "家庭媒体库 / 照片", sizeGB: 18.6, progress: 100, speed: "—", status: "done" },
];

/* ------------------------------------------------------------------ */
/* AI assistant                                                        */
/* ------------------------------------------------------------------ */

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  time: string;
}

export interface ChatSession {
  id: string;
  title: string;
  preview: string;
  time: string;
  messages: ChatMessage[];
}

export const chatSessions: ChatSession[] = [
  {
    id: "chat-1",
    title: "磁盘空间快速体检",
    preview: "C 盘剩余空间偏低，建议清理应用缓存…",
    time: "今天 14:20",
    messages: [
      {
        id: "m-1",
        role: "user",
        content: "帮我快速看一下当前磁盘健康状况，C 盘是不是快满了？",
        time: "14:18",
      },
      {
        id: "m-2",
        role: "assistant",
        content:
          "**C 盘当前使用 386.2 GB / 512 GB（75.4%）**，整体仍在安全区间，但增长偏快。\n\n过去 30 天的主要增长来源：\n\n- 浏览器与设计工具缓存 **+4.2 GB**\n- 屏幕录制文件 **+3.6 GB**\n- Windows 更新残留 **+2.4 GB**\n\n建议按以下顺序处理：\n\n1. 清理 Chrome 与 Figma 缓存，预计释放 **6.7 GB**\n2. 将 3 个超过 30 天的录屏文件归档到 D 盘，释放 **3.6 GB**\n3. 清理 Windows 更新缓存，释放 **2.4 GB**\n\n完成后 C 盘占用可降至 **73.1%** 左右。",
        time: "14:19",
      },
    ],
  },
  {
    id: "chat-2",
    title: "重复素材整理建议",
    preview: "共发现 38 组重复文件，优先处理设计素材…",
    time: "昨天",
    messages: [
      {
        id: "m-3",
        role: "user",
        content: "重复文件里哪些可以放心删掉？",
        time: "昨天 16:02",
      },
      {
        id: "m-4",
        role: "assistant",
        content:
          "我按“内容指纹 + 修改时间”比对了 1,284 个候选文件，确认 **38 组重复**。\n\n优先处理以下三组：\n\n| 文件 | 副本 | 可释放 |\n| --- | --- | --- |\n| 品牌提案终版.fig | 3 | 4.0 GB |\n| 发布会背景-主视觉.mp4 | 4 | 2.7 GB |\n| FileMind-0.1.0.dmg | 2 | 0.6 GB |\n\n建议保留修改时间最早、且位于项目目录中的那一份。下载目录与 `备份` 目录下的副本可以安全移除。",
        time: "昨天 16:03",
      },
    ],
  },
  {
    id: "chat-3",
    title: "自动归档规则设计",
    preview: "按项目与时间建立两条归档规则…",
    time: "12 月 8 日",
    messages: [
      {
        id: "m-5",
        role: "user",
        content: "帮我设计一套自动归档规则，把旧项目迁到 NAS。",
        time: "12 月 8 日",
      },
      {
        id: "m-6",
        role: "assistant",
        content:
          "根据你当前的文件结构，建议建立两条规则：\n\n**规则 A · 项目归档**\n\n- 条件：路径位于 `D:\\Projects`，且 180 天未修改\n- 动作：移动到 `NAS / 项目归档 / {年份}`\n- 例外：文件名包含「进行中」\n\n**规则 B · 媒体冷存储**\n\n- 条件：视频文件大于 1 GB，且 90 天未打开\n- 动作：上传至 `NAS / 媒体库`，本地保留 30 天\n\n两条规则预计影响 **76.3 GB**，建议先在 NAS 页面创建一个 7 天试运行任务。",
        time: "12 月 8 日",
      },
    ],
  },
];

export const quickPrompts = [
  "分析本月磁盘增长原因",
  "哪些缓存可以安全清理？",
  "找出最占空间的大文件",
  "生成一份存储体检报告",
];

/* ------------------------------------------------------------------ */
/* Smart categories                                                    */
/* ------------------------------------------------------------------ */

export interface ClassificationRule {
  id: string;
  name: string;
  condition: string;
  target: string;
  enabled: boolean;
  matched: number;
}

export const classificationRules: ClassificationRule[] = [
  { id: "r-1", name: "设计源文件", condition: "扩展名为 .fig / .sketch / .afdesign", target: "设计资源 / 源文件", enabled: true, matched: 482 },
  { id: "r-2", name: "项目文档", condition: "路径包含 Projects 且扩展名为 .docx / .md", target: "项目资料 / 文档", enabled: true, matched: 1204 },
  { id: "r-3", name: "截图自动归档", condition: "文件名包含「截图」或来源为截图工具", target: "图片素材 / 截图", enabled: true, matched: 2864 },
  { id: "r-4", name: "安装包集中存放", condition: "扩展名为 .exe / .dmg / .msi 且超过 30 天", target: "下载 / 安装包", enabled: false, matched: 96 },
  { id: "r-5", name: "财务凭证", condition: "路径包含「财务」或「发票」", target: "文档归档 / 财务", enabled: false, matched: 218 },
];

export interface ClassificationItem {
  id: string;
  name: string;
  kind: FileKind;
  currentPath: string;
  suggestedFolder: string;
  confidence: number;
  reason: string;
}

export const classificationQueue: ClassificationItem[] = [
  { id: "cq-1", name: "2026-12-品牌海报-终稿.png", kind: "image", currentPath: "C:\\Users\\ASUS\\Downloads", suggestedFolder: "设计资源 / 品牌素材", confidence: 96, reason: "文件名与尺寸匹配品牌物料规范" },
  { id: "cq-2", name: "客户会议纪要-1209.docx", kind: "doc", currentPath: "D:\\Projects\\客户项目", suggestedFolder: "项目资料 / 客户项目 / 会议纪要", confidence: 92, reason: "内容包含客户名称与会议日期" },
  { id: "cq-3", name: "录屏 2026-12-10 15-10.mp4", kind: "video", currentPath: "C:\\Users\\ASUS\\Videos", suggestedFolder: "视频项目 / 屏幕录制", confidence: 88, reason: "命名模式与已知录屏工具一致" },
  { id: "cq-4", name: "发票-差旅-1128.pdf", kind: "doc", currentPath: "C:\\Users\\ASUS\\Downloads", suggestedFolder: "文档归档 / 财务 / 2026", confidence: 97, reason: "识别到发票版式与金额字段" },
  { id: "cq-5", name: "旧版图标备份.zip", kind: "archive", currentPath: "D:\\Design\\图标库", suggestedFolder: "归档 / 设计备份", confidence: 74, reason: "文件名包含备份标识且 120 天未访问" },
];
