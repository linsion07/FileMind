import { useEffect } from "react";
import {
  Activity,
  Database,
  ExternalLink,
  FolderSearch,
  LoaderCircle,
  MapPin,
  MonitorX,
  RefreshCw,
  Search as SearchIcon,
  ShieldCheck,
  Square,
  Timer,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import { Badge, Button, EmptyState, IconButton, Panel, TextInput } from "@/components/ui";
import { FileGlyph } from "@/components/fileIcons";
import type { FileKind } from "@/data/types";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isDesktop, openPath, revealPath } from "@/services/system";
import type { SearchHit } from "@/services/search";
import { indexWatchStart } from "@/services/search";
import { useDeviceStore } from "@/store/devices";
import { useSearchStore } from "@/store/search";
import { toast } from "@/store/app";

const methodLabels: Record<string, string> = {
  "directory-walk": "目录遍历（全量重建；后续变更由实时监听增量写入）",
};

const extensionKinds: Record<string, FileKind> = {
  txt: "doc", md: "doc", pdf: "doc", doc: "doc", docx: "doc", rtf: "doc",
  xls: "sheet", xlsx: "sheet", csv: "sheet",
  ppt: "slide", pptx: "slide",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "image",
  mp4: "video", mov: "video", avi: "video", mkv: "video", webm: "video",
  mp3: "audio", wav: "audio", flac: "audio", aac: "audio", m4a: "audio",
  zip: "archive", rar: "archive", "7z": "archive", tar: "archive", gz: "archive",
  ts: "code", tsx: "code", js: "code", jsx: "code", json: "code", html: "code", css: "code",
  psd: "design", ai: "design", sketch: "design", fig: "design",
  exe: "app", msi: "app", dll: "app",
};

function kindOf(hit: SearchHit): FileKind {
  if (hit.isDir) return "folder";
  return extensionKinds[hit.ext.toLowerCase()] ?? "doc";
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

function MessageBox({ error }: { error: string }) {
  return (
    <div className="rounded-[7px] border border-line bg-panel-alt px-3 py-2 text-[11px] leading-relaxed text-ink-2">
      {error}
    </div>
  );
}

function DesktopSearch() {
  const volumes = useDeviceStore((state) => state.volumes);
  const refreshVolumes = useDeviceStore((state) => state.refresh);
  const stats = useSearchStore((state) => state.stats);
  const statsLoading = useSearchStore((state) => state.statsLoading);
  const watch = useSearchStore((state) => state.watch);
  const building = useSearchStore((state) => state.building);
  const progress = useSearchStore((state) => state.progress);
  const buildResult = useSearchStore((state) => state.buildResult);
  const query = useSearchStore((state) => state.query);
  const response = useSearchStore((state) => state.response);
  const searching = useSearchStore((state) => state.searching);
  const error = useSearchStore((state) => state.error);
  const setQuery = useSearchStore((state) => state.setQuery);
  const refreshStats = useSearchStore((state) => state.refreshStats);
  const refreshWatch = useSearchStore((state) => state.refreshWatch);
  const build = useSearchStore((state) => state.build);
  const cancel = useSearchStore((state) => state.cancel);
  const run = useSearchStore((state) => state.run);

  useEffect(() => {
    void refreshStats();
    void refreshWatch();
    void refreshVolumes();
  }, [refreshStats, refreshWatch, refreshVolumes]);

  const targets = volumes
    .filter((volume) => volume.ready && volume.totalBytes > 0 && volume.kind !== "cdrom")
    .map((volume) => volume.mount);

  const ready = stats?.ready ?? false;

  const handleBuild = () => {
    void build(targets);
  };

  const handleStartWatch = async () => {
    try {
      await indexWatchStart(stats?.roots);
      await refreshWatch();
    } catch (reason) {
      toast("无法开启实时监听", reason instanceof Error ? reason.message : String(reason), "danger");
    }
  };

  const handleOpen = async (hit: SearchHit) => {
    try {
      if (hit.isDir) {
        await revealPath(hit.path);
        return;
      }
      await openPath(hit.path);
    } catch (reason) {
      toast("无法打开", reason instanceof Error ? reason.message : String(reason), "danger");
    }
  };

  const handleReveal = async (hit: SearchHit) => {
    try {
      await revealPath(hit.path);
    } catch (reason) {
      toast("无法定位", reason instanceof Error ? reason.message : String(reason), "danger");
    }
  };

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="全局搜索"
        subtitle="FluidSearch 只索引文件名与元数据，保存在本机 SQLite；不读取、不上传任何文件内容。"
        demo={false}
        actions={
          <>
            {!stats && statsLoading ? (
              <Badge tone="neutral" dot>
                读取索引状态…
              </Badge>
            ) : ready ? (
              <Badge tone="success" dot>
                索引可用
              </Badge>
            ) : (
              <Badge tone="warning">未建立索引</Badge>
            )}
            {stats?.ready && !stats.complete ? <Badge tone="warning">索引不完整</Badge> : null}
            <Button
              size="sm"
              variant="outline"
              icon={building ? <Square /> : <Database />}
              disabled={!stats && statsLoading}
              onClick={building ? () => void cancel() : handleBuild}
            >
              {building ? "取消索引" : ready ? "重建索引" : "建立索引"}
            </Button>
            <IconButton
              label="刷新索引状态"
              icon={<RefreshCw className={statsLoading ? "animate-spin" : undefined} />}
              onClick={() => void refreshStats()}
            />
          </>
        }
      />

      <Panel className="p-3">
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void run();
          }}
        >
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
            <TextInput
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="按文件名检索整个已索引磁盘，例如 report、.pdf、setup"
              className="h-9 pl-8"
              aria-label="全局搜索关键词"
            />
          </div>
          <Button size="sm" variant="primary" disabled={searching || !ready} type="submit">
            {searching ? "检索中…" : "搜索"}
          </Button>
        </form>

        {building ? (
          <div className="mt-2.5 space-y-1.5 rounded-[7px] border border-line bg-panel-alt px-3 py-2">
            <div className="flex items-center gap-2 text-[11.5px] text-ink-2">
              <LoaderCircle className="size-3.5 animate-spin text-ink-3" />
              正在建立索引
              {progress ? ` · ${progress.files} 个文件 / ${progress.dirs} 个目录` : "…"}
            </div>
            <div className="truncate font-mono text-[10px] text-ink-3">
              {progress?.currentPath || "准备中…"}
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="mt-2.5">
            <MessageBox error={error} />
          </div>
        ) : null}

        {buildResult && !building ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[7px] border border-line bg-panel-alt px-3 py-2 text-[11px] text-ink-2">
            <span>
              {buildResult.cancelled ? "索引已取消" : "索引完成"} · 文件 {buildResult.files} 个 · 目录{" "}
              {buildResult.dirs} 个
            </span>
            <span className="num text-ink-3">耗时 {buildResult.elapsedMs} ms</span>
            {buildResult.errors.length > 0 ? (
              <span className="text-warning">跳过 {buildResult.errors.length} 项无权限路径</span>
            ) : null}
          </div>
        ) : null}

        {stats && stats.ready ? (
          <div className="mt-2.5 grid grid-cols-2 gap-2 md:grid-cols-5">
            {[
              ["索引文件", `${stats.fileCount}`],
              ["索引目录", `${stats.dirCount}`],
              ["索引大小", formatBytes(stats.dbBytes)],
              ["建立时间", formattedTime(stats.builtMs)],
              ["枚举耗时", `${stats.builtElapsedMs} ms`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-[7px] border border-line bg-panel-alt px-2.5 py-1.5">
                <div className="text-[10px] text-ink-3">{label}</div>
                <div className="num mt-0.5 truncate text-[12px] text-ink">{value}</div>
              </div>
            ))}
          </div>
        ) : null}

        {stats && stats.ready ? (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-ink-3">
            <span className="flex items-center gap-1">
              <ShieldCheck className="size-3" />
              枚举方式：{methodLabels[stats.method] ?? stats.method}
            </span>
            <span>索引范围：{stats.roots.join(" · ") || "未知"}</span>
            <span className="flex items-center gap-1">
              <Activity className="size-3" />
              {watch?.active
                ? `实时监听中 · 已增量更新 ${watch.changes} 次`
                : "实时监听未启动"}
            </span>
            {watch?.active && watch.lastEventMs ? (
              <span>最近变更：{formattedTime(watch.lastEventMs)}</span>
            ) : null}
            {watch?.lastError ? (
              <span className="text-warning">监听错误：{watch.lastError}</span>
            ) : null}
            {stats.ready && !watch?.active ? (
              <button
                type="button"
                className="underline decoration-dotted underline-offset-2 hover:text-ink-2"
                onClick={() => void handleStartWatch()}
              >
                开启实时监听
              </button>
            ) : null}
          </div>
        ) : null}
      </Panel>

      <Panel className="overflow-hidden">
        {!ready ? (
          statsLoading && !stats ? (
            <div className="flex items-center justify-center gap-2 py-16 text-[12px] text-ink-3">
              <LoaderCircle className="size-4 animate-spin" />
              正在读取索引状态…
            </div>
          ) : (
            <EmptyState
              icon={<Database />}
              title="尚未建立本地索引"
              description="建立索引后会遍历已就绪磁盘的文件名与元数据并写入本机 SQLite；不读取文件内容，也不会上传任何数据。"
              action={
                <Button size="sm" variant="outline" icon={<Database />} disabled={building} onClick={handleBuild}>
                  建立索引
                </Button>
              }
            />
          )
        ) : searching ? (
          <div className="flex items-center justify-center gap-2 py-16 text-[12px] text-ink-3">
            <LoaderCircle className="size-4 animate-spin" />
            正在检索索引…
          </div>
        ) : response ? (
          response.hits.length === 0 ? (
            <EmptyState
              icon={<FolderSearch />}
              title="索引中没有匹配项"
              description={`关键词「${response.query}」未命中任何已索引的文件名或目录名。`}
              action={
                <span className="num text-[10.5px] text-ink-3">
                  共 {response.total} 项 · 用时 {response.elapsedMs} ms
                </span>
              }
            />
          ) : (
            <>
              <div className="flex h-10 items-center justify-between border-b border-line px-3">
                <span className="text-[11px] font-medium text-ink-2">
                  搜索结果 · 「{response.query}」
                </span>
                <span className="num flex items-center gap-1.5 text-[10.5px] text-ink-3">
                  <Timer className="size-3" />
                  共 {response.total} 项 · 显示 {response.hits.length} 条 · 用时 {response.elapsedMs} ms
                </span>
              </div>
              <div className="scroll-thin max-h-[calc(100vh-360px)] min-h-[280px] overflow-auto">
                <table className="w-full min-w-[560px] border-collapse">
                  <thead className="sticky top-0 z-10 bg-panel">
                    <tr className="border-b border-line-soft text-[10.5px] text-ink-3">
                      <th className="px-3 py-1.5 text-left font-medium">名称</th>
                      <th className="hidden px-3 py-1.5 text-left font-medium md:table-cell">所在位置</th>
                      <th className="w-[72px] whitespace-nowrap px-3 py-1.5 text-right font-medium">大小</th>
                      <th className="hidden w-[132px] whitespace-nowrap px-3 py-1.5 text-right font-medium sm:table-cell">
                        修改时间
                      </th>
                      <th className="w-[76px] px-2 py-1.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {response.hits.map((hit) => (
                      <tr
                        key={hit.path}
                        onDoubleClick={() => void handleOpen(hit)}
                        className={cn("hover-row cursor-default border-b border-line-soft last:border-0")}
                      >
                        <td className="px-3 py-1.5">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <FileGlyph kind={kindOf(hit)} size={26} />
                            <div className="min-w-0">
                              <div className="truncate text-[12.5px] text-ink">{hit.name}</div>
                              <div className="truncate text-[10px] text-ink-3">
                                {hit.isDir ? "文件夹" : hit.ext || "（无扩展名）"} · 卷 {hit.volume}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="hidden max-w-[280px] px-3 py-1.5 md:table-cell">
                          <div className="truncate font-mono text-[10px] text-ink-3">{hit.parent}</div>
                        </td>
                        <td className="num whitespace-nowrap px-3 py-1.5 text-right text-[11.5px] text-ink-2">
                          {hit.isDir ? "—" : formatBytes(hit.sizeBytes)}
                        </td>
                        <td className="hidden whitespace-nowrap px-3 py-1.5 text-right text-[11px] text-ink-3 sm:table-cell">
                          {formattedTime(hit.modifiedMs)}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <span className="flex items-center justify-end gap-0.5">
                            {hit.isDir ? null : (
                              <IconButton
                                label="打开文件"
                                icon={<ExternalLink />}
                                onClick={() => void handleOpen(hit)}
                              />
                            )}
                            <IconButton
                              label="在资源管理器中定位"
                              icon={<MapPin />}
                              onClick={() => void handleReveal(hit)}
                            />
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : (
          <EmptyState
            icon={<SearchIcon />}
            title="输入关键词开始检索"
            description="索引已就绪，检索仅匹配文件名与目录名；结果按名称匹配程度排序。"
          />
        )}
      </Panel>
    </div>
  );
}

export default function SearchPage() {
  if (isDesktop) return <DesktopSearch />;

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="全局搜索"
        subtitle="FluidSearch 持久化索引仅能在 FileMind 桌面端建立与检索。"
        demo={false}
        actions={<Badge tone="warning">未接入</Badge>}
      />
      <Panel>
        <div className="flex items-start gap-2.5 px-4 py-5">
          <MonitorX className="mt-0.5 size-4 shrink-0 text-ink-3" />
          <div className="text-[12px] leading-relaxed text-ink-3">
            浏览器预览环境无法读取本机磁盘，也不提供模拟索引结果。请使用 FileMind 桌面端建立
            FluidSearch 索引后进行检索。
          </div>
        </div>
      </Panel>
    </div>
  );
}
