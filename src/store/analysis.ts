import { create } from "zustand";
import {
  analyzeDirectory,
  cancelScan,
  isDesktop,
  onAnalysisDone,
  onAnalysisProgress,
  setScanPaused,
  type AnalyzeResult,
  type ScanProgress,
} from "@/services/system";

interface AnalysisState {
  /** 当前分析根目录 */
  root: string | null;
  /** 逐层进入目录后的结果栈，最后一项为当前层 */
  stack: AnalyzeResult[];
  progress: ScanProgress | null;
  taskId: string | null;
  paused: boolean;
  error: string | null;
  analyze: (root: string) => Promise<void>;
  /** 进入子目录并分析下一层 */
  drill: (path: string) => Promise<void>;
  back: () => void;
  cancel: () => Promise<void>;
  togglePause: () => Promise<void>;
  reset: () => void;
}

/** 记录本次任务的意图，用于把结果放进栈的正确位置 */
let pending: { mode: "root" | "drill"; root: string } | null = null;
let starting = false;
let listeners: Promise<void> | null = null;

function ensureListeners() {
  if (!isDesktop || listeners) return listeners ?? Promise.resolve();
  listeners = (async () => {
    await onAnalysisProgress((value) => {
      const state = useAnalysisStore.getState();
      const matches = state.taskId
        ? state.taskId === value.taskId
        : pending?.root === value.root;
      if (!matches) return;
      useAnalysisStore.setState({ progress: value, paused: value.paused });
    });
    await onAnalysisDone((value) => {
      const state = useAnalysisStore.getState();
      const matches = state.taskId ? state.taskId === value.taskId : pending !== null;
      if (!matches) return;
      const mode = pending?.mode ?? "root";
      pending = null;
      useAnalysisStore.setState({
        stack: mode === "drill" ? [...state.stack, value] : [value],
        progress: null,
        taskId: null,
        paused: false,
        error: null,
      });
    });
  })();
  return listeners;
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

async function start(mode: "root" | "drill", path: string) {
  if (!isDesktop || starting) return;
  const state = useAnalysisStore.getState();
  if (state.taskId) return;
  starting = true;
  pending = { mode, root: path };
  useAnalysisStore.setState({
    root: mode === "root" ? path : state.root,
    stack: mode === "root" ? [] : state.stack,
    progress: null,
    paused: false,
    error: null,
    taskId: null,
  });
  try {
    await ensureListeners();
    const taskId = await analyzeDirectory(path);
    useAnalysisStore.setState({ taskId });
  } catch (reason) {
    pending = null;
    useAnalysisStore.setState({ error: messageOf(reason) });
  } finally {
    starting = false;
  }
}

export const useAnalysisStore = create<AnalysisState>((set, get) => ({
  root: null,
  stack: [],
  progress: null,
  taskId: null,
  paused: false,
  error: null,
  analyze: (root) => start("root", root),
  drill: (path) => start("drill", path),
  back: () => {
    const { stack } = get();
    if (stack.length <= 1) return;
    set({ stack: stack.slice(0, -1) });
  },
  cancel: async () => {
    const { taskId } = get();
    if (!taskId) return;
    await cancelScan(taskId);
  },
  togglePause: async () => {
    const { taskId, paused } = get();
    if (!taskId) return;
    const next = !paused;
    const ok = await setScanPaused(taskId, next);
    if (ok) set({ paused: next });
  },
  reset: () => {
    pending = null;
    set({
      root: null,
      stack: [],
      progress: null,
      taskId: null,
      paused: false,
      error: null,
    });
  },
}));
