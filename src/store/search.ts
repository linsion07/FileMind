import { create } from "zustand";
import {
  indexBuild,
  indexCancel,
  indexStats,
  indexWatchStatus,
  onIndexChanged,
  onIndexDone,
  onIndexProgress,
  searchFiles,
  type IndexBuildResult,
  type IndexProgress,
  type IndexStats,
  type IndexWatchStatus,
  type SearchResponse,
} from "@/services/search";
import { parseQuery } from "@/lib/nlQuery";
import { isDesktop } from "@/services/system";

interface SearchState {
  stats: IndexStats | null;
  statsLoading: boolean;
  watch: IndexWatchStatus | null;
  building: boolean;
  taskId: string | null;
  progress: IndexProgress | null;
  buildResult: IndexBuildResult | null;
  query: string;
  lastQuery: string | null;
  response: SearchResponse | null;
  searching: boolean;
  error: string | null;
  setQuery: (query: string) => void;
  refreshStats: () => Promise<void>;
  refreshWatch: () => Promise<void>;
  build: (roots: string[]) => Promise<void>;
  cancel: () => Promise<void>;
  run: (query?: string) => Promise<void>;
}

let listeners: Promise<void> | null = null;
let statsTimer: ReturnType<typeof setTimeout> | null = null;

/** 增量变更可能连续成批到达：合并 1.2s 内的刷新，避免频繁读库。 */
function scheduleStatsRefresh() {
  if (statsTimer) clearTimeout(statsTimer);
  statsTimer = setTimeout(() => {
    statsTimer = null;
    void useSearchStore.getState().refreshStats();
  }, 1200);
}

function ensureListeners() {
  if (!isDesktop || listeners) return listeners ?? Promise.resolve();
  listeners = (async () => {
    await onIndexProgress((value) => {
      const state = useSearchStore.getState();
      if (state.taskId && state.taskId !== value.taskId) return;
      useSearchStore.setState({ progress: value });
    });
    await onIndexDone((value) => {
      const state = useSearchStore.getState();
      if (state.taskId && state.taskId !== value.taskId) return;
      useSearchStore.setState({
        building: false,
        taskId: null,
        progress: null,
        buildResult: value,
        error: value.errors.length > 0 ? value.errors[0] : null,
      });
      void useSearchStore.getState().refreshStats();
      // 后端在 done 事件之后才启动增量监听，延后一轮再读状态
      setTimeout(() => void useSearchStore.getState().refreshWatch(), 400);
    });
    await onIndexChanged((value) => {
      useSearchStore.setState((state) => ({
        watch: {
          active: true,
          roots: value.roots,
          changes: value.changes,
          lastEventMs: value.lastEventMs,
          lastError: state.watch?.lastError ?? null,
        },
      }));
      scheduleStatsRefresh();
    });
  })();
  return listeners;
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

let searchRequestId = 0;
let statsPending: Promise<void> | null = null;

export const useSearchStore = create<SearchState>((set, get) => ({
  stats: null,
  statsLoading: false,
  watch: null,
  building: false,
  taskId: null,
  progress: null,
  buildResult: null,
  query: "",
  lastQuery: null,
  response: null,
  searching: false,
  error: null,

  setQuery: (query) => set({ query }),

  refreshStats: () => {
    if (!isDesktop) return Promise.resolve();
    // 索引事件频繁触发统计刷新时复用同一次读取，避免并发排队
    if (statsPending) return statsPending;
    set({ statsLoading: true });
    statsPending = indexStats()
      .then((stats) => {
        set({ stats, statsLoading: false });
      })
      .catch((reason) => {
        set({ statsLoading: false, error: messageOf(reason) });
      })
      .finally(() => {
        statsPending = null;
      });
    return statsPending;
  },

  refreshWatch: async () => {
    if (!isDesktop) return;
    try {
      const watch = await indexWatchStatus();
      set({ watch });
    } catch {
      set({ watch: null });
    }
  },

  build: async (roots) => {
    if (!isDesktop) return;
    if (get().building) return;
    if (roots.length === 0) {
      set({ error: "没有处于就绪状态的本地卷，无法建立索引。" });
      return;
    }
    set({ building: true, progress: null, buildResult: null, error: null });
    try {
      await ensureListeners();
      const taskId = await indexBuild(roots);
      set({ taskId });
    } catch (reason) {
      set({ building: false, taskId: null, error: messageOf(reason) });
    }
  },

  cancel: async () => {
    const { taskId } = get();
    if (!taskId) return;
    try {
      await indexCancel(taskId);
    } catch (reason) {
      set({ error: messageOf(reason) });
    }
  },

  run: async (query) => {
    if (!isDesktop) return;
    const raw = (query ?? get().query).trim();
    if (!raw) {
      set({ response: null, error: null, lastQuery: null });
      return;
    }
    // 连续回车 / 点击检索时只接受最后一次请求的结果，旧响应直接丢弃
    const token = ++searchRequestId;
    set({ searching: true, error: null, lastQuery: raw });
    try {
      const plan = parseQuery(raw);
      const response = await searchFiles(plan.keyword, 200, {
        extensions: plan.extensions,
        kinds: plan.kinds,
        minSize: plan.minSize,
        maxSize: plan.maxSize,
        modifiedAfterMs: plan.modifiedAfterMs,
        modifiedBeforeMs: plan.modifiedBeforeMs,
        dirsOnly: plan.dirsOnly,
        filesOnly: plan.filesOnly,
        sort: plan.sort,
      });
      if (searchRequestId !== token) return;
      set({ response, searching: false });
    } catch (reason) {
      if (searchRequestId !== token) return;
      set({ searching: false, response: null, error: messageOf(reason) });
    }
  },
}));
