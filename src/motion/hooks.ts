import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { AnimatableProperties } from "@fluid-motion/core";
import { useAppStore } from "@/store/app";
import {
  animateFromTo,
  animateTo,
  reducedMotionQuery,
  type MotionHandle,
  type MotionPreferences,
  type SpringMotion,
  type TimingMotion,
} from "./engine";
import { motionDuration, motionEasing, motionScale } from "./tokens";

/* ------------------------------------------------------------------ */
/* 偏好                                                                */
/* ------------------------------------------------------------------ */

export function useMotionPreferences(): MotionPreferences {
  const enabled = useAppStore((state) => state.motionEnabled);
  const reduced = useAppStore((state) => state.reducedMotion);
  const [system, setSystem] = useState(() => reducedMotionQuery?.matches ?? false);

  useEffect(() => {
    const query = reducedMotionQuery;
    if (!query) return;
    const onChange = () => setSystem(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return { enabled, reduced: reduced || system };
}

/* ------------------------------------------------------------------ */
/* Presence：进出场动画 + 延迟卸载                                      */
/* ------------------------------------------------------------------ */

export interface PresenceMotion {
  enter: {
    from: AnimatableProperties;
    to: AnimatableProperties;
    transition?: TimingMotion | SpringMotion;
  };
  exit: {
    to: AnimatableProperties;
    transition?: TimingMotion;
  };
}

export interface PresenceResult<T extends HTMLElement> {
  mounted: boolean;
  ref: RefObject<T | null>;
}

/**
 * 浮层进出场。首次挂载使用显式起始值（避免首帧闪烁），
 * 打断退场时从当前值继续，保证位置连续。
 */
export function usePresenceMotion<T extends HTMLElement>(
  open: boolean,
  motion: PresenceMotion,
  ready = true,
): PresenceResult<T> {
  const [mounted, setMounted] = useState(open);
  const ref = useRef<T>(null);
  const handle = useRef<MotionHandle | null>(null);
  const sequence = useRef(0);
  const motionRef = useRef(motion);
  motionRef.current = motion;

  useLayoutEffect(() => {
    const element = ref.current;
    const current = motionRef.current;

    if (!mounted) {
      // 元素已卸载：清理句柄，下次挂载重新播放进场
      handle.current = null;
      if (open) setMounted(true);
      return;
    }
    // 定位等前置工作未完成前先挂载，不播放进场动画
    if (!element || (open && !ready)) return;

    if (open) {
      // 已有动画在播（打断退场）时从当前值继续，否则使用显式起始值
      const interrupting = handle.current !== null;
      handle.current?.cancel();
      const token = ++sequence.current;
      const next = interrupting
        ? Promise.resolve(animateTo(element, current.enter.to, asTiming(current.enter.transition)))
        : animateFromTo(element, current.enter.from, current.enter.to, current.enter.transition);
      void next.then((result) => {
        if (sequence.current === token) handle.current = result;
      });
      return;
    }

    handle.current?.cancel();
    sequence.current++;
    handle.current = animateTo(
      element,
      current.exit.to,
      current.exit.transition ?? { duration: motionDuration.fast, easing: motionEasing.exit },
      {
        onFinish: () => setMounted(false),
        onCancel: () => setMounted(false),
      },
    );
  }, [open, mounted, ready]);

  useEffect(
    () => () => {
      handle.current?.cancel();
    },
    [],
  );

  return { mounted, ref };
}

function asTiming(transition?: TimingMotion | SpringMotion): TimingMotion {
  if (!transition || transition.type === "spring") return {};
  return transition;
}

/* ------------------------------------------------------------------ */
/* 浮层：面板 + 遮罩                                                   */
/* ------------------------------------------------------------------ */

export interface LayerMotion {
  panel: PresenceMotion;
  /** 遮罩淡入淡出时长 */
  backdropDuration?: number;
}

export interface LayerResult<P extends HTMLElement, B extends HTMLElement> {
  mounted: boolean;
  panelRef: RefObject<P | null>;
  backdropRef: RefObject<B | null>;
}

/**
 * 弹窗 / 命令面板：面板负责进出场与卸载时机，遮罩只做透明度过渡。
 * 遮罩初始透明度由 CSS 置 0，避免首帧闪烁。
 */
export function useLayerMotion<P extends HTMLElement, B extends HTMLElement>(
  open: boolean,
  motion: LayerMotion,
): LayerResult<P, B> {
  const { mounted, ref: panelRef } = usePresenceMotion<P>(open, motion.panel);
  const backdropRef = useRef<B>(null);
  const handle = useRef<MotionHandle | null>(null);
  const duration = motion.backdropDuration ?? motionDuration.fast;

  useLayoutEffect(() => {
    const element = backdropRef.current;
    if (!element || !mounted) return;
    handle.current?.cancel();
    handle.current = animateTo(
      element,
      { opacity: open ? 1 : 0 },
      { duration, easing: open ? motionEasing.standard : motionEasing.exit },
    );
  }, [open, mounted, duration]);

  useEffect(
    () => () => {
      handle.current?.cancel();
    },
    [],
  );

  return { mounted, panelRef, backdropRef };
}

/* ------------------------------------------------------------------ */
/* 按压反馈                                                            */
/* ------------------------------------------------------------------ */

export interface PressMotion {
  ref: RefObject<HTMLButtonElement | null>;
  onPointerDown: () => void;
  onPointerUp: () => void;
  onPointerLeave: () => void;
  onPointerCancel: () => void;
}

/**
 * 按钮按压反馈：仅缩放，不产生布局位移。
 * 仅可用于 CSS transform 静态的按钮（FluidMotion 会把已有 CSS transform
 * 作为基线缓存，动态切换 CSS transform 的元素不要使用）。
 */
export function usePressMotion(): PressMotion {
  const ref = useRef<HTMLButtonElement>(null);
  const handle = useRef<MotionHandle | null>(null);

  const press = () => {
    const element = ref.current;
    if (!element) return;
    handle.current?.cancel();
    handle.current = animateTo(element, { scale: motionScale.press }, { duration: motionDuration.instant });
  };

  const release = () => {
    const element = ref.current;
    if (!element) return;
    handle.current?.cancel();
    handle.current = animateTo(element, { scale: 1 }, { duration: motionDuration.fast });
  };

  useEffect(
    () => () => {
      handle.current?.cancel();
    },
    [],
  );

  return {
    ref,
    onPointerDown: press,
    onPointerUp: release,
    onPointerLeave: release,
    onPointerCancel: release,
  };
}
