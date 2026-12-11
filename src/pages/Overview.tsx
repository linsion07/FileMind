import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  History,
  RefreshCw,
  ScanLine,
  Search,
  Sparkles,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  Panel,
  PanelHeader,
  Progress,
  Segmented,
  TextInput,
} from "@/components/ui";
import { ActivityHeatmap } from "@/components/charts";
import type { Metric } from "@/data/types";
import { cn } from "@/lib/utils";
import { isDesktop, listVolumes, type VolumeInfo } from "@/services/system";
import { toast, useAppStore } from "@/store/app";

type MetricTone = Metric["deltaTone"];

interface MetricCellData {
  id: string;
  label: string;
  value: string;
  unit: string;
  delta: string;
  deltaTone: MetricTone;
  note: string;
}

export default function Overview() {
  const navigate = useAppStore((state) => state.navigate);
  const askAssistant = useAppStore((state) => state.askAssistant);
  const [range, setRange] = useState<"7d" | "30d" | "90d">("30d");
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [lastRead, setLastRead] = useState("—");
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

  const capacity = useMemo(() => {
    const local = volumes.filter(
      (volume) => volume.ready && volume.totalBytes > 0 && volume.kind === "local",
    );
    if (local.length === 0) return null;
    const totalBytes = local.reduce((sum, volume) => sum + volume.totalBytes, 0);
    const usedBytes = local.reduce((sum, volume) => sum + volume.usedBytes, 0);
    return {
      labels: local.map((volume) => volume.mount).join(" + "),
      totalGB: totalBytes / 1024 ** 3,
      usedGB: usedBytes / 1024 ** 3,
      freeGB: (totalBytes - usedBytes) / 1024 ** 3,
      percent: totalBytes > 0 ? (usedBytes / totalBytes) * 100 : 0,
    };
  }, [volumes]);

  const metrics: MetricCellData[] = [
    {
      id: "capacity",
      label: "已用空间",
      value: capacity ? capacity.usedGB.toFixed(1) : "—",
      unit: capacity ? "GB" : "",
      delta: capacity ? "真实读取" : "未接入",
      deltaTone: capacity ? "positive" : "flat",
      note: capacity
        ? `共 ${capacity.totalGB.toFixed(1)} GB · 已使用 ${capacity.percent.toFixed(1)}% · 可用 ${capacity.freeGB.toFixed(1)} GB`
        : "桌面版读取真实卷后显示",
    },
    {
      id: "new-files",
      label: "新增文件数量",
      value: "—",
      unit: "个",
      delta: "",
      deltaTone: "flat",
      note: "索引建立后可用",
    },
    {
      id: "cleanable",
      label: "潜在可清理空间",
      value: "—",
      unit: "GB",
      delta: "",
      deltaTone: "flat",
      note: "运行缓存扫描后显示",
    },
    {
      id: "duplicates",
      label: "重复文件占用",
      value: "—",
      unit: "GB",
      delta: "",
      deltaTone: "flat",
      note: "尚未接入",
    },
  ];

  const refresh = () => {
    if (refreshing) return;
    if (!isDesktop) {
      toast("浏览器预览模式", "真实磁盘容量仅在桌面版可读取，请使用 npm run tauri dev。", "warning");
      return;
    }
    setRefreshing(true);
    listVolumes()
      .then((next) => {
        setVolumes(next);
        setLastRead("刚刚");
        toast("容量已刷新", "已重新读取真实磁盘卷容量。", "success");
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
    const keyword = query.trim();
    navigate("files");
    if (keyword) {
      toast("尚未接入全文检索", `文件索引建立后才能检索「${keyword}」，当前可先浏览目录。`, "warning");
    }
    setQuery("");
  };

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="存储概览"
        subtitle="容量来自真实卷枚举；文件索引、活动统计与分析建议尚未接入。"
        demo={false}
        actions={
          <>
            <Badge tone={capacity ? "success" : "warning"} dot>
              {capacity ? "真实数据" : "未接入"}
            </Badge>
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
            <IconButton label="刷新容量数据" icon={<RefreshCw className={refreshing ? "animate-spin" : undefined} />} onClick={refresh} />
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
        <span>上次读取：{lastRead} · 本地索引尚未建立</span>
        <span className="hidden sm:block">
          容量指标来自真实磁盘；活动统计、最近变化与分析建议需接入本地索引。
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
            actions={<Badge tone="warning">未接入</Badge>}
          />
          <div className="px-4 pb-3">
            <ActivityHeatmap range={range} />
          </div>
          <div className="mt-auto grid grid-cols-3 border-t border-line-soft">
            <MiniStat label="工作日占比" value="—" note="索引建立后可用" />
            <MiniStat label="活动高峰" value="—" note="索引建立后可用" divider />
            <MiniStat label="活跃文件" value="—" note="索引建立后可用" divider />
          </div>
        </Panel>

        <Panel className="flex flex-col xl:col-span-4">
          <PanelHeader
            title="磁盘容量"
            subtitle={capacity ? `本机磁盘 ${capacity.labels} 真实合计` : "未检测到可用的本机卷"}
            actions={
              <div className="flex items-center gap-1.5">
                <Badge tone={capacity ? "success" : "warning"} dot>
                  {capacity ? "真实数据" : "未接入"}
                </Badge>
                {capacity ? (
                  <Badge tone={capacity.percent > 80 ? "warning" : "neutral"}>
                    {capacity.percent.toFixed(1)}%
                  </Badge>
                ) : null}
              </div>
            }
          />
          <div className="px-4">
            {capacity ? (
              <>
                <div className="flex items-baseline justify-between">
                  <div className="flex items-baseline gap-1.5">
                    <span className="num text-[26px] font-semibold leading-8 tracking-[-0.02em] text-ink">
                      {capacity.usedGB.toFixed(1)}
                    </span>
                    <span className="text-xs text-ink-3">GB / {capacity.totalGB.toFixed(1)} GB</span>
                  </div>
                  <span className="text-[10.5px] text-ink-3">可用 {capacity.freeGB.toFixed(1)} GB</span>
                </div>
                <Progress value={capacity.percent} height={7} className="mt-2.5" />
              </>
            ) : (
              <div className="rounded-[7px] border border-line bg-panel-alt px-3 py-3 text-[11px] leading-relaxed text-ink-3">
                未读取到可用卷。请在桌面版中运行以获取真实容量，或检查磁盘是否已连接。
              </div>
            )}

            <div className="mt-4 mb-2 flex items-center justify-between">
              <span className="text-[11px] font-medium text-ink-2">文件类型分布</span>
              <button
                type="button"
                onClick={() => navigate("space")}
                className="text-[10.5px] text-ink-3 transition-colors hover:text-ink"
              >
                空间分析
              </button>
            </div>
            <div className="mb-3 rounded-[7px] border border-line bg-panel-alt px-3 py-4 text-center text-[11px] leading-relaxed text-ink-3">
              尚未接入真实索引
              <div className="mt-1 text-[10.5px]">
                在空间分析页选择目录完成只读扫描后，可按扩展名统计占用。
              </div>
            </div>
          </div>
        </Panel>
      </div>

      {/* Recent + AI */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="xl:col-span-8">
          <PanelHeader
            title="最近文件变化"
            subtitle="需要本地索引记录新增、修改与删除事件"
            actions={
              <>
                <Badge tone="warning">未接入</Badge>
                <Button variant="ghost" size="sm" onClick={() => navigate("activity")}>
                  全部动态
                  <ArrowRight className="size-3" />
                </Button>
              </>
            }
          />
          <EmptyState
            icon={<History />}
            title="尚未接入文件变化记录"
            description="本地索引建立后，这里会列出近期新增、修改、移动与删除的文件。"
          />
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
            subtitle="需要索引结果与模型分析后才能生成建议"
            actions={<Badge tone="warning">未接入</Badge>}
          />
          <EmptyState
            icon={<Sparkles />}
            title="尚未生成存储分析"
            description="接入本地索引后，可基于目录占用、重复文件与增长趋势生成建议。"
          />
          <div className="mt-auto border-t border-line-soft p-2">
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

function MetricCell({ metric, first }: { metric: MetricCellData; first: boolean }) {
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
      </div>
      <div className="mt-2 flex items-baseline gap-1">
        <span className="num text-[30px] font-semibold leading-9 tracking-[-0.025em] text-ink">{metric.value}</span>
        {metric.unit ? <span className="text-[11.5px] text-ink-3">{metric.unit}</span> : null}
        {metric.delta ? (
          <span
            className={cn(
              "ml-1 inline-flex items-center gap-0.5 text-[10.5px] font-medium",
              metric.deltaTone === "positive" ? "text-success" : "text-ink-3",
            )}
          >
            {metric.deltaTone === "up" ? (
              <ArrowUpRight className="size-3" />
            ) : metric.deltaTone === "down" ? (
              <ArrowDownRight className="size-3" />
            ) : null}
            {metric.delta}
          </span>
        ) : null}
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
