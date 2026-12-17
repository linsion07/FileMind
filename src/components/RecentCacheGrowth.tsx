import { useEffect, useState } from "react";
import { RefreshCw, Sparkles } from "lucide-react";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { Button, Panel, PanelHeader } from "@/components/ui";
import { formatBytes, formatNumber } from "@/lib/format";
import { RECENT_CACHE_QUESTION } from "@/lib/cacheGrowth";
import {
  onCacheGrowth,
  readCacheGrowth,
  refreshCacheGrowth,
  type CacheChanges,
  type CacheGrowthStatus,
} from "@/services/cleanup";
import { useAppStore } from "@/store/app";

function changeLine(changes: CacheChanges): string {
  return `新出现 ${formatNumber(changes.newFiles)} 个 · ${formatBytes(changes.newBytes)} / 原有文件增长 ${formatNumber(changes.grownFiles)} 个 · ${formatBytes(changes.grownBytes)}`;
}

export function RecentCacheGrowth({
  previewDisabled,
  onPreview,
}: {
  previewDisabled: boolean;
  onPreview: (path: string) => void;
}) {
  const [status, setStatus] = useState<CacheGrowthStatus | null>(null);
  const [requestError, setRequestError] = useState(false);
  const askAssistant = useAppStore((state) => state.askAssistant);

  useEffect(() => {
    let active = true;
    let receivedEvent = false;
    let unlisten: UnlistenFn | undefined;
    void onCacheGrowth((next) => {
      if (!active) return;
      receivedEvent = true;
      setStatus(next);
      setRequestError(false);
    }).then(async (dispose) => {
      if (!active) {
        dispose();
        return;
      }
      unlisten = dispose;
      const initial = await readCacheGrowth();
      if (active && !receivedEvent) setStatus(initial);
    }).catch(() => {
      if (active && !receivedEvent) setRequestError(true);
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const report = status?.report;
  const changedGroups = report?.groups.filter((group) => group.changes.newFiles + group.changes.grownFiles > 0) ?? [];
  const formatDate = (ms: number) => new Date(ms).toLocaleString("zh-CN", { hour12: false });
  const statusText = status?.scanning
    ? "正在检查已识别的 C 盘缓存位置…"
    : report?.comparedRoots
      ? `已对比 ${report.comparedRoots} 个位置 · 最近扫描 ${formatDate(report.scannedMs)}`
      : report?.groups.length
        ? "已建立初始基线，下次扫描开始记录变化。"
        : report
          ? "暂未完成任何缓存位置的读取。"
          : "等待首次本地扫描。";

  return (
    <Panel>
      <PanelHeader
        title="C 盘近期缓存增长"
        subtitle={statusText}
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              icon={<RefreshCw />}
              disabled={status?.scanning}
              onClick={() => {
                setRequestError(false);
                void refreshCacheGrowth().catch(() => setRequestError(true));
              }}
            >
              立即检查
            </Button>
            <Button size="sm" variant="outline" icon={<Sparkles />} onClick={() => askAssistant(RECENT_CACHE_QUESTION)}>
              问 AI 助手
            </Button>
          </>
        }
      />
      <div className="space-y-2.5 px-4 pb-3.5 text-[11px] text-ink-3">
        {requestError || status?.error ? (
          <p role="status" className="text-warning">{status?.error ?? "无法读取或刷新近期缓存记录。"}{report ? " 当前显示上次扫描结果。" : ""}</p>
        ) : null}
        {report?.skippedRoots ? (
          <p className="text-warning">{report.skippedRoots} 个位置读取不完整，未计入本次结果。</p>
        ) : null}
        {report && report.comparedRoots > 0 ? (
          <>
            <div className="font-medium text-ink">{changeLine(report.changes)}</div>
            {changedGroups.length === 0 ? <p>已比较的位置暂未发现仍在盘上的新增或增长。</p> : null}
            {changedGroups.map((group) => (
              <details key={`${group.kind}:${group.label}`} className="rounded-md border border-line bg-panel-alt px-3 py-2">
                <summary className="cursor-pointer font-medium text-ink">
                  {group.label}
                  <span className="ml-2 font-normal text-ink-3">{formatBytes(group.changes.newBytes + group.changes.grownBytes)}</span>
                </summary>
                <div className="mt-2 space-y-2">
                  {group.roots.filter((root) => root.changes.newFiles + root.changes.grownFiles > 0).map((root) => (
                    <div key={root.path} className="space-y-1.5 border-t border-line-soft pt-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="break-all font-medium text-ink-2">{root.path}</p>
                          <p className="mt-0.5">{changeLine(root.changes)} · 目前共 {formatBytes(root.currentBytes)}</p>
                        </div>
                        <Button size="sm" variant="outline" className="shrink-0" disabled={previewDisabled} onClick={() => onPreview(root.path)}>
                          预览清理
                        </Button>
                      </div>
                      {root.examples.length > 0 ? (
                        <ul className="space-y-0.5">
                          {root.examples.map((file) => (
                            <li key={file.path} className="flex items-center justify-between gap-3">
                              <span title={file.path} className="min-w-0 truncate">{file.path.slice(root.path.length + 1)}</span>
                              <span className="shrink-0">{file.newFile ? "新出现" : "增大"} · {formatBytes(file.addedBytes)}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ))}
                </div>
              </details>
            ))}
          </>
        ) : null}
        {report?.comparedRoots ? (
          <p>观察起点 {formatDate(Math.max(report.baselineMs, report.scannedMs - 24 * 60 * 60 * 1000))}</p>
        ) : null}
        <p>应用运行时每 5 分钟检查一次。近 24 小时的统计使用仍在原位置的文件大小，移入隔离区后文件仍占用磁盘。</p>
      </div>
    </Panel>
  );
}
