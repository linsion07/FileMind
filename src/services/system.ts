import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** 是否运行在真实 Tauri 桌面窗口中 */
export const isDesktop =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface VolumeInfo {
  id: string;
  name: string;
  mount: string;
  kind: "local" | "external" | "network" | "cdrom" | "ram" | "unknown";
  fileSystem: string;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  ready: boolean;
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
