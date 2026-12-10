import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { RouteId } from "@/navigation";

export type ThemeMode = "light" | "dark" | "system";

interface AppState {
  route: RouteId;
  history: RouteId[];
  navigate: (route: RouteId) => void;
  goBack: () => void;

  sidebarCollapsed: boolean;
  toggleSidebar: () => void;

  groups: Record<string, boolean>;
  toggleGroup: (id: string) => void;

  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;

  reducedMotion: boolean;
  setReducedMotion: (value: boolean) => void;

  /** 全局动画开关；关闭后所有动画直接落到目标状态 */
  motionEnabled: boolean;
  setMotionEnabled: (value: boolean) => void;

  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;

  assistantPrompt: string | null;
  askAssistant: (prompt: string) => void;
  clearAssistantPrompt: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      route: "overview",
      history: [],
      navigate: (route) => {
        if (get().route === route) return;
        set({ route, history: [...get().history, get().route].slice(-20) });
      },
      goBack: () => {
        const history = get().history;
        if (!history.length) return;
        set({ route: history[history.length - 1], history: history.slice(0, -1) });
      },

      sidebarCollapsed: false,
      toggleSidebar: () => set({ sidebarCollapsed: !get().sidebarCollapsed }),

      groups: { workspace: true, smart: true, devices: true },
      toggleGroup: (id) =>
        set({ groups: { ...get().groups, [id]: !get().groups[id] } }),

      theme: "light",
      setTheme: (theme) => set({ theme }),

      reducedMotion: false,
      setReducedMotion: (value) => set({ reducedMotion: value }),

      motionEnabled: true,
      setMotionEnabled: (value) => set({ motionEnabled: value }),

      commandOpen: false,
      setCommandOpen: (open) => set({ commandOpen: open }),

      assistantPrompt: null,
      askAssistant: (prompt) =>
        set({ assistantPrompt: prompt, route: "assistant" }),
      clearAssistantPrompt: () => set({ assistantPrompt: null }),
    }),
    {
      name: "filemind.app",
      partialize: (state) => ({
        theme: state.theme,
        sidebarCollapsed: state.sidebarCollapsed,
        groups: state.groups,
        reducedMotion: state.reducedMotion,
        motionEnabled: state.motionEnabled,
      }),
    },
  ),
);

export interface ToastItem {
  id: number;
  title: string;
  description?: string;
  tone?: "default" | "success" | "warning" | "danger";
}

interface ToastState {
  toasts: ToastItem[];
  push: (toast: Omit<ToastItem, "id">) => void;
  dismiss: (id: number) => void;
}

let toastSeed = 0;

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (toast) => {
    const id = ++toastSeed;
    set({ toasts: [...get().toasts, { ...toast, id }].slice(-4) });
    window.setTimeout(() => get().dismiss(id), 4200);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

export function toast(title: string, description?: string, tone: ToastItem["tone"] = "default") {
  useToastStore.getState().push({ title, description, tone });
}
