import { useCallback, useEffect, useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowUp,
  ChevronRight,
  CornerDownRight,
  Files,
  FolderOpen,
  HardDrive,
  Layers,
  LayoutGrid,
  Pause,
  Play,
  RefreshCw,
  Shapes,
  Square,
  TrendingUp,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import { RealStoragePanel } from "@/components/RealStoragePanel";
import { chartTooltip, EChart, type ChartEventParams } from "@/components/charts";
import { Badge, Button, CustomSelect, EmptyState, Panel, PanelHeader } from "@/components/ui";
import { AnimatedNumber } from "@/motion";
import { formatBytes, formatNumber } from "@/lib/format";
import { categoryMeta } from "@/lib/fileCategory";
import { useChartColors } from "@/hooks/useResolvedTheme";
import { useVolumes, useDeviceStore } from "@/store/devices";
import { useAnalysisStore } from "@/store/analysis";
import { isDesktop, revealPath, type AnalyzeChild, type ScanFileEntry } from "@/services/system";
import { toast } from "@/store/app";

function withAlpha(hex: string, alpha: number): string {
  const value = hex.replace("#", "");
  if (value.length !== 6) return hex;
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

function formatDate(ms: number): string {
  if (!ms) return "—";
  const date = new Date(ms);
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

interface TreemapNode {
  name: string;
  value: number;
  path: string;
  isDir: boolean;
  sizeText: string;
  countText: string;
  label: { color: string };
  itemStyle: { color: string };
}

export default function Space() {
  const volumes = useVolumes();
  const refreshVolumes = useDeviceStore((state) => state.refresh);
  const root = useAnalysisStore((state) => state.root);
  const stack = useAnalysisStore((state) => state.stack);
  const progress = useAnalysisStore((state) => state.progress);
  const taskId = useAnalysisStore((state) => state.taskId);
  const paused = useAnalysisStore((state) => state.paused);
  const error = useAnalysisStore((state) => state.error);
  const analyze = useAnalysisStore((state) => state.analyze);
  const drill = useAnalysisStore((state) => state.drill);
  const back = useAnalysisStore((state) => state.back);
  const cancel = useAnalysisStore((state) => state.cancel);
  const togglePause = useAnalysisStore((state) => state.togglePause);
  const colors = useChartColors();

  const [selected, setSelected] = useState("");
  const current = stack[stack.length - 1] ?? null;
  const busy = taskId !== null;
  const drilled = stack.length > 1;

  useEffect(() => {
    if (isDesktop && volumes.length === 0) void refreshVolumes();
  }, [volumes.length, refreshVolumes]);

  useEffect(() => {
    if (selected || volumes.length === 0) return;
    const ready = volumes.find((volume) => volume.ready && volume.kind !== "cdrom");
    if (ready) setSelected(ready.mount);
  }, [selected, volumes]);

  useEffect(() => {
    if (error) toast("空间分析失败", error, "danger");
  }, [error]);

  const volumeOptions = useMemo(
    () =>
      volumes.map((volume) => ({
        value: volume.mount,
        label: `${volume.name} (${volume.mount.replace(/\\$/, "")})`,
        subtitle: volume.ready
          ? `${formatBytes(volume.usedBytes)} / ${formatBytes(volume.totalBytes)}`
          : "未就绪",
        disabled: !volume.ready,
      })),
    [volumes],
  );

  const startSelected = useCallback(() => {
    if (!selected || busy) return;
    void analyze(selected);
  }, [analyze, busy, selected]);

  const chooseDirectory = useCallback(async () => {
    if (!isDesktop || busy) return;
    const picked = await open({ directory: true, multiple: false, title: "选择要分析的目录（只读）" });
    if (typeof picked === "string") void analyze(picked);
  }, [analyze, busy]);

  const reanalyze = useCallback(() => {
    if (!root || busy) return;
    void analyze(root);
  }, [analyze, busy, root]);

  const locate = useCallback(async (path: string) => {
    try {
      await revealPath(path);
    } catch (reason) {
      toast("无法定位该文件", reason instanceof Error ? reason.message : String(reason), "danger");
    }
  }, []);

  const enterDirectory = useCallback(
    (path: string) => {
      if (busy) return;
      void drill(path);
    },
    [busy, drill],
  );

  // 面包屑：以分析根目录为基准，展示逐层进入的相对路径
  const crumbs = useMemo(() => {
    if (!root || !current) return [];
    const base = root.replace(/[\\/]+$/, "");
    if (current.root === base) return [];
    return current.root
      .slice(base.length)
      .split(/[\\/]/)
      .filter(Boolean);
  }, [current, root]);

  const treemapOption = useMemo(() => {
    if (!current) return {};
    const nodes: TreemapNode[] = current.children
      .filter((child) => child.bytes > 0)
      .sort((a, b) => b.bytes - a.bytes)
      .map((child, index) => {
        const alpha = Math.max(0.32, 0.86 - index * 0.05);
        return {
          name: child.name,
          value: child.bytes,
          path: child.path,
          isDir: child.isDir,
          sizeText: formatBytes(child.bytes),
          countText: child.isDir ? `${formatNumber(child.files)} 个文件` : "文件",
          label: { color: alpha >= 0.52 ? "#FFFFFF" : colors.dark ? "#F4F4F5" : "#18181B" },
          itemStyle: { color: withAlpha(colors.brand, alpha) },
        };
      });

    return {
      tooltip: {
        ...chartTooltip(colors.dark),
        formatter: (params: unknown) => {
          const entry = (Array.isArray(params) ? params[0] : params) as
            | { name?: string; value?: number; data?: Partial<TreemapNode> }
            | undefined;
          const data = entry?.data;
          const name = entry?.name || data?.name || data?.path;
          if (!name) return "";
          const bytes = Number(data?.value ?? entry?.value ?? 0);
          const size = data?.sizeText ?? (bytes > 0 ? formatBytes(bytes) : "");
          if (!size) return name;
          const count = data?.countText;
          return count ? `${name}<br/>${size} · ${count}` : `${name}<br/>${size}`;
        },
      },
      series: [
        {
          type: "treemap",
          width: "100%",
          height: "100%",
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          label: {
            show: true,
            position: "insideTopLeft",
            fontSize: 10.5,
            lineHeight: 14,
            formatter: (params: unknown) => {
              const node = params as { name?: string; data?: TreemapNode };
              return `${node.name ?? ""}\n${node.data?.sizeText ?? ""}`;
            },
          },
          itemStyle: {
            borderColor: colors.panel,
            borderWidth: 1,
            gapWidth: 1,
          },
          data: nodes,
        },
      ],
    };
  }, [colors, current]);

  const treemapEvents = useMemo(
    () => ({
      click: (params: ChartEventParams) => {
        const node = params.data as { path?: string; isDir?: boolean } | undefined;
        if (!node?.path) return;
        if (node.isDir) enterDirectory(node.path);
        else void locate(node.path);
      },
    }),
    [enterDirectory, locate],
  );

  const topDirectories = useMemo(() => {
    if (!current) return [];
    return current.children
      .filter((child) => child.isDir && child.path)
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 8);
  }, [current]);

  const topFiles = useMemo(() => (current ? current.largest.slice(0, 8) : []), [current]);

  const categoryRows = useMemo(() => {
    if (!current) return [];
    return current.categories.filter((item) => item.bytes > 0);
  }, [current]);

  const maxDepthBytes = useMemo(() => {
    if (!current) return 0;
    return current.depths.reduce((max, item) => Math.max(max, item.bytes), 0);
  }, [current]);

  const renderDirectoryRow = (child: AnalyzeChild) => (
    <div
      key={child.path}
      className="group flex items-center gap-3 border-b border-line-soft px-4 py-2 last:border-b-0 hover:bg-hover"
    >
      <button
        type="button"
        onClick={() => enterDirectory(child.path)}
        disabled={busy}
        className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:opacity-50"
      >
        <CornerDownRight className="size-3.5 shrink-0 text-ink-3" />
        <span className="truncate text-[12.5px] text-ink">{child.name}</span>
        <span className="shrink-0 text-[11px] text-ink-3">{formatNumber(child.files)} 个文件</span>
      </button>
      <span className="shrink-0 text-[12px] tabular-nums text-ink-2">{formatBytes(child.bytes)}</span>
      <Button
        size="sm"
        variant="ghost"
        className="opacity-0 group-hover:opacity-100"
        icon={<FolderOpen />}
        onClick={() => void locate(child.path)}
      >
        定位
      </Button>
    </div>
  );

  const renderFileRow = (file: ScanFileEntry) => (
    <div
      key={file.path}
      className="group flex items-center gap-3 border-b border-line-soft px-4 py-2 last:border-b-0 hover:bg-hover"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Files className="size-3.5 shrink-0 text-ink-3" />
        <span className="truncate text-[12.5px] text-ink">{file.name}</span>
        <span className="shrink-0 text-[11px] text-ink-3">{formatDate(file.modifiedMs)}</span>
      </div>
      <span className="shrink-0 text-[12px] tabular-nums text-ink-2">{formatBytes(file.sizeBytes)}</span>
      <Button
        size="sm"
        variant="ghost"
        className="opacity-0 group-hover:opacity-100"
        icon={<FolderOpen />}
        onClick={() => void locate(file.path)}
      >
        定位
      </Button>
    </div>
  );

  if (!isDesktop) {
    return (
      <div className="space-y-3.5">
        <PageHeader
          title="空间分析"
          subtitle="查看空间占用结构，定位占用最大的目录与大文件。"
          actions={<Badge tone="warning">未接入</Badge>}
        />
        <Panel>
          <EmptyState
            icon={<LayoutGrid />}
            title="需要桌面端运行"
            description="空间分析通过 Rust 只读遍历真实磁盘，浏览器预览不提供目录数据，也不会用演示数据代替。"
          />
        </Panel>
        <RealStoragePanel />
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="空间分析"
        subtitle="真实只读遍历：目录聚合、类型分布、大文件与层级占用。"
        actions={
          <>
            <Badge tone={current ? "success" : "neutral"} dot>
              {current ? "真实数据" : "等待扫描"}
            </Badge>
            {busy ? (
              <>
                <Button size="sm" variant="outline" icon={paused ? <Play /> : <Pause />} onClick={() => void togglePause()}>
                  {paused ? "继续" : "暂停"}
                </Button>
                <Button size="sm" variant="outline" icon={<Square />} onClick={() => void cancel()}>
                  取消
                </Button>
              </>
            ) : (
              <>
                <CustomSelect
                  size="sm"
                  value={selected}
                  onChange={setSelected}
                  options={volumeOptions}
                  placeholder="选择卷"
                  ariaLabel="选择要分析的卷"
                  className="w-[190px]"
                  emptyText="未检测到可用卷"
                  disabled={volumeOptions.length === 0}
                />
                <Button
                  size="sm"
                  variant="brand"
                  icon={<LayoutGrid />}
                  onClick={startSelected}
                  disabled={!selected}
                >
                  分析所选卷
                </Button>
                <Button size="sm" variant="outline" icon={<FolderOpen />} onClick={() => void chooseDirectory()}>
                  选择目录
                </Button>
                {current ? (
                  <Button size="sm" variant="ghost" icon={<RefreshCw />} onClick={reanalyze}>
                    重新分析
                  </Button>
                ) : null}
              </>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="flex flex-col xl:col-span-8">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <LayoutGrid className="size-3.5 text-ink-3" />
                磁盘空间矩形树图
              </span>
            }
            subtitle={
              current
                ? "面积代表逻辑大小 · 点击目录块进入下一层，点击文件块在资源管理器中定位"
                : "面积代表占用空间 · 需要先执行一次只读分析"
            }
            actions={
              <>
                {drilled ? (
                  <Button size="sm" variant="ghost" icon={<ArrowUp />} onClick={back} disabled={busy}>
                    返回上级
                  </Button>
                ) : null}
                <Badge tone={busy ? "brand" : current ? "success" : "warning"}>
                  {busy ? "分析中" : current ? (current.cancelled ? "已取消（部分结果）" : "已完成") : "等待扫描"}
                </Badge>
              </>
            }
          />

          {current ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line-soft px-4 py-2 text-[11.5px] text-ink-3">
              <span className="font-medium text-ink-2">{baseName(current.root)}</span>
              {crumbs.map((segment) => (
                <span key={segment} className="flex items-center gap-1">
                  <ChevronRight className="size-3" />
                  <span className="text-ink-2">{segment}</span>
                </span>
              ))}
              <span className="ml-auto min-w-0 max-w-full truncate font-mono text-[11px] text-ink-3">
                {current.root}
              </span>
            </div>
          ) : null}

          {busy && progress ? (
            <div className="flex items-center gap-3 border-t border-line-soft bg-panel-alt/60 px-4 py-2 text-[11.5px] text-ink-2">
              <span className="flex size-2 shrink-0 animate-pulse rounded-full bg-brand" />
              <span className="shrink-0 tabular-nums">
                <AnimatedNumber value={progress.scannedFiles} format={(value) => formatNumber(Math.round(value))} /> 个文件 ·{" "}
                <AnimatedNumber value={progress.scannedDirs} format={(value) => formatNumber(Math.round(value))} /> 个目录 ·{" "}
                {formatBytes(progress.totalBytes)}
              </span>
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-3">{progress.currentPath}</span>
              {progress.errors > 0 ? <Badge tone="warning">{progress.errors} 项跳过</Badge> : null}
            </div>
          ) : null}

          <div className="border-t border-line-soft">
            {current ? (
              <>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-line-soft px-4 py-2.5 lg:grid-cols-5">
                  <div>
                    <div className="text-[11px] text-ink-3">逻辑大小</div>
                    <div className="text-[13px] font-medium tabular-nums text-ink">{formatBytes(current.totalBytes)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-ink-3">实际占用</div>
                    <div className="text-[13px] font-medium tabular-nums text-ink">{formatBytes(current.allocatedBytes)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-ink-3">文件 / 目录</div>
                    <div className="text-[13px] font-medium tabular-nums text-ink">
                      {formatNumber(current.fileCount)} / {formatNumber(current.dirCount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-ink-3">硬链接去重</div>
                    <div className="text-[13px] font-medium tabular-nums text-ink">
                      {current.hardlinkSkipped > 0 ? `已跳过 ${formatNumber(current.hardlinkSkipped)} 个` : "无重复硬链接"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-ink-3">耗时 / 跳过</div>
                    <div className="text-[13px] font-medium tabular-nums text-ink">
                      {(current.elapsedMs / 1000).toFixed(1)}s / {current.errors.length}
                    </div>
                  </div>
                </div>
                {current.children.some((child) => child.bytes > 0) ? (
                  <EChart option={treemapOption} onEvents={treemapEvents} height={288} />
                ) : (
                  <EmptyState
                    icon={<LayoutGrid />}
                    title="该目录没有可统计的文件"
                    description="分析已完成，但目录内没有文件或全部被跳过（权限不足 / 重解析点）。"
                  />
                )}
              </>
            ) : (
              <EmptyState
                icon={<LayoutGrid />}
                title="尚未执行空间分析"
                description="选择一个卷或目录后执行只读遍历。分析过程不修改任何文件，也不跟随符号链接与目录联接点。"
                action={
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="brand" icon={<HardDrive />} onClick={startSelected} disabled={!selected}>
                      分析所选卷
                    </Button>
                    <Button size="sm" variant="outline" icon={<FolderOpen />} onClick={() => void chooseDirectory()}>
                      选择目录
                    </Button>
                  </div>
                }
              />
            )}
          </div>
        </Panel>

        <Panel className="flex flex-col xl:col-span-4">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <Shapes className="size-3.5 text-ink-3" />
                分类明细
              </span>
            }
            subtitle="按扩展名归类 · 由 Rust 后端汇总"
            actions={<Badge tone={categoryRows.length ? "success" : "warning"}>{categoryRows.length ? "真实数据" : "等待扫描"}</Badge>}
          />
          <div className="flex-1 border-t border-line-soft">
            {categoryRows.length ? (
              <div className="divide-y divide-line-soft">
                {categoryRows.map((item) => {
                  const meta = categoryMeta(item.id);
                  const ratio = current && current.totalBytes > 0 ? item.bytes / current.totalBytes : 0;
                  return (
                    <div key={item.id} className="px-4 py-2.5">
                      <div className="flex items-center justify-between gap-2 text-[12.5px]">
                        <span className="font-medium text-ink">{meta.label}</span>
                        <span className="tabular-nums text-ink-2">{formatBytes(item.bytes)}</span>
                      </div>
                      <div className="mt-1.5 h-[3px] overflow-hidden rounded-full bg-line-soft">
                        <div
                          className="h-full rounded-full bg-brand transition-[width] duration-200"
                          style={{ width: `${Math.max(1.5, ratio * 100)}%` }}
                        />
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-ink-3">
                        <span className="truncate">
                          {item.topExtensions.length ? item.topExtensions.join(" · ") : meta.description}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {formatNumber(item.files)} 个 · {(ratio * 100).toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                icon={<Shapes />}
                title="暂无分类统计"
                description="完成一次空间分析后，这里按真实扩展名汇总占用与文件数量。"
              />
            )}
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
            subtitle="当前层级的直接子目录 · 按占用排序"
            actions={<Badge tone={topDirectories.length ? "success" : "warning"}>{topDirectories.length ? "真实数据" : "等待扫描"}</Badge>}
          />
          <div className="border-t border-line-soft">
            {topDirectories.length ? (
              topDirectories.map(renderDirectoryRow)
            ) : (
              <EmptyState
                icon={<FolderOpen />}
                title="暂无目录排行"
                description="分析完成后，这里按真实占用列出当前目录下的子目录排行。"
              />
            )}
          </div>
        </Panel>

        <Panel className="xl:col-span-5">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <Files className="size-3.5 text-ink-3" />
                最大的单个文件
              </span>
            }
            subtitle="当前目录范围内逻辑大小前 8 个文件"
            actions={<Badge tone={topFiles.length ? "success" : "warning"}>{topFiles.length ? "真实数据" : "等待扫描"}</Badge>}
          />
          <div className="border-t border-line-soft">
            {topFiles.length ? (
              topFiles.map(renderFileRow)
            ) : (
              <EmptyState
                icon={<Files />}
                title="暂无大文件记录"
                description="分析完成后，这里展示真实文件大小与修改时间。"
              />
            )}
          </div>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="xl:col-span-8">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <Layers className="size-3.5 text-ink-3" />
                目录层级占用
              </span>
            }
            subtitle="按所在层级汇总文件占用 · 8 层及更深合并统计"
            actions={<Badge tone={current ? "success" : "warning"}>{current ? "真实数据" : "等待扫描"}</Badge>}
          />
          <div className="border-t border-line-soft">
            {current && current.depths.length ? (
              <div className="divide-y divide-line-soft">
                {current.depths.map((item) => {
                  const ratio = maxDepthBytes > 0 ? item.bytes / maxDepthBytes : 0;
                  return (
                    <div key={item.depth} className="flex items-center gap-3 px-4 py-2">
                      <span className="w-[72px] shrink-0 text-[12px] text-ink-2">
                        {item.depth >= 8 ? "第 8 层及更深" : `第 ${item.depth} 层`}
                      </span>
                      <div className="h-[4px] flex-1 overflow-hidden rounded-full bg-line-soft">
                        <div
                          className="h-full rounded-full bg-brand"
                          style={{ width: `${Math.max(1.5, ratio * 100)}%` }}
                        />
                      </div>
                      <span className="w-[76px] shrink-0 text-right text-[12px] tabular-nums text-ink-2">
                        {formatBytes(item.bytes)}
                      </span>
                      <span className="w-[74px] shrink-0 text-right text-[11px] tabular-nums text-ink-3">
                        {formatNumber(item.files)} 个
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                icon={<Layers />}
                title="暂无层级占用"
                description="完成空间分析后，这里按目录层级展示真实占用分布。"
              />
            )}
          </div>
        </Panel>

        <Panel className="xl:col-span-4">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <TrendingUp className="size-3.5 text-ink-3" />
                存储空间增长趋势
              </span>
            }
            subtitle="需要历史容量快照与文件活动记录"
            actions={<Badge tone="warning">未接入</Badge>}
          />
          <div className="border-t border-line-soft">
            <EmptyState
              icon={<TrendingUp />}
              title="暂不生成趋势曲线"
              description="趋势需要按时间保存的真实容量与文件变更记录，目前尚未接入；不会用推算值或过去 30 天的虚构数据填充。"
            />
          </div>
        </Panel>
      </div>

      <RealStoragePanel />
    </div>
  );
}
