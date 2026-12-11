import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/* ------------------------------------------------------------------ */
/* FluidSearch：本地持久化索引与真实文件名搜索                          */
/* ------------------------------------------------------------------ */

export interface IndexProgress {
  taskId: string;
  root: string;
  files: number;
  dirs: number;
  currentPath: string;
}

export interface IndexBuildResult {
  taskId: string;
  roots: string[];
  files: number;
  dirs: number;
  elapsedMs: number;
  cancelled: boolean;
  errors: string[];
}

export interface IndexStats {
  ready: boolean;
  complete: boolean;
  fileCount: number;
  dirCount: number;
  dbBytes: number;
  builtMs: number;
  builtElapsedMs: number;
  roots: string[];
  /** 枚举方式：目前为 directory-walk，USN/MFT 增量尚未接入 */
  method: string;
  databasePath: string;
}

export interface SearchHit {
  path: string;
  name: string;
  ext: string;
  sizeBytes: number;
  allocatedBytes: number;
  createdMs: number;
  modifiedMs: number;
  isDir: boolean;
  volume: string;
  parent: string;
}

export interface SearchResponse {
  query: string;
  elapsedMs: number;
  total: number;
  limit: number;
  indexed: boolean;
  hits: SearchHit[];
}

/**
 * 结构化检索条件：由本地自然语言解析（`src/lib/nlQuery.ts`）或用户显式触发的
 * AI 解析得到。字段缺省时等价于旧版纯关键词检索。
 */
export interface SearchFilters {
  extensions?: string[];
  kinds?: string[];
  minSize?: number;
  maxSize?: number;
  modifiedAfterMs?: number;
  modifiedBeforeMs?: number;
  dirsOnly?: boolean;
  filesOnly?: boolean;
  root?: string;
  sort?: "size" | "modified";
}

export interface IndexWatchStatus {
  active: boolean;
  roots: string[];
  changes: number;
  lastEventMs: number;
  lastError: string | null;
}

export interface IndexChangeEvent {
  roots: string[];
  changes: number;
  lastEventMs: number;
  files: number;
  dirs: number;
}

export async function indexWatchStatus(): Promise<IndexWatchStatus> {
  return invoke<IndexWatchStatus>("index_watch_status");
}

/** 恢复增量监听；不传 roots 时使用索引库中记录的根目录。 */
export async function indexWatchStart(roots?: string[]): Promise<IndexWatchStatus> {
  return invoke<IndexWatchStatus>("index_watch_start", { roots });
}

export async function indexWatchStop(): Promise<IndexWatchStatus> {
  return invoke<IndexWatchStatus>("index_watch_stop");
}

export function onIndexChanged(handler: (event: IndexChangeEvent) => void): Promise<UnlistenFn> {
  return listen<IndexChangeEvent>("index://changed", (event) => handler(event.payload));
}

export async function indexStats(): Promise<IndexStats> {
  return invoke<IndexStats>("index_stats");
}

/** 建立索引，返回任务 ID；进度与结果通过 index:// 事件返回。 */
export async function indexBuild(roots: string[]): Promise<string> {
  return invoke<string>("index_build", { roots });
}

export async function indexCancel(taskId: string): Promise<boolean> {
  return invoke<boolean>("index_cancel", { taskId });
}

export async function searchFiles(
  query: string,
  limit = 200,
  filters?: SearchFilters,
): Promise<SearchResponse> {
  return invoke<SearchResponse>("search_files", { query, limit, filters: filters ?? null });
}

/* ------------------------------------------------------------------ */
/* Alt+Space 全局浮窗                                                  */
/* ------------------------------------------------------------------ */

export interface QuickStatus {
  hotkey: string;
  registered: boolean;
  error: string | null;
}

export async function quickStatus(): Promise<QuickStatus> {
  return invoke<QuickStatus>("quick_status");
}

export async function quickHide(): Promise<void> {
  return invoke<void>("quick_hide");
}

/** 热键唤起浮窗时后端会广播该事件，前端据此清空输入并聚焦 */
export function onQuickShow(handler: () => void): Promise<UnlistenFn> {
  return listen("quick://show", () => handler());
}

export function onIndexProgress(handler: (progress: IndexProgress) => void): Promise<UnlistenFn> {
  return listen<IndexProgress>("index://progress", (event) => handler(event.payload));
}

export function onIndexDone(handler: (result: IndexBuildResult) => void): Promise<UnlistenFn> {
  return listen<IndexBuildResult>("index://done", (event) => handler(event.payload));
}
