import type { ChatMessageInput } from "@/services/ai";
import type { CacheGrowthGroup, CacheGrowthReport, CacheGrowthStatus } from "@/services/cleanup";
import { formatBytes } from "@/lib/format";

export const RECENT_CACHE_QUESTION = "最近 24 小时 C 盘有哪些缓存增长？";
export const CACHE_EXPLANATION_QUESTION = "解释这些近期缓存增长，并给出检查建议";

const categoryLabels: Record<CacheGrowthGroup["kind"], string> = {
  "browser-cache": "浏览器缓存",
  "package-cache": "包管理器缓存",
  "app-cache": "应用缓存",
  "user-temp": "用户临时文件",
};

export function describeCacheGrowth({ report, scanning, error }: CacheGrowthStatus): string {
  if (!report?.comparedRoots) {
    return error ?? (scanning
      ? "本机正在扫描已识别的缓存位置。完成首次对比后即可看到增长。"
      : "本机尚未完成两次缓存观察。可以在「缓存清理」点击「立即检查」。");
  }
  const changed = report.groups.filter((group) => group.changes.newFiles + group.changes.grownFiles > 0);
  const totals = report.changes;
  return [
    "以下是 C 盘已比较缓存位置近 24 小时内仍留在原位置的变化。",
    "",
    "新出现 " + totals.newFiles + " 个文件（" + formatBytes(totals.newBytes) +
      "），原有 " + totals.grownFiles + " 个文件增大（+" + formatBytes(totals.grownBytes) + "）。",
    "",
    ...changed.slice(0, 8).map(({ label, changes }) =>
      "- " + label + " · 新出现 " + changes.newFiles + " 个 / 增大 " + changes.grownFiles +
      " 个，共 " + formatBytes(changes.newBytes + changes.grownBytes)),
    ...(changed.length > 8 ? ["更多来源可在「缓存清理」展开查看。"] : []),
    ...(report.skippedRoots ? ["本次有 " + report.skippedRoots + " 个位置未完成读取。"] : []),
    ...(error ? ["本次刷新失败，以上为上次扫描结果。"] : []),
    "",
    "如需清理，请在「缓存清理」打开对应位置的预览，再选择要隔离的文件。",
  ].join("\n");
}

function normalizeScope(path: string): string | null {
  const normalized = path.trim().replace(/\//g, "\\").replace(/\\+/g, "\\").toLowerCase();
  if (!/^[a-z]:\\/.test(normalized) || normalized.split("\\").some((part) => part === ".." || part === ".")) {
    return null;
  }
  return normalized.replace(/\\+$/, "");
}

/** Build the exact payload shown for confirmation using only in-scope category totals. */
export function cacheGrowthModelMessages(report: CacheGrowthReport, allowed: string[]): ChatMessageInput[] | null {
  const scope = allowed.flatMap((value) => {
    const path = normalizeScope(value);
    return path ? [path] : [];
  });
  const totals = new Map<CacheGrowthGroup["kind"], {
    newFiles: number; newBytes: number; grownFiles: number; grownBytes: number;
  }>();
  for (const group of report.groups) {
    if (!Object.hasOwn(categoryLabels, group.kind)) continue;
    for (const root of group.roots) {
      const path = normalizeScope(root.path);
      if (!root.compared || !path || !scope.some((dir) => path === dir || path.startsWith(dir + "\\"))) continue;
      const changes = root.changes;
      if (!changes.newFiles && !changes.grownFiles) continue;
      const total = totals.get(group.kind) ?? { newFiles: 0, newBytes: 0, grownFiles: 0, grownBytes: 0 };
      total.newFiles += changes.newFiles;
      total.newBytes += changes.newBytes;
      total.grownFiles += changes.grownFiles;
      total.grownBytes += changes.grownBytes;
      totals.set(group.kind, total);
    }
  }
  if (!totals.size) return null;
  const lines = Array.from(totals.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([kind, total]) =>
    categoryLabels[kind] + " · 新出现 " + total.newFiles + " 个 / " + total.newBytes +
    " 字节，原有文件增大 " + total.grownFiles + " 个 / " + total.grownBytes + " 字节",
  );
  return [
    {
      role: "system",
      content: [
        "你是 FileMind 的缓存分析助手。仅使用给出的缓存类别和汇总数字。",
        "解释可能原因及如何核实，明确统计无法证明具体原因。说明缓存可能被重新生成。",
        "字节数为文件大小变化。清理资格与预计隔离体积以本机预览为准，隔离后文件仍占用磁盘。不要要求上传文件，也不要给出直接删除的命令。",
      ].join("\n"),
    },
    { role: "user", content: ["近 24 小时内已选观察范围的缓存增长", ...lines, CACHE_EXPLANATION_QUESTION].join("\n") },
  ];
}
