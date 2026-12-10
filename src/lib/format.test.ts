import { describe, expect, it } from "vitest";
import { clamp, formatBytes, formatGB, formatNumber, formatPercent, splitSize } from "./format";

describe("formatBytes", () => {
  it("空值与负数回退为 0 B", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(-10)).toBe("0 B");
    expect(formatBytes(Number.NaN)).toBe("0 B");
  });

  it("按 1024 进制换算单位", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(128 * 1024 * 1024)).toBe("128 MB");
    expect(formatBytes(1024 ** 3)).toBe("1.0 GB");
  });
});

describe("formatGB", () => {
  it("低于 1024 GB 使用 GB", () => {
    expect(formatGB(386.2)).toBe("386 GB");
    expect(formatGB(24.64)).toBe("24.6 GB");
  });

  it("达到 1024 GB 换算为 TB", () => {
    expect(formatGB(2048)).toBe("2.0 TB");
    expect(formatGB(4612.8)).toBe("4.5 TB");
  });
});

describe("splitSize", () => {
  it("拆分数值与单位供大字号展示", () => {
    expect(splitSize(1020.4)).toEqual({ value: "1020", unit: "GB" });
    expect(splitSize(348.26)).toEqual({ value: "348", unit: "GB" });
    expect(splitSize(86.24)).toEqual({ value: "86.2", unit: "GB" });
    expect(splitSize(4096)).toEqual({ value: "4.00", unit: "TB" });
  });
});

describe("formatNumber", () => {
  it("使用千分位分隔", () => {
    expect(formatNumber(48213)).toBe("48,213");
  });
});

describe("formatPercent", () => {
  it("保留指定位数", () => {
    expect(formatPercent(66.41)).toBe("66.4%");
    expect(formatPercent(50, 0)).toBe("50%");
  });
});

describe("clamp", () => {
  it("限制在区间内", () => {
    expect(clamp(120, 0, 100)).toBe(100);
    expect(clamp(-5, 0, 100)).toBe(0);
    expect(clamp(42, 0, 100)).toBe(42);
  });
});
