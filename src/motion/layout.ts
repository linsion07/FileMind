import { useLayoutEffect, useRef, type RefObject } from "react";
import { animateFromTo, getMotionPreferences } from "./engine";
import { motionDuration } from "./tokens";

export interface LayoutTransitionOptions {
  duration?: number;
  /** 参与布局过渡的最大元素数量，避免为大量行同时创建动画实例 */
  max?: number;
}

/**
 * 列表排序 / 增删的布局过渡（FLIP）。
 *
 * 容器内带 `data-motion-key` 的子元素参与过渡：
 * 每次提交后记录布局位置，位置发生变化时用 transform 从旧位置过渡到新位置。
 * 仅视口内、且不超过 `max` 个元素会创建动画实例。
 */
export function useLayoutTransition(
  container: RefObject<HTMLElement | null>,
  options: LayoutTransitionOptions = {},
) {
  const previous = useRef(new Map<string, { left: number; top: number }>());
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;

    const next = new Map<string, { left: number; top: number }>();
    const moves: { element: HTMLElement; dx: number; dy: number }[] = [];

    root.querySelectorAll<HTMLElement>("[data-motion-key]").forEach((element) => {
      const key = element.dataset.motionKey;
      if (!key) return;
      // offsetLeft / offsetTop 不受进行中的 transform 影响，避免打断时基准漂移
      const position = { left: element.offsetLeft, top: element.offsetTop };
      next.set(key, position);
      const before = previous.current.get(key);
      if (!before) return;
      const dx = before.left - position.left;
      const dy = before.top - position.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      moves.push({ element, dx, dy });
    });

    previous.current = next;

    const prefs = getMotionPreferences();
    if (!prefs.enabled || prefs.reduced || moves.length === 0) return;

    const { duration = motionDuration.normal, max = 40 } = optionsRef.current;
    const viewport = root.getBoundingClientRect();
    moves
      .filter(({ element }) => {
        const rect = element.getBoundingClientRect();
        return rect.bottom > viewport.top && rect.top < viewport.bottom;
      })
      .slice(0, max)
      .forEach(({ element, dx, dy }) => {
        void animateFromTo(
          element,
          { translateX: dx, translateY: dy },
          { translateX: 0, translateY: 0 },
          { duration },
        );
      });
  });
}
