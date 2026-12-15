import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArchiveRestore,
  ChevronRight,
  ClipboardCopy,
  Copy,
  CornerUpLeft,
  ExternalLink,
  FolderPlus,
  FolderSearch,
  HardDrive,
  LayoutGrid,
  List,
  LoaderCircle,
  MapPin,
  MoveRight,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldAlert,
  Trash2,
  Usb,
} from "lucide-react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { PageHeader } from "@/components/layout";
import {
  Badge,
  Button,
  CustomSelect,
  Dialog,
  IconButton,
  Panel,
  Segmented,
  TextInput,
} from "@/components/ui";
import { FileGlyph, fileKindMeta } from "@/components/fileIcons";
import type { FileKind } from "@/data/types";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  copyEntries,
  createFolder,
  isDesktop,
  listDirectory,
  moveEntries,
  openPath,
  renameEntry,
  revealPath,
  type DirectoryEntry,
} from "@/services/system";
import {
  cleanupBatches,
  cleanupPurge,
  cleanupRestore,
  trashPaths,
  type CleanupBatch,
} from "@/services/cleanup";
import { useDeviceStore } from "@/store/devices";
import { toast } from "@/store/app";

type SortKey = "default" | "name" | "size";

const extensionKinds: Record<string, FileKind> = {
  txt: "doc", md: "doc", pdf: "doc", doc: "doc", docx: "doc", rtf: "doc",
  xls: "sheet", xlsx: "sheet", csv: "sheet",
  ppt: "slide", pptx: "slide",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "image", bmp: "image", ico: "image",
  mp4: "video", mov: "video", avi: "video", mkv: "video", webm: "video",
  mp3: "audio", wav: "audio", flac: "audio", aac: "audio", m4a: "audio",
  zip: "archive", rar: "archive", "7z": "archive", tar: "archive", gz: "archive",
  ts: "code", tsx: "code", js: "code", jsx: "code", json: "code", html: "code", css: "code",
  rs: "code", py: "code", java: "code", go: "code", sh: "code", yml: "code", yaml: "code", toml: "code",
  psd: "design", ai: "design", sketch: "design", fig: "design", xd: "design",
  exe: "app", msi: "app", dll: "app",
};

function kindOf(entry: DirectoryEntry): FileKind {
  if (entry.isDir) return "folder";
  const dot = entry.name.lastIndexOf(".");
  if (dot <= 0) return "doc";
  return extensionKinds[entry.name.slice(dot + 1).toLowerCase()] ?? "doc";
}

function formattedTime(ms: number): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function pathSegments(path: string): { label: string; path: string }[] {
  const parts = path.replace(/\//g, "\\").split("\\").filter(Boolean);
  const segments: { label: string; path: string }[] = [];
  let acc = "";
  parts.forEach((part, index) => {
    acc = index === 0 ? `${part}\\` : `${acc}${acc.endsWith("\\") ? "" : "\\"}${part}`;
    segments.push({ label: part, path: acc });
  });
  return segments;
}

function parentPath(path: string): string | null {
  const trimmed = path.replace(/\\+$/, "");
  const index = trimmed.lastIndexOf("\\");
  if (index < 0) return null;
  const parent = trimmed.slice(0, index);
  if (/^[A-Za-z]:$/.test(parent)) return `${parent}\\`;
  return parent || null;
}

export interface RealFilesBrowserProps {
  /** 指定初始浏览根目录；缺省时打开第一个就绪卷的根目录 */
  rootPath?: string;
  /** 嵌入其它页面时隐藏页面级标题，并收敛高度 */
  embedded?: boolean;
}

export function RealFilesBrowser({ rootPath, embedded = false }: RealFilesBrowserProps = {}) {
  const volumes = useDeviceStore((state) => state.volumes);
  const refreshVolumes = useDeviceStore((state) => state.refresh);
  const [cwd, setCwd] = useState<string | null>(null);
  const [entries, setEntries] = useState<DirectoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"list" | "grid">("list");
  const [sort, setSort] = useState<SortKey>("default");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [createValue, setCreateValue] = useState("");
  const [trashOpen, setTrashOpen] = useState(false);
  const [quarantineOpen, setQuarantineOpen] = useState(false);
  const [batches, setBatches] = useState<CleanupBatch[]>([]);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [busyBatch, setBusyBatch] = useState<string | null>(null);
  const loadSequence = useRef(0);

  const loadDirectory = useCallback(async (path: string) => {
    // 连续点击目录 / 刷新时只接受最后一次请求的结果，避免旧响应覆盖新目录
    const token = ++loadSequence.current;
    setLoading(true);
    setError(null);
    try {
      const next = await listDirectory(path);
      if (loadSequence.current !== token) return;
      setEntries(next);
    } catch (reason) {
      if (loadSequence.current !== token) return;
      setEntries([]);
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (loadSequence.current === token) setLoading(false);
    }
  }, []);

  const reloadCurrent = useCallback(async () => {
    if (cwd) await loadDirectory(cwd);
    await refreshVolumes();
  }, [cwd, loadDirectory, refreshVolumes]);

  useEffect(() => {
    if (rootPath) {
      setCwd(rootPath);
      return;
    }
    if (cwd) return;
    void refreshVolumes().then(() => {
      const first = useDeviceStore
        .getState()
        .volumes.find((volume) => volume.ready && volume.totalBytes > 0);
      if (first) setCwd(first.mount);
    });
  }, [refreshVolumes, rootPath, cwd]);

  useEffect(() => {
    if (!cwd) return;
    void loadDirectory(cwd);
    setSelectedPath(null);
  }, [cwd, loadDirectory]);

  const openEntry = (entry: DirectoryEntry) => {
    if (entry.isDir) {
      if (entry.isReparse) {
        toast("已跳过重解析点", "为避免循环访问，符号链接与目录联接点不会被浏览。", "warning");
        return;
      }
      setQuery("");
      setCwd(entry.path);
      return;
    }
    void run(() => openPath(entry.path), "无法打开文件");
  };

  const run = async (action: () => Promise<unknown>, failTitle: string) => {
    try {
      await action();
      return true;
    } catch (reason) {
      toast(failTitle, reason instanceof Error ? reason.message : String(reason), "danger");
      return false;
    }
  };

  const visibleEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = entries.filter((entry) => !q || entry.name.toLowerCase().includes(q));
    if (sort === "name") {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    } else if (sort === "size") {
      list = [...list].sort((a, b) =>
        a.isDir === b.isDir ? b.sizeBytes - a.sizeBytes : a.isDir ? -1 : 1,
      );
    }
    return list;
  }, [entries, query, sort]);

  const selected = entries.find((entry) => entry.path === selectedPath) ?? null;
  const segments = cwd ? pathSegments(cwd) : [];
  const parent = cwd ? parentPath(cwd) : null;
  const dirCount = visibleEntries.filter((entry) => entry.isDir).length;
  const selectedKind = selected ? kindOf(selected) : null;

  const desktopGuard = () => {
    if (isDesktop) return true;
    toast("浏览器预览模式", "真实文件操作仅在 FileMind 桌面端可用。", "warning");
    return false;
  };

  const handleReveal = async (entry: DirectoryEntry) => {
    if (!desktopGuard()) return;
    const ok = await run(() => revealPath(entry.path), "无法在资源管理器中定位");
    if (ok) toast("已在资源管理器中定位", entry.name, "success");
  };

  const handleCopyPath = async (entry: DirectoryEntry) => {
    try {
      await navigator.clipboard.writeText(entry.path);
      toast("路径已复制", entry.path, "success");
    } catch {
      toast("无法写入剪贴板", "当前环境未授予剪贴板权限。", "danger");
    }
  };

  const handleRename = async () => {
    if (!selected || !cwd) return;
    setBusy(true);
    try {
      const next = await renameEntry(selected.path, renameValue);
      toast("已重命名", next, "success");
      setRenameOpen(false);
      setSelectedPath(next);
      await loadDirectory(cwd);
    } catch (reason) {
      toast("重命名失败", reason instanceof Error ? reason.message : String(reason), "danger");
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async () => {
    if (!cwd) return;
    setBusy(true);
    try {
      const next = await createFolder(cwd, createValue);
      toast("已新建文件夹", next, "success");
      setCreateOpen(false);
      setCreateValue("");
      setSelectedPath(next);
      await loadDirectory(cwd);
    } catch (reason) {
      toast("新建文件夹失败", reason instanceof Error ? reason.message : String(reason), "danger");
    } finally {
      setBusy(false);
    }
  };

  const pickTargetDir = async (): Promise<string | null> => {
    if (!desktopGuard()) return null;
    const picked = await openDialog({
      directory: true,
      multiple: false,
      title: "选择目标文件夹",
    });
    return typeof picked === "string" ? picked : null;
  };

  const handleTransfer = async (mode: "copy" | "move") => {
    if (!selected) return;
    const target = await pickTargetDir();
    if (!target) return;
    setBusy(true);
    try {
      const report =
        mode === "copy"
          ? await copyEntries([selected.path], target)
          : await moveEntries([selected.path], target);
      if (report.succeeded > 0) {
        toast(
          mode === "copy" ? "已复制" : "已移动",
          `${selected.name} → ${target}`,
          "success",
        );
        setSelectedPath(null);
        if (cwd) await loadDirectory(cwd);
      }
      report.failures.forEach((failure) =>
        toast("操作未完成", `${failure.path}：${failure.reason}`, "danger"),
      );
    } catch (reason) {
      toast("操作失败", reason instanceof Error ? reason.message : String(reason), "danger");
    } finally {
      setBusy(false);
    }
  };

  const handleTrash = async () => {
    if (!selected || !cwd) return;
    setBusy(true);
    try {
      const report = await trashPaths([selected.path]);
      if (report.movedItems > 0) {
        toast(
          "已移入隔离区",
          `可随时恢复 · 批次 ${report.batchId} · ${formatBytes(report.quarantinedBytes)}`,
          "success",
        );
      }
      report.failures.forEach((failure) =>
        toast("删除未完成", `${failure.path}：${failure.reason}`, "danger"),
      );
      setTrashOpen(false);
      setSelectedPath(null);
      await loadDirectory(cwd);
    } catch (reason) {
      toast("删除失败", reason instanceof Error ? reason.message : String(reason), "danger");
    } finally {
      setBusy(false);
    }
  };

  const loadBatches = async () => {
    if (!desktopGuard()) return;
    setBatchesLoading(true);
    try {
      setBatches(await cleanupBatches());
    } catch (reason) {
      toast("读取隔离区失败", reason instanceof Error ? reason.message : String(reason), "danger");
    } finally {
      setBatchesLoading(false);
    }
  };

  const openQuarantine = () => {
    setQuarantineOpen(true);
    void loadBatches();
  };

  const handleRestore = async (batchId: string) => {
    setBusyBatch(batchId);
    try {
      const report = await cleanupRestore(batchId);
      toast(
        "已恢复",
        `${report.restoredFiles} 个文件 · ${formatBytes(report.restoredBytes)}`,
        "success",
      );
      await loadBatches();
      if (cwd) await loadDirectory(cwd);
    } catch (reason) {
      toast("恢复失败", reason instanceof Error ? reason.message : String(reason), "danger");
    } finally {
      setBusyBatch(null);
    }
  };

  const handlePurge = async (batchId: string) => {
    if (!window.confirm("永久删除该批次？删除后无法恢复。")) return;
    setBusyBatch(batchId);
    try {
      const report = await cleanupPurge(batchId, true);
      toast(
        "已永久删除",
        `${report.deletedFiles} 个文件 · 释放 ${formatBytes(report.freedBytes)}`,
        "warning",
      );
      await loadBatches();
    } catch (reason) {
      toast("永久删除失败", reason instanceof Error ? reason.message : String(reason), "danger");
    } finally {
      setBusyBatch(null);
    }
  };

  return (
    <div className="space-y-3.5">
      {embedded ? null : (
      <PageHeader
        title="文件管理"
        subtitle="浏览真实磁盘目录，并按需执行受保护的文件操作；删除一律进入可恢复隔离区。"
        demo={false}
        actions={
          <>
            <Badge tone="success" dot>
              真实数据
            </Badge>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
              <TextInput
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="在当前目录中搜索"
                className="w-[180px] pl-8"
                aria-label="搜索文件"
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              icon={<FolderPlus />}
              disabled={!cwd}
              onClick={() => {
                setCreateValue("新建文件夹");
                setCreateOpen(true);
              }}
            >
              新建文件夹
            </Button>
            <Button
              size="sm"
              variant="outline"
              icon={<ArchiveRestore />}
              onClick={openQuarantine}
            >
              隔离区
            </Button>
            <IconButton
              label="刷新当前目录"
              icon={<RefreshCw className={loading ? "animate-spin" : undefined} />}
              onClick={() => void reloadCurrent()}
            />
          </>
        }
      />
      )}

      <div
        className={
          embedded ? "flex h-[460px] gap-3" : "flex h-[calc(100vh-208px)] min-h-[520px] gap-3"
        }
      >
        <Panel className="hidden w-[208px] shrink-0 flex-col overflow-hidden lg:flex">
          <div className="flex h-10 items-center justify-between border-b border-line px-3">
            <span className="text-[11px] font-medium text-ink-2">此电脑</span>
            <Badge tone="neutral">{volumes.length} 个卷</Badge>
          </div>
          <div className="scroll-thin flex-1 overflow-y-auto p-1.5">
            {volumes.map((volume) => {
              const isActive = cwd?.toUpperCase().startsWith(volume.id.toUpperCase());
              const percent = volume.totalBytes
                ? Math.min(100, (volume.usedBytes / volume.totalBytes) * 100)
                : 0;
              const Icon = volume.kind === "external" ? Usb : HardDrive;
              return (
                <button
                  key={volume.id}
                  type="button"
                  onClick={() => {
                    setCwd(volume.mount);
                    setQuery("");
                  }}
                  className={cn(
                    "mb-1 flex w-full flex-col gap-1 rounded-[6px] border px-2 py-1.5 text-left transition-colors",
                    isActive
                      ? "border-line-strong bg-active"
                      : "border-transparent hover:bg-hover",
                  )}
                >
                  <span className="flex w-full items-center gap-1.5 text-[12px] text-ink">
                    <Icon className="size-3.5 shrink-0 text-ink-3" />
                    <span className="truncate">{volume.name}</span>
                  </span>
                  <span className="flex w-full items-center gap-2">
                    <span className="h-1 flex-1 overflow-hidden rounded-full bg-line-soft">
                      <span
                        className="block h-full rounded-full bg-brand/70"
                        style={{ width: `${percent}%` }}
                      />
                    </span>
                    <span className="num shrink-0 text-[9.5px] text-ink-3">
                      {formatBytes(volume.freeBytes)} 可用
                    </span>
                  </span>
                </button>
              );
            })}
            {volumes.length === 0 ? (
              <div className="px-2 py-3 text-[11px] text-ink-3">未检测到可用卷。</div>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5 border-t border-line px-3 py-2 text-[10px] text-ink-3">
            <ShieldCheck className="size-3" />
            只读枚举 · 不跟随重解析点
          </div>
        </Panel>

        <Panel className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-1.5">
            <div className="flex min-w-0 flex-1 items-center gap-0.5 text-[11.5px]">
              <button
                type="button"
                onClick={() => parent && setCwd(parent)}
                disabled={!parent}
                className="mr-0.5 flex size-6 items-center justify-center rounded-[5px] text-ink-3 hover:bg-hover hover:text-ink disabled:opacity-40"
                aria-label="返回上一级"
              >
                <CornerUpLeft className="size-3.5" />
              </button>
              <div className="scroll-thin flex min-w-0 items-center overflow-x-auto whitespace-nowrap">
                {segments.map((segment, index) => (
                  <span key={segment.path} className="flex items-center">
                    {index > 0 ? <ChevronRight className="size-3 shrink-0 text-ink-3/70" /> : null}
                    <button
                      type="button"
                      onClick={() => setCwd(segment.path)}
                      className={cn(
                        "rounded-[4px] px-1 py-0.5 transition-colors hover:bg-hover hover:text-ink",
                        index === segments.length - 1 ? "font-medium text-ink" : "text-ink-3",
                      )}
                    >
                      {segment.label}
                    </button>
                  </span>
                ))}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="mr-1 hidden text-[10.5px] text-ink-3 sm:block">
                {visibleEntries.length} 个项目
              </span>
              <CustomSelect<SortKey>
                value={sort}
                onChange={(next) => setSort(next)}
                ariaLabel="排序方式"
                size="sm"
                variant="ghost"
                minMenuWidth={128}
                options={[
                  { value: "default", label: "文件夹优先" },
                  { value: "name", label: "名称" },
                  { value: "size", label: "大小" },
                ]}
              />
              <Segmented
                size="sm"
                value={view}
                onChange={setView}
                options={[
                  { value: "list", label: <List className="size-3.5" /> },
                  { value: "grid", label: <LayoutGrid className="size-3.5" /> },
                ]}
              />
            </div>
          </div>

          <div className="scroll-thin flex-1 overflow-auto">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-16 text-[12px] text-ink-3">
                <LoaderCircle className="size-4 animate-spin" />
                正在读取目录…
              </div>
            ) : error ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="mb-2 flex size-9 items-center justify-center rounded-[9px] border border-line bg-panel-alt text-ink-3">
                  <FolderSearch className="size-4" />
                </div>
                <div className="text-[12.5px] font-medium text-ink">无法读取该目录</div>
                <div className="mt-1 max-w-[320px] text-[11px] text-ink-3">{error}</div>
              </div>
            ) : view === "list" ? (
              <table className="w-full min-w-[500px] border-collapse">
                <thead className="sticky top-0 z-10 bg-panel">
                  <tr className="border-b border-line-soft text-[10.5px] text-ink-3">
                    <th className="px-3 py-1.5 text-left font-medium">名称</th>
                    <th className="hidden w-[58px] whitespace-nowrap px-3 py-1.5 text-left font-medium md:table-cell">类型</th>
                    <th className="w-[72px] whitespace-nowrap px-3 py-1.5 text-right font-medium">大小</th>
                    <th className="hidden w-[132px] whitespace-nowrap px-3 py-1.5 text-right font-medium sm:table-cell">修改时间</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEntries.map((entry) => {
                    const kind = kindOf(entry);
                    return (
                      <tr
                        key={entry.path}
                        onClick={() => setSelectedPath(entry.path)}
                        onDoubleClick={() => openEntry(entry)}
                        className={cn(
                          "hover-row cursor-default border-b border-line-soft last:border-0",
                          selectedPath === entry.path && "bg-active",
                        )}
                      >
                        <td className="px-3 py-1.5">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <FileGlyph kind={kind} size={26} />
                            <div className="min-w-0">
                              <div className="truncate text-[12.5px] text-ink">{entry.name}</div>
                              <div className="truncate text-[10px] text-ink-3">
                                {entry.isDir ? "文件夹" : fileKindMeta[kind].label}
                                {entry.isReparse ? " · 重解析点（不进入）" : ""}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="hidden whitespace-nowrap px-3 py-1.5 text-[11.5px] text-ink-2 md:table-cell">
                          {entry.isDir ? "文件夹" : fileKindMeta[kind].label}
                        </td>
                        <td className="num whitespace-nowrap px-3 py-1.5 text-right text-[11.5px] text-ink-2">
                          {entry.isDir ? "—" : formatBytes(entry.sizeBytes)}
                        </td>
                        <td className="hidden whitespace-nowrap px-3 py-1.5 text-right text-[11px] text-ink-3 sm:table-cell">
                          {formattedTime(entry.modifiedMs)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2 p-3">
                {visibleEntries.map((entry) => {
                  const kind = kindOf(entry);
                  return (
                    <button
                      key={entry.path}
                      type="button"
                      onClick={() => setSelectedPath(entry.path)}
                      onDoubleClick={() => openEntry(entry)}
                      className={cn(
                        "flex flex-col items-start gap-2 rounded-[8px] border p-2.5 text-left transition-colors duration-150",
                        selectedPath === entry.path
                          ? "border-line-strong bg-active"
                          : "border-line bg-panel hover:border-line-strong hover:bg-panel-alt",
                      )}
                    >
                      <FileGlyph kind={kind} size={32} />
                      <div className="w-full">
                        <div className="line-clamp-2 text-[12px] font-medium leading-[1.4] text-ink">
                          {entry.name}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[10px] text-ink-3">
                          <span>{entry.isDir ? "文件夹" : formatBytes(entry.sizeBytes)}</span>
                          <span>{formattedTime(entry.modifiedMs).slice(0, 10)}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {!loading && !error && visibleEntries.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="mb-2 flex size-9 items-center justify-center rounded-[9px] border border-line bg-panel-alt text-ink-3">
                  <Search className="size-4" />
                </div>
                <div className="text-[12.5px] font-medium text-ink">当前目录没有匹配项</div>
                <div className="mt-1 text-[11px] text-ink-3">尝试更换关键词或返回上一级。</div>
              </div>
            ) : null}
          </div>

          <div className="flex h-9 shrink-0 items-center justify-between border-t border-line px-3 text-[10.5px] text-ink-3">
            <span>
              共 {visibleEntries.length} 项 · 文件夹 {dirCount} 个
            </span>
            <span className="hidden sm:block">双击文件夹进入 · 双击文件用系统默认应用打开</span>
          </div>
        </Panel>

        {detailOpen && selected ? (
          <Panel className="hidden w-[236px] shrink-0 flex-col overflow-hidden xl:flex 2xl:w-[276px]">
            <div className="flex h-10 items-center justify-between border-b border-line px-3">
              <span className="text-[11px] font-medium text-ink-2">文件详情</span>
              <button
                type="button"
                onClick={() => setDetailOpen(false)}
                className="flex size-6 items-center justify-center rounded-[5px] text-ink-3 hover:bg-hover hover:text-ink"
                aria-label="关闭详情"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
            <div className="scroll-thin flex-1 overflow-y-auto">
              <div className="flex flex-col items-center px-4 pb-4 pt-5 text-center">
                {selectedKind ? <FileGlyph kind={selectedKind} size={46} /> : null}
                <div className="mt-3 line-clamp-2 text-[12.5px] font-medium leading-snug text-ink">
                  {selected.name}
                </div>
                <div className="mt-1 text-[10.5px] text-ink-3">{formattedTime(selected.modifiedMs)}</div>
                <div className="mt-3 flex gap-1.5">
                  <Badge tone="neutral">{selectedKind ? fileKindMeta[selectedKind].label : "未知"}</Badge>
                  {selected.isReparse ? <Badge tone="warning">重解析点</Badge> : null}
                </div>
              </div>

              <div className="border-t border-line-soft px-4 py-3">
                <div className="mb-2 text-[10px] font-medium tracking-wide text-ink-3">属性</div>
                {[
                  ["大小", selected.isDir ? "—" : formatBytes(selected.sizeBytes)],
                  ["修改时间", formattedTime(selected.modifiedMs)],
                  ["类型", selected.isDir ? "文件夹" : "文件"],
                  ["来源", "真实磁盘"],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-3 py-[3px] text-[11px]">
                    <span className="text-ink-3">{label}</span>
                    <span className="num max-w-[170px] text-right text-ink-2">{value}</span>
                  </div>
                ))}
                <div className="mt-2 break-all rounded-[6px] border border-line bg-panel-alt px-2 py-1.5 font-mono text-[10px] leading-relaxed text-ink-3">
                  {selected.path}
                </div>
              </div>

              <div className="mx-3 mb-3 space-y-1.5 rounded-[7px] border border-line bg-panel-alt p-2.5">
                <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-ink">
                  <ShieldAlert className="size-3 text-ink-3" />
                  写操作仅作用于选中项
                </div>
                <p className="text-[10.5px] leading-relaxed text-ink-2">
                  重命名、复制与移动由 Rust 后端执行并做路径安全校验；删除一律移入可恢复隔离区。
                </p>
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<ClipboardCopy />}
                    onClick={() => void handleCopyPath(selected)}
                  >
                    复制路径
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<Pencil />}
                    onClick={() => {
                      setRenameValue(selected.name);
                      setRenameOpen(true);
                    }}
                  >
                    重命名
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<Copy />}
                    disabled={busy}
                    onClick={() => void handleTransfer("copy")}
                  >
                    复制到…
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<MoveRight />}
                    disabled={busy}
                    onClick={() => void handleTransfer("move")}
                  >
                    移动到…
                  </Button>
                </div>
              </div>
            </div>
            <div className="space-y-1.5 border-t border-line p-2">
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  icon={<ExternalLink />}
                  disabled={selected.isDir || busy}
                  onClick={() => void run(() => openPath(selected.path), "无法打开文件")}
                >
                  打开文件
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  icon={<MapPin />}
                  onClick={() => void handleReveal(selected)}
                >
                  显示位置
                </Button>
              </div>
              <Button
                size="sm"
                variant="danger"
                icon={<Trash2 />}
                className="w-full"
                disabled={selected.isDir || busy}
                onClick={() => setTrashOpen(true)}
              >
                移入隔离区
              </Button>
            </div>
          </Panel>
        ) : null}
      </div>

      <Dialog
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title="重命名"
        description="名称由 Rust 后端校验，不允许包含路径分隔符或非法字符。"
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setRenameOpen(false)}>
              取消
            </Button>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void handleRename()}>
              保存
            </Button>
          </>
        }
      >
        <TextInput
          value={renameValue}
          onChange={(event) => setRenameValue(event.target.value)}
          aria-label="新名称"
          placeholder="输入新名称"
          autoFocus
        />
      </Dialog>

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="新建文件夹"
        description={cwd ? `将在 ${cwd} 下创建文件夹。` : "请先选择目录。"}
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void handleCreate()}>
              创建
            </Button>
          </>
        }
      >
        <TextInput
          value={createValue}
          onChange={(event) => setCreateValue(event.target.value)}
          aria-label="文件夹名称"
          placeholder="新文件夹"
          autoFocus
        />
      </Dialog>

      <Dialog
        open={trashOpen}
        onClose={() => setTrashOpen(false)}
        title="移入隔离区"
        description="文件会被移动到 FileMind 隔离区，可在隔离区中恢复；不会直接永久删除。"
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setTrashOpen(false)}>
              取消
            </Button>
            <Button size="sm" variant="danger" disabled={busy} onClick={() => void handleTrash()}>
              确认移入
            </Button>
          </>
        }
      >
        <div className="space-y-1.5 rounded-[7px] border border-line bg-panel-alt p-2.5 text-[11px] text-ink-2">
          <div className="break-all font-mono text-[10.5px] text-ink-3">{selected?.path}</div>
          <div>系统目录、只读文件与重解析点会被自动拒绝。</div>
        </div>
      </Dialog>

      <Dialog
        open={quarantineOpen}
        onClose={() => setQuarantineOpen(false)}
        title="隔离区"
        description="所有删除都会先进入隔离区；恢复会把文件放回原路径。"
        width={520}
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setQuarantineOpen(false)}>
              关闭
            </Button>
            <Button size="sm" variant="outline" onClick={() => void loadBatches()}>
              刷新列表
            </Button>
          </>
        }
      >
        <div className="max-h-[320px] space-y-1.5 overflow-y-auto">
          {batchesLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-[11.5px] text-ink-3">
              <LoaderCircle className="size-3.5 animate-spin" />
              正在读取隔离区…
            </div>
          ) : batches.length === 0 ? (
            <div className="py-8 text-center text-[11.5px] text-ink-3">
              隔离区为空 · 尚未产生任何隔离批次。
            </div>
          ) : (
            batches.map((batch) => (
              <div
                key={batch.batchId}
                className="flex items-center justify-between gap-3 rounded-[7px] border border-line bg-panel-alt px-2.5 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-[11.5px] font-medium text-ink">
                    {batch.origin === "fileops" ? "文件管理删除" : "缓存清理"} · {batch.itemCount} 项
                  </div>
                  <div className="num mt-0.5 text-[10px] text-ink-3">
                    {formattedTime(batch.createdMs)} · 隔离 {formatBytes(batch.totalBytes)} · 待恢复{" "}
                    {batch.quarantinedCount}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<ArchiveRestore />}
                    disabled={busyBatch === batch.batchId || batch.quarantinedCount === 0}
                    onClick={() => void handleRestore(batch.batchId)}
                  >
                    恢复
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyBatch === batch.batchId || batch.itemCount === 0}
                    onClick={() => void handlePurge(batch.batchId)}
                  >
                    永久删除
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Dialog>
    </div>
  );
}
