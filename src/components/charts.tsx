import * as echarts from "echarts/core";
import { BarChart, ScatterChart, TreemapChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { ECharts, EChartsCoreOption } from "echarts/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useChartColors } from "@/hooks/useResolvedTheme";
import { motionDuration, useMotionPreferences } from "@/motion";
import { weekdays, heatHours } from "@/data/mock";

echarts.use([
  BarChart,
  ScatterChart,
  TreemapChart,
  GridComponent,
  TooltipComponent,
  CanvasRenderer,
]);

/* ------------------------------------------------------------------ */
/* ECharts wrapper                                                     */
/* ------------------------------------------------------------------ */

export function EChart({
  option,
  className,
  height,
}: {
  option: EChartsCoreOption;
  className?: string;
  height?: number | string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ECharts | null>(null);
  const initialized = useRef(false);
  const { enabled, reduced } = useMotionPreferences();
  const animated = enabled && !reduced;

  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current, undefined, { renderer: "canvas" });
    chartRef.current = chart;
    initialized.current = false;
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    // 首次加载整体初始化；后续更新走合并，复用 ECharts 自带的更新动画，
    // 避免与 FluidMotion 重复驱动同一属性。
    const next = {
      animation: animated,
      animationDuration: animated ? motionDuration.slow : 0,
      animationDurationUpdate: animated ? motionDuration.smooth : 0,
      animationEasingUpdate: "cubicOut",
      ...option,
    } as EChartsCoreOption;
    if (initialized.current) {
      chart.setOption(next);
    } else {
      chart.setOption(next, true);
      initialized.current = true;
    }
  }, [option, animated]);

  return (
    <div
      ref={ref}
      className={cn("w-full", className)}
      style={{ height: height ?? "100%" }}
      role="img"
    />
  );
}

export function chartTooltip(dark: boolean) {
  return {
    backgroundColor: dark ? "#FAFAF9" : "#18181B",
    borderWidth: 0,
    padding: [7, 9],
    textStyle: { color: dark ? "#18181B" : "#FAFAF9", fontSize: 11 },
    extraCssText: "border-radius:6px;box-shadow:0 6px 20px rgb(0 0 0 / 0.18);",
  };
}

/* ------------------------------------------------------------------ */
/* Sparkline                                                           */
/* ------------------------------------------------------------------ */

export function Sparkline({
  values,
  color = "var(--c-brand)",
  width = 64,
  height = 24,
}: {
  values: number[];
  color?: string;
  width?: number;
  height?: number;
}) {
  const { path, area, last } = useMemo(() => {
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const points = values.map((value, index) => {
      const x = (index / (values.length - 1)) * (width - 4) + 2;
      const y = height - 4 - ((value - min) / span) * (height - 8);
      return [x, y] as const;
    });
    const line = points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    const fill = `${line} L${width - 2},${height} L2,${height} Z`;
    return { path: line, area: fill, last: points[points.length - 1] };
  }, [values, width, height]);

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" aria-hidden>
      <path d={area} fill={color} opacity={0.08} />
      <path d={path} stroke={color} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r={2.1} fill={color} />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Heatmap                                                             */
/* ------------------------------------------------------------------ */

interface HoverState {
  day: number;
  hour: number;
  value: number;
  x: number;
  y: number;
}

export function ActivityHeatmap({ range = "30d" }: { range?: string }) {
  const [hover, setHover] = useState<HoverState | null>(null);
  const factor = range === "7d" ? 0.86 : range === "90d" ? 1.08 : 1;

  return (
    <div className="relative">
      <div className="flex gap-2">
        <div className="flex shrink-0 flex-col gap-[3px] pt-[1px]">
          {weekdays.map((day) => (
            <div key={day} className="flex h-[13px] items-center text-[10px] leading-none text-ink-3">
              {day}
            </div>
          ))}
        </div>
        <div
          className="grid min-w-0 flex-1 gap-[3px]"
          style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}
          onMouseLeave={() => setHover(null)}
        >
          {weekdays.map((day, dayIndex) =>
            heatHours.map((hour) => {
              const base = heatValueFor(dayIndex, hour);
              const value = Math.min(100, Math.round(base * factor));
              return (
                <button
                  type="button"
                  key={`${day}-${hour}`}
                  aria-label={`${day} ${hour}:00，${value} 次文件活动`}
                  className="heat-cell h-[13px] rounded-[3px]"
                  style={{
                    background: `color-mix(in srgb, var(--c-brand) ${Math.round(6 + value * 0.9)}%, var(--c-panel-alt))`,
                  }}
                  onMouseEnter={(event) =>
                    setHover({
                      day: dayIndex,
                      hour,
                      value,
                      x: event.clientX,
                      y: event.clientY,
                    })
                  }
                  onMouseMove={(event) =>
                    setHover((prev) =>
                      prev ? { ...prev, x: event.clientX, y: event.clientY } : prev,
                    )
                  }
                />
              );
            }),
          )}
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between pl-[30px]">
        <div className="flex w-full justify-between pr-1 text-[10px] tabular-nums text-ink-3">
          {[0, 3, 6, 9, 12, 15, 18, 21].map((hour) => (
            <span key={hour}>{String(hour).padStart(2, "0")}:00</span>
          ))}
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-line-soft pt-2.5">
        <div className="flex items-center gap-1.5 text-[10.5px] text-ink-3">
          <span>周一至周日 · {range === "7d" ? "近 7 天" : range === "90d" ? "近 90 天" : "近 30 天"}文件活动</span>
        </div>
        <div className="flex items-center gap-1 text-[10px] text-ink-3">
          <span>较少</span>
          {[12, 32, 52, 72, 92].map((level) => (
            <span
              key={level}
              className="size-[9px] rounded-[2px]"
              style={{ background: `color-mix(in srgb, var(--c-brand) ${level}%, var(--c-panel-alt))` }}
            />
          ))}
          <span>较多</span>
        </div>
      </div>

      {hover ? (
        <div
          className="pointer-events-none fixed z-[60] rounded-[5px] bg-ink px-2 py-1.5 text-[11px] leading-tight text-panel shadow-pop"
          style={{ left: Math.min(hover.x + 12, window.innerWidth - 150), top: hover.y - 34 }}
        >
          <div className="font-medium">
            {weekdays[hover.day]} {String(hover.hour).padStart(2, "0")}:00 – {String(hover.hour).padStart(2, "0")}:59
          </div>
          <div className="mt-0.5 text-panel/70">{hover.value * 3} 次文件活动</div>
        </div>
      ) : null}
    </div>
  );
}

function heatValueFor(day: number, hour: number): number {
  const workday = day < 5;
  let base = 0;
  if (workday) {
    if (hour >= 9 && hour <= 19) base = 62;
    else if (hour >= 7 && hour <= 23) base = 22;
    else base = 5;
  } else {
    if (hour >= 10 && hour <= 22) base = 30;
    else base = 7;
  }
  const wave = Math.sin(((hour - 8) / 11) * Math.PI) * (workday ? 30 : 18);
  const noise = ((day * 37 + hour * 17) % 11) - 4;
  return Math.max(2, Math.min(100, Math.round(base + Math.max(wave, 0) + noise)));
}

/* ------------------------------------------------------------------ */
/* Segmented capacity bar                                              */
/* ------------------------------------------------------------------ */

export interface Segment {
  label: string;
  value: number;
  color: string;
}

export function SegmentedBar({
  segments,
  height = 8,
  className,
}: {
  segments: Segment[];
  height?: number;
  className?: string;
}) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0) || 1;
  return (
    <div className={cn("flex w-full overflow-hidden rounded-[4px] bg-line-soft", className)} style={{ height }}>
      {segments.map((segment) => (
        <div
          key={segment.label}
          title={`${segment.label} · ${segment.value.toFixed(1)} GB`}
          style={{
            width: `${(segment.value / total) * 100}%`,
            background: segment.color,
            marginRight: 1,
          }}
          className="h-full transition-[width] duration-[var(--motion-smooth)] ease-[var(--motion-ease-standard)] last:mr-0"
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Chart card building blocks                                          */
/* ------------------------------------------------------------------ */

export function useChartTheme() {
  return useChartColors();
}
