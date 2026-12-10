import {
  animate,
  animateValue,
  type AnimatableProperties,
  type AnimationOptions,
  type AnimationSnapshot,
  type CancelReason,
  type Easing,
  type Playback,
} from "@fluid-motion/core";
import { useAppStore } from "@/store/app";
import {
  motionDuration,
  motionEasing,
  springOptions,
  type MotionSpringToken,
} from "./tokens";

/* ------------------------------------------------------------------ */
/* 统一动画适配层                                                      */
/*                                                                     */
/* 所有 FluidMotion 调用必须经过本文件：                                */
/* - 统一映射「全局动画开关」与「减少动态效果」；                       */
/* - 统一注入 Motion Tokens；                                           */
/* - 统一管理 will-change 与动画资源释放。                              */
/* 页面与组件不得直接 import @fluid-motion/core。                       */
/* ------------------------------------------------------------------ */

export type MotionStatus = "finished" | "cancelled" | "failed";

export interface MotionHandle {
  readonly finished: Promise<MotionStatus>;
  cancel(): void;
}

export interface MotionHooks {
  onUpdate?: (snapshot: AnimationSnapshot) => void;
  onFinish?: () => void;
  onCancel?: (reason: CancelReason) => void;
  onError?: (error: unknown) => void;
}

export interface TimingMotion {
  type?: "timing";
  duration?: number;
  easing?: Easing;
  delay?: number;
}

export interface SpringMotion {
  type: "spring";
  preset: MotionSpringToken;
  delay?: number;
}

export interface MotionPreferences {
  /** 全局动画开关 */
  enabled: boolean;
  /** 应用内「减少动态效果」或系统偏好为真 */
  reduced: boolean;
}

export const reducedMotionQuery =
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

export function getMotionPreferences(): MotionPreferences {
  const { motionEnabled, reducedMotion } = useAppStore.getState();
  return {
    enabled: motionEnabled,
    reduced: reducedMotion || (reducedMotionQuery?.matches ?? false),
  };
}

/* ---------- 策略 ---------- */

const MOVEMENT_KEYS = new Set([
  "x",
  "y",
  "z",
  "translateX",
  "translateY",
  "translateZ",
  "scale",
  "scaleX",
  "scaleY",
  "rotate",
  "rotateX",
  "rotateY",
]);

const SIZE_KEYS = new Set(["width", "height"]);

/** 减少动态效果时仅保留透明度与颜色类属性，去掉位移、缩放与尺寸变化。 */
function reduceValues(values: AnimatableProperties): AnimatableProperties {
  const next: Record<string, number | string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (MOVEMENT_KEYS.has(key) || SIZE_KEYS.has(key)) continue;
    if (value === undefined) continue;
    next[key] = value;
  }
  return next as AnimatableProperties;
}

function hasKeys(values: AnimatableProperties): boolean {
  return Object.keys(values).length > 0;
}

/* ---------- will-change ---------- */

const willChangeRefs = new WeakMap<Element, number>();

function acquireWillChange(element: Element) {
  const count = (willChangeRefs.get(element) ?? 0) + 1;
  willChangeRefs.set(element, count);
  (element as HTMLElement).style.willChange = "transform, opacity";
}

function releaseWillChange(element: Element) {
  const count = (willChangeRefs.get(element) ?? 1) - 1;
  if (count > 0) {
    willChangeRefs.set(element, count);
    return;
  }
  willChangeRefs.delete(element);
  (element as HTMLElement).style.willChange = "";
}

/* ---------- 组合句柄 ---------- */

function mergeSnapshots(playbacks: Playback[]): AnimationSnapshot {
  return Object.assign({}, ...playbacks.map((playback) => playback.getSnapshot()));
}

function track(
  element: HTMLElement | SVGElement,
  playbacks: Playback[],
  hooks: MotionHooks,
): MotionHandle {
  acquireWillChange(element);
  const finished = Promise.all(playbacks.map((playback) => playback.finished)).then(
    (results): MotionStatus => {
      const failed = results.find((result) => result.status === "failed");
      if (failed && failed.status === "failed") {
        hooks.onError?.(failed.error);
        return "failed";
      }
      const cancelled = results.find((result) => result.status === "cancelled");
      if (cancelled && cancelled.status === "cancelled") {
        hooks.onCancel?.(cancelled.reason);
        return "cancelled";
      }
      hooks.onFinish?.();
      return "finished";
    },
  );
  finished.then(
    () => releaseWillChange(element),
    () => releaseWillChange(element),
  );
  return {
    finished,
    cancel: () => playbacks.forEach((playback) => playback.cancel()),
  };
}

function numericDelta(from: unknown, to: unknown): number {
  const a = typeof from === "number" ? from : Number.parseFloat(String(from ?? ""));
  const b = typeof to === "number" ? to : Number.parseFloat(String(to ?? ""));
  if (Number.isFinite(a) && Number.isFinite(b)) return Math.abs(b - a);
  return 1;
}

/* ---------- 公开 API ---------- */

/**
 * 从元素当前值过渡到目标值。仅支持定时过渡：
 * FluidMotion 的弹簧静止阈值与位移幅度相关，「从当前值出发」时幅度未知，
 * 需要可预测时长的场景一律使用定时过渡。
 */
export function animateTo(
  element: HTMLElement | SVGElement,
  values: AnimatableProperties,
  transition: TimingMotion = {},
  hooks: MotionHooks = {},
): MotionHandle {
  const prefs = getMotionPreferences();
  if (!prefs.enabled) {
    return track(element, [animate(element, values, { duration: 0, reducedMotion: "never" })], hooks);
  }
  const target = prefs.reduced ? reduceValues(values) : values;
  if (!hasKeys(target)) {
    return track(element, [animate(element, values, { duration: 0, reducedMotion: "never" })], hooks);
  }
  const playbacks: Playback[] = [];
  const options: AnimationOptions = {
    duration: transition.duration ?? motionDuration.normal,
    easing: transition.easing ?? motionEasing.standard,
    delay: transition.delay,
    reducedMotion: "system",
    onUpdate: hooks.onUpdate ? () => hooks.onUpdate?.(mergeSnapshots(playbacks)) : undefined,
  };
  playbacks.push(animate(element, target, options));
  return track(element, playbacks, hooks);
}

/**
 * 从显式起始值过渡到目标值。进场动画必须使用本函数：
 * FluidMotion 会把元素已有的 CSS transform 作为基线保留，
 * 因此起始位移只能由 SDK 自身写入，不能用 CSS 类或内联样式预置。
 */
export function animateFromTo(
  element: HTMLElement | SVGElement,
  from: AnimatableProperties,
  to: AnimatableProperties,
  transition: TimingMotion | SpringMotion = {},
  hooks: MotionHooks = {},
): Promise<MotionHandle> {
  const prefs = getMotionPreferences();
  if (!prefs.enabled || prefs.reduced || !hasKeys(to)) {
    return Promise.resolve(
      track(element, [animate(element, to, { duration: 0, reducedMotion: "never" })], hooks),
    );
  }

  const setter = animate(element, from, { duration: 0, reducedMotion: "never" });
  return setter.finished.then(() => {
    const playbacks: Playback[] = [];
    const onUpdate = hooks.onUpdate
      ? () => hooks.onUpdate?.(mergeSnapshots(playbacks))
      : undefined;

    if (transition.type === "spring") {
      // 每个通道独立驱动，静止阈值按各自位移归一化。
      for (const key of Object.keys(to) as (keyof AnimatableProperties)[]) {
        const target = to[key];
        if (target === undefined) continue;
        const options: AnimationOptions = {
          ...springOptions(transition.preset, numericDelta(from[key], target)),
          delay: transition.delay,
          reducedMotion: "system",
          onUpdate,
        };
        playbacks.push(animate(element, { [key]: target } as AnimatableProperties, options));
      }
    } else {
      const options: AnimationOptions = {
        duration: transition.duration ?? motionDuration.normal,
        easing: transition.easing ?? motionEasing.standard,
        delay: transition.delay,
        reducedMotion: "system",
        onUpdate,
      };
      playbacks.push(animate(element, to, options));
    }

    return track(element, playbacks, hooks);
  });
}

/** 立即把属性写到目标值（不产生过渡）。transform 必须经由 SDK 写入。 */
export function setInstant(
  element: HTMLElement | SVGElement,
  values: AnimatableProperties,
): void {
  animate(element, values, { duration: 0, reducedMotion: "never" });
}

/** 数值过渡（数字滚动、进度百分比等），与 DOM 动画共用同一帧循环。 */
export function animateNumber(
  from: number,
  to: number,
  transition: TimingMotion = {},
  hooks: { onUpdate?: (value: number) => void; onFinish?: () => void } = {},
): MotionHandle {
  const prefs = getMotionPreferences();
  if (!prefs.enabled || prefs.reduced || from === to) {
    hooks.onUpdate?.(to);
    hooks.onFinish?.();
    return { finished: Promise.resolve<MotionStatus>("finished"), cancel: () => {} };
  }
  const playback = animateValue(from, to, {
    duration: transition.duration ?? motionDuration.smooth,
    easing: transition.easing ?? motionEasing.standard,
    delay: transition.delay,
    reducedMotion: "system",
    onUpdate: (value) => hooks.onUpdate?.(value),
    onFinish: hooks.onFinish,
  });
  return {
    finished: playback.finished.then((result): MotionStatus =>
      result.status === "finished" ? "finished" : result.status === "cancelled" ? "cancelled" : "failed",
    ),
    cancel: () => playback.cancel(),
  };
}
