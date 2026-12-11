import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** 是否运行在真实 Tauri 桌面窗口中 */
export const isDesktop =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export type VolumeKind = "local" | "external" | "network" | "cdrom" | "ram" | "unknown";
export type VolumeBus = "nvme" | "sata" | "usb" | "scsi" | "sas" | "mmc" | "virtual" | "network" | "unknown";
export type VolumeMedia = "ssd" | "hdd" | "removable" | "optical" | "network" | "unknown";

export interface VolumeInfo {
  id: string;
  name: string;
  mount: string;
  kind: VolumeKind;
  busType: VolumeBus;
  mediaType: VolumeMedia;
  fileSystem: string;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  ready: boolean;
  connected: boolean;
  removable: boolean;
}

export interface DirectoryEntry {
  name: string;
  path: string;
  isDir: boolean;
  sizeBytes: number;
  modifiedMs: number;
  isReparse: boolean;
}

export interface ScanProgress {
  taskId: string;
  root: string;
  scannedFiles: number;
  scannedDirs: number;
  totalBytes: number;
  allocatedBytes: number;
  currentPath: string;
  errors: number;
  paused: boolean;
}

export interface ScanFileEntry {
  name: string;
  path: string;
  sizeBytes: number;
  allocatedBytes: number;
  extension: string;
  createdMs: number;
  modifiedMs: number;
}

export interface ScanCategory {
  extension: string;
  bytes: number;
  count: number;
}

export interface ScanError {
  path: string;
  message: string;
}

export interface ScanSummary {
  taskId: string;
  root: string;
  totalBytes: number;
  allocatedBytes: number;
  fileCount: number;
  dirCount: number;
  elapsedMs: number;
  cancelled: boolean;
  errors: ScanError[];
  categories: ScanCategory[];
  largest: ScanFileEntry[];
}

export async function listVolumes(): Promise<VolumeInfo[]> {
  if (!isDesktop) return [];
  return invoke<VolumeInfo[]>("list_volumes");
}

export async function listDirectory(path: string): Promise<DirectoryEntry[]> {
  if (!isDesktop) return [];
  return invoke<DirectoryEntry[]>("list_directory", { path });
}

/* ------------------------------------------------------------------ */
/* 真实文件操作（写操作仅限用户显式选择的位置）                        */
/* ------------------------------------------------------------------ */

export interface TransferFailure {
  path: string;
  reason: string;
}

export interface TransferReport {
  succeeded: number;
  failed: number;
  bytes: number;
  failures: TransferFailure[];
}

/** 使用系统默认应用打开文件。 */
export async function openPath(path: string): Promise<void> {
  await invoke("open_path", { path });
}

/** 在 Windows 资源管理器中定位文件。 */
export async function revealPath(path: string): Promise<void> {
  await invoke("reveal_path", { path });
}

/** 重命名文件或文件夹，返回新路径。 */
export async function renameEntry(path: string, newName: string): Promise<string> {
  return invoke<string>("rename_entry", { path, newName });
}

/** 在指定目录下新建文件夹，返回新路径。 */
export async function createFolder(parent: string, name: string): Promise<string> {
  return invoke<string>("create_folder", { parent, name });
}

export async function copyEntries(paths: string[], targetDir: string): Promise<TransferReport> {
  return invoke<TransferReport>("copy_entries", { paths, targetDir });
}

export async function moveEntries(paths: string[], targetDir: string): Promise<TransferReport> {
  return invoke<TransferReport>("move_entries", { paths, targetDir });
}

export async function startScan(root: string): Promise<string> {
  return invoke<string>("start_scan", { root });
}

export async function setScanPaused(taskId: string, paused: boolean): Promise<boolean> {
  return invoke<boolean>("set_scan_paused", { taskId, paused });
}

export async function cancelScan(taskId: string): Promise<boolean> {
  return invoke<boolean>("cancel_scan", { taskId });
}

export function onScanProgress(handler: (progress: ScanProgress) => void): Promise<UnlistenFn> {
  return listen<ScanProgress>("scan://progress", (event) => handler(event.payload));
}

export function onScanDone(handler: (summary: ScanSummary) => void): Promise<UnlistenFn> {
  return listen<ScanSummary>("scan://done", (event) => handler(event.payload));
}

/* ------------------------------------------------------------------ */
/* 真实空间分析（单次只读遍历 + 目录聚合）                             */
/* ------------------------------------------------------------------ */

export interface AnalyzeChild {
  name: string;
  path: string;
  isDir: boolean;
  bytes: number;
  allocatedBytes: number;
  files: number;
  dirs: number;
}

export interface AnalyzeCategory {
  id: string;
  bytes: number;
  allocatedBytes: number;
  files: number;
  topExtensions: string[];
}

export interface AnalyzeDepth {
  depth: number;
  bytes: number;
  files: number;
}

export interface AnalyzeResult {
  taskId: string;
  root: string;
  totalBytes: number;
  allocatedBytes: number;
  fileCount: number;
  dirCount: number;
  elapsedMs: number;
  cancelled: boolean;
  errors: ScanError[];
  children: AnalyzeChild[];
  categories: AnalyzeCategory[];
  depths: AnalyzeDepth[];
  largest: ScanFileEntry[];
  unclassified: ScanFileEntry[];
  hardlinkSavedBytes: number;
  hardlinkSkipped: number;
}

/** 只读分析指定目录，返回任务 ID；进度与结果通过事件返回。 */
export async function analyzeDirectory(root: string): Promise<string> {
  return invoke<string>("analyze_directory", { root });
}

export function onAnalysisProgress(handler: (progress: ScanProgress) => void): Promise<UnlistenFn> {
  return listen<ScanProgress>("analysis://progress", (event) => handler(event.payload));
}

export function onAnalysisDone(handler: (result: AnalyzeResult) => void): Promise<UnlistenFn> {
  return listen<AnalyzeResult>("analysis://done", (event) => handler(event.payload));
}
