import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";

/* ------------------------------------------------------------------ */
/* FluidMotion 接入接口                                                 */
/*                                                                     */
/* 浮层类组件（CustomSelect 等）不直接依赖任何动画实现，而是通过        */
/* FluidMotionAdapter 描述「进出场状态」。当前默认适配器使用 CSS        */
/* Transition；未来接入自研 FluidMotion 时，只需实现同一接口并调用      */
/* registerMotionAdapter() 即可，无需改动组件本身。                     */
/* ------------------------------------------------------------------ */

export type MotionPhase = "open" | "closed";
export type MotionPlacement = "bottom" | "top";

export interface MotionInput {
  phase: MotionPhase;
  placement: MotionPlacement;
  /** 应用内「减少动态效果」开关或系统偏好为真时为 true */
  reducedMotion: boolean;
}

export interface MotionOutput {
  /** 追加到浮层根节点的 className */
  className?: string;
  /** 追加到浮层根节点的内联样式（可覆盖 CSS 变量） */
  style?: CSSProperties;
  /** 语义化 data 属性，便于调试与自动化测试 */
  data: Record<string, string>;
}

export interface FluidMotionAdapter {
  /** 适配器标识，例如 "css-transition" 或 "fluid-motion" */
  name: string;
  /** 退场动画时长（ms），用于延迟卸载 */
  duration: number;
  resolve: (input: MotionInput) => MotionOutput;
}

/** 默认适配器：CSS Transition（透明度 + 4px 位移 + 极轻微缩放） */
export const cssTransitionMotion: FluidMotionAdapter = {
  name: "css-transition",
  duration: 140,
  resolve: ({ phase, placement, reducedMotion }) => ({
    className: "fm-menu",
    style: reducedMotion ? { transitionDuration: "0ms" } : undefined,
    data: {
      "data-motion": "css-transition",
      "data-state": phase,
      "data-placement": placement,
    },
  }),
};

let activeAdapter: FluidMotionAdapter = cssTransitionMotion;
const listeners = new Set<() => void>();

/** 注册全局动画适配器；传入 null 可恢复默认 CSS Transition 实现 */
export function registerMotionAdapter(adapter: FluidMotionAdapter | null) {
  activeAdapter = adapter ?? cssTransitionMotion;
  listeners.forEach((listener) => listener());
}

export function getMotionAdapter(): FluidMotionAdapter {
  return activeAdapter;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useMotionAdapter(override?: FluidMotionAdapter): FluidMotionAdapter {
  const adapter = useSyncExternalStore(subscribe, getMotionAdapter, getMotionAdapter);
  return override ?? adapter;
}

/* ------------------------------------------------------------------ */
/* Presence：保留退场动画所需的挂载时间                                 */
/* ------------------------------------------------------------------ */

export function usePresence(open: boolean, duration: number): boolean {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const timer = window.setTimeout(() => setMounted(false), Math.max(0, duration));
    return () => window.clearTimeout(timer);
  }, [open, duration, mounted]);

  return mounted;
}
