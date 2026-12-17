import { describe, expect, it } from "vitest";
import {
  backoffDelayMs,
  classifyLocalIntent,
  computeCost,
  createCacheKey,
  estimateTokens,
  findCachedAnswer,
  formatCost,
  groupQuestionsByIntent,
  isLocallyAnswerable,
  localDayKey,
  maskSensitiveText,
  quotaState,
  recommendRole,
} from "./aiPolicy";

describe("classifyLocalIntent", () => {
  it("识别本地可处理的问题类型", () => {
    expect(classifyLocalIntent("哪些缓存可以安全清理？")).toBe("cleanup");
    expect(classifyLocalIntent("重复文件怎么处理")).toBe("duplicates");
    expect(classifyLocalIntent("找出最占空间的大文件")).toBe("large-files");
    expect(classifyLocalIntent("C 盘还剩多少空间")).toBe("capacity");
    expect(classifyLocalIntent("查找上个月的合同")).toBe("search");
  });

  it("复杂分析与未知问题交给模型", () => {
    expect(classifyLocalIntent("分析本月磁盘增长原因")).toBe("report");
    expect(classifyLocalIntent("生成一份存储体检报告")).toBe("report");
    expect(classifyLocalIntent("你好")).toBe("unknown");
    expect(isLocallyAnswerable("你好")).toBe(false);
  });

  it("近期缓存增长提问优先使用本地观察结果", () => {
    expect(classifyLocalIntent("最近 24 小时哪些缓存占空间？")).toBe("cache-growth");
    expect(isLocallyAnswerable("解释近期缓存增长")).toBe(true);
  });

  it("空问题不归类为本地规则", () => {
    expect(classifyLocalIntent("   ")).toBe("unknown");
    expect(isLocallyAnswerable("")).toBe(false);
  });

  it("复杂分析推荐深度模型", () => {
    expect(recommendRole("分析本月磁盘增长原因")).toBe("deep");
    expect(recommendRole("你好")).toBe("fast");
  });
});

describe("maskSensitiveText", () => {
  it("替换 Windows 用户目录中的用户名", () => {
    const result = maskSensitiveText("C:\\Users\\Demo\\Downloads\\提案.fig");
    expect(result.text).toBe("C:\\Users\\***\\Downloads\\提案.fig");
    expect(result.hits).toBe(1);
  });

  it("替换邮箱与自定义用户名", () => {
    const result = maskSensitiveText("Demo 的邮箱是 asus@example.com", ["Demo"]);
    expect(result.text).toBe("*** 的邮箱是 ***@***");
    expect(result.hits).toBe(2);
  });

  it("没有敏感内容时原样返回", () => {
    const result = maskSensitiveText("哪些缓存可以清理");
    expect(result.text).toBe("哪些缓存可以清理");
    expect(result.hits).toBe(0);
  });
});

describe("estimateTokens", () => {
  it("按 CJK 与拉丁字符分别估算", () => {
    expect(estimateTokens("磁盘空间还有多少")).toBe(8);
    expect(estimateTokens("hello world")).toBe(3);
    expect(estimateTokens("")).toBe(0);
  });
});

describe("createCacheKey", () => {
  const base = {
    question: "哪些缓存可以清理？",
    modelId: "fast-model",
    scope: ["D:\\Projects", "C:\\Work"],
    masked: true,
    promptVersion: "v1",
  };

  it("相同问题与范围生成相同键", () => {
    expect(createCacheKey(base)).toBe(
      createCacheKey({ ...base, question: " 哪些缓存可以清理 ", scope: ["C:\\Work", "D:\\Projects"] }),
    );
  });

  it("模型、脱敏状态或范围变化时键不同", () => {
    expect(createCacheKey(base)).not.toBe(createCacheKey({ ...base, modelId: "deep-model" }));
    expect(createCacheKey(base)).not.toBe(createCacheKey({ ...base, masked: false }));
    expect(createCacheKey(base)).not.toBe(createCacheKey({ ...base, scope: ["C:\\Work"] }));
  });
});

describe("findCachedAnswer", () => {
  const entry = { key: "k", answer: "结果", providerId: "p", modelId: "m", at: 1_000 };

  it("有效期内命中缓存", () => {
    expect(findCachedAnswer([entry], "k", 1_500, 1_000)?.answer).toBe("结果");
  });

  it("过期或不存在时返回 null", () => {
    expect(findCachedAnswer([entry], "k", 3_000, 1_000)).toBeNull();
    expect(findCachedAnswer([entry], "other", 1_500, 1_000)).toBeNull();
  });
});

describe("computeCost", () => {
  it("按每百万 Token 单价计算", () => {
    const price = { inputPerMillion: 2, outputPerMillion: 8, currency: "CNY" as const };
    expect(computeCost({ promptTokens: 1_000_000, completionTokens: 500_000 }, price)).toBe(6);
  });

  it("价格缺失时返回 null 而不是 0", () => {
    expect(computeCost({ promptTokens: 100, completionTokens: 100 }, null)).toBeNull();
    expect(
      computeCost(
        { promptTokens: 100, completionTokens: 0 },
        { inputPerMillion: null, outputPerMillion: 8, currency: "CNY" },
      ),
    ).toBeNull();
  });

  it("零 Token 且单价为零时成本为 0", () => {
    const price = { inputPerMillion: 0, outputPerMillion: 0, currency: "USD" as const };
    expect(computeCost({ promptTokens: 0, completionTokens: 0 }, price)).toBe(0);
  });

  it("格式化未知价格", () => {
    expect(formatCost(null)).toBe("未配置");
    expect(formatCost(0.5)).toBe("¥0.50");
    expect(formatCost(0.001)).toBe("¥0.0010");
    expect(formatCost(2, "USD")).toBe("$2.00");
  });
});

describe("quotaState", () => {
  const days = ["2026-12-11", "2026-12-10", "2026-12-11"];

  it("只统计当天记录", () => {
    expect(quotaState(days, 5, "2026-12-11")).toEqual({
      used: 2,
      limit: 5,
      remaining: 3,
      exceeded: false,
    });
  });

  it("达到额度后标记超限", () => {
    expect(quotaState(days, 2, "2026-12-11").exceeded).toBe(true);
  });

  it("limit 为 0 表示不限额", () => {
    expect(quotaState(days, 0, "2026-12-11")).toEqual({
      used: 2,
      limit: 0,
      remaining: null,
      exceeded: false,
    });
  });
});

describe("localDayKey", () => {
  it("按本地日期生成 YYYY-MM-DD", () => {
    expect(localDayKey(new Date(2026, 11, 11, 23, 30))).toBe("2026-12-11");
    expect(localDayKey(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});

describe("backoffDelayMs", () => {
  it("按 3 的指数退避并封顶", () => {
    expect(backoffDelayMs(0)).toBe(500);
    expect(backoffDelayMs(1)).toBe(1500);
    expect(backoffDelayMs(2)).toBe(4500);
    expect(backoffDelayMs(3)).toBe(8000);
  });
});

describe("groupQuestionsByIntent", () => {
  it("按意图聚合并去重", () => {
    const groups = groupQuestionsByIntent([
      "哪些缓存可以清理？",
      "哪些缓存可以清理",
      "磁盘还剩多少空间",
      "分析本月磁盘增长原因",
      "  ",
    ]);
    expect(groups.map((group) => group.intent)).toEqual(["cleanup", "capacity", "report"]);
    expect(groups[0].questions).toHaveLength(1);
    expect(groups[2].label).toBe("综合分析");
  });
});
