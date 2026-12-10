import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  RefreshCw,
  ScanLine,
  Search,
  Sparkles,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import {
  Badge,
  Button,
  IconButton,
  Panel,
  PanelHeader,
  Progress,
  Segmented,
  Skeleton,
  TextInput,
} from "@/components/ui";
import { ActivityHeatmap, SegmentedBar, Sparkline } from "@/components/charts";
import { FileGlyph } from "@/components/fileIcons";
import {
  aiSuggestions,
  categories,
  localTotalGB,
  localUsedGB,
  localUsedPercent,
  overviewMetrics,
  recentChanges,
  type ChangeType,
  type Metric,
} from "@/data/mock";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isDesktop, listVolumes, type VolumeInfo } from "@/services/system";
import { toast, useAppStore } from "@/store/app";

const changeTones: Record<ChangeType, "success" | "brand" | "neutral" | "danger" | "warning"> = {
  新增: "success",
  修改: "brand",
  移动: "neutral",
  删除: "danger",
  下载: "warning",
};

const severityColor = {
  high: "var(--c-danger)",
  medium: "var(--c-warning)",
  low: "var(--c-ink-3)",
};

export default function Overview() {
  const navigate = useAppStore((state) => state.navigate);
  const askAssistant = useAppStore((state) => state.askAssistant);
  const [range, setRange] = useState<"7d" | "30d" | "90d">("30d");
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [lastScan, setLastScan] = useState("今天 14:32");
  const [volumes, setVolumes] = useState<VolumeInfo[]>([]);

  useEffect(() => {
    if (!isDesktop) return;
    let alive = true;
    listVolumes()
      .then((next) => {
        if (alive) setVolumes(next);
      })
      .catch(() => {
        if (alive) setVolumes([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  const realCapacity = useMemo(() => {
    const local = volumes.filter(
      (volume) => volume.ready && volume.totalBytes > 0 && volume.kind === "local",
    );
    if (local.length === 0) return null;
    const totalBytes = local.reduce((sum, volume) => sum + volume.totalBytes, 0);
    const usedBytes = local.reduce((sum, volume) => sum + volume.usedBytes, 0);
    return {
      labels: local.map((volume) => volume.id).join(" + "),
      totalGB: totalBytes / 1024 ** 3,
      usedGB: usedBytes / 1024 ** 3,
      freeGB: (totalBytes - usedBytes) / 1024 ** 3,
      percent: totalBytes > 0 ? (usedBytes / totalBytes) * 100 : 0,
    };
  }, [volumes]);

  const metrics = useMemo(() => {
    if (!realCapacity) return overviewMetrics;
    return overviewMetrics.map((metric, index) =>
      index === 0
        ? {
            ...metric,
            value: realCapacity.usedGB.toFixed(1),
            note: `共 ${realCapacity.totalGB.toFixed(1)} GB · 已使用 ${realCapacity.percent.toFixed(0)}% · 真实数据`,
            delta: "真实读取",
            deltaTone: "positive" as const,
          }
        : metric,
    );
  }, [realCapacity]);

  const capTotal = realCapacity ? realCapacity.totalGB : localTotalGB;
  const capUsed = realCapacity ? realCapacity.usedGB : localUsedGB;
  const capFree = realCapacity ? realCapacity.freeGB : localTotalGB - localUsedGB;
  const capPercent = realCapacity ? realCapacity.percent : localUsedPercent;

  const refresh = () => {
    if (refreshing) return;
    if (!isDesktop) {
      setRefreshing(true);
      window.setTimeout(() => {
        setRefreshing(false);
        setLastScan("刚刚");
        toast("数据已刷新", "已重新读取本机索引的演示快照。", "success");
      }, 750);
      return;
    }
    setRefreshing(true);
    listVolumes()
      .then((next) => {
        setVolumes(next);
        setLastScan("刚刚");
        toast("容量已刷新", "已读取真实磁盘容量数据。", "success");
      })
      .catch((error: unknown) => {
        toast("刷新失败", error instanceof Error ? error.message : String(error), "danger");
      })
      .finally(() => setRefreshing(false));
  };

  const scan = () => {
    navigate("space");
    toast(
      "真实扫描在空间分析页",
      "选择目录后由 Rust 后端只读扫描，支持暂停与取消。",
    );
  };

  const search = () => {
    if (!query.trim()) {
      navigate("files");
      return;
    }
    navigate("files");
    toast("已跳转到文件管理", `正在演示检索「${query.trim()}」。`);
    setQuery("");
  };

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="存储概览"
        subtitle="实时了解你的文件、磁盘空间与存储健康状态。"
        actions={
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
              <TextInput
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") search();
                }}
                placeholder="搜索文件或建议"
                className="w-[190px] pl-8"
                aria-label="搜索文件"
              />
            </div>
            <IconButton label="刷新数据" icon={<RefreshCw className={refreshing ? "animate-spin" : undefined} />} onClick={refresh} />
            <Button variant="outline" icon={<ScanLine />} onClick={scan}>
              扫描磁盘
            </Button>
            <Segmented
              value={range}
              onChange={setRange}
              options={[
                { value: "7d", label: "7 天" },
                { value: "30d", label: "30 天" },
                { value: "90d", label: "90 天" },
              ]}
            />
          </>
        }
      />

      <div className="flex items-center justify-between text-[10.5px] text-ink-3">
        <span>
          上次扫描：{lastScan} · 索引 208,426 个文件
          <span className="ml-1 text-ink-3/80">（演示）</span>
        </span>
        <span className="hidden sm:block">
          容量指标来自真实磁盘；热力图、最近变化与 AI 建议仍为演示数据。
        </span>
      </div>

      {/* Metric strip */}
      <Panel className="relative overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
          {metrics.map((metric, index) => (
            <MetricCell key={metric.id} metric={metric} first={index === 0} />
          ))}
        </div>
      </Panel>

      {/* Heatmap + capacity */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="flex flex-col xl:col-span-8">
          <PanelHeader
            title="文件活动热力图"
            subtitle={`按星期与时段统计 · ${range === "7d" ? "近 7 天" : range === "90d" ? "近 90 天" : "近 30 天"}`}
            actions={<Badge tone="neutral">18,736 次活动</Badge>}
          />
          <div className="px-4 pb-3">
            <ActivityHeatmap range={range} />
            <HourlyBars />
          </div>
          <div className="mt-auto grid grid-cols-3 border-t border-line-soft">
            <MiniStat label="工作日占比" value="78.4%" note="周一至周五" />
            <MiniStat label="活动高峰" value="10:00–12:00" note="周二最活跃" divider />
            <MiniStat label="活跃文件" value="4,820" note="近 30 天修改" divider />
          </div>
        </Panel>

        <Panel className="flex flex-col xl:col-span-4">
          <PanelHeader
            title="磁盘容量"
            subtitle={
              realCapacity
                ? `本机磁盘 ${realCapacity.labels} 真实合计`
                : "本机磁盘 C: 与 D: 的合计占用（演示数据）"
            }
            actions={
              <div className="flex items-center gap-1.5">
                <Badge tone={realCapacity ? "success" : "neutral"} dot>
                  {realCapacity ? "真实数据" : "演示数据"}
                </Badge>
                <Badge tone={capPercent > 80 ? "warning" : "neutral"}>{capPercent.toFixed(1)}%</Badge>
              </div>
            }
          />
          <div className="px-4">
            <div className="flex items-baseline justify-between">
              <div className="flex items-baseline gap-1.5">
                <span className="num text-[26px] font-semibold leading-8 tracking-[-0.02em] text-ink">
                  {capUsed.toFixed(1)}
                </span>
                <span className="text-xs text-ink-3">GB / {capTotal.toFixed(1)} GB</span>
              </div>
              <span className="text-[10.5px] text-ink-3">可用 {capFree.toFixed(1)} GB</span>
            </div>
            <Progress value={capPercent} height={7} className="mt-2.5" />
            <div className="mt-4 mb-2 flex items-center justify-between">
              <span className="text-[11px] font-medium text-ink-2">
                文件类型分布
                <span className="ml-1 text-[10px] font-normal text-ink-3">演示 · 尚未接入真实索引</span>
              </span>
              <button
                type="button"
                onClick={() => navigate("space")}
                className="text-[10.5px] text-ink-3 transition-colors hover:text-ink"
              >
                空间分析
              </button>
            </div>
            <SegmentedBar
              height={7}
              segments={categories.slice(0, 6).map((category) => ({
                label: category.name,
                value: category.sizeGB,
                color: category.color,
              }))}
            />
            <div className="mt-3 space-y-0.5 pb-3">
              {categories.slice(0, 5).map((category) => (
                <div key={category.id} className="flex h-[27px] items-center gap-2">
                  <span className="size-[7px] shrink-0 rounded-[2px]" style={{ background: category.color }} />
                  <span className="flex-1 text-[11.5px] text-ink-2">{category.name}</span>
                  <span className="num text-[11px] text-ink-3">{category.sizeGB.toFixed(1)} GB</span>
                  <span className="num w-10 text-right text-[11px] font-medium text-ink">
                    {((category.sizeGB / localUsedGB) * 100).toFixed(1)}%
                  </span>
                </div>
              ))}
              <button
                type="button"
                onClick={() => navigate("space")}
                className="flex h-7 w-full items-center justify-between rounded-[5px] px-1 text-[10.5px] text-ink-3 transition-colors hover:bg-hover hover:text-ink"
              >
                <span>查看全部 7 类文件</span>
                <ArrowRight className="size-3" />
              </button>
            </div>
          </div>
        </Panel>
      </div>

      {/* Recent + AI */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="xl:col-span-8">
          <PanelHeader
            title="最近文件变化"
            subtitle="本机与已连接设备中的最新变更"
            actions={
              <Button variant="ghost" size="sm" onClick={() => navigate("activity")}>
                全部动态
                <ArrowRight className="size-3" />
              </Button>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse">
              <thead>
                <tr className="border-y border-line-soft bg-panel-alt/60 text-[10.5px] text-ink-3">
                  <th className="px-4 py-1.5 text-left font-medium">文件</th>
                  <th className="px-3 py-1.5 text-left font-medium">所属应用</th>
                  <th className="px-3 py-1.5 text-left font-medium">变化</th>
                  <th className="px-3 py-1.5 text-right font-medium">大小</th>
                  <th className="px-4 py-1.5 text-right font-medium">时间</th>
                </tr>
              </thead>
              <tbody>
                {recentChanges.map((change) => (
                  <tr
                    key={change.id}
                    className="hover-row cursor-default border-b border-line-soft last:border-0"
                    onClick={() => navigate("activity")}
                    title={change.path}
                  >
                    <td className="px-4 py-1.5">
                      <div className="flex items-center gap-2.5">
                        <FileGlyph kind={change.kind} size={26} />
                        <div className="min-w-0">
                          <div className="truncate text-[12.5px] text-ink">{change.name}</div>
                          <div className="truncate text-[10px] text-ink-3">{change.path}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-1.5 text-[11.5px] text-ink-2">{change.app}</td>
                    <td className="px-3 py-1.5">
                      <Badge tone={changeTones[change.type]} className="h-[18px] text-[10px]">
                        {change.type}
                      </Badge>
                    </td>
                    <td className="num px-3 py-1.5 text-right text-[11.5px] text-ink-2">
                      {formatBytes(change.sizeMB * 1024 * 1024)}
                    </td>
                    <td className="px-4 py-1.5 text-right text-[11px] text-ink-3">{change.time}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel className="flex flex-col xl:col-span-4">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <span className="flex size-5 items-center justify-center rounded-[5px] bg-brand-soft text-brand">
                  <Sparkles className="size-3" />
                </span>
                AI 存储分析
              </span>
            }
            subtitle="基于本地索引规则生成的建议"
            actions={<Badge tone="neutral">演示模型</Badge>}
          />
          <div className="mx-4 flex items-center justify-between rounded-[7px] border border-line bg-panel-alt px-3 py-2">
            <div>
              <div className="text-[10.5px] text-ink-3">预计可优化</div>
              <div className="mt-0.5 flex items-baseline gap-1">
                <span className="num text-[17px] font-semibold text-ink">33.0</span>
                <span className="text-[10.5px] text-ink-3">GB</span>
              </div>
            </div>
            <div className="flex items-center gap-1 text-[10px] text-success">
              <CheckCircle2 className="size-3" />
              4 项建议
            </div>
          </div>
          <div className="flex-1 px-2 py-1.5">
            {refreshing
              ? Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="space-y-1.5 px-2 py-2">
                    <Skeleton className="h-3 w-2/3" />
                    <Skeleton className="h-2.5 w-full" />
                    <Skeleton className="h-2.5 w-4/5" />
                  </div>
                ))
              : aiSuggestions.map((suggestion) => (
                  <button
                    key={suggestion.id}
                    type="button"
                    onClick={() => navigate(suggestion.route)}
                    className="group flex w-full gap-2.5 rounded-[6px] px-2 py-2 text-left transition-colors duration-150 hover:bg-hover"
                  >
                    <span
                      className="mt-[6px] size-[6px] shrink-0 rounded-full"
                      style={{ background: severityColor[suggestion.severity] }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-[12px] font-medium text-ink">{suggestion.title}</span>
                        <span className="shrink-0 text-[10px] text-ink-3">{suggestion.impact}</span>
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-[1.55] text-ink-2">
                        {suggestion.body}
                      </span>
                    </span>
                  </button>
                ))}
          </div>
          <div className="border-t border-line-soft p-2">
            <Button
              variant="outline"
              className="w-full justify-between"
              onClick={() => {
                askAssistant("生成一份完整的存储体检报告，包含容量、增长、重复文件与归档建议。");
              }}
            >
              <span className="flex items-center gap-1.5">
                <Sparkles className="size-3.5 text-brand" />
                生成存储体检报告
              </span>
              <ArrowRight className="size-3.5 text-ink-3" />
            </Button>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function MetricCell({ metric, first }: { metric: Metric; first: boolean }) {
  return (
    <div
      className={cn(
        "px-4 py-3.5",
        !first && "border-t border-line-soft sm:border-l sm:border-t-0",
        first && "sm:border-t-0",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11.5px] font-medium text-ink-2">{metric.label}</span>
        <span className="-mt-0.5 opacity-80">
          <Sparkline values={metric.spark} />
        </span>
      </div>
      <div className="mt-2 flex items-baseline gap-1">
        <span className="num text-[30px] font-semibold leading-9 tracking-[-0.025em] text-ink">{metric.value}</span>
        <span className="text-[11.5px] text-ink-3">{metric.unit}</span>
        <span
          className={cn(
            "ml-1 inline-flex items-center gap-0.5 text-[10.5px] font-medium",
            metric.deltaTone === "positive" ? "text-success" : "text-ink-3",
          )}
        >
          {metric.deltaTone === "up" ? (
            <ArrowUpRight className="size-3" />
          ) : metric.deltaTone === "positive" ? (
            <ArrowDownRight className="size-3" />
          ) : null}
          {metric.delta}
        </span>
      </div>
      <div className="mt-1 truncate text-[10.5px] text-ink-3">{metric.note}</div>
    </div>
  );
}

function MiniStat({
  label,
  value,
  note,
  divider,
}: {
  label: string;
  value: string;
  note: string;
  divider?: boolean;
}) {
  return (
    <div className={cn("px-4 py-2.5", divider && "border-l border-line-soft")}>
      <div className="text-[10px] text-ink-3">{label}</div>
      <div className="num mt-0.5 text-[13px] font-medium text-ink">{value}</div>
      <div className="text-[10px] text-ink-3">{note}</div>
    </div>
  );
}

function HourlyBars() {
  const values = Array.from({ length: 24 }, (_, hour) => {
    const wave = Math.sin(((hour - 4) / 24) * Math.PI * 2);
    return Math.max(8, Math.round(28 + wave * 18 + ((hour * 13) % 9)));
  });

  return (
    <div className="mt-3 border-t border-line-soft pt-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[10.5px] text-ink-3">分时活动分布</span>
        <span className="text-[10px] text-ink-3">00:00 – 23:59</span>
      </div>
      <div className="mt-1.5 flex h-10 items-end gap-[3px]">
        {values.map((value, hour) => (
          <div
            key={hour}
            className="group relative flex-1 rounded-[2px] bg-brand/25 transition-colors duration-150 hover:bg-brand/60"
            style={{ height: `${value}%` }}
            title={`${String(hour).padStart(2, "0")}:00 · ${value * 4} 次`}
          />
        ))}
      </div>
    </div>
  );
}
