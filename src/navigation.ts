import {
  Activity,
  Copy,
  Eraser,
  FolderClosed,
  Gauge,
  HardDrive,
  HelpCircle,
  PieChart,
  Server,
  Settings,
  Shapes,
  Sparkles,
  Usb,
  type LucideIcon,
} from "lucide-react";

export type RouteId =
  | "overview"
  | "assistant"
  | "files"
  | "activity"
  | "categories"
  | "cache"
  | "duplicates"
  | "space"
  | "disk-c"
  | "disk-d"
  | "external"
  | "nas"
  | "settings"
  | "help";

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

export const navGroups: NavGroup[] = [
  {
    id: "workspace",
    label: "工作空间",
    items: [
      { id: "overview", label: "存储概览", icon: Gauge },
      { id: "assistant", label: "AI 助手", icon: Sparkles },
      { id: "files", label: "文件管理", icon: FolderClosed },
      { id: "activity", label: "文件动态", icon: Activity },
    ],
  },
  {
    id: "smart",
    label: "智能管理",
    items: [
      { id: "categories", label: "智能分类", icon: Shapes },
      { id: "cache", label: "缓存清理", icon: Eraser, badge: "24.6G" },
      { id: "duplicates", label: "重复文件", icon: Copy, badge: "8.4G" },
      { id: "space", label: "空间分析", icon: PieChart },
    ],
  },
  {
    id: "devices",
    label: "存储设备",
    items: [
      { id: "disk-c", label: "本地磁盘 C:", icon: HardDrive, meta: "75%" },
      { id: "disk-d", label: "本地磁盘 D:", icon: HardDrive, meta: "62%" },
      { id: "external", label: "外部存储", icon: Usb, meta: "40%" },
      { id: "nas", label: "NAS 设备", icon: Server, meta: "56%" },
    ],
  },
];

export const footerItems: NavItem[] = [
  { id: "settings", label: "设置", icon: Settings },
  { id: "help", label: "帮助与反馈", icon: HelpCircle },
];

export interface RouteMeta {
  title: string;
  subtitle: string;
  group: string;
  icon: LucideIcon;
}

export const routeMeta: Record<RouteId, RouteMeta> = {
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
  "disk-c": {
    title: "本地磁盘 C:",
    subtitle: "系统盘容量、文件构成与空间健康度。",
    group: "存储设备",
    icon: HardDrive,
  },
  "disk-d": {
    title: "本地磁盘 D:",
    subtitle: "数据盘容量、文件构成与空间健康度。",
    group: "存储设备",
    icon: HardDrive,
  },
  external: {
    title: "外部存储",
    subtitle: "管理已连接的外部硬盘与移动存储设备。",
    group: "存储设备",
    icon: Usb,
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

export const allNavItems: NavItem[] = [
  ...navGroups.flatMap((group) => group.items),
  ...footerItems,
];
