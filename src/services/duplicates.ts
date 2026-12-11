import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { ScanError } from "@/services/system";

/** 重复文件识别结果中的一个副本 */
export interface DuplicateFile {
  path: string;
  name: string;
  sizeBytes: number;
  allocatedBytes: number;
  modifiedMs: number;
}

/** 内容指纹相同的一组文件 */
export interface DuplicateGroup {
  hash: string;
  sizeBytes: number;
  count: number;
  /** 保留一份后，其余副本占用的磁盘空间（移入隔离区后才会释放） */
  wastedBytes: number;
  /** 列表最多返回 50 个副本，实际数量以 count 为准 */
  files: DuplicateFile[];
}

export interface DuplicatesProgress {
  taskId: string;
  root: string;
  scannedFiles: number;
  candidateFiles: number;
  totalHashes: number;
  hashedFiles: number;
  hashedBytes: number;
  groupsFound: number;
  wastedBytes: number;
  currentPath: string;
  errors: number;
  paused: boolean;
}

export interface DuplicatesReport {
  taskId: string;
  root: string;
  minSize: number;
  scannedFiles: number;
  candidateFiles: number;
  totalHashes: number;
  hashedFiles: number;
  hashedBytes: number;
  groupCount: number;
  duplicateCount: number;
  wastedBytes: number;
  elapsedMs: number;
  cancelled: boolean;
  truncated: boolean;
  errors: ScanError[];
  groups: DuplicateGroup[];
}

/** 只读识别重复文件，返回任务 ID；进度与结果通过事件返回。 */
export async function startDuplicateScan(root: string, minSize: number): Promise<string> {
  return invoke<string>("duplicates_scan", { root, minSize });
}

export function onDuplicatesProgress(
  handler: (progress: DuplicatesProgress) => void,
): Promise<UnlistenFn> {
  return listen<DuplicatesProgress>("duplicates://progress", (event) => handler(event.payload));
}

export function onDuplicatesDone(
  handler: (report: DuplicatesReport) => void,
): Promise<UnlistenFn> {
  return listen<DuplicatesReport>("duplicates://done", (event) => handler(event.payload));
}
