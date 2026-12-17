/**
 * AI 成本控制、隐私脱敏与额度计算的纯函数集合。
 *
 * 设计原则：
 * - 能在本地规则回答的问题不调用任何云端模型（磁盘容量、基础清理、重复文件、大文件、文件查找）。
 * - 只有未知文件、异常增长与复杂分析才进入模型调用路径。
 * - 所有函数保持无副作用，便于单元测试与在页面中复用。
 */

export type LocalIntent =
  | "capacity"
  | "cache-growth"
  | "cleanup"
  | "duplicates"
  | "large-files"
  | "search"
  | "report"
  | "unknown";

export const LOCAL_INTENT_LABELS: Record<LocalIntent, string> = {
  capacity: "磁盘容量",
  "cache-growth": "近期缓存增长",
  cleanup: "缓存清理",
  duplicates: "重复文件",
  "large-files": "大文件",
  search: "文件查找",
  report: "综合分析",
  unknown: "未知问题",
};

/** 匹配顺序即优先级：越具体的意图越靠前 */
const INTENT_PATTERNS: { intent: LocalIntent; test: RegExp }[] = [
  { intent: "cache-growth", test: /(?=.*(?:缓存|临时文件|cache))(?=.*(?:最近|近期|今天|过去|新增|新出现|增长|变大|增大|变多|24\s*小时|recent|growth))/i },
  { intent: "duplicates", test: /重复|副本|duplicate|同样的文件|相同文件/i },
  { intent: "large-files", test: /大文件|最大的文件|占空间|空间占用|体积最大|最占空间/i },
  { intent: "cleanup", test: /清理|缓存|垃圾|释放|腾出|删除|删掉/i },
  { intent: "capacity", test: /容量|磁盘空间|剩余空间|可用空间|快满|满了|占用率|还剩多少/i },
  { intent: "search", test: /查找|搜索|找到|定位|在哪|哪个目录/i },
  { intent: "report", test: /体检|报告|归档|分析|建议|增长|异常|为什么|原因/i },
];

/** 本地规则即可回答的意图，不进入模型调用 */
const LOCAL_ONLY_INTENTS: LocalIntent[] = [
  "capacity",
  "cache-growth",
  "cleanup",
  "duplicates",
  "large-files",
  "search",
];

export function classifyLocalIntent(question: string): LocalIntent {
  const text = question.trim();
  if (!text) return "unknown";
  for (const rule of INTENT_PATTERNS) {
    if (rule.test.test(text)) return rule.intent;
  }
  return "unknown";
}

export function isLocalOnlyIntent(intent: LocalIntent): boolean {
  return LOCAL_ONLY_INTENTS.includes(intent);
}

/** 本地即可回答的问题不应产生任何模型调用 */
export function isLocallyAnswerable(question: string): boolean {
  return isLocalOnlyIntent(classifyLocalIntent(question));
}

/** 复杂分析默认使用深度模型，其余走快速模型 */
export function recommendRole(question: string): "fast" | "deep" {
  const intent = classifyLocalIntent(question);
  return intent === "report" ? "deep" : "fast";
}

export function normalizeQuestion(question: string): string {
  return question
    .toLowerCase()
    .replace(/[\s\u3000]+/g, " ")
    .replace(/[？?！!。.，,；;：:]+$/g, "")
    .trim();
}

/** FNV-1a 32 位哈希，用于生成稳定且较短的缓存键 */
function hash(text: string): string {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193);
  }
  return (value >>> 0).toString(16).padStart(8, "0");
}

export interface CacheKeyInput {
  question: string;
  modelId: string;
  /** 允许分析的目录范围 */
  scope: string[];
  /** 是否已对路径脱敏，脱敏前后不可复用同一份结果 */
  masked: boolean;
  /** 提示词版本，改动系统提示词时递增即可让旧缓存失效 */
  promptVersion: string;
}

export function createCacheKey(input: CacheKeyInput): string {
  const scope = [...input.scope]
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(",");
  const seed = [
    normalizeQuestion(input.question),
    input.modelId.trim().toLowerCase(),
    scope,
    input.masked ? "masked" : "raw",
    input.promptVersion,
  ].join("|");
  return `ai-cache-${hash(seed)}`;
}

export const CACHE_TTL_MS = 30 * 60 * 1000;
export const MAX_CACHE_ENTRIES = 60;

export interface CachedAnswer {
  key: string;
  answer: string;
  providerId: string;
  modelId: string;
  at: number;
}

/** 命中未过期缓存时返回结果，否则返回 null */
export function findCachedAnswer(
  entries: CachedAnswer[],
  key: string,
  now: number,
  ttlMs = CACHE_TTL_MS,
): CachedAnswer | null {
  const hit = entries.find((entry) => entry.key === key);
  if (!hit) return null;
  return now - hit.at <= ttlMs ? hit : null;
}

/* ------------------------------------------------------------------ */
/* 隐私脱敏                                                            */
/* ------------------------------------------------------------------ */

const USER_PATH = /([A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+)([^\\/\s"'<>|]+)/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export interface MaskResult {
  text: string;
  /** 被替换的片段数量，用于界面提示 */
  hits: number;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 对文件路径中的用户名、个人目录名与邮箱地址脱敏。
 * 只替换本地路径片段，不改变其余分析内容。
 */
export function maskSensitiveText(text: string, userNames: string[] = []): MaskResult {
  let hits = 0;
  let output = text.replace(USER_PATH, (_match, prefix: string) => {
    hits += 1;
    return `${prefix}***`;
  });
  output = output.replace(EMAIL, () => {
    hits += 1;
    return "***@***";
  });
  for (const name of userNames) {
    const trimmed = name.trim();
    if (trimmed.length < 2) continue;
    const pattern = new RegExp(escapeRegExp(trimmed), "gi");
    output = output.replace(pattern, () => {
      hits += 1;
      return "***";
    });
  }
  return { text: output, hits };
}

/* ------------------------------------------------------------------ */
/* Token 估算与成本                                                    */
/* ------------------------------------------------------------------ */

const CJK = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/g;

/**
 * 粗略估算 Token 数量（CJK 按 1 字 1 Token，其余按 4 字符 1 Token）。
 * 仅用于额度预估与界面展示，最终以服务商返回的 usage 为准。
 */
export function estimateTokens(text: string): number {
  if (!text.trim()) return 0;
  const cjkCount = (text.match(CJK) ?? []).length;
  const rest = text.replace(CJK, " ").replace(/\s+/g, " ").trim();
  return cjkCount + Math.ceil(rest.length / 4);
}

export type PriceCurrency = "CNY" | "USD";

export interface ModelPrice {
  inputPerMillion: number | null;
  outputPerMillion: number | null;
  currency: PriceCurrency;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
}

/**
 * 按每百万 Token 单价计算成本。
 * 价格未配置或缺少对应方向的单价时返回 null，界面显示「未配置」而不是 0。
 */
export function computeCost(usage: TokenUsage, price: ModelPrice | null): number | null {
  if (!price) return null;
  if (usage.promptTokens > 0 && price.inputPerMillion == null) return null;
  if (usage.completionTokens > 0 && price.outputPerMillion == null) return null;
  const input = ((price.inputPerMillion ?? 0) * usage.promptTokens) / 1_000_000;
  const output = ((price.outputPerMillion ?? 0) * usage.completionTokens) / 1_000_000;
  return Number((input + output).toFixed(6));
}

export function formatCost(value: number | null, currency: PriceCurrency = "CNY"): string {
  if (value == null) return "未配置";
  const symbol = currency === "USD" ? "$" : "¥";
  if (value === 0) return `${symbol}0`;
  if (value < 0.01) return `${symbol}${value.toFixed(4)}`;
  return `${symbol}${value.toFixed(2)}`;
}

/* ------------------------------------------------------------------ */
/* 额度与重试                                                          */
/* ------------------------------------------------------------------ */

/** 本地日历日期（YYYY-MM-DD），额度按本地日期重置 */
export function localDayKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export interface QuotaState {
  used: number;
  /** 0 表示不限额 */
  limit: number;
  remaining: number | null;
  exceeded: boolean;
}

export function quotaState(usageDays: string[], limit: number, today: string): QuotaState {
  const used = usageDays.filter((day) => day === today).length;
  const normalized = Math.max(0, Math.floor(limit));
  return {
    used,
    limit: normalized,
    remaining: normalized === 0 ? null : Math.max(0, normalized - used),
    exceeded: normalized > 0 && used >= normalized,
  };
}

/** 与 Rust 后端一致：500ms × 3^attempt，最多 8 秒 */
export function backoffDelayMs(attempt: number): number {
  return Math.min(8000, 500 * 3 ** Math.max(0, attempt));
}

/* ------------------------------------------------------------------ */
/* 同类问题聚合                                                        */
/* ------------------------------------------------------------------ */

export interface QuestionGroup {
  intent: LocalIntent;
  label: string;
  questions: string[];
}

/**
 * 按意图聚合问题，便于批量分析与复用同一份本地扫描结果。
 * 组内按规范化文本去重，组顺序按首次出现顺序。
 */
export function groupQuestionsByIntent(questions: string[]): QuestionGroup[] {
  const groups = new Map<LocalIntent, { label: string; questions: string[]; seen: Set<string> }>();
  for (const question of questions) {
    const trimmed = question.trim();
    if (!trimmed) continue;
    const intent = classifyLocalIntent(trimmed);
    const normalized = normalizeQuestion(trimmed);
    const group = groups.get(intent) ?? {
      label: LOCAL_INTENT_LABELS[intent],
      questions: [],
      seen: new Set<string>(),
    };
    if (!group.seen.has(normalized)) {
      group.seen.add(normalized);
      group.questions.push(trimmed);
    }
    groups.set(intent, group);
  }
  return [...groups.entries()].map(([intent, group]) => ({
    intent,
    label: group.label,
    questions: group.questions,
  }));
}
