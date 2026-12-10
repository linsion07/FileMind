import { useLayoutEffect, useRef } from "react";
import { animateNumber, type MotionHandle } from "./engine";
import { motionDuration } from "./tokens";

export interface AnimatedNumberProps {
  value: number;
  /** 把当前数值格式化为展示文本 */
  format?: (value: number) => string;
  /** 过渡时长（ms），默认 Smooth */
  duration?: number;
  className?: string;
}

const defaultFormat = (value: number) => String(Math.round(value));

/**
 * 数字过渡：首次挂载直接展示目标值，后续变化从当前显示值过渡到新目标值。
 * 文本由动画帧直接写入 textContent，不触发 React 重新渲染。
 */
export function AnimatedNumber({ value, format, duration, className }: AnimatedNumberProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const current = useRef(value);
  const handle = useRef<MotionHandle | null>(null);
  const animating = useRef(false);
  const formatRef = useRef(format);
  formatRef.current = format;

  const render = (next: number) => (formatRef.current ?? defaultFormat)(next);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const from = current.current;
    if (from === value) return;
    handle.current?.cancel();
    animating.current = true;
    handle.current = animateNumber(
      from,
      value,
      { duration: duration ?? motionDuration.smooth },
      {
        onUpdate: (next) => {
          current.current = next;
          element.textContent = render(next);
        },
        onFinish: () => {
          current.current = value;
          animating.current = false;
          element.textContent = render(value);
        },
      },
    );
  }, [value, duration]);

  // 空闲时同步文本，兼容格式化函数变化；动画进行中不覆盖动画帧写入的值
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || animating.current) return;
    element.textContent = render(value);
  });

  useLayoutEffect(
    () => () => {
      handle.current?.cancel();
    },
    [],
  );

  return <span ref={ref} className={className} />;
}
