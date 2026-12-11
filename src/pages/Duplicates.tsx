import { useCallback, useEffect, useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Fingerprint,
  FolderOpen,
  FolderSearch,
  Pause,
  Play,
  ShieldCheck,
  Square,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import {
  Badge,
  Button,
  Checkbox,
  CustomSelect,
  Dialog,
  EmptyState,
  IconButton,
  Panel,
  PanelHeader,
  Progress,
} from "@/components/ui";
import { FileGlyph, kindOfExtension } from "@/components/fileIcons";
import { formatBytes, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isDesktop, openPath, revealPath } from "@/services/system";
import { trashPaths } from "@/services/cleanup";
import type { DuplicateGroup } from "@/services/duplicates";
import { toast } from "@/store/app";
import { useDuplicatesStore } from "@/store/duplicates";

const MIN_SIZE_OPTIONS = [
  { value: "1048576", label: "1 MB", subtitle: "推荐：忽略小文件，减少无效比对" },
  { value: "10485760", label: "10 MB", subtitle: "只看较大文件" },
  { value: "104857600", label: "100 MB", subtitle: "只找大体积重复" },
  { value: "1", label: "不限制", subtitle: "包含小文件，比对耗时更长" },
] as const;

function extensionOf(name: string): string {
  const index = name.lastIndexOf(".");
  return index > 0 ? name.slice(index + 1) : "";
}

function formatTime(ms: number): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleString("zh-CN", { hour12: false });
}

interface VisibleGroup {
  group: DuplicateGroup;
  files: DuplicateGroup["files"];
  wastedBytes: number;
}

export default function Duplicates() {
  const root = useDuplicatesStore((state) => state.root);
  const minSize = useDuplicatesStore((state) => state.minSize);
  const taskId = useDuplicatesStore((state) => state.taskId);
  const progress = useDuplicatesStore((state) => state.progress);
  const report = useDuplicatesStore((state) => state.report);
  const paused = useDuplicatesStore((state) => state.paused);
  const error = useDuplicatesStore((state) => state.error);
  const scan = useDuplicatesStore((state) => state.scan);
  const cancel = useDuplicatesStore((state) => state.cancel);
  const togglePause = useDuplicatesStore((state) => state.togglePause);
  const reset = useDuplicatesStore((state) => state.reset);

  const [minSizeDraft, setMinSizeDraft] = useState(String(minSize));
  const [expanded, setExpanded] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [trashing, setTrashing] = useState(false);

  const busy = taskId !== null;

  useEffect(() => {
    setExpanded([]);
    setSelected([]);
    setRemoved([]);
  }, [report?.taskId]);

  const visibleGroups = useMemo<VisibleGroup[]>(() => {
    if (!report) return [];
    const dropped = new Set(removed);
    return report.groups
      .map((group) => {
        const files = group.files.filter((file) => !dropped.has(file.path));
        const wastedBytes = files.slice(1).reduce((sum, file) => sum + file.allocatedBytes, 0);
        return { group, files, wastedBytes };
      })
      .filter((item) => item.files.length > 1);
  }, [report, removed]);

  const visibleStats = useMemo(() => {
    const groups = visibleGroups.length;
    const duplicates = visibleGroups.reduce((sum, item) => sum + (item.files.length - 1), 0);
    const wasted = visibleGroups.reduce((sum, item) => sum + item.wastedBytes, 0);
    return { groups, duplicates, wasted };
  }, [visibleGroups]);

  const selectedBytes = useMemo(() => {
    if (!report) return 0;
    const picked = new Set(selected);
    let total = 0;
    for (const item of visibleGroups) {
      for (const file of item.files) {
        if (picked.has(file.path)) total += file.allocatedBytes;
      }
    }
    return total;
  }, [report, selected, visibleGroups]);

  const chooseDirectory = useCallback(async () => {
    if (!isDesktop) return;
    const picked = await open({
      directory: true,
      multiple: false,
      title: "选择要识别重复文件的目录（只读）",
    });
    if (typeof picked !== "string") return;
    await scan(picked, Number(minSizeDraft));
  }, [minSizeDraft, scan]);

  const toggleGroup = useCallback((hash: string) => {
    setExpanded((prev) => (prev.includes(hash) ? prev.filter((item) => item !== hash) : [...prev, hash]));
  }, []);

  const toggleFile = useCallback((path: string) => {
    setSelected((prev) => (prev.includes(path) ? prev.filter((item) => item !== path) : [...prev, path]));
  }, []);

  /** 保留每组修改时间最早的一份，其余副本加入选择 */
  const selectRedundant = useCallback(() => {
    const next: string[] = [];
    for (const item of visibleGroups) {
      for (const file of item.files.slice(1)) next.push(file.path);
    }
    setSelected(next);
  }, [visibleGroups]);

  const openFile = async (path: string) => {
    try {
      await openPath(path);
    } catch (reason) {
      toast("无法打开文件", reason instanceof Error ? reason.message : String(reason), "danger");
    }
  };

  const reveal = async (path: string) => {
    try {
      await revealPath(path);
    } catch (reason) {
      toast("无法定位文件", reason instanceof Error ? reason.message : String(reason), "danger");
    }
  };

  const confirmMove = async () => {
    if (selected.length === 0) return;
    setTrashing(true);
    try {
      const result = await trashPaths(selected);
      if (result.movedItems > 0) {
        setRemoved((prev) => [...prev, ...selected.filter((path) => !result.failures.some((item) => item.path === path))]);
        setSelected([]);
        toast(
          "已移入隔离区",
          `成功 ${formatNumber(result.movedItems)} 个文件，占用 ${formatBytes(result.quarantinedBytes)}；可在「清理」页恢复。`,
          "success",
        );
      }
      if (result.failedItems > 0) {
        toast("部分文件未移动", `${result.failedItems} 个文件被保护规则拒绝或正被占用。`, "warning");
      }
    } catch (reason) {
      toast("移入隔离区失败", reason instanceof Error ? reason.message : String(reason), "danger");
    } finally {
      setTrashing(false);
      setConfirmOpen(false);
    }
  };

  const percent = progress && progress.totalHashes > 0 ? (progress.hashedFiles / progress.totalHashes) * 100 : 0;

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="重复文件"
        subtitle="按内容指纹（SHA-256）比对，保留一份，其余副本只移入可恢复隔离区。"
        actions={
          isDesktop ? <Badge tone="success">真实读取</Badge> : <Badge tone="warning">需要桌面版</Badge>
        }
      />

      <Panel>
        <PanelHeader
          title={
            <span className="flex items-center gap-2">
              <Fingerprint className="size-3.5 text-ink-3" />
              内容指纹比对
            </span>
          }
          subtitle="先按体积分组，再对候选文件逐字节计算哈希；全程只读，不修改任何文件"
          actions={
            <Badge tone="brand">
              索引方式 directory-walk
            </Badge>
          }
        />
        <div className="flex flex-wrap items-center gap-2 border-t border-line-soft px-4 py-2.5">
          <Button
            size="sm"
            variant="brand"
            icon={<FolderSearch />}
            onClick={() => void chooseDirectory()}
            disabled={!isDesktop || busy}
          >
            {report ? "重新选择目录" : "选择目录并识别"}
          </Button>
          <div className="w-40">
            <CustomSelect
              size="sm"
              value={minSizeDraft}
              onChange={(value) => setMinSizeDraft(value)}
              options={MIN_SIZE_OPTIONS.map((option) => ({
                value: option.value,
                label: option.label,
                subtitle: option.subtitle,
              }))}
              ariaLabel="最小文件体积"
              disabled={busy}
            />
          </div>
          {busy ? (
            <>
              <Button size="sm" variant="outline" icon={paused ? <Play /> : <Pause />} onClick={() => void togglePause()}>
                {paused ? "继续" : "暂停"}
              </Button>
              <Button size="sm" variant="outline" icon={<Square />} onClick={() => void cancel()}>
                取消
              </Button>
            </>
          ) : null}
          {report || error ? (
            <Button size="sm" variant="ghost" onClick={() => reset()}>
              清空结果
            </Button>
          ) : null}
          <span className="ml-auto flex items-center gap-1.5 text-[11px] text-ink-3">
            <ShieldCheck className="size-3.5" />
            只读比对 · 不修改任何文件
          </span>
        </div>

        {root ? (
          <div className="truncate border-t border-line-soft px-4 py-2 text-[11px] text-ink-3">
            识别范围：<span className="text-ink-2">{root}</span>
          </div>
        ) : null}

        {error ? (
          <div className="border-t border-line-soft px-4 py-3 text-[12px] text-danger">{error}</div>
        ) : null}

        {progress ? (
          <div className="border-t border-line-soft px-4 py-3">
            <Progress value={percent} tone={paused ? "warning" : "brand"} className="h-1.5" />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-2">
              <span>
                已读取 <span className="num text-ink">{formatNumber(progress.scannedFiles)}</span> 个文件 · 待比对{" "}
                <span className="num text-ink">{formatNumber(progress.candidateFiles)}</span> · 已比对{" "}
                <span className="num text-ink">{formatNumber(progress.hashedFiles)}</span>
              </span>
              <span>
                {formatNumber(progress.groupsFound)} 组 · 可回收{" "}
                <span className="num text-ink">{formatBytes(progress.wastedBytes)}</span>
              </span>
            </div>
            <div className="mt-1 truncate text-[10.5px] text-ink-3">{progress.currentPath}</div>
            {paused ? <div className="mt-1 text-[10.5px] text-warning">已暂停，点击「继续」恢复比对。</div> : null}
            {progress.errors > 0 ? (
              <div className="mt-1 text-[10.5px] text-warning">无法读取项：{progress.errors}（已跳过）</div>
            ) : null}
          </div>
        ) : null}

        {report && !busy ? (
          <div className="border-t border-line-soft px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-2">
              <Badge tone={report.cancelled ? "warning" : "success"}>
                {report.cancelled ? "识别已取消（部分结果）" : "识别完成"}
              </Badge>
              <span className="text-ink-3">
                读取 {formatNumber(report.scannedFiles)} 个文件 · 比对 {formatNumber(report.hashedFiles)} 个 · 用时{" "}
                {(report.elapsedMs / 1000).toFixed(1)}s
              </span>
              {report.truncated ? <Badge tone="warning">结果最多展示 300 组</Badge> : null}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div>
                <div className="text-[10.5px] text-ink-3">重复组</div>
                <div className="num text-[15px] text-ink">{formatNumber(visibleStats.groups)}</div>
              </div>
              <div>
                <div className="text-[10.5px] text-ink-3">冗余副本</div>
                <div className="num text-[15px] text-ink">{formatNumber(visibleStats.duplicates)}</div>
              </div>
              <div>
                <div className="text-[10.5px] text-ink-3">可回收空间</div>
                <div className="num text-[15px] text-ink">{formatBytes(visibleStats.wasted)}</div>
              </div>
              <div>
                <div className="text-[10.5px] text-ink-3">已比对内容</div>
                <div className="num text-[15px] text-ink">{formatBytes(report.hashedBytes)}</div>
              </div>
            </div>
            {report.errors.length > 0 ? (
              <div className="mt-2 truncate text-[10.5px] text-warning">
                无法读取 {report.errors.length} 项（已跳过），例如 {report.errors[0].path}
              </div>
            ) : null}
          </div>
        ) : null}
      </Panel>

      <Panel className="flex flex-col">
        <PanelHeader
          title={
            <span className="flex items-center gap-2">
              <Copy className="size-3.5 text-ink-3" />
              重复文件组
            </span>
          }
          subtitle="每组默认建议保留修改时间最早的一份；移除副本只移入隔离区"
          actions={
            <>
              <Badge tone="neutral">{formatNumber(visibleStats.groups)} 组</Badge>
              <Button
                size="sm"
                variant="ghost"
                onClick={selectRedundant}
                disabled={visibleStats.groups === 0}
              >
                选中多余副本
              </Button>
            </>
          }
        />
        <div className="flex-1 border-t border-line-soft">
          {!isDesktop ? (
            <EmptyState
              icon={<Copy />}
              title="需要 FileMind 桌面版"
              description="重复文件识别由 Rust 后端读取真实文件内容，浏览器预览环境不提供替代数据。"
            />
          ) : visibleGroups.length === 0 && !busy ? (
            <EmptyState
              icon={<Copy />}
              title={report ? "没有发现内容相同的文件" : "尚未识别重复文件"}
              description={
                report
                  ? "当前范围内的文件内容均不同，或小于所选体积阈值。可缩小目录范围或降低阈值后重新识别。"
                  : "选择一个目录后，先按体积分组，再逐字节计算 SHA-256；只有内容完全一致才算重复。"
              }
              action={
                <Button size="sm" variant="outline" icon={<FolderSearch />} onClick={() => void chooseDirectory()}>
                  选择目录并识别
                </Button>
              }
            />
          ) : (
            <div className="divide-y divide-line-soft">
              {visibleGroups.map((item) => {
                const { group, files, wastedBytes } = item;
                const open = expanded.includes(group.hash);
                const redundant = files.slice(1).filter((file) => selected.includes(file.path)).length;
                return (
                  <div key={group.hash}>
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.hash)}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors duration-150 hover:bg-hover"
                    >
                      {open ? (
                        <ChevronDown className="size-3.5 shrink-0 text-ink-3" />
                      ) : (
                        <ChevronRight className="size-3.5 shrink-0 text-ink-3" />
                      )}
                      <FileGlyph kind={kindOfExtension(extensionOf(files[0].name))} size={24} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12.5px] text-ink">{files[0].name}</div>
                        <div className="truncate text-[10.5px] text-ink-3">
                          指纹 {group.hash.slice(0, 12)}… · 单个 {formatBytes(group.sizeBytes)} · {formatTime(files[0].modifiedMs)}
                        </div>
                      </div>
                      {redundant > 0 ? <Badge tone="brand">已选 {redundant}</Badge> : null}
                      <Badge tone="neutral">{group.count} 份</Badge>
                      <div className="w-32 text-right text-[11px]">
                        <div className="num text-ink">{formatBytes(wastedBytes)}</div>
                        <div className="text-[10px] text-ink-3">冗余占用</div>
                      </div>
                    </button>
                    {open ? (
                      <div className="border-t border-line-soft bg-panel-alt/40">
                        {files.map((file, index) => {
                          const checked = selected.includes(file.path);
                          return (
                            <div key={file.path} className="flex items-center gap-2.5 px-4 py-2">
                              <Checkbox
                                checked={checked}
                                onChange={() => toggleFile(file.path)}
                                label={`选择 ${file.name}`}
                              />
                              <div className="w-4 shrink-0 text-[10.5px] text-ink-3">#{index + 1}</div>
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[12px] text-ink">{file.path}</div>
                                <div className="truncate text-[10.5px] text-ink-3">
                                  {formatBytes(file.sizeBytes)} · 占用 {formatBytes(file.allocatedBytes)} · 修改于{" "}
                                  {formatTime(file.modifiedMs)}
                                </div>
                              </div>
                              {index === 0 ? (
                                <Badge tone="success">建议保留</Badge>
                              ) : (
                                <Badge tone={checked ? "brand" : "neutral"}>
                                  {checked ? "将移入隔离区" : "副本"}
                                </Badge>
                              )}
                              <IconButton label="打开文件" icon={<FolderOpen />} onClick={() => void openFile(file.path)} />
                              <IconButton label="在资源管理器中定位" icon={<FolderSearch />} onClick={() => void reveal(file.path)} />
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div className={cn("flex flex-wrap items-center gap-2 border-t border-line-soft px-4 py-2.5")}>
          <span className="text-[11px] text-ink-2">
            已选 <span className="num text-ink">{formatNumber(selected.length)}</span> 个副本 · 隔离后可释放{" "}
            <span className="num text-ink">{formatBytes(selectedBytes)}</span>
          </span>
          <span className="text-[10.5px] text-ink-3">（隔离区占用，永久删除需在「清理」页显式确认）</span>
          <div className="ml-auto flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelected([])}
              disabled={selected.length === 0 || trashing}
            >
              清除选择
            </Button>
            <Button
              size="sm"
              variant="danger"
              icon={<Trash2 />}
              onClick={() => setConfirmOpen(true)}
              disabled={selected.length === 0 || trashing}
            >
              移入隔离区
            </Button>
          </div>
        </div>
      </Panel>

      <Dialog
        open={confirmOpen}
        onClose={() => {
          if (!trashing) setConfirmOpen(false);
        }}
        title="确认移入隔离区"
        description="只移入可恢复隔离区，不会永久删除；需要时可在「清理」页恢复。"
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setConfirmOpen(false)} disabled={trashing}>
              取消
            </Button>
            <Button size="sm" variant="danger" onClick={() => void confirmMove()} disabled={trashing}>
              {trashing ? "正在移动…" : `移入隔离区（${formatNumber(selected.length)}）`}
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-[12px] text-ink-2">
          <div>
            将移动 <span className="num text-ink">{formatNumber(selected.length)}</span> 个重复副本，隔离后占用{" "}
            <span className="num text-ink">{formatBytes(selectedBytes)}</span>。
          </div>
          <ul className="max-h-40 space-y-1 overflow-y-auto rounded-[6px] border border-line bg-panel-alt px-3 py-2 text-[11px] text-ink-3">
            {selected.slice(0, 20).map((path) => (
              <li key={path} className="truncate">
                {path}
              </li>
            ))}
            {selected.length > 20 ? <li>…另有 {selected.length - 20} 个文件</li> : null}
          </ul>
          <div className="text-[11px] text-ink-3">每组至少保留一份，系统目录与回收站路径会被保护规则拒绝。</div>
        </div>
      </Dialog>
    </div>
  );
}
