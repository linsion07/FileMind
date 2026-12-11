import type { RouteId } from "@/navigation";

/**
 * 领域类型与展示常量。
 * 这里只允许出现「类型定义」与「与数据无关的展示映射」，不得写入任何演示业务数据。
 */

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

/* ------------------------------------------------------------------ */
/* Trends                                                              */
/* ------------------------------------------------------------------ */

export interface TrendPoint {
  label: string;
  files: number;
  bytesGB: number;
}

/* ------------------------------------------------------------------ */
/* File changes                                                        */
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

/* ------------------------------------------------------------------ */
/* Cleanup                                                             */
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
}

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

/* ------------------------------------------------------------------ */
/* Space analysis                                                      */
/* ------------------------------------------------------------------ */

export interface SpaceNode {
  name: string;
  value: number;
  color?: string;
  children?: SpaceNode[];
}

export interface LargeFolder {
  path: string;
  name: string;
  sizeGB: number;
  files: number;
  delta: string;
  category: string;
}

export interface LargeFile {
  id: string;
  name: string;
  kind: FileKind;
  sizeGB: number;
  path: string;
  lastUsed: string;
}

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

export interface ClassificationItem {
  id: string;
  name: string;
  kind: FileKind;
  currentPath: string;
  suggestedFolder: string;
  confidence: number;
  reason: string;
}
