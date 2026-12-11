import { useCallback, useEffect, useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { AlertTriangle, FolderOpen, FolderTree, LayoutGrid, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { Badge, Button, CustomSelect, EmptyState, Panel, PanelHeader, Segmented } from "@/components/ui";
import { formatBytes, formatNumber } from "@/lib/format";
import { CATEGORY_META, CATEGORY_ORDER } from "@/lib/fileCategory";
import { useVolumes, useDeviceStore } from "@/store/devices";
import { useAnalysisStore } from "@/store/analysis";
import { isDesktop, revealPath, type ScanFileEntry } from "@/services/system";
import { toast } from "@/store/app";

function formatDate(ms: number): string {
  if (!ms) return "—";
  const date = new Date(ms);
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export default function Categories() {
  const [view, setView] = useState<"queue" | "rules">("queue");
  const volumes = useVolumes();
  const refreshVolumes = useDeviceStore((state) => state.refresh);
  const root = useAnalysisStore((state) => state.root);
  const stack = useAnalysisStore((state) => state.stack);
  const taskId = useAnalysisStore((state) => state.taskId);
  const analyze = useAnalysisStore((state) => state.analyze);

  const current = stack[stack.length - 1] ?? null;
  const busy = taskId !== null;
  const [selected, setSelected] = useState("");

  useEffect(() => {
    if (isDesktop && volumes.length === 0) void refreshVolumes();
  }, [volumes.length, refreshVolumes]);

  useEffect(() => {
    if (selected || volumes.length === 0) return;
    const ready = volumes.find((volume) => volume.ready && volume.kind !== "cdrom");
    if (ready) setSelected(ready.mount);
  }, [selected, volumes]);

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
    const picked = await open({ directory: true, multiple: false, title: "选择要分类的目录（只读）" });
    if (typeof picked === "string") void analyze(picked);
  }, [analyze, busy]);

  const reanalyze = useCallback(() => {
    if (!root || busy) return;
    void analyze(root);
  }, [analyze, busy, root]);

  const locate = useCallback(async (file: ScanFileEntry) => {
    try {
      await revealPath(file.path);
    } catch (reason) {
      toast("无法定位该文件", reason instanceof Error ? reason.message : String(reason), "danger");
    }
  }, []);

  const stats = useMemo(() => {
    if (!current) return null;
    const classified = current.categories.filter((item) => item.id !== "other");
    const classifiedFiles = classified.reduce((sum, item) => sum + item.files, 0);
    const classifiedBytes = classified.reduce((sum, item) => sum + item.bytes, 0);
    const other = current.categories.find((item) => item.id === "other");
    return {
      totalFiles: current.fileCount,
      classifiedFiles,
      classifiedBytes,
      unclassifiedFiles: other?.files ?? 0,
      unclassifiedBytes: other?.bytes ?? 0,
      coverage: current.fileCount > 0 ? classifiedFiles / current.fileCount : 0,
    };
  }, [current]);

  const byCategory = useMemo(() => {
    const map = new Map<string, { bytes: number; files: number; extensions: string[] }>();
    for (const item of current?.categories ?? []) {
      map.set(item.id, {
        bytes: item.bytes,
        files: item.files,
        extensions: item.topExtensions,
      });
    }
    return map;
  }, [current]);

  if (!isDesktop) {
    return (
      <div className="space-y-3.5">
        <PageHeader
          title="智能分类"
          subtitle="按真实扩展名归类，未识别文件单独列出。"
          actions={<Badge tone="warning">未接入</Badge>}
        />
        <Panel>
          <EmptyState
            icon={<Sparkles />}
            title="需要桌面端运行"
            description="分类依赖 Rust 后端对真实文件的扩展名汇总，浏览器预览不提供数据，也不会用演示数据代替。"
          />
        </Panel>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="智能分类"
        subtitle="Rust 后端按真实扩展名归类，未识别文件单独列出，AI 辅助尚未接入。"
        actions={
          <>
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: "queue", label: "待归类" },
                { value: "rules", label: "分类规则" },
              ]}
              size="sm"
            />
            {busy ? (
              <Badge tone="brand" dot>
                分析中
              </Badge>
            ) : current ? (
              <Badge tone="success" dot>
                真实数据
              </Badge>
            ) : (
              <Badge tone="warning">等待扫描</Badge>
            )}
            <CustomSelect
              size="sm"
              value={selected}
              onChange={setSelected}
              options={volumeOptions}
              placeholder="选择卷"
              ariaLabel="选择要分类的卷"
              className="w-[180px]"
              emptyText="未检测到可用卷"
              disabled={volumeOptions.length === 0 || busy}
            />
            <Button size="sm" variant="brand" icon={<LayoutGrid />} onClick={startSelected} disabled={!selected || busy}>
              分析所选卷
            </Button>
            <Button size="sm" variant="outline" icon={<FolderOpen />} onClick={() => void chooseDirectory()} disabled={busy}>
              选择目录
            </Button>
            {current ? (
              <Button size="sm" variant="ghost" icon={<FolderTree />} onClick={reanalyze} disabled={busy}>
                重新分析
              </Button>
            ) : null}
          </>
        }
      />

      {view === "rules" ? (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
          <Panel className="xl:col-span-8">
            <PanelHeader
              title={
                <span className="flex items-center gap-2">
                  <FolderTree className="size-3.5 text-ink-3" />
                  本地分类规则
                </span>
              }
              subtitle="扩展名白名单在 Rust 后端执行 · 只读，不上传文件内容"
              actions={<Badge tone="success">本机执行</Badge>}
            />
            <div className="grid grid-cols-1 gap-px border-t border-line-soft bg-line-soft sm:grid-cols-2">
              {CATEGORY_ORDER.map((id) => {
                const meta = CATEGORY_META[id];
                const stat = byCategory.get(id);
                return (
                  <div key={id} className="bg-panel px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-medium text-ink">{meta.label}</span>
                      <span className="text-[11px] tabular-nums text-ink-3">
                        {stat ? `${formatNumber(stat.files)} 个 · ${formatBytes(stat.bytes)}` : "尚未分析"}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-ink-3">{meta.description}</div>
                    <div className="mt-1.5 truncate font-mono text-[10.5px] text-ink-3">
                      {stat && stat.extensions.length ? stat.extensions.join(" · ") : "扩展名匹配后归类"}
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>

          <Panel className="xl:col-span-4">
            <PanelHeader
              title={
                <span className="flex items-center gap-2">
                  <Sparkles className="size-3.5 text-ink-3" />
                  AI 辅助分类
                </span>
              }
              subtitle="仅用于本地规则无法判定的文件"
              actions={<Badge tone="warning">未接入</Badge>}
            />
            <div className="border-t border-line-soft">
              <EmptyState
                icon={<Sparkles />}
                title="尚未启用 AI 辅助"
                description="后续版本会将未识别文件的最小元数据交给已配置的模型给出建议，并在发送前展示预览；当前不会把文件内容或索引上传云端。"
              />
            </div>
          </Panel>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
          <Panel className="flex flex-col xl:col-span-8">
            <PanelHeader
              title={
                <span className="flex items-center gap-2">
                  <Sparkles className="size-3.5 text-ink-3" />
                  待归类文件
                </span>
              }
              subtitle={
                current
                  ? `来自 ${current.root} · 未命中本地扩展名规则的文件`
                  : "需要先完成一次只读空间分析"
              }
              actions={
                <Badge tone={current ? "success" : "warning"}>
                  {current ? `${formatNumber(current.unclassified.length)} 个` : "等待扫描"}
                </Badge>
              }
            />
            <div className="flex-1 border-t border-line-soft">
              {current ? (
                current.unclassified.length ? (
                  <div>
                    {current.unclassified.map((file) => (
                      <div
                        key={file.path}
                        className="group flex items-center gap-3 border-b border-line-soft px-4 py-2 last:border-b-0 hover:bg-hover"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[12.5px] text-ink">{file.name}</span>
                            <Badge tone="neutral" className="shrink-0">
                              {file.extension}
                            </Badge>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10.5px] text-ink-3">{file.path}</div>
                        </div>
                        <span className="shrink-0 text-[11px] text-ink-3">{formatDate(file.modifiedMs)}</span>
                        <span className="shrink-0 text-[12px] tabular-nums text-ink-2">
                          {formatBytes(file.sizeBytes)}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="opacity-0 group-hover:opacity-100"
                          icon={<FolderOpen />}
                          onClick={() => void locate(file)}
                        >
                          定位
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={<Sparkles />}
                    title="没有未识别文件"
                    description="本次分析范围内所有文件都命中了本地扩展名规则，或目录中没有文件。"
                  />
                )
              ) : (
                <EmptyState
                  icon={<Sparkles />}
                  title="尚未执行空间分析"
                  description="选择一个卷或目录后执行只读遍历，未命中本地规则的文件会列在这里。"
                  action={
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" variant="brand" icon={<LayoutGrid />} onClick={startSelected} disabled={!selected}>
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
            <div className="border-t border-line-soft px-4 py-2 text-[10.5px] text-ink-3">
              归类建议仅在本机按扩展名规则计算，不上传文件内容；AI 辅助尚未接入。
            </div>
          </Panel>

          <Panel className="flex flex-col xl:col-span-4">
            <PanelHeader
              title={
                <span className="flex items-center gap-2">
                  <FolderTree className="size-3.5 text-ink-3" />
                  分类覆盖
                </span>
              }
              subtitle="已命中规则的文件占比"
              actions={<Badge tone={stats ? "success" : "warning"}>{stats ? "真实数据" : "等待扫描"}</Badge>}
            />
            <div className="flex-1 border-t border-line-soft">
              {stats ? (
                <div className="space-y-3 px-4 py-3">
                  <div>
                    <div className="flex items-center justify-between text-[11.5px] text-ink-3">
                      <span>规则命中率</span>
                      <span className="tabular-nums text-ink-2">{(stats.coverage * 100).toFixed(1)}%</span>
                    </div>
                    <div className="mt-1.5 h-[5px] overflow-hidden rounded-full bg-line-soft">
                      <div
                        className="h-full rounded-full bg-brand"
                        style={{ width: `${Math.max(1.5, stats.coverage * 100)}%` }}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                    <div className="rounded-[6px] border border-line px-2.5 py-2">
                      <div className="text-ink-3">已归类文件</div>
                      <div className="mt-0.5 text-[13px] font-medium tabular-nums text-ink">
                        {formatNumber(stats.classifiedFiles)}
                      </div>
                    </div>
                    <div className="rounded-[6px] border border-line px-2.5 py-2">
                      <div className="text-ink-3">未识别文件</div>
                      <div className="mt-0.5 text-[13px] font-medium tabular-nums text-ink">
                        {formatNumber(stats.unclassifiedFiles)}
                      </div>
                    </div>
                    <div className="rounded-[6px] border border-line px-2.5 py-2">
                      <div className="text-ink-3">已归类占用</div>
                      <div className="mt-0.5 text-[13px] font-medium tabular-nums text-ink">
                        {formatBytes(stats.classifiedBytes)}
                      </div>
                    </div>
                    <div className="rounded-[6px] border border-line px-2.5 py-2">
                      <div className="text-ink-3">未识别占用</div>
                      <div className="mt-0.5 text-[13px] font-medium tabular-nums text-ink">
                        {formatBytes(stats.unclassifiedBytes)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-1.5 rounded-[6px] border border-line bg-panel-alt px-2.5 py-2 text-[10.5px] text-ink-3">
                    <AlertTriangle className="mt-[1px] size-3 shrink-0" />
                    分类仅依据扩展名，不代表文件内容真实用途；移动或清理前请人工确认。
                  </div>
                </div>
              ) : (
                <EmptyState
                  icon={<FolderTree />}
                  title="暂无分类覆盖数据"
                  description="完成一次空间分析后，这里展示规则命中率与未识别文件占用。"
                />
              )}
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
