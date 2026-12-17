import { describe, expect, it } from "vitest";
import { cacheGrowthModelMessages, describeCacheGrowth } from "./cacheGrowth";
import type { CacheGrowthReport, CacheGrowthRoot } from "@/services/cleanup";

function cacheRoot(path: string, bytes: number): CacheGrowthRoot {
  return {
    path,
    currentBytes: bytes,
    compared: true,
    changes: { newFiles: 1, newBytes: bytes, grownFiles: 0, grownBytes: 0 },
    examples: [{ path: path + "\\name-private.bin", newFile: true, addedBytes: bytes }],
  };
}

const report: CacheGrowthReport = {
  scannedMs: 200,
  baselineMs: 100,
  comparedRoots: 2,
  skippedRoots: 0,
  changes: { newFiles: 2, newBytes: 1065, grownFiles: 0, grownBytes: 0 },
  groups: [
    {
      label: "private-app-label",
      kind: "app-cache",
      changes: { newFiles: 2, newBytes: 1065, grownFiles: 0, grownBytes: 0 },
      roots: [
        cacheRoot("C:\\Users\\PrivateUser\\AppData\\Local\\Allowed\\Cache", 42),
        cacheRoot("C:\\Users\\PrivateUser\\AppData\\Local\\AllowedSibling\\Cache", 1023),
      ],
    },
  ],
};

describe("近期缓存增长", () => {
  it("模型消息仅包含明确范围内的缓存类别与数字", () => {
    const messages = cacheGrowthModelMessages(report, ["c:/USERS/PrivateUser/AppData/Local/Allowed/"]);
    const payload = messages?.map((message) => message.content).join("\n");
    expect(payload).toContain("应用缓存");
    expect(payload).toContain("42 字节");
    expect(payload).not.toMatch(/1023|1065|PrivateUser|Allowed|private-app-label|name-private\.bin/);
  });

  it("未选择范围、越界路径与没有观察到的增长均不会生成模型消息", () => {
    expect(cacheGrowthModelMessages(report, [])).toBeNull();
    expect(cacheGrowthModelMessages(report, ["C:\\Users\\PrivateUser\\AppData\\Local\\Allow"])).toBeNull();
    expect(cacheGrowthModelMessages(report, ["C:\\Users\\.."])).toBeNull();
    expect(cacheGrowthModelMessages({ ...report, groups: [] }, ["C:\\"])).toBeNull();
  });

  it("本地解释保留应用来源，也明确提示尚未完成对比", () => {
    expect(describeCacheGrowth({ scanning: false, report, error: null })).toContain("private-app-label");
    expect(describeCacheGrowth({ scanning: true, report: null, error: null })).toContain("首次对比");
  });
});
