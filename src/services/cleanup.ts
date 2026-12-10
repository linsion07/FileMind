import { cacheItems, type CacheItem } from "@/data/mock";

/**
 * 缓存扫描与清理的服务契约。
 *
 * 正式版本由 Rust 后端逐条返回真实扫描 / 清理结果；当前仓库为纯前端演示，
 * 下面用 `cacheItems` 演示数据逐步枚举来模拟同一契约。界面上的进度全部来自
 * 实际枚举到的条目数，而不是按时间伪造的百分比。
 */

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
