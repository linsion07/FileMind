import { cubicBezier, type Easing, type SpringTransition } from "@fluid-motion/core";

/* ------------------------------------------------------------------ */
/* Motion Tokens                                                       */
/*                                                                     */
/* 全局唯一的动画参数来源。页面与组件不得自行定义时长、缓动、位移或缩放。 */
/* CSS 侧的过渡统一读取 `src/styles/index.css` 中的同名变量，数值由      */
/* `tokens.test.ts` 校验保持一致。                                      */
/* ------------------------------------------------------------------ */

/** 时长（ms）。Success 为 600～900ms 区间的中位值。 */
export const motionDuration = {
  instant: 80,
  fast: 120,
  normal: 200,
  smooth: 280,
  slow: 400,
  success: 700,
} as const;

export type MotionDurationToken = keyof typeof motionDuration;

/** 缓动曲线。standard 用于进场与位移，exit 用于退场。 */
export const motionEasing = {
  standard: cubicBezier(0.2, 0.8, 0.2, 1),
  exit: cubicBezier(0.4, 0, 1, 1),
} as const satisfies Record<string, Easing>;

/**
 * 弹簧预设。
 *
 * FluidMotion 0.1.0 的静止判定使用绝对阈值（restDelta / restSpeed），
 * 因此同一组刚度在不同位移幅度下收敛时间差异很大（实测 300～900ms）。
 * 这里改用「相对阈值」：静止阈值按本次位移幅度归一化，收敛时间与幅度无关。
 *
 * 实测（Chromium，animateValue）：
 * - page：约 260ms，无过冲（临界阻尼），落在页面过渡 180～280ms 区间内。
 * - success：约 440ms，过冲约 4.9%，用于成功标记的轻微弹簧反馈。
 */
export const motionSpring = {
  page: { stiffness: 700, damping: 53, mass: 1, restDeltaRatio: 0.02, restSpeedRatio: 0.2 },
  success: { stiffness: 300, damping: 24, mass: 1, restDeltaRatio: 0.01, restSpeedRatio: 0.1 },
} as const;

export type MotionSpringToken = keyof typeof motionSpring;

/** 位移距离（px）。 */
export const motionDistance = {
  none: 0,
  xs: 2,
  sm: 4,
  md: 6,
  lg: 10,
} as const;

/** 缩放比例。 */
export const motionScale = {
  press: 0.98,
  enter: 0.985,
  exit: 0.99,
} as const;

/** 交错间隔（ms）。 */
export const motionStagger = {
  tight: 12,
  base: 24,
  loose: 40,
} as const;

/** 生成与位移幅度无关的弹簧参数。 */
export function springOptions(token: MotionSpringToken, delta: number): SpringTransition {
  const preset = motionSpring[token];
  const span = Math.abs(delta);
  return {
    type: "spring",
    stiffness: preset.stiffness,
    damping: preset.damping,
    mass: preset.mass,
    restDelta: Math.max(0.001, span * preset.restDeltaRatio),
    restSpeed: Math.max(0.01, span * preset.restSpeedRatio),
  };
}
