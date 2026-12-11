import {
  Activity,
  Copy,
  Eraser,
  FolderClosed,
  Gauge,
  HardDrive,
  HelpCircle,
  Network,
  PieChart,
  Search,
  Server,
  Settings,
  Shapes,
  Sparkles,
  Usb,
  type LucideIcon,
} from "lucide-react";
import type { VolumeInfo } from "@/services/system";

/** 静态页面路由 */
export type StaticRouteId =
  | "overview"
  | "assistant"
  | "files"
  | "search"
  | "activity"
  | "categories"
  | "cache"
  | "duplicates"
  | "space"
  | "nas"
  | "settings"
  | "help";

/** 真实卷路由：`device:C:` 表示一个真实磁盘卷 */
export type RouteId = StaticRouteId | `device:${string}`;

export interface NavItem {
  id: RouteId;
  label: string;
  icon: LucideIcon;
  badge?: string;
  meta?: string;
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

/** 与设备无关的固定导航分组；存储设备分组由真实卷动态生成。 */
export const staticNavGroups: NavGroup[] = [
  {
    id: "workspace",
    label: "工作空间",
    items: [
      { id: "overview", label: "存储概览", icon: Gauge },
      { id: "assistant", label: "AI 助手", icon: Sparkles },
      { id: "files", label: "文件管理", icon: FolderClosed },
      { id: "search", label: "全局搜索", icon: Search },
      { id: "activity", label: "文件动态", icon: Activity },
    ],
  },
  {
    id: "smart",
    label: "智能管理",
    items: [
      { id: "categories", label: "智能分类", icon: Shapes },
      { id: "cache", label: "缓存清理", icon: Eraser },
      { id: "duplicates", label: "重复文件", icon: Copy },
      { id: "space", label: "空间分析", icon: PieChart },
    ],
  },
];

export const footerItems: NavItem[] = [
  { id: "settings", label: "设置", icon: Settings },
  { id: "help", label: "帮助与反馈", icon: HelpCircle },
];

function deviceIcon(volume: VolumeInfo): LucideIcon {
  if (volume.kind === "network") return Network;
  if (volume.kind === "external" || volume.removable || volume.mediaType === "removable") return Usb;
  return HardDrive;
}

function usagePercent(volume: VolumeInfo): number {
  if (!volume.totalBytes) return 0;
  return Math.min(100, Math.round((volume.usedBytes / volume.totalBytes) * 100));
}

/** 侧边栏存储设备分组：完全来自真实卷，NAS 为独立入口。 */
export function buildDeviceItems(volumes: VolumeInfo[]): NavItem[] {
  const items: NavItem[] = volumes.map((volume) => ({
    id: `device:${volume.id}` as RouteId,
    label: volume.name || volume.mount,
    icon: deviceIcon(volume),
    badge: volume.id,
    meta: volume.totalBytes ? `${usagePercent(volume)}%` : volume.ready ? "" : "未就绪",
  }));
  items.push({ id: "nas", label: "NAS 设备", icon: Server });
  return items;
}

export function buildNavGroups(volumes: VolumeInfo[]): NavGroup[] {
  return [
    ...staticNavGroups,
    { id: "devices", label: "存储设备", items: buildDeviceItems(volumes) },
  ];
}

export function buildAllNavItems(volumes: VolumeInfo[]): NavItem[] {
  return [...buildNavGroups(volumes).flatMap((group) => group.items), ...footerItems];
}

export interface RouteMeta {
  title: string;
  subtitle: string;
  group: string;
  icon: LucideIcon;
}

export const staticRouteMeta: Record<StaticRouteId, RouteMeta> = {
  overview: {
    title: "存储概览",
    subtitle: "实时了解你的文件、磁盘空间与存储健康状态。",
    group: "工作空间",
    icon: Gauge,
  },
  assistant: {
    title: "AI 助手",
    subtitle: "基于本地文件索引进行理解、检索与存储建议。",
    group: "工作空间",
    icon: Sparkles,
  },
  files: {
    title: "文件管理",
    subtitle: "浏览、检索并整理本机与远程存储中的文件。",
    group: "工作空间",
    icon: FolderClosed,
  },
  search: {
    title: "全局搜索",
    subtitle: "在 FluidSearch 本地索引中按文件名检索整机文件。",
    group: "工作空间",
    icon: Search,
  },
  activity: {
    title: "文件动态",
    subtitle: "追踪文件的创建、修改、移动与删除记录。",
    group: "工作空间",
    icon: Activity,
  },
  categories: {
    title: "智能分类",
    subtitle: "让 FileMind 自动识别文件类型与用途，保持目录整洁。",
    group: "智能管理",
    icon: Shapes,
  },
  cache: {
    title: "缓存清理",
    subtitle: "识别应用缓存与临时文件，安全回收磁盘空间。",
    group: "智能管理",
    icon: Eraser,
  },
  duplicates: {
    title: "重复文件",
    subtitle: "按内容指纹比对文件，保留一份，释放多余副本。",
    group: "智能管理",
    icon: Copy,
  },
  space: {
    title: "空间分析",
    subtitle: "查看空间占用结构，定位增长最快的目录与大文件。",
    group: "智能管理",
    icon: PieChart,
  },
  nas: {
    title: "NAS 设备",
    subtitle: "远程存储设备、目录与传输任务。",
    group: "存储设备",
    icon: Server,
  },
  settings: {
    title: "设置",
    subtitle: "配置外观、扫描规则、隐私与大模型连接。",
    group: "偏好设置",
    icon: Settings,
  },
  help: {
    title: "帮助与反馈",
    subtitle: "常见问题、快捷键与功能反馈。",
    group: "偏好设置",
    icon: HelpCircle,
  },
};

/** 设备路由的元信息由真实卷提供；卷不存在时显示「设备未连接」。 */
export function getRouteMeta(route: RouteId, volumes: VolumeInfo[] = []): RouteMeta {
  if (route.startsWith("device:")) {
    const id = route.slice("device:".length);
    const volume = volumes.find((entry) => entry.id.toUpperCase() === id.toUpperCase());
    return {
      title: volume ? volume.name || volume.mount : `设备 ${id}`,
      subtitle: volume
        ? `${volume.mount} · ${volume.fileSystem || "未知文件系统"} · 真实卷信息`
        : "该设备当前未连接，接入后可查看真实容量与目录。",
      group: "存储设备",
      icon: volume ? deviceIcon(volume) : HardDrive,
    };
  }
  return staticRouteMeta[route as StaticRouteId] ?? staticRouteMeta.overview;
}
