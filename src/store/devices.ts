import { create } from "zustand";
import { isDesktop, listVolumes, type VolumeInfo } from "@/services/system";

interface DeviceState {
  volumes: VolumeInfo[];
  loading: boolean;
  error: string | null;
  loadedAt: number;
  refresh: () => Promise<void>;
}

/**
 * 真实卷列表：唯一数据来源为 Rust 的 `list_volumes`，失败后不做任何演示回退。
 * 桌面端在窗口可见时按 10s 轮询，浏览器预览保持空列表。
 */
let inflight: Promise<void> | null = null;

export const useDeviceStore = create<DeviceState>((set, get) => ({
  volumes: [],
  loading: false,
  error: null,
  loadedAt: 0,
  refresh: () => {
    if (!isDesktop) {
      set({ volumes: [], loading: false, error: null });
      return Promise.resolve();
    }
    // 多次点击 / 定时轮询并发时复用同一次读取，避免重复枚举卷
    if (inflight) return inflight;
    if (get().loading) return inflight ?? Promise.resolve();
    set({ loading: true });
    inflight = listVolumes()
      .then((volumes) => {
        set({ volumes, loading: false, error: null, loadedAt: Date.now() });
      })
      .catch((reason) => {
        set({
          volumes: [],
          loading: false,
          error: reason instanceof Error ? reason.message : String(reason),
          loadedAt: Date.now(),
        });
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  },
}));

export function useVolumes(): VolumeInfo[] {
  return useDeviceStore((state) => state.volumes);
}
