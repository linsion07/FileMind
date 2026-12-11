/**
 * 本地自然语言检索解析（纯函数，无副作用）。
 *
 * 设计原则：
 * - 能在本地解析的条件绝不调用云端模型；只有用户显式点击「AI 解析」时才发起请求。
 * - 解析结果只是检索条件，不触发任何文件操作。
 * - 无法识别的片段保留为关键词，宁可多带一个词，也不误删用户真正想找的内容。
 */

export type QueryKind =
  | "image"
  | "video"
  | "audio"
  | "document"
  | "sheet"
  | "slide"
  | "archive"
  | "code"
  | "app";

export const QUERY_KIND_LABELS: Record<QueryKind, string> = {
  image: "图片",
  video: "视频",
  audio: "音频",
  document: "文档",
  sheet: "表格",
  slide: "演示文稿",
  archive: "压缩包",
  code: "代码",
  app: "安装包",
};

export type QuerySort = "size" | "modified";

export interface QueryPlan {
  /** 剩余关键词；为空表示只按结构化条件检索 */
  keyword: string;
  extensions: string[];
  kinds: QueryKind[];
  minSize?: number;
  maxSize?: number;
  modifiedAfterMs?: number;
  modifiedBeforeMs?: number;
  dirsOnly?: boolean;
  filesOnly?: boolean;
  sort?: QuerySort;
  /** 已识别条件的可读描述，用于界面展示 */
  labels: string[];
}

const DAY_MS = 86_400_000;

const SIZE_UNITS: Record<string, number> = {
  b: 1,
  字节: 1,
  k: 1024,
  kb: 1024,
  千字节: 1024,
  m: 1024 ** 2,
  mb: 1024 ** 2,
  兆: 1024 ** 2,
  g: 1024 ** 3,
  gb: 1024 ** 3,
  吉: 1024 ** 3,
  t: 1024 ** 4,
  tb: 1024 ** 4,
};

const SIZE_UNIT = "tb|gb|mb|kb|b|t|g|m|k|千字节|字节|兆|吉";

const SIZE_AT_LEAST = new RegExp(
  `(?:大于|超过|多于|至少|不小于)\\s*(\\d+(?:\\.\\d+)?)\\s*(${SIZE_UNIT})?`,
  "i",
);
const SIZE_AT_MOST = new RegExp(
  `(?:小于|少于|不到|低于|不超过|至多)\\s*(\\d+(?:\\.\\d+)?)\\s*(${SIZE_UNIT})?`,
  "i",
);
const SIZE_SUFFIX = new RegExp(
  `(\\d+(?:\\.\\d+)?)\\s*(${SIZE_UNIT})\\s*(?:以上|及以上|以内|以下|之内|内)`,
  "i",
);

const KNOWN_EXTENSIONS = [
  "pdf", "doc", "docx", "xls", "xlsx", "csv", "ppt", "pptx", "txt", "md", "rtf", "epub",
  "png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "tif", "tiff", "heic",
  "mp4", "mkv", "mov", "avi", "wmv", "webm", "flv",
  "mp3", "wav", "flac", "aac", "ogg", "m4a",
  "zip", "rar", "7z", "tar", "gz", "iso",
  "ts", "tsx", "js", "jsx", "py", "rs", "go", "java", "c", "cpp", "cs", "json", "html", "css", "sql",
  "exe", "msi",
];

const EXTENSION_DOT = new RegExp(`\\.(${KNOWN_EXTENSIONS.join("|")})(?![a-z0-9])`, "gi");
const EXTENSION_NAMED = new RegExp(
  `\\b(${KNOWN_EXTENSIONS.join("|")})\\s*(?:格式|扩展名|文件)`,
  "gi",
);

const KIND_RULES: { kind: QueryKind; test: RegExp }[] = [
  { kind: "image", test: /图片|照片|图像|相片|截图|壁纸/ },
  { kind: "video", test: /视频|影片|电影|录像/ },
  { kind: "audio", test: /音频|音乐|歌曲|录音|播客/ },
  { kind: "sheet", test: /表格|电子表格|excel/i },
  { kind: "slide", test: /幻灯片|演示文稿|ppt/i },
  { kind: "document", test: /文档|文本文件|资料|word|pdf/i },
  { kind: "archive", test: /压缩包|压缩文件|归档/ },
  { kind: "code", test: /代码|源码|脚本/ },
  { kind: "app", test: /安装包|可执行文件|exe|程序文件/i },
];

const NUMERALS: Record<string, number> = {
  一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

function toCount(token: string): number {
  if (/^\d+$/.test(token)) return Number(token);
  return NUMERALS[token] ?? 0;
}

function startOfDay(ts: number): number {
  const date = new Date(ts);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** 周一为一周起点，与国内习惯一致 */
function startOfWeek(ts: number): number {
  const day = new Date(startOfDay(ts)).getDay();
  const shift = (day + 6) % 7;
  return startOfDay(ts) - shift * DAY_MS;
}

function startOfMonth(ts: number): number {
  const date = new Date(ts);
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
}

function startOfYear(ts: number): number {
  const date = new Date(ts);
  return new Date(date.getFullYear(), 0, 1).getTime();
}

function addMonths(ts: number, delta: number): number {
  const date = new Date(ts);
  return new Date(date.getFullYear(), date.getMonth() + delta, date.getDate()).getTime();
}

function shiftByUnit(ts: number, count: number, unit: string): number {
  if (/天|日/.test(unit)) return ts - count * DAY_MS;
  if (/周|星期/.test(unit)) return ts - count * 7 * DAY_MS;
  if (/月/.test(unit)) return addMonths(ts, -count);
  return addMonths(ts, -count * 12);
}

function sizeOf(value: string, unit?: string): number {
  const scale = unit ? SIZE_UNITS[unit.toLowerCase()] ?? SIZE_UNITS.mb : SIZE_UNITS.mb;
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * scale) : 0;
}

/** 取走第一个匹配片段，返回剩余文本；未匹配时原样返回 */
function take(
  text: string,
  pattern: RegExp,
  onMatch: (match: RegExpMatchArray) => void,
): string {
  const match = text.match(pattern);
  if (!match || match.index === undefined) return text;
  onMatch(match);
  return `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`;
}

function formatDay(ts: number): string {
  const date = new Date(ts);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

const LEADING_FILLERS =
  /^(?:帮我|帮忙|请|麻烦|给我|我想|我要|想要|找一下|查一下|搜一下|查询|检索|查找|搜索|列出|显示|看看|看一下|找|搜|查)\s*/u;
const LEADING_QUALIFIERS = /^(?:全部|所有|那些|这些)\s*/u;
const TRAILING_FILLERS = /\s*(?:一下吧|一下|的文件|文件|吧|吗|呢|啊|改过的|修改过的|改过)$/u;
/** 条件被取走后残留的独立虚词，单独成词时没有任何检索意义 */
const PARTICLE_TOKENS = new Set(["的", "之", "了", "着", "和", "与", "或", "在", "里", "中", "内"]);
/** 只剩余「最近的」这类无法确定区间的修饰时，视为没有关键词 */
const ONLY_TIME_FILLER = /^(?:最近的?|近的?|过去的?)$/u;

function extractKeyword(text: string): string {
  let value = text.replace(/[\s\u3000]+/g, " ").trim();
  value = value.replace(/^[\s，,。.！!？?；;：:、]+|[\s，,。.！!？?；;：:、]+$/g, "");
  for (let index = 0; index < 2; index += 1) {
    value = value.replace(LEADING_FILLERS, "").replace(LEADING_QUALIFIERS, "");
  }
  value = value.replace(TRAILING_FILLERS, "");
  // 去掉条件的连接词后再清理单独成词的虚词，避免留下「的备份」这类噪音
  value = value
    .replace(/^(?:的|之)\s*/u, "")
    .split(" ")
    .filter((token) => token && !PARTICLE_TOKENS.has(token))
    .join(" ");
  if (ONLY_TIME_FILLER.test(value)) return "";
  return value.trim();
}

function describe(plan: Omit<QueryPlan, "labels" | "keyword">): string[] {
  const labels: string[] = [];
  if (plan.kinds.length > 0) {
    labels.push(`类型：${plan.kinds.map((kind) => QUERY_KIND_LABELS[kind]).join("、")}`);
  }
  if (plan.extensions.length > 0) labels.push(`扩展名：${plan.extensions.join("、")}`);
  if (plan.minSize) labels.push(`大于 ${formatSizeLabel(plan.minSize)}`);
  if (plan.maxSize) labels.push(`小于 ${formatSizeLabel(plan.maxSize)}`);
  if (plan.modifiedAfterMs) labels.push(`修改晚于 ${formatDay(plan.modifiedAfterMs)}`);
  if (plan.modifiedBeforeMs) labels.push(`修改早于 ${formatDay(plan.modifiedBeforeMs)}`);
  if (plan.dirsOnly) labels.push("仅文件夹");
  if (plan.filesOnly) labels.push("仅文件");
  if (plan.sort === "size") labels.push("按大小排序");
  if (plan.sort === "modified") labels.push("按修改时间排序");
  return labels;
}

function formatSizeLabel(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  const fixed = index === 0 ? String(value) : value.toFixed(value >= 10 ? 0 : 1);
  return `${fixed} ${units[index]}`;
}

/**
 * 解析自然语言查询。`now` 便于单测固定时间基准。
 */
export function parseQuery(input: string, now: number = Date.now()): QueryPlan {
  let rest = ` ${input} `;
  let minSize: number | undefined;
  let maxSize: number | undefined;
  let modifiedAfterMs: number | undefined;
  let modifiedBeforeMs: number | undefined;
  let dirsOnly = false;
  let filesOnly = false;
  let sort: QuerySort | undefined;
  const kinds: QueryKind[] = [];
  const extensions: string[] = [];

  // 大小：先处理「大于 100MB」，再处理「100MB 以上」
  rest = take(rest, SIZE_AT_LEAST, (match) => {
    minSize = sizeOf(match[1], match[2]);
  });
  rest = take(rest, SIZE_AT_MOST, (match) => {
    maxSize = sizeOf(match[1], match[2]);
  });
  rest = take(rest, SIZE_SUFFIX, (match) => {
    const value = sizeOf(match[1], match[2]);
    if (/以上|及以上/.test(match[3])) minSize = value;
    else maxSize = value;
  });

  // 时间：固定区间优先于相对天数
  rest = take(rest, /今天|今日/, () => {
    modifiedAfterMs = startOfDay(now);
    modifiedBeforeMs = startOfDay(now) + DAY_MS;
  });
  rest = take(rest, /昨天|昨日/, () => {
    modifiedAfterMs = startOfDay(now) - DAY_MS;
    modifiedBeforeMs = startOfDay(now);
  });
  rest = take(rest, /前天/, () => {
    modifiedAfterMs = startOfDay(now) - 2 * DAY_MS;
    modifiedBeforeMs = startOfDay(now) - DAY_MS;
  });
  rest = take(rest, /本周|这周|这个星期|本星期/, () => {
    modifiedAfterMs = startOfWeek(now);
  });
  rest = take(rest, /上周|上个星期|上星期/, () => {
    modifiedAfterMs = startOfWeek(now) - 7 * DAY_MS;
    modifiedBeforeMs = startOfWeek(now);
  });
  rest = take(rest, /本月|这个月/, () => {
    modifiedAfterMs = startOfMonth(now);
  });
  rest = take(rest, /上个月|上月/, () => {
    modifiedAfterMs = addMonths(startOfMonth(now), -1);
    modifiedBeforeMs = startOfMonth(now);
  });
  rest = take(rest, /今年|本年/, () => {
    modifiedAfterMs = startOfYear(now);
  });
  rest = take(
    rest,
    /(?:最近|近|过去)\s*(\d+|[一二两三四五六七八九十]+)\s*(天|日|周|星期|个月|月|年)(?:内|以内|之内|以来)?/,
    (match) => {
      const count = toCount(match[1]);
      if (count > 0) modifiedAfterMs = shiftByUnit(now, count, match[2]);
    },
  );

  // 扩展名：`.pdf` 与 `pdf 文件 / pdf 格式` 两种写法，必须先于类型判定，
  // 否则 `pdf` 会被「文档」大类规则提前吃掉，扩展名信息就丢了。
  for (const match of [...rest.matchAll(EXTENSION_DOT)]) {
    const value = match[1].toLowerCase();
    if (!extensions.includes(value)) extensions.push(value);
  }
  rest = rest.replace(EXTENSION_DOT, " ");
  for (const match of [...rest.matchAll(EXTENSION_NAMED)]) {
    const value = match[1].toLowerCase();
    if (!extensions.includes(value)) extensions.push(value);
  }
  rest = rest.replace(EXTENSION_NAMED, " ");

  // 类型
  for (const rule of KIND_RULES) {
    rest = take(rest, rule.test, () => {
      if (!kinds.includes(rule.kind)) kinds.push(rule.kind);
    });
  }

  // 仅文件夹 / 仅文件 / 排序偏好
  rest = take(rest, /(?:只要|只有|仅限|仅|都是)\s*(?:文件夹|目录)/, () => {
    dirsOnly = true;
  });
  rest = take(rest, /(?:只要|只有|仅限|仅)\s*(?:文件|普通文件)/, () => {
    filesOnly = true;
  });
  if (/按大小|最大的|体积|占空间|大小排序/.test(rest)) sort = "size";
  else if (/按时间|最新修改|最近修改|最新的|修改时间排序/.test(rest)) sort = "modified";
  if (sort) {
    rest = rest.replace(
      /按大小|最大的|体积|占空间|大小排序|按时间|最新修改|最近修改|最新的|修改时间排序/g,
      " ",
    );
  }

  const keyword = extractKeyword(rest);
  const plan: Omit<QueryPlan, "labels"> = {
    keyword,
    extensions,
    kinds,
    ...(minSize ? { minSize } : {}),
    ...(maxSize ? { maxSize } : {}),
    ...(modifiedAfterMs ? { modifiedAfterMs } : {}),
    ...(modifiedBeforeMs ? { modifiedBeforeMs } : {}),
    ...(dirsOnly ? { dirsOnly } : {}),
    ...(filesOnly ? { filesOnly } : {}),
    ...(sort ? { sort } : {}),
  };
  // 只有排序偏好、没有任何筛选条件时，理解为「按此排序的文件列表」
  const onlySort =
    extensions.length === 0 &&
    kinds.length === 0 &&
    minSize === undefined &&
    maxSize === undefined &&
    modifiedAfterMs === undefined &&
    modifiedBeforeMs === undefined &&
    !dirsOnly &&
    !filesOnly;
  if (sort && !keyword && onlySort) plan.filesOnly = true;
  return { ...plan, labels: describe(plan) };
}

/** 是否解析出关键词以外的结构化条件 */
export function hasStructuredFilters(plan: QueryPlan): boolean {
  return (
    plan.extensions.length > 0 ||
    plan.kinds.length > 0 ||
    plan.minSize !== undefined ||
    plan.maxSize !== undefined ||
    plan.modifiedAfterMs !== undefined ||
    plan.modifiedBeforeMs !== undefined ||
    Boolean(plan.dirsOnly) ||
    Boolean(plan.filesOnly) ||
    plan.sort !== undefined
  );
}

/** 生成界面用的条件描述；空数组表示只按关键词检索 */
export function describePlan(plan: QueryPlan): string[] {
  return describe(plan);
}

const AI_KINDS: QueryKind[] = [
  "image",
  "video",
  "audio",
  "document",
  "sheet",
  "slide",
  "archive",
  "code",
  "app",
];

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.round(value);
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed);
  }
  return undefined;
}

/**
 * 解析用户显式触发的 AI 条件解析结果。返回值只包含检索条件，
 * 任何无法校验的字段都会退回本地规则的结果，避免把脏数据传给后端。
 */
export function parseAiFilters(raw: string, fallback: QueryPlan): QueryPlan | null {
  const text = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const record = data as Record<string, unknown>;

  const kinds = Array.isArray(record.kinds)
    ? record.kinds.filter((value): value is QueryKind =>
        typeof value === "string" && AI_KINDS.includes(value as QueryKind),
      )
    : fallback.kinds;
  const extensions = Array.isArray(record.extensions)
    ? record.extensions
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim().replace(/^\./, "").toLowerCase())
        .filter(Boolean)
    : fallback.extensions;
  const keyword =
    typeof record.keyword === "string" && record.keyword.trim() !== ""
      ? record.keyword.trim()
      : fallback.keyword;

  const minSize = asNumber(record.minSize) ?? fallback.minSize;
  const maxSize = asNumber(record.maxSize) ?? fallback.maxSize;
  const modifiedAfterMs = asNumber(record.modifiedAfterMs) ?? fallback.modifiedAfterMs;
  const modifiedBeforeMs = asNumber(record.modifiedBeforeMs) ?? fallback.modifiedBeforeMs;
  const dirsOnly =
    typeof record.dirsOnly === "boolean" ? record.dirsOnly : fallback.dirsOnly;
  const filesOnly =
    typeof record.filesOnly === "boolean" ? record.filesOnly : fallback.filesOnly;
  const sort: QuerySort | undefined =
    record.sort === "size" || record.sort === "modified" ? record.sort : fallback.sort;

  const plan: Omit<QueryPlan, "labels"> = {
    keyword,
    extensions,
    kinds,
    ...(minSize ? { minSize } : {}),
    ...(maxSize ? { maxSize } : {}),
    ...(modifiedAfterMs ? { modifiedAfterMs } : {}),
    ...(modifiedBeforeMs ? { modifiedBeforeMs } : {}),
    ...(dirsOnly ? { dirsOnly } : {}),
    ...(filesOnly ? { filesOnly } : {}),
    ...(sort ? { sort } : {}),
  };
  return { ...plan, labels: describe(plan) };
}

export { formatSizeLabel };
