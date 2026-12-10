import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { cacheItems, type CacheItem } from "@/data/mock";
import { isDesktop } from "@/services/system";

/**
 * 缓存扫描与清理的服务契约。
 *
 * - 浏览器环境使用 `scanCache` / `cleanupItems` 演示实现，只做界面联动；
 * - 桌面端使用 Rust 后端的真实隔离清理（`cleanupScan` / `cleanupPlan` /
 *   `cleanupExecute` / `cleanupRestore` / `cleanupPurge`），默认只把文件移入
 *   可恢复隔离区，永久删除必须显式确认。
 */

const CLEANUP_DESKTOP_ONLY = "真实清理能力仅在 FileMind 桌面端可用。";

export const canRunRealCleanup = isDesktop;

/* ------------------------------------------------------------------ */
/* 演示实现                                                            */
/* ------------------------------------------------------------------ */

export interface ScanProgress {
  scanned: number;
  total: number;
  reclaimableGB: number;
  /** 本次新枚举到的缓存位置，供界面逐步补全列表 */
  latest?: CacheItem;
}

export interface ScanResult {
  items: CacheItem[];
  reclaimableGB: number;
}

export interface CleanupItemResult {
  id: string;
  software: string;
  sizeGB: number;
  ok: boolean;
  /** 失败原因（演示数据中来自 demoBlocked 字段） */
  error?: string;
}

export interface CleanupReport {
  requested: number;
  succeeded: CleanupItemResult[];
  failed: CleanupItemResult[];
  freedGB: number;
}

const DEMO_STEP_MS = 90;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function scanCache(onProgress: (progress: ScanProgress) => void): Promise<ScanResult> {
  const total = cacheItems.length;
  const items: CacheItem[] = [];
  let reclaimableGB = 0;
  onProgress({ scanned: 0, total, reclaimableGB });

  for (const item of cacheItems) {
    await delay(DEMO_STEP_MS);
    items.push(item);
    reclaimableGB += item.sizeGB;
    onProgress({ scanned: items.length, total, reclaimableGB, latest: item });
  }

  return { items, reclaimableGB };
}

export async function cleanupItems(
  ids: Set<string>,
  onItem: (result: CleanupItemResult) => void,
): Promise<CleanupReport> {
  const targets = cacheItems.filter((item) => ids.has(item.id));
  const succeeded: CleanupItemResult[] = [];
  const failed: CleanupItemResult[] = [];

  for (const item of targets) {
    await delay(DEMO_STEP_MS + 30);
    const result: CleanupItemResult = item.demoBlocked
      ? {
          id: item.id,
          software: item.software,
          sizeGB: item.sizeGB,
          ok: false,
          error: item.demoBlocked,
        }
      : { id: item.id, software: item.software, sizeGB: item.sizeGB, ok: true };

    if (result.ok) succeeded.push(result);
    else failed.push(result);
    onItem(result);
  }

  return {
    requested: targets.length,
    succeeded,
    failed,
    freedGB: succeeded.reduce((sum, item) => sum + item.sizeGB, 0),
  };
}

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

/** 清理前的完整预览：逐项列出将要隔离的文件，并标注保护原因。 */
export async function cleanupPlan(roots: string[]): Promise<CleanupPlan> {
  requireDesktop();
  return invoke<CleanupPlan>("cleanup_plan", { roots });
}

/** 把选中位置的文件移入可恢复隔离区（默认不永久删除）。 */
export async function cleanupExecute(roots: string[]): Promise<RealCleanupReport> {
  requireDesktop();
  return invoke<RealCleanupReport>("cleanup_execute", { roots });
}

export async function cleanupBatches(): Promise<CleanupBatch[]> {
  requireDesktop();
  return invoke<CleanupBatch[]>("cleanup_batches");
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
