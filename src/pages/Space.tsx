import { useMemo, useState, type ReactNode } from "react";
import type { EChartsOption } from "echarts";
import { Archive, ArrowRight, FolderOpen, HardDrive, Server, TrendingUp, Usb } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { RealStoragePanel } from "@/components/RealStoragePanel";
import { Badge, Button, CustomSelect, Panel, PanelHeader, Segmented } from "@/components/ui";
import { EChart, chartTooltip } from "@/components/charts";
import { FileGlyph } from "@/components/fileIcons";
import { useChartTheme } from "@/components/charts";
import {
  categories,
  devices,
  largestFiles,
  largestFolders,
  localTotalGB,
  localUsedGB,
  spaceTree,
} from "@/data/mock";
import { formatGB } from "@/lib/format";
import { AnimatedNumber } from "@/motion";
import { cn } from "@/lib/utils";
import { toast, useAppStore } from "@/store/app";

export default function Space() {
  const navigate = useAppStore((state) => state.navigate);
  const colors = useChartTheme();
  const [device, setDevice] = useState("local");
  const [range, setRange] = useState<"30d" | "90d" | "1y">("30d");
  const [focus, setFocus] = useState<string | null>(null);

  const deviceOptions = useMemo(() => {
    const external = devices.find((entry) => entry.id === "external");
    const nas = devices.find((entry) => entry.id === "nas");
    return [
      {
        value: "local",
        label: "本机磁盘 C: + D:",
        subtitle: `合计 ${localTotalGB} GB · NTFS`,
        icon: <HardDrive />,
      },
      {
        value: "external",
        label: "外部存储 E:",
        subtitle: external ? `${external.totalGB} GB · ${external.fileSystem}` : undefined,
        icon: <Usb />,
      },
      {
        value: "nas",
        label: "NAS 设备",
        subtitle: nas ? `${nas.totalGB} GB · ${nas.fileSystem}` : undefined,
        icon: <Server />,
      },
    ];
  }, []);

  const option = useMemo<EChartsOption>(() => {
    const data = spaceTree.map((node) => ({
      name: node.name,
      value: node.value,
      itemStyle: { color: node.color, borderColor: colors.panel, borderWidth: 2, gapWidth: 2 },
      children: node.children?.map((child) => ({
        name: child.name,
        value: child.value,
        itemStyle: { color: child.color, borderColor: colors.panel, borderWidth: 1.5, gapWidth: 1.5 },
      })),
    }));
    return {
      tooltip: {
        ...chartTooltip(colors.dark),
        formatter: (params: unknown) => {
          const item = params as { name: string; value: number; treePathInfo?: { name: string }[] };
          const parent = item.treePathInfo?.length && item.treePathInfo.length > 1 ? item.treePathInfo[item.treePathInfo.length - 2]?.name : "";
          const suffix = parent && parent !== "根节点" ? `${parent} / ` : "";
          return `${suffix}${item.name}<br/><b>${Number(item.value).toFixed(1)} GB</b>`;
        },
      },
      series: [
        {
          type: "treemap",
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          width: "100%",
          height: "100%",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          label: {
            show: true,
            color: "#FFFFFF",
            fontSize: 11,
            fontWeight: 500,
            formatter: (params: unknown) => {
              const item = params as { name: string; value: number };
              return item.value >= 24 ? `${item.name}\n${item.value.toFixed(0)} GB` : "";
            },
          },
          upperLabel: { show: false },
          itemStyle: { borderRadius: 2 },
          levels: [
            { itemStyle: { borderWidth: 0, gapWidth: 0 } },
            { itemStyle: { borderWidth: 2, gapWidth: 2 } },
            { itemStyle: { borderWidth: 1.5, gapWidth: 1.5 } },
          ],
          data,
        },
      ],
    };
  }, [colors]);

  const growth = range === "30d" ? 6.8 : range === "90d" ? 18.4 : 42.6;
  const focusCategory = categories.find((category) => category.id === focus) ?? categories[0];

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="空间分析"
        subtitle="查看空间占用结构，定位增长最快的目录与大文件。"
        actions={
          <>
            <CustomSelect<string>
              value={device}
              onChange={setDevice}
              ariaLabel="选择设备"
              className="min-w-[172px]"
              minMenuWidth={196}
              options={deviceOptions}
            />
            <Segmented
              value={range}
              onChange={setRange}
              options={[
                { value: "30d", label: "30 天" },
                { value: "90d", label: "90 天" },
                { value: "1y", label: "1 年" },
              ]}
              size="sm"
            />
            <Button
              variant="outline"
              icon={<Archive />}
              onClick={() => toast("已创建模拟归档任务", "建议归档的文件将迁移至 NAS，演示环境不会执行。", "success")}
            >
              归档建议
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="已用空间" value={localUsedGB.toFixed(1)} unit="GB" note="本机磁盘合计" />
        <Stat label="最大目录" value="186.4" unit="GB" note="AppData · 应用数据" />
        <Stat
          label={`近 ${range === "30d" ? "30 天" : range === "90d" ? "90 天" : "1 年"}增长`}
          value={<AnimatedNumber value={growth} format={(next) => `+${next.toFixed(1)}`} />}
          unit="GB"
          note="主要由媒体与缓存贡献"
        />
        <Stat label="可归档空间" value="76.3" unit="GB" note="建议迁移至 NAS" />
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="flex flex-col xl:col-span-8">
          <PanelHeader
            title="磁盘空间矩形树图"
            subtitle="面积代表占用空间 · 点击分类查看明细"
            actions={<Badge tone="neutral">{spaceTree.length} 类 · 演示数据</Badge>}
          />
          <div className="h-[330px] px-3 pb-3">
            <EChart option={option} height={318} />
          </div>
          <div className="grid grid-cols-2 border-t border-line-soft sm:grid-cols-4">
            {categories.slice(0, 4).map((category, index) => (
              <button
                key={category.id}
                type="button"
                onClick={() => setFocus(category.id)}
                className={cn(
                  "px-4 py-2.5 text-left transition-colors hover:bg-hover",
                  index > 0 && "sm:border-l sm:border-line-soft",
                )}
              >
                <div className="flex items-center gap-1.5">
                  <span className="size-[7px] rounded-[2px]" style={{ background: category.color }} />
                  <span className="text-[11px] text-ink-2">{category.name}</span>
                </div>
                <div className="num mt-0.5 text-[13px] font-medium text-ink">{category.sizeGB.toFixed(1)} GB</div>
              </button>
            ))}
          </div>
        </Panel>

        <Panel className="flex flex-col xl:col-span-4">
          <PanelHeader
            title="分类明细"
            subtitle={`${focusCategory.name} · ${focusCategory.count.toLocaleString("en-US")} 个文件`}
            actions={
              <Button size="sm" variant="ghost" onClick={() => navigate("files")}>
                浏览
                <ArrowRight className="size-3" />
              </Button>
            }
          />
          <div className="px-4">
            <div className="flex items-baseline gap-1.5">
              <span className="num text-[26px] font-semibold leading-8 tracking-[-0.02em] text-ink">
                <AnimatedNumber value={focusCategory.sizeGB} format={(next) => next.toFixed(1)} />
              </span>
              <span className="text-xs text-ink-3">
                GB · 占已用{" "}
                <AnimatedNumber
                  value={(focusCategory.sizeGB / localUsedGB) * 100}
                  format={(next) => next.toFixed(1)}
                />
                %
              </span>
            </div>
            <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-line-soft">
              <div
                className="h-full rounded-full transition-[width] duration-[var(--motion-smooth)] ease-[var(--motion-ease-standard)]"
                style={{
                  width: `${(focusCategory.sizeGB / localUsedGB) * 100}%`,
                  background: focusCategory.color,
                }}
              />
            </div>
          </div>
          <div className="mt-3 flex-1 divide-y divide-line-soft border-t border-line-soft">
            {categories.map((category) => (
              <button
                key={category.id}
                type="button"
                onClick={() => setFocus(category.id)}
                className={cn(
                  "flex w-full items-center gap-2.5 px-4 py-[7px] text-left transition-colors duration-100",
                  focus === category.id || (!focus && category.id === "video") ? "bg-active" : "hover:bg-hover",
                )}
              >
                <span className="size-[7px] shrink-0 rounded-[2px]" style={{ background: category.color }} />
                <span className="flex-1 text-[11.5px] text-ink-2">{category.name}</span>
                <span className="num text-[11px] text-ink-3">{category.count.toLocaleString("en-US")} 个</span>
                <span className="num w-[58px] text-right text-[11.5px] font-medium text-ink">
                  {category.sizeGB.toFixed(1)} GB
                </span>
              </button>
            ))}
          </div>
          <div className="border-t border-line-soft p-2">
            <Button
              variant="outline"
              className="w-full justify-between"
              onClick={() => navigate("duplicates")}
            >
              <span className="flex items-center gap-1.5">
                <TrendingUp className="size-3.5 text-ink-3" />
                查看重复与冗余文件
              </span>
              <ArrowRight className="size-3.5 text-ink-3" />
            </Button>
          </div>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="xl:col-span-7">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <FolderOpen className="size-3.5 text-ink-3" />
                占用最大的目录
              </span>
            }
            subtitle="按目录汇总，含最近 30 天变化"
            actions={<Badge tone="neutral">{largestFolders.length} 个目录</Badge>}
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse">
              <thead>
                <tr className="border-y border-line-soft bg-panel-alt/60 text-[10.5px] text-ink-3">
                  <th className="px-4 py-1.5 text-left font-medium">目录</th>
                  <th className="px-3 py-1.5 text-left font-medium">类别</th>
                  <th className="px-3 py-1.5 text-right font-medium">文件数</th>
                  <th className="px-3 py-1.5 text-right font-medium">大小</th>
                  <th className="px-4 py-1.5 text-right font-medium">变化</th>
                </tr>
              </thead>
              <tbody>
                {largestFolders.map((folder) => (
                  <tr key={folder.path} className="hover-row border-b border-line-soft last:border-0">
                    <td className="px-4 py-1.5">
                      <div className="text-[12px] text-ink">{folder.name}</div>
                      <div className="truncate text-[10px] text-ink-3">{folder.path}</div>
                    </td>
                    <td className="px-3 py-1.5">
                      <Badge tone="neutral" className="h-[18px] text-[10px]">
                        {folder.category}
                      </Badge>
                    </td>
                    <td className="num px-3 py-1.5 text-right text-[11px] text-ink-2">
                      {folder.files.toLocaleString("en-US")}
                    </td>
                    <td className="num px-3 py-1.5 text-right text-[11.5px] text-ink">{folder.sizeGB.toFixed(1)} GB</td>
                    <td
                      className={cn(
                        "num px-4 py-1.5 text-right text-[11px]",
                        folder.delta.startsWith("+") ? "text-warning" : folder.delta.startsWith("−") ? "text-success" : "text-ink-3",
                      )}
                    >
                      {folder.delta}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel className="xl:col-span-5">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <HardDrive className="size-3.5 text-ink-3" />
                最大的单个文件
              </span>
            }
            subtitle="超过 500 MB 且长期未访问的文件优先显示"
            actions={<Badge tone="neutral">{largestFiles.length} 个</Badge>}
          />
          <div className="divide-y divide-line-soft border-t border-line-soft">
            {largestFiles.map((file) => (
              <div key={file.id} className="flex items-center gap-2.5 px-4 py-2">
                <FileGlyph kind={file.kind} size={26} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] text-ink">{file.name}</div>
                  <div className="truncate text-[10px] text-ink-3">{file.path}</div>
                </div>
                <div className="text-right">
                  <div className="num text-[11.5px] font-medium text-ink">{formatGB(file.sizeGB)}</div>
                  <div className="text-[10px] text-ink-3">{file.lastUsed}</div>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <RealStoragePanel />
    </div>
  );
}

function Stat({ label, value, unit, note }: { label: string; value: ReactNode; unit: string; note: string }) {
  return (
    <Panel className="px-4 py-3">
      <div className="text-[11.5px] text-ink-2">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1">
        <span className="num text-[24px] font-semibold leading-7 tracking-[-0.02em] text-ink">{value}</span>
        {unit ? <span className="text-[11px] text-ink-3">{unit}</span> : null}
      </div>
      <div className="mt-0.5 text-[10.5px] text-ink-3">{note}</div>
    </Panel>
  );
}
