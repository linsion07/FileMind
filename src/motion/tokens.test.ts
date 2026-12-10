import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { motionDuration, motionSpring, springOptions } from "./tokens";

describe("motion tokens", () => {
  it("时长符合全局规范", () => {
    expect(motionDuration).toEqual({
      instant: 80,
      fast: 120,
      normal: 200,
      smooth: 280,
      slow: 400,
      success: 700,
    });
  });

  it("成功动画落在 600～900ms 区间", () => {
    expect(motionDuration.success).toBeGreaterThanOrEqual(600);
    expect(motionDuration.success).toBeLessThanOrEqual(900);
  });

  it("弹簧静止阈值按位移幅度归一化", () => {
    const small = springOptions("page", 6);
    const large = springOptions("page", 600);
    expect(small.restDelta ?? 0).toBeCloseTo(6 * motionSpring.page.restDeltaRatio, 5);
    expect(large.restDelta ?? 0).toBeCloseTo(600 * motionSpring.page.restDeltaRatio, 5);
    expect(small.stiffness ?? 0).toBe(motionSpring.page.stiffness);
  });

  it("CSS 变量与 Motion Tokens 保持一致", () => {
    const css = readFileSync(fileURLToPath(new URL("../styles/index.css", import.meta.url)), "utf8");
    for (const [token, value] of Object.entries(motionDuration)) {
      expect(css).toContain(`--motion-${token}: ${value}ms;`);
    }
    expect(css).toContain("--motion-ease-standard: cubic-bezier(0.2, 0.8, 0.2, 1);");
    expect(css).toContain("--motion-ease-exit: cubic-bezier(0.4, 0, 1, 1);");
  });
});
