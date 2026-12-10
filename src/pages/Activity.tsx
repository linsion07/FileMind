import { useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { Download, Search } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { Badge, Button, Panel, PanelHeader, Segmented, TextInput } from "@/components/ui";
import { EChart, chartTooltip } from "@/components/charts";
import { FileGlyph } from "@/components/fileIcons";
import { activityEvents, trend14, trend30, type ChangeType } from "@/data/mock";
import { useChartColors } from "@/hooks/useResolvedTheme";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toast } from "@/store/app";

const filters: Array<{ value: ChangeType | "全部"; label: string }> = [
  { value: "全部", label: "全部" },
  { value: "新增", label: "新增" },
  { value: "修改", label: "修改" },
  { value: "移动", label: "移动" },
  { value: "删除", label: "删除" },
  { value: "下载", label: "下载" },
];

const actionTone: Record<ChangeType, "success" | "brand" | "neutral" | "danger" | "warning"> = {
  新增: "success",
  修改: "brand",
  移动: "neutral",
  删除: "danger",
  下载: "warning",
};

export default function ActivityPage() {
  const colors = useChartColors();
  const [range, setRange] = useState<"14d" | "30d">("14d");
  const [filter, setFilter] = useState<ChangeType | "全部">("全部");
  const [query, setQuery] = useState("");

  const points = range === "14d" ? trend14 : trend30;

  const option = useMemo<EChartsOption>(() => {
    const unit = 100;
    const max = Math.max(...points.map((point) => point.files));
    const rows = Math.ceil(max / unit);
    const dots = points.flatMap((point, x) =>
      Array.from({ length: Math.round(point.files / unit) }, (_, dot) => [x, (dot + 1) * unit]),
    );

    return {
      animationDuration: 380,
      animationEasing: "cubicOut",
      grid: { left: 6, right: 6, top: 12, bottom: 20, containLabel: true },
      tooltip: {
        ...chartTooltip(colors.dark),
        trigger: "axis",
        axisPointer: { type: "none" },
        formatter: (params) => {
          const first = Array.isArray(params) ? params[0] : params;
          const point = points[first.dataIndex as number];
          if (!point) return "";
          return `<div style="font-weight:600">${point.label}</div><div style="opacity:.65;margin-top:2px">${point.files.toLocaleString("zh-CN")} 个文件变化 · ${point.bytesGB.toFixed(1)} GB</div>`;
        },
      },
      xAxis: {
        type: "category",
        data: points.map((point) => point.label),
        axisLine: { lineStyle: { color: colors.grid } },
        axisTick: { show: false },
        axisLabel: {
          color: colors.muted,
          fontSize: 10,
          interval: range === "14d" ? 1 : 4,
          margin: 10,
        },
      },
      yAxis: {
        type: "value",
        max: rows * unit + unit,
        show: false,
      },
      series: [
        {
          type: "bar",
          data: points.map((point) => point.files),
          barWidth: 22,
          itemStyle: { color: "transparent" },
          emphasis: { disabled: true },
          silent: false,
        },
        {
          type: "scatter",
          data: dots,
          symbolSize: 7,
          silent: true,
          itemStyle: { color: colors.brand, opacity: 0.82 },
        },
      ],
    };
  }, [points, colors, range]);

  const filtered = activityEvents.filter((event) => {
    const matchesType = filter === "全部" || event.action === filter;
    const q = query.trim().toLowerCase();
    const matchesQuery = !q || event.name.toLowerCase().includes(q) || event.app.toLowerCase().includes(q);
    return matchesType && matchesQuery;
  });

  const typeBreakdown = [
    { label: "修改", value: 9120 },
    { label: "新增", value: 5482 },
    { label: "下载", value: 2008 },
    { label: "移动", value: 1284 },
    { label: "删除", value: 842 },
  ];
  const maxType = Math.max(...typeBreakdown.map((item) => item.value));

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="文件动态"
        subtitle="追踪文件的创建、修改、移动与删除记录。"
        actions={
          <>
            <Button variant="outline" icon={<Download />} onClick={() => toast("演示操作", "导出功能尚未连接真实数据源。")}>
              导出记录
            </Button>
            <Segmented
              value={range}
              onChange={setRange}
              options={[
                { value: "14d", label: "14 天" },
                { value: "30d", label: "30 天" },
              ]}
            />
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="xl:col-span-8">
          <PanelHeader
            title="文件变更趋势"
            subtitle="每个圆点代表 100 个文件变更"
            actions={<Badge tone="neutral">近 {range === "14d" ? "14" : "30"} 天</Badge>}
          />
          <div className="px-3 pb-2">
            <EChart option={option} height={230} />
          </div>
          <div className="flex items-center gap-4 border-t border-line-soft px-4 py-2 text-[10.5px] text-ink-3">
            <span className="flex items-center gap-1.5">
              <span className="size-[6px] rounded-full bg-brand" />
              文件变更次数
            </span>
            <span className="ml-auto">悬停查看每日明细</span>
          </div>
        </Panel>

        <Panel className="xl:col-span-4">
          <PanelHeader title="变更类型构成" subtitle="近 30 天统计" />
          <div className="space-y-2 px-4 pb-3">
            {typeBreakdown.map((item) => (
              <div key={item.label}>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="text-ink-2">{item.label}</span>
                  <span className="num text-ink-3">{item.value.toLocaleString("zh-CN")}</span>
                </div>
                <div className="h-[5px] overflow-hidden rounded-full bg-line-soft">
                  <div
                    className="h-full rounded-full bg-brand/80 transition-[width] duration-300"
                    style={{ width: `${(item.value / maxType) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="border-t border-line-soft px-4 py-3">
            <div className="mb-2 text-[10px] font-medium tracking-wide text-ink-3">设备来源</div>
            {[
              { label: "本地磁盘 D:", value: "48%", width: "48%" },
              { label: "本地磁盘 C:", value: "42%", width: "42%" },
              { label: "NAS 设备", value: "10%", width: "10%" },
            ].map((device) => (
              <div key={device.label} className="flex items-center gap-2 py-1 text-[11px]">
                <span className="w-[82px] shrink-0 text-ink-2">{device.label}</span>
                <div className="h-[4px] flex-1 overflow-hidden rounded-full bg-line-soft">
                  <div className="h-full rounded-full bg-ink-3" style={{ width: device.width }} />
                </div>
                <span className="num w-8 text-right text-[10px] text-ink-3">{device.value}</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <div className="flex flex-wrap items-center gap-1">
            {filters.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => setFilter(item.value)}
                className={cn(
                  "h-6 rounded-[5px] px-2 text-[11px] transition-colors duration-150",
                  filter === item.value
                    ? "bg-active font-medium text-ink"
                    : "text-ink-2 hover:bg-hover hover:text-ink",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
            <TextInput
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索文件名或应用"
              className="h-7 w-[180px] pl-8 text-[11.5px]"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse">
            <thead>
              <tr className="border-b border-line-soft bg-panel-alt/60 text-[10.5px] text-ink-3">
                <th className="px-4 py-1.5 text-left font-medium">文件</th>
                <th className="px-3 py-1.5 text-left font-medium">动作</th>
                <th className="px-3 py-1.5 text-left font-medium">应用</th>
                <th className="px-3 py-1.5 text-left font-medium">设备</th>
                <th className="px-3 py-1.5 text-right font-medium">大小</th>
                <th className="px-4 py-1.5 text-right font-medium">时间</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((event) => (
                <tr key={event.id} className="hover-row border-b border-line-soft last:border-0">
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2.5">
                      <FileGlyph kind={event.kind} size={26} />
                      <div className="min-w-0">
                        <div className="truncate text-[12px] text-ink">{event.name}</div>
                        <div className="text-[10px] text-ink-3">文件内容指纹已记录</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={actionTone[event.action]} className="h-[18px] text-[10px]">
                      {event.action}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-[11.5px] text-ink-2">{event.app}</td>
                  <td className="num px-3 py-2 text-[11px] text-ink-3">{event.device}</td>
                  <td className="num px-3 py-2 text-right text-[11.5px] text-ink-2">
                    {formatBytes(event.sizeMB * 1024 * 1024)}
                  </td>
                  <td className="px-4 py-2 text-right text-[10.5px] text-ink-3">
                    <span className="num">{event.time}</span>
                    <span className="ml-1.5">{event.date}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-[12px] text-ink-3">没有符合条件的文件动态</div>
        ) : null}
        <div className="flex items-center justify-between border-t border-line px-4 py-2 text-[10.5px] text-ink-3">
          <span>显示 {filtered.length} 条 · 共 18,736 条记录</span>
          <span>演示数据 · 仅保留最近 30 天</span>
        </div>
      </Panel>
    </div>
  );
}
