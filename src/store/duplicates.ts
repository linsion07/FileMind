import { create } from "zustand";
import { cancelScan, isDesktop, setScanPaused } from "@/services/system";
import {
  onDuplicatesDone,
  onDuplicatesProgress,
  startDuplicateScan,
  type DuplicatesProgress,
  type DuplicatesReport,
} from "@/services/duplicates";

interface DuplicatesState {
  root: string | null;
  minSize: number;
  taskId: string | null;
  progress: DuplicatesProgress | null;
  report: DuplicatesReport | null;
  paused: boolean;
  error: string | null;
  scan: (root: string, minSize: number) => Promise<void>;
  cancel: () => Promise<void>;
  togglePause: () => Promise<void>;
  reset: () => void;
}

let starting = false;
let listeners: Promise<void> | null = null;
/** 记录本次任务的根目录，任务 ID 返回前用根目录匹配进度事件 */
let pendingRoot: string | null = null;

function ensureListeners() {
  if (!isDesktop || listeners) return listeners ?? Promise.resolve();
  listeners = (async () => {
    await onDuplicatesProgress((value) => {
      const state = useDuplicatesStore.getState();
      if (!state.taskId && pendingRoot === null) return;
      const matches = state.taskId ? state.taskId === value.taskId : pendingRoot === value.root;
      if (!matches) return;
      if (!state.taskId) {
        pendingRoot = null;
        useDuplicatesStore.setState({ taskId: value.taskId, progress: value, paused: value.paused });
        return;
      }
      useDuplicatesStore.setState({ progress: value, paused: value.paused });
    });
    await onDuplicatesDone((value) => {
      const state = useDuplicatesStore.getState();
      if (state.taskId !== value.taskId) return;
      useDuplicatesStore.setState({
        report: value,
        progress: null,
        taskId: null,
        paused: false,
      });
    });
  })();
  return listeners;
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

export const useDuplicatesStore = create<DuplicatesState>((set, get) => ({
  root: null,
  minSize: 1024 * 1024,
  taskId: null,
  progress: null,
  report: null,
  paused: false,
  error: null,
  scan: async (root, minSize) => {
    if (!isDesktop || starting) return;
    const { taskId } = get();
    if (taskId) return;
    starting = true;
    pendingRoot = root;
    set({ root, minSize, progress: null, report: null, error: null, paused: false, taskId: null });
    try {
      await ensureListeners();
      const id = await startDuplicateScan(root, minSize);
      set({ taskId: id });
    } catch (reason) {
      pendingRoot = null;
      set({ error: messageOf(reason) });
    } finally {
      starting = false;
    }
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
    pendingRoot = null;
    set({ taskId: null, progress: null, report: null, paused: false, error: null });
  },
}));
