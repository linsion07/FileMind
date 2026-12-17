import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { isDesktop } from "@/services/system";

/**
 * 缓存扫描与清理的服务契约。
 *
 * 全部能力由 Rust 后端执行（`cleanupScan` / `cleanupPlan` / `cleanupExecute` /
 * `cleanupRestore` / `cleanupPurge`），默认只把文件移入可恢复隔离区，
 * 永久删除必须显式确认。浏览器预览环境不提供演示替代实现。
 */

const CLEANUP_DESKTOP_ONLY = "真实清理能力仅在 FileMind 桌面端可用。";

export const canRunRealCleanup = isDesktop;

/* ------------------------------------------------------------------ */
/* 真实隔离清理（Rust 后端）                                           */
/* ------------------------------------------------------------------ */

export type CleanupRisk = "safe" | "caution" | "risky";

export interface CleanupCandidate {
  id: string;
  path: string;
  label: string;
  kind: string;
  risk: CleanupRisk;
  fileCount: number;
  totalBytes: number;
  allocatedBytes: number;
  truncated: boolean;
  note: string;
  blockedReason?: string | null;
}

export interface PlanRoot {
  root: string;
  label: string;
  exists: boolean;
  fileCount: number;
  totalBytes: number;
  allocatedBytes: number;
  truncated: boolean;
  protectedReason?: string | null;
}

export interface PlanFile {
  root: string;
  path: string;
  sizeBytes: number;
  allocatedBytes: number;
  modifiedMs: number;
  protectedReason?: string | null;
}

export interface PlanProtected {
  path: string;
  reason: string;
}

export interface CleanupPlan {
  roots: PlanRoot[];
  files: PlanFile[];
  totalFiles: number;
  totalBytes: number;
  allocatedBytes: number;
  protectedFiles: number;
  protectedBytes: number;
  truncated: boolean;
  protectedExamples: PlanProtected[];
}

export interface CleanupProgress {
  batchId: string;
  processed: number;
  total: number;
  currentPath: string;
  quarantinedBytes: number;
  failed: number;
}

export interface CleanupFailure {
  path: string;
  reason: string;
}

export interface CleanupRootResult {
  root: string;
  movedFiles: number;
  skippedFiles: number;
  failedFiles: number;
  quarantinedBytes: number;
}

export interface RealCleanupReport {
  batchId: string;
  createdMs: number;
  roots: CleanupRootResult[];
  movedFiles: number;
  failedFiles: number;
  skippedFiles: number;
  /** 已移入可恢复隔离区的实际占用 */
  quarantinedBytes: number;
  /** 实际释放的磁盘空间：隔离操作为 0 */
  freedBytes: number;
  failures: CleanupFailure[];
  logPath: string;
}

export interface CleanupBatch {
  batchId: string;
  createdMs: number;
  origin: string;
  itemCount: number;
  quarantinedCount: number;
  restoredCount: number;
  purgedCount: number;
  totalBytes: number;
  freedBytes: number;
  failedCount: number;
  logPath: string;
}

export interface RestoreReport {
  batchId: string;
  restoredFiles: number;
  failedFiles: number;
  restoredBytes: number;
  failures: CleanupFailure[];
}

export interface PurgeReport {
  batchId: string;
  deletedFiles: number;
  freedBytes: number;
  failures: CleanupFailure[];
}

function requireDesktop() {
  if (!isDesktop) throw new Error(CLEANUP_DESKTOP_ONLY);
}

/** 发现本机可清理的缓存位置（Temp、浏览器缓存、包管理器缓存等）。 */
export async function cleanupScan(): Promise<CleanupCandidate[]> {
  requireDesktop();
  return invoke<CleanupCandidate[]>("cleanup_scan");
}

export interface CacheChanges {
  newFiles: number;
  newBytes: number;
  grownFiles: number;
  grownBytes: number;
}

export interface CacheGrowthRoot {
  path: string;
  currentBytes: number;
  compared: boolean;
  changes: CacheChanges;
  examples: { path: string; newFile: boolean; addedBytes: number }[];
}

export interface CacheGrowthGroup {
  label: string;
  kind: "browser-cache" | "package-cache" | "app-cache" | "user-temp";
  changes: CacheChanges;
  roots: CacheGrowthRoot[];
}

export interface CacheGrowthReport {
  scannedMs: number;
  baselineMs: number;
  comparedRoots: number;
  skippedRoots: number;
  changes: CacheChanges;
  groups: CacheGrowthGroup[];
}

export interface CacheGrowthStatus {
  scanning: boolean;
  report: CacheGrowthReport | null;
  error: string | null;
}

export async function readCacheGrowth(): Promise<CacheGrowthStatus> {
  requireDesktop();
  return invoke<CacheGrowthStatus>("cleanup_cache_growth");
}

export async function refreshCacheGrowth(): Promise<void> {
  requireDesktop();
  return invoke("cleanup_refresh_cache_growth");
}

export async function onCacheGrowth(handler: (status: CacheGrowthStatus) => void): Promise<UnlistenFn> {
  if (!isDesktop) return () => {};
  return listen<CacheGrowthStatus>("cleanup://cache-growth", (event) => handler(event.payload));
}

/** 清理前的完整预览：逐项列出将要隔离的文件，并标注保护原因。 */
export async function cleanupPlan(roots: string[]): Promise<CleanupPlan> {
  requireDesktop();
  return invoke<CleanupPlan>("cleanup_plan", { roots });
}

/** 把选中位置的文件移入可恢复隔离区（默认不永久删除）。 */
export async function cleanupExecute(
  roots: string[],
  include?: string[],
): Promise<RealCleanupReport> {
  requireDesktop();
  return invoke<RealCleanupReport>("cleanup_execute", { roots, include: include ?? null });
}

export interface QuarantineUsage {
  usedBytes: number;
  limitBytes: number;
  batchCount: number;
  itemCount: number;
}

/** 隔离区当前占用与容量上限（只读统计）。 */
export async function cleanupQuarantineUsage(): Promise<QuarantineUsage> {
  requireDesktop();
  return invoke<QuarantineUsage>("cleanup_quarantine_usage");
}

export async function cleanupBatches(): Promise<CleanupBatch[]> {
  requireDesktop();
  return invoke<CleanupBatch[]>("cleanup_batches");
}

export interface TrashReport {
  batchId: string;
  movedItems: number;
  failedItems: number;
  quarantinedBytes: number;
  failures: CleanupFailure[];
}

/** 文件管理页的安全删除：只移入可恢复隔离区，不做永久删除。 */
export async function trashPaths(paths: string[]): Promise<TrashReport> {
  requireDesktop();
  return invoke<TrashReport>("cleanup_trash_paths", { paths });
}

export async function cleanupRestore(batchId: string): Promise<RestoreReport> {
  requireDesktop();
  return invoke<RestoreReport>("cleanup_restore", { batchId });
}

/** 永久删除隔离批次，必须传入 confirm=true；界面需完成二次确认。 */
export async function cleanupPurge(batchId: string, confirm: boolean): Promise<PurgeReport> {
  requireDesktop();
  return invoke<PurgeReport>("cleanup_purge", { batchId, confirm });
}

export async function onCleanupProgress(
  handler: (progress: CleanupProgress) => void,
): Promise<UnlistenFn> {
  if (!isDesktop) return () => {};
  return listen<CleanupProgress>("cleanup://progress", (event) => handler(event.payload));
}
