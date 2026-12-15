import { useCallback, useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { FolderSearch, HardDrive, Pause, Play, RefreshCw, ShieldCheck, Square } from "lucide-react";
import { Badge, Button, Panel, PanelHeader, Progress } from "@/components/ui";
import { AnimatedNumber } from "@/motion";
import {
  cancelScan,
  isDesktop,
  listVolumes,
  onScanDone,
  onScanProgress,
  setScanPaused,
  startScan,
  type ScanProgress,
  type ScanSummary,
  type VolumeInfo,
} from "@/services/system";
import { toast } from "@/store/app";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index >= 3 ? 1 : 0)} ${units[index]}`;
}

function percentOf(part: number, total: number): number {
  if (!total) return 0;
  return Math.min(100, Math.max(0, (part / total) * 100));
}

export function RealStoragePanel() {
  const [volumes, setVolumes] = useState<VolumeInfo[]>([]);
  const [loadingVolumes, setLoadingVolumes] = useState(false);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [summary, setSummary] = useState<ScanSummary | null>(null);
  const [paused, setPaused] = useState(false);
  const taskRef = useRef<string | null>(null);
  const loadingRef = useRef(false);

  const refreshVolumes = useCallback(async () => {
    if (!isDesktop || loadingRef.current) return;
    loadingRef.current = true;
    setLoadingVolumes(true);
    try {
      setVolumes(await listVolumes());
    } catch (error) {
      toast("读取磁盘失败", error instanceof Error ? error.message : String(error), "danger");
    } finally {
      loadingRef.current = false;
      setLoadingVolumes(false);
    }
  }, []);

  useEffect(() => {
    void refreshVolumes();
  }, [refreshVolumes]);

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    let unProgress: UnlistenFn | undefined;
    let unDone: UnlistenFn | undefined;

    void onScanProgress((value) => {
      if (!active || value.taskId !== taskRef.current) return;
      setProgress(value);
      setPaused(value.paused);
    }).then((unlisten) => {
      if (active) unProgress = unlisten;
      else unlisten();
    });

    void onScanDone((value) => {
      if (!active || value.taskId !== taskRef.current) return;
      setSummary(value);
      setProgress(null);
      setPaused(false);
      taskRef.current = null;
      setTaskId(null);
      if (value.cancelled) {
        toast("扫描已取消", `已扫描 ${value.fileCount} 个文件，结果仍可查看。`, "warning");
      } else {
        toast("目录扫描完成", `${value.fileCount} 个文件 · ${formatBytes(value.totalBytes)}`, "success");
      }
    }).then((unlisten) => {
      if (active) unDone = unlisten;
      else unlisten();
    });

    return () => {
      active = false;
      unProgress?.();
      unDone?.();
    };
  }, []);

  const runScan = useCallback(async (root: string) => {
    // 已有扫描进行中时忽略重复触发，避免多次点击排队启动多个扫描任务
    if (taskRef.current) return;
    setSummary(null);
    setProgress(null);
    setPaused(false);
    try {
      const id = await startScan(root);
      taskRef.current = id;
      setTaskId(id);
    } catch (error) {
      toast("无法开始扫描", error instanceof Error ? error.message : String(error), "danger");
    }
  }, []);

  const chooseAndScan = useCallback(async () => {
    if (!isDesktop) return;
    const selected = await open({
      directory: true,
      multiple: false,
      title: "选择要扫描的目录（只读）",
    });
    if (typeof selected === "string") await runScan(selected);
  }, [runScan]);

  const togglePause = useCallback(async () => {
    if (!taskId) return;
    const next = !paused;
    const ok = await setScanPaused(taskId, next);
    if (ok) setPaused(next);
  }, [paused, taskId]);

  const stopScan = useCallback(async () => {
    if (!taskId) return;
    await cancelScan(taskId);
  }, [taskId]);

  const busy = taskId !== null;

  return (
    <Panel>
      <PanelHeader
        title={
          <span className="flex items-center gap-2">
            <HardDrive className="size-3.5 text-ink-3" />
            真实磁盘与目录扫描
          </span>
        }
        subtitle="由 Rust 后端只读枚举；不跟随符号链接与目录联接点"
        actions={
          <>
            {isDesktop ? <Badge tone="success">真实数据</Badge> : <Badge tone="warning">未接入</Badge>}
            <Button
              size="sm"
              variant="outline"
              icon={<RefreshCw className={loadingVolumes ? "animate-spin" : undefined} />}
              onClick={() => void refreshVolumes()}
              disabled={!isDesktop || loadingVolumes}
            >
              刷新容量
            </Button>
          </>
        }
      />

      {!isDesktop ? (
        <div className="border-t border-line-soft px-4 py-6 text-[12px] text-ink-3">
          真实磁盘与扫描能力需要在 Tauri 桌面窗口中运行（当前为浏览器预览环境）。
        </div>
      ) : (
        <div className="border-t border-line-soft">
          <div className="divide-y divide-line-soft">
            {volumes.map((volume) => {
              const usedPercent = percentOf(volume.usedBytes, volume.totalBytes);
              return (
                <div key={volume.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="w-40 min-w-0">
                    <div className="truncate text-[12px] text-ink">{volume.name}</div>
                    <div className="truncate text-[10.5px] text-ink-3">
                      {volume.id} · {volume.fileSystem || "未知文件系统"}
                      {volume.ready ? "" : " · 未就绪"}
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <Progress value={usedPercent} className="h-1.5" />
                  </div>
                  <div className="w-48 text-right text-[11px] text-ink-2">
                    <span className="num text-ink">{formatBytes(volume.usedBytes)}</span>
                    <span className="text-ink-3"> / {formatBytes(volume.totalBytes)}</span>
                  </div>
                  <div className="w-24 text-right text-[11px] text-ink-3">
                    可用 {formatBytes(volume.freeBytes)}
                  </div>
                  <Badge tone={volume.kind === "local" ? "neutral" : "brand"}>{volume.kind}</Badge>
                </div>
              );
            })}
            {volumes.length === 0 && !loadingVolumes ? (
              <div className="px-4 py-4 text-[12px] text-ink-3">未检测到可用磁盘。</div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-line-soft px-4 py-2.5">
            <Button size="sm" variant="brand" icon={<FolderSearch />} onClick={() => void chooseAndScan()} disabled={busy}>
              选择目录并扫描
            </Button>
            {busy ? (
              <>
                <Button size="sm" variant="outline" icon={paused ? <Play /> : <Pause />} onClick={() => void togglePause()}>
                  {paused ? "继续" : "暂停"}
                </Button>
                <Button size="sm" variant="outline" icon={<Square />} onClick={() => void stopScan()}>
                  取消
                </Button>
              </>
            ) : null}
            <span className="ml-auto flex items-center gap-1.5 text-[11px] text-ink-3">
              <ShieldCheck className="size-3.5" />
              只读扫描 · 不修改任何文件
            </span>
          </div>

          {progress ? (
            <div className="border-t border-line-soft px-4 py-3">
              <div className="flex items-center justify-between text-[11px] text-ink-2">
                <span>
                  已扫描 <span className="num text-ink">{progress.scannedFiles.toLocaleString()}</span> 个文件 ·{" "}
                  <span className="num text-ink">{progress.scannedDirs.toLocaleString()}</span> 个目录
                </span>
                <span className="num">{formatBytes(progress.totalBytes)}</span>
              </div>
              <div className="mt-1.5 truncate text-[10.5px] text-ink-3">{progress.currentPath || progress.root}</div>
              {progress.errors > 0 ? (
                <div className="mt-1 text-[10.5px] text-warning">无法访问项：{progress.errors}（已跳过）</div>
              ) : null}
            </div>
          ) : null}

          {summary ? (
            <div className="border-t border-line-soft px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={summary.cancelled ? "warning" : "success"}>
                  {summary.cancelled ? "扫描已取消（部分结果）" : "扫描完成"}
                </Badge>
                <span className="truncate text-[11px] text-ink-3">{summary.root}</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div>
                  <div className="text-[10.5px] text-ink-3">文件 / 目录</div>
                  <div className="num text-[13px] text-ink">
                    <AnimatedNumber value={summary.fileCount} /> / <AnimatedNumber value={summary.dirCount} />
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] text-ink-3">逻辑大小</div>
                  <div className="num text-[13px] text-ink">
                    <AnimatedNumber value={summary.totalBytes} format={formatBytes} />
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] text-ink-3">实际占用</div>
                  <div className="num text-[13px] text-ink">
                    <AnimatedNumber value={summary.allocatedBytes} format={formatBytes} />
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] text-ink-3">耗时 / 错误</div>
                  <div className="num text-[13px] text-ink">
                    {(summary.elapsedMs / 1000).toFixed(2)}s / {summary.errors.length}
                  </div>
                </div>
              </div>

              <div className="mt-3 grid gap-3 lg:grid-cols-2">
                <div>
                  <div className="mb-1 text-[10.5px] text-ink-3">文件类型占比（真实）</div>
                  <div className="space-y-1.5">
                    {summary.categories.slice(0, 6).map((category) => (
                      <div key={category.extension} className="flex items-center gap-2">
                        <span className="w-20 truncate text-[11px] text-ink-2">{category.extension}</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel-alt">
                          <div
                            className="h-full rounded-full bg-brand/70"
                            style={{ width: `${percentOf(category.bytes, summary.totalBytes)}%` }}
                          />
                        </div>
                        <span className="num w-20 text-right text-[10.5px] text-ink-3">{formatBytes(category.bytes)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mb-1 text-[10.5px] text-ink-3">最大文件（真实）</div>
                  <div className="divide-y divide-line-soft">
                    {summary.largest.slice(0, 5).map((file) => (
                      <div key={file.path} className="flex items-center gap-2 py-1">
                        <span className="min-w-0 flex-1 truncate text-[11px] text-ink">{file.name}</span>
                        <span className="num text-[10.5px] text-ink-3">{formatBytes(file.sizeBytes)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {summary.errors.length > 0 ? (
                <div className="mt-2 text-[10.5px] text-warning">
                  有 {summary.errors.length} 个路径因权限或占用被跳过，首项：{summary.errors[0]?.path}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </Panel>
  );
}
