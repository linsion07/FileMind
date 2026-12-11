import { create } from "zustand";
import {
  indexBuild,
  indexCancel,
  indexStats,
  onIndexDone,
  onIndexProgress,
  searchFiles,
  type IndexBuildResult,
  type IndexProgress,
  type IndexStats,
  type SearchResponse,
} from "@/services/search";
import { isDesktop } from "@/services/system";

interface SearchState {
  stats: IndexStats | null;
  statsLoading: boolean;
  building: boolean;
  taskId: string | null;
  progress: IndexProgress | null;
  buildResult: IndexBuildResult | null;
  query: string;
  response: SearchResponse | null;
  searching: boolean;
  error: string | null;
  setQuery: (query: string) => void;
  refreshStats: () => Promise<void>;
  build: (roots: string[]) => Promise<void>;
  cancel: () => Promise<void>;
  run: (query?: string) => Promise<void>;
}

let listeners: Promise<void> | null = null;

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
    });
  })();
  return listeners;
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

export const useSearchStore = create<SearchState>((set, get) => ({
  stats: null,
  statsLoading: false,
  building: false,
  taskId: null,
  progress: null,
  buildResult: null,
  query: "",
  response: null,
  searching: false,
  error: null,

  setQuery: (query) => set({ query }),

  refreshStats: async () => {
    if (!isDesktop) return;
    set({ statsLoading: true });
    try {
      const stats = await indexStats();
      set({ stats, statsLoading: false });
    } catch (reason) {
      set({ statsLoading: false, error: messageOf(reason) });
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
    const keyword = (query ?? get().query).trim();
    if (!keyword) {
      set({ response: null, error: null });
      return;
    }
    set({ searching: true, error: null });
    try {
      const response = await searchFiles(keyword);
      set({ response, searching: false });
    } catch (reason) {
      set({ searching: false, response: null, error: messageOf(reason) });
    }
  },
}));
