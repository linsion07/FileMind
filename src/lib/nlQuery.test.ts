import { describe, expect, it } from "vitest";
import { describePlan, hasStructuredFilters, parseQuery } from "./nlQuery";

// 固定基准：2026-12-11 15:30（本地时区），避免测试随当前时间漂移
const NOW = new Date(2026, 11, 11, 15, 30, 0).getTime();
const DAY = 86_400_000;

describe("parseQuery", () => {
  it("纯关键词保持原样且不带任何条件", () => {
    const plan = parseQuery("季度报告", NOW);
    expect(plan.keyword).toBe("季度报告");
    expect(plan.kinds).toEqual([]);
    expect(plan.extensions).toEqual([]);
    expect(plan.labels).toEqual([]);
    expect(hasStructuredFilters(plan)).toBe(false);
  });

  it("去掉口令前缀但保留关键词", () => {
    const plan = parseQuery("帮我找 项目计划", NOW);
    expect(plan.keyword).toBe("项目计划");
    expect(plan.labels).toEqual([]);
  });

  it("解析类型与大小下限", () => {
    const plan = parseQuery("大于 100MB 的图片", NOW);
    expect(plan.kinds).toEqual(["image"]);
    expect(plan.minSize).toBe(100 * 1024 * 1024);
    expect(plan.keyword).toBe("");
    expect(describePlan(plan)).toContain("大于 100 MB");
    expect(describePlan(plan)).toContain("类型：图片");
  });

  it("解析相对天数与后缀式大小上限", () => {
    const plan = parseQuery("最近 7 天内 500MB 以内的视频", NOW);
    expect(plan.kinds).toEqual(["video"]);
    expect(plan.maxSize).toBe(500 * 1024 ** 2);
    expect(plan.modifiedAfterMs).toBe(NOW - 7 * DAY);
    expect(plan.keyword).toBe("");
  });

  it("解析中文数字的相对天数", () => {
    const plan = parseQuery("最近三天改过的表格", NOW);
    expect(plan.kinds).toEqual(["sheet"]);
    expect(plan.modifiedAfterMs).toBe(NOW - 3 * DAY);
  });

  it("解析固定时间区间", () => {
    const plan = parseQuery("昨天的图片", NOW);
    expect(plan.modifiedAfterMs).toBe(new Date(2026, 11, 10).getTime());
    expect(plan.modifiedBeforeMs).toBe(new Date(2026, 11, 11).getTime());
    expect(plan.kinds).toEqual(["image"]);
  });

  it("解析点号扩展名", () => {
    const plan = parseQuery("找 .pdf 文件", NOW);
    expect(plan.extensions).toEqual(["pdf"]);
    expect(plan.keyword).toBe("");
  });

  it("解析「pdf 文件」写法", () => {
    const plan = parseQuery("最近的 pdf 文件", NOW);
    expect(plan.extensions).toEqual(["pdf"]);
    expect(plan.modifiedAfterMs).toBeUndefined();
    expect(plan.keyword).toBe("");
  });

  it("解析仅文件夹与排序", () => {
    const dirs = parseQuery("只要文件夹", NOW);
    expect(dirs.dirsOnly).toBe(true);
    expect(dirs.keyword).toBe("");

    const largest = parseQuery("最大的文件", NOW);
    expect(largest.sort).toBe("size");
    expect(largest.filesOnly).toBe(true);
    expect(largest.keyword).toBe("");
    expect(describePlan(largest)).toContain("按大小排序");
  });

  it("条件与关键词可以并存", () => {
    const plan = parseQuery("最近一个月 大于 2GB 的备份", NOW);
    expect(plan.minSize).toBe(2 * 1024 ** 3);
    expect(plan.keyword).toBe("备份");
    expect(plan.modifiedAfterMs).toBeDefined();
  });

  it("无法识别的内容保持为关键词", () => {
    const plan = parseQuery("客户合同扫描件", NOW);
    expect(plan.keyword).toBe("客户合同扫描件");
    expect(hasStructuredFilters(plan)).toBe(false);
  });
});
