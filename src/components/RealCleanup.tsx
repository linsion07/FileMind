import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { UnlistenFn } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  CheckCircle2,
  Eraser,
  FolderPlus,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import { RecentCacheGrowth } from "@/components/RecentCacheGrowth";
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  Panel,
  PanelHeader,
  Progress,
  Segmented,
  TextInput,
} from "@/components/ui";
import { riskMeta, type RiskLevel } from "@/data/types";
import { cn } from "@/lib/utils";
import { toast } from "@/store/app";
import {
  cleanupBatches,
  cleanupExecute,
  cleanupPlan,
  cleanupPurge,
  cleanupQuarantineUsage,
  cleanupRestore,
  cleanupScan,
  onCleanupProgress,
  type CleanupBatch,
  type CleanupCandidate,
  type CleanupPlan,
  type CleanupProgress,
  type PlanRoot,
  type QuarantineUsage,
  type RealCleanupReport,
} from "@/services/cleanup";

type Filter = "all" | RiskLevel;
type Phase = "idle" | "scanning" | "ready" | "previewing" | "cleaning" | "result";

const filters: { value: Filter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "safe", label: "安全" },
  { value: "caution", label: "谨慎" },
  { value: "risky", label: "受保护" },
];

/** 预览对话框最多逐行展示的文件数；勾选状态仍覆盖预览里的全部文件。 */
const PREVIEW_ROWS = 200;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index >= 3 ? 2 : 0)} ${units[index]}`;
}

function formatTime(ms: number): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleString("zh-CN", { hour12: false });
}

function candidateFromRoot(root: PlanRoot): CleanupCandidate {
  const blocked = root.protectedReason ?? null;
  return {
    id: root.root.toLowerCase(),
    path: root.root,
    label: root.label || root.root,
    kind: "custom",
    risk: blocked ? "risky" : "caution",
    fileCount: root.fileCount,
    totalBytes: root.totalBytes,
    allocatedBytes: root.allocatedBytes,
    truncated: root.truncated,
    note: blocked ? "受保护目录，无法清理" : "用户添加的目录，执行前会再次复检保护规则",
    blockedReason: blocked,
  };
}

export function RealCleanup() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [candidates, setCandidates] = useState<CleanupCandidate[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [plan, setPlan] = useState<CleanupPlan | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [includePaths, setIncludePaths] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<CleanupProgress | null>(null);
  const [report, setReport] = useState<RealCleanupReport | null>(null);
  const [batches, setBatches] = useState<CleanupBatch[]>([]);
  const [usage, setUsage] = useState<QuarantineUsage | null>(null);
  const [usageError, setUsageError] = useState(false);
  const [batchBusy, setBatchBusy] = useState<string | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<CleanupBatch | null>(null);
  const [purgeConfirmed, setPurgeConfirmed] = useState(false);
  const runningRef = useRef(false);
  const scanningRef = useRef(false);

  const loadBatches = useCallback(async () => {
    try {
      setBatches(await cleanupBatches());
    } catch (error) {
      toast("读取隔离区失败", error instanceof Error ? error.message : String(error), "danger");
    }
  }, []);

  const loadUsage = useCallback(async () => {
    try {
      setUsage(await cleanupQuarantineUsage());
      setUsageError(false);
    } catch {
      // 浏览器预览环境没有真实隔离区；保留「不可用」提示，不用假数据填充
      setUsage(null);
      setUsageError(true);
    }
  }, []);

  const refreshQuarantine = useCallback(async () => {
    await Promise.all([loadBatches(), loadUsage()]);
  }, [loadBatches, loadUsage]);

  useEffect(() => {
    void refreshQuarantine();
  }, [refreshQuarantine]);

  useEffect(() => {
    let active = true;
    let unlisten: UnlistenFn | undefined;
    void onCleanupProgress((value) => {
      if (!active || !runningRef.current) return;
      setProgress(value);
    }).then((dispose) => {
      if (active) unlisten = dispose;
      else dispose();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const startScan = useCallback(async () => {
    if (runningRef.current || scanningRef.current) return;
    scanningRef.current = true;
    setPhase("scanning");
    setCandidates([]);
    setSelected(new Set());
    setReport(null);
    try {
      const found = await cleanupScan();
      setCandidates(found);
      setPhase("ready");
      if (found.length === 0) {
        toast("没有发现可清理位置", "系统目录与个人目录默认拒绝，仅识别明确的缓存目录。", "warning");
      }
    } catch (error) {
      setPhase("idle");
      toast("扫描缓存位置失败", error instanceof Error ? error.message : String(error), "danger");
    } finally {
      scanningRef.current = false;
    }
  }, []);

  const addDirectory = useCallback(async () => {
    if (runningRef.current || scanningRef.current) return;
    try {
      const picked = await open({ directory: true, multiple: false, title: "选择要预览的缓存目录" });
      if (typeof picked !== "string") return;
      scanningRef.current = true;
      const nextPlan = await cleanupPlan([picked]);
      const root = nextPlan.roots[0];
      if (!root) return;
      const candidate = candidateFromRoot(root);
      setCandidates((prev) => [candidate, ...prev.filter((item) => item.id !== candidate.id)]);
      setPhase((current) => (current === "idle" ? "ready" : current));
      if (candidate.blockedReason) {
        toast("目录受保护", candidate.blockedReason, "warning");
      } else if (candidate.fileCount === 0) {
        toast("目录为空", "未发现可清理文件。", "default");
      }
    } catch (error) {
      toast("添加目录失败", error instanceof Error ? error.message : String(error), "danger");
    } finally {
      scanningRef.current = false;
    }
  }, []);

  const visible = useMemo(
    () =>
      candidates.filter((item) => {
        if (filter !== "all" && item.risk !== filter) return false;
        const keyword = query.trim().toLowerCase();
        if (!keyword) return true;
        return (
          item.path.toLowerCase().includes(keyword) || item.label.toLowerCase().includes(keyword)
        );
      }),
    [candidates, filter, query],
  );

  const selectable = candidates.filter((item) => !item.blockedReason);
  const totalBytes = candidates.reduce((sum, item) => sum + item.allocatedBytes, 0);
  const safeBytes = candidates
    .filter((item) => item.risk === "safe" && !item.blockedReason)
    .reduce((sum, item) => sum + item.allocatedBytes, 0);
  const cautionBytes = candidates
    .filter((item) => item.risk === "caution" && !item.blockedReason)
    .reduce((sum, item) => sum + item.allocatedBytes, 0);
  const protectedCount = candidates.filter((item) => item.blockedReason).length;

  const selectedCandidates = selectable.filter((item) => selected.has(item.id));
  const selectedBytes = selectedCandidates.reduce((sum, item) => sum + item.allocatedBytes, 0);
  const allVisibleSelected =
    visible.length > 0 && visible.filter((item) => !item.blockedReason).every((item) => selected.has(item.id));
  const someVisibleSelected = visible.some((item) => selected.has(item.id));

  const planFiles = plan?.files ?? [];
  const planAllowed = planFiles.filter((file) => !file.protectedReason);
  const planSelected = planAllowed.filter((file) => includePaths.has(file.path));
  const planSelectedBytes = planSelected.reduce((sum, file) => sum + file.allocatedBytes, 0);
  const allPlanSelected = planAllowed.length > 0 && planSelected.length === planAllowed.length;
  const somePlanSelected = planSelected.length > 0 && !allPlanSelected;

  const toggleAll = (checked: boolean) => {
    if (phase !== "ready") return;
    const next = new Set(selected);
    visible.forEach((item) => {
      if (item.blockedReason) return;
      if (checked) next.add(item.id);
      else next.delete(item.id);
    });
    setSelected(next);
  };

  const toggleOne = (id: string, checked: boolean) => {
    if (phase !== "ready") return;
    const item = candidates.find((entry) => entry.id === id);
    if (!item || item.blockedReason) return;
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    setSelected(next);
  };

  const togglePlanFile = (path: string, checked: boolean) => {
    setIncludePaths((prev) => {
      const next = new Set(prev);
      if (checked) next.add(path);
      else next.delete(path);
      return next;
    });
  };

  const togglePlanAll = (checked: boolean) => {
    setIncludePaths(checked ? new Set(planAllowed.map((file) => file.path)) : new Set());
  };

  const preparePreview = async (roots: string[], selectAll: boolean) => {
    if (roots.length === 0 || scanningRef.current || runningRef.current) return;
    scanningRef.current = true;
    setPhase("previewing");
    setPlan(null);
    setIncludePaths(new Set());
    setPreviewOpen(true);
    try {
      const nextPlan = await cleanupPlan(roots);
      setPlan(nextPlan);
      setIncludePaths(
        new Set(selectAll ? nextPlan.files.filter((file) => !file.protectedReason).map((file) => file.path) : []),
      );
    } catch (error) {
      setPreviewOpen(false);
      toast("生成预览失败", error instanceof Error ? error.message : String(error), "danger");
    } finally {
      setPhase(phase);
      scanningRef.current = false;
    }
  };

  const openPreview = () =>
    preparePreview(selectedCandidates.map((item) => item.path), true);

  const executeCleanup = async () => {
    if (!plan || runningRef.current) return;
    const include = planAllowed
      .filter((file) => includePaths.has(file.path))
      .map((file) => file.path);
    if (include.length === 0) return;
    setPreviewOpen(false);
    setPhase("cleaning");
    setProgress({ batchId: "", processed: 0, total: 0, currentPath: "", quarantinedBytes: 0, failed: 0 });
    runningRef.current = true;
    try {
      const result = await cleanupExecute(
        plan.roots.map((root) => root.root),
        include,
      );
      setReport(result);
      setSelected(new Set());
      setIncludePaths(new Set());
      setPhase("result");
      // 隔离完成后重新枚举剩余缓存位置，结果卡片保持显示
      try {
        setCandidates(await cleanupScan());
      } catch {
        // 重新枚举失败不影响本次隔离结果
      }
      await refreshQuarantine();
      if (result.failedFiles > 0) {
        toast(
          "部分文件已隔离",
          `成功 ${result.movedFiles} 个，失败 ${result.failedFiles} 个；失败项保留在原位置。`,
          "warning",
        );
      } else {
        toast(
          "已移入隔离区",
          `${result.movedFiles} 个文件已隔离（可恢复），实际释放 0 B。`,
          "success",
        );
      }
    } catch (error) {
      setPhase("ready");
      toast("隔离清理失败", error instanceof Error ? error.message : String(error), "danger");
    } finally {
      runningRef.current = false;
    }
  };

  const restoreBatch = async (batch: CleanupBatch) => {
    if (batchBusy) return;
    setBatchBusy(batch.batchId);
    try {
      const result = await cleanupRestore(batch.batchId);
      await refreshQuarantine();
      if (result.failedFiles > 0) {
        toast(
          "部分文件未恢复",
          `已恢复 ${result.restoredFiles} 个，失败 ${result.failedFiles} 个。`,
          "warning",
        );
      } else {
        toast("已恢复", `${result.restoredFiles} 个文件已回到原位置（${formatBytes(result.restoredBytes)}）。`, "success");
      }
    } catch (error) {
      toast("恢复失败", error instanceof Error ? error.message : String(error), "danger");
    } finally {
      setBatchBusy(null);
    }
  };

  const purgeBatch = async () => {
    if (!purgeTarget || !purgeConfirmed) return;
    const target = purgeTarget;
    setPurgeTarget(null);
    setPurgeConfirmed(false);
    setBatchBusy(target.batchId);
    try {
      const result = await cleanupPurge(target.batchId, true);
      await refreshQuarantine();
      toast(
        "已永久删除",
        `删除 ${result.deletedFiles} 个文件，实际释放 ${formatBytes(result.freedBytes)}。此操作不可恢复。`,
        result.failures.length ? "warning" : "success",
      );
    } catch (error) {
      toast("永久删除失败", error instanceof Error ? error.message : String(error), "danger");
    } finally {
      setBatchBusy(null);
    }
  };

  const statusDetail =
    phase === "idle"
      ? "尚未检测缓存位置。清理默认移入可恢复隔离区，不会永久删除。"
      : phase === "scanning"
        ? "正在依据本地保护规则识别缓存位置…"
        : phase === "cleaning"
          ? `正在隔离 ${progress?.processed ?? 0}/${progress?.total ?? 0} 个文件 · 已隔离 ${formatBytes(progress?.quarantinedBytes ?? 0)}`
          : phase === "result"
            ? "隔离完成，可在下方「隔离区」恢复或永久删除。"
            : `已识别 ${selectable.length} 个可清理位置 · 共 ${formatBytes(totalBytes)}`;

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="缓存清理"
        subtitle="识别缓存与临时文件，默认移入可恢复隔离区，永久删除需单独确认。"
        demo={false}
        actions={
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
              <TextInput
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索路径或来源"
                className="w-[190px] pl-8"
                aria-label="搜索缓存位置"
              />
            </div>
            <Button size="md" variant="outline" icon={<FolderPlus />} onClick={addDirectory}>
              添加目录
            </Button>
            <Button
              variant="primary"
              icon={<Eraser />}
              disabled={phase !== "ready" || selected.size === 0}
              onClick={openPreview}
            >
              隔离选中{selected.size ? ` · ${formatBytes(selectedBytes)}` : ""}
            </Button>
          </>
        }
      />

      <RecentCacheGrowth
        previewDisabled={phase === "scanning" || phase === "previewing" || phase === "cleaning"}
        onPreview={(path) => void preparePreview([path], false)}
      />

      {phase === "result" && report ? (
        <ResultCard report={report} onRescan={startScan} />
      ) : (
        <Panel className="px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className={cn(
                  "flex size-7 items-center justify-center rounded-full border",
                  phase === "idle"
                    ? "border-line bg-panel-alt text-ink-3"
                    : phase === "scanning" || phase === "cleaning"
                      ? "border-brand/25 bg-brand-soft text-brand"
                      : "border-success/25 bg-success-soft text-success",
                )}
              >
                {phase === "idle" ? (
                  <ShieldCheck className="size-3.5" />
                ) : phase === "ready" ? (
                  <CheckCircle2 className="size-3.5" />
                ) : (
                  <Eraser className="size-3.5" />
                )}
              </span>
              <div>
                <div className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
                  {phase === "idle"
                    ? "待扫描"
                    : phase === "scanning"
                      ? "扫描中"
                      : phase === "cleaning"
                        ? "隔离中"
                        : "就绪"}
                  <Badge tone="success">真实能力 · 只读扫描 + 隔离移动</Badge>
                </div>
                <div className="mt-0.5 text-[11px] text-ink-3">{statusDetail}</div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {phase === "idle" || phase === "ready" ? (
                <Button
                  size="sm"
                  variant={phase === "idle" ? "primary" : "outline"}
                  icon={<RefreshCw />}
                  onClick={startScan}
                >
                  {phase === "idle" ? "扫描缓存位置" : "重新扫描"}
                </Button>
              ) : null}
            </div>
          </div>
          {phase === "scanning" || phase === "cleaning" ? (
            <div className="mt-3 space-y-1.5">
              <Progress
                value={
                  phase === "cleaning" && progress?.total
                    ? (progress.processed / progress.total) * 100
                    : phase === "scanning"
                      ? 60
                      : 0
                }
                tone={phase === "cleaning" ? "success" : "brand"}
              />
              <div className="flex justify-between gap-4 text-[10.5px] text-ink-3">
                <span className="truncate">
                  {phase === "scanning"
                    ? "正在测量缓存目录大小…"
                    : progress?.currentPath || "正在写入隔离区…"}
                </span>
                <span className="shrink-0">
                  {phase === "scanning"
                    ? "本地读取，不联网"
                    : `已隔离 ${formatBytes(progress?.quarantinedBytes ?? 0)} · 失败 ${progress?.failed ?? 0}`}
                </span>
              </div>
            </div>
          ) : null}
        </Panel>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <SummaryCell label="可清理总量" value={formatBytes(totalBytes)} note={`${candidates.length} 个缓存位置`} />
        <SummaryCell label="安全可清理" value={formatBytes(safeBytes)} note="浏览器与包管理器缓存" tone="success" />
        <SummaryCell label="需要确认" value={formatBytes(cautionBytes)} note="清理后应用可能短暂变慢" tone="warning" />
        <SummaryCell
          label="受保护位置"
          value={`${protectedCount} 项`}
          note="系统 / 个人 / 凭据目录默认拒绝"
          tone="danger"
        />
      </div>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Segmented value={filter} onChange={setFilter} options={filters} size="sm" />
            <span className="text-[11px] text-ink-3">{visible.length} 项</span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-ink-3">
            <ShieldAlert className="size-3.5" />
            系统目录、个人文件、Git 仓库、数据库与凭据文件一律拒绝
          </div>
        </div>

        {phase === "idle" ? (
          <EmptyState
            icon={<Search />}
            title="尚未扫描缓存位置"
            description="扫描会读取本机明确的缓存目录（Temp、浏览器缓存、包管理器缓存等），全部在本机完成。"
            action={
              <Button variant="primary" size="sm" icon={<Eraser />} onClick={startScan}>
                扫描缓存位置
              </Button>
            }
          />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={phase === "scanning" ? <Search /> : <CheckCircle2 />}
            title={phase === "scanning" ? "正在扫描…" : "没有匹配的缓存位置"}
            description={phase === "scanning" ? "扫描完成后会列出可清理位置。" : "调整筛选或搜索关键词后再试。"}
            action={
              phase === "scanning" ? undefined : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setFilter("all");
                    setQuery("");
                  }}
                >
                  重置筛选
                </Button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse">
              <thead>
                <tr className="border-b border-line-soft bg-panel-alt/60 text-[10.5px] text-ink-3">
                  <th className="w-9 px-3 py-2 text-left">
                    <Checkbox
                      checked={allVisibleSelected}
                      indeterminate={!allVisibleSelected && someVisibleSelected}
                      onChange={toggleAll}
                      label="全选当前列表"
                    />
                  </th>
                  <th className="px-2 py-2 text-left font-medium">位置 / 来源</th>
                  <th className="w-[92px] px-3 py-2 text-right font-medium">文件数</th>
                  <th className="w-[96px] px-3 py-2 text-right font-medium">占用</th>
                  <th className="w-[84px] px-3 py-2 text-left font-medium">风险</th>
                  <th className="px-3 py-2 text-left font-medium">说明</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((item) => {
                  const meta = riskMeta[item.risk];
                  const blocked = Boolean(item.blockedReason);
                  return (
                    <tr
                      key={item.id}
                      className={cn(
                        "hover-row border-b border-line-soft text-[12px] last:border-0",
                        selected.has(item.id) && "bg-brand-soft/40",
                        blocked && "opacity-70",
                      )}
                      onClick={() => toggleOne(item.id, !selected.has(item.id))}
                    >
                      <td className="px-3 py-2" onClick={(event) => event.stopPropagation()}>
                        <Checkbox
                          checked={selected.has(item.id)}
                          onChange={(checked) => toggleOne(item.id, checked)}
                          label={`选择 ${item.label}`}
                        />
                      </td>
                      <td className="max-w-[420px] px-2 py-2">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-ink">{item.label}</span>
                          {item.truncated ? <Badge tone="neutral">统计已达上限</Badge> : null}
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-ink-3">{item.path}</div>
                      </td>
                      <td className="num px-3 py-2 text-right text-ink-2">
                        {item.fileCount.toLocaleString("zh-CN")}
                      </td>
                      <td className="num px-3 py-2 text-right text-ink-2">{formatBytes(item.allocatedBytes)}</td>
                      <td className="px-3 py-2">
                        <Badge tone={blocked ? "danger" : meta.tone} dot>
                          {blocked ? "受保护" : meta.label}
                        </Badge>
                      </td>
                      <td className="max-w-[300px] px-3 py-2 text-[11px] leading-[1.55] text-ink-2">
                        {item.blockedReason ?? item.note}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft px-4 py-2 text-[11px] text-ink-3">
          <span>
            已选择 <span className="font-medium text-ink">{selectedCandidates.length}</span> 项 · 预计隔离{" "}
            <span className="num font-medium text-ink">{formatBytes(selectedBytes)}</span>
          </span>
          <span>隔离移动不等于释放空间，实际释放会单独统计</span>
        </div>
      </Panel>

      <QuarantinePanel
        batches={batches}
        usage={usage}
        usageError={usageError}
        busy={batchBusy}
        onRefresh={() => void refreshQuarantine()}
        onRestore={restoreBatch}
        onPurge={(batch) => {
          setPurgeTarget(batch);
          setPurgeConfirmed(false);
        }}
      />

      {/* 清理前完整预览 */}
      <Dialog
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="清理前预览"
        description={
          plan
            ? `已选择 ${planSelected.length.toLocaleString("zh-CN")} 个文件，预计占用 ${formatBytes(
                planSelectedBytes,
              )}；受保护文件 ${plan.protectedFiles} 个会被跳过。`
            : "正在生成预览…"
        }
        width={640}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPreviewOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              icon={<Eraser />}
              disabled={!plan || planSelected.length === 0}
              onClick={executeCleanup}
            >
              移入隔离区
            </Button>
          </>
        }
      >
        {!plan ? (
          <div className="py-6 text-center text-[12px] text-ink-3">正在读取本机文件清单…</div>
        ) : (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-[7px] border border-line bg-panel-alt px-2.5 py-2">
                <div className="text-[10.5px] text-ink-3">已选文件</div>
                <div className="num mt-0.5 text-[13px] font-medium text-ink">
                  {planSelected.length.toLocaleString("zh-CN")}
                  <span className="text-[10.5px] font-normal text-ink-3"> / {planAllowed.length.toLocaleString("zh-CN")}</span>
                </div>
              </div>
              <div className="rounded-[7px] border border-line bg-panel-alt px-2.5 py-2">
                <div className="text-[10.5px] text-ink-3">已选可恢复大小</div>
                <div className="num mt-0.5 text-[13px] font-medium text-ink">
                  {formatBytes(planSelectedBytes)}
                </div>
              </div>
              <div className="rounded-[7px] border border-line bg-panel-alt px-2.5 py-2">
                <div className="text-[10.5px] text-ink-3">受保护跳过</div>
                <div className="num mt-0.5 text-[13px] font-medium text-ink">
                  {plan.protectedFiles.toLocaleString("zh-CN")}
                </div>
              </div>
            </div>

            <div className="rounded-[7px] border border-line">
              <div className="flex items-center justify-between gap-3 border-b border-line-soft px-2.5 py-1.5 text-[10.5px] text-ink-3">
                <label className="flex items-center gap-1.5">
                  <Checkbox
                    checked={allPlanSelected}
                    indeterminate={somePlanSelected}
                    onChange={togglePlanAll}
                    label="全选预览文件"
                  />
                  <span>全选</span>
                </label>
                <span className="truncate">
                  显示前 {Math.min(plan.files.length, PREVIEW_ROWS)} 条 · 预览共 {plan.files.length} 条
                  {plan.files.length > PREVIEW_ROWS ? " · 未显示的行沿用当前勾选状态" : ""}
                </span>
              </div>
              <div className="max-h-[220px] overflow-y-auto scroll-thin p-1.5">
                {plan.files.slice(0, PREVIEW_ROWS).map((file) => {
                  const blocked = Boolean(file.protectedReason);
                  const checked = !blocked && includePaths.has(file.path);
                  return (
                    <div
                      key={file.path}
                      className={cn(
                        "flex items-center gap-2 rounded-[5px] px-1.5 py-1 text-[11px] hover:bg-hover",
                        blocked && "opacity-70",
                      )}
                      onClick={() => {
                        if (!blocked) togglePlanFile(file.path, !checked);
                      }}
                    >
                      {blocked ? (
                        <span
                          aria-hidden
                          className="inline-block size-[15px] shrink-0 rounded-[4px] border border-dashed border-line-strong bg-panel-alt"
                        />
                      ) : (
                        <Checkbox
                          checked={checked}
                          onChange={(value) => togglePlanFile(file.path, value)}
                          label={`选择 ${file.path}`}
                        />
                      )}
                      <span className="min-w-0 flex-1 truncate text-ink-2">{file.path}</span>
                      {blocked ? (
                        <span className="shrink-0 text-[10px] text-danger">受保护</span>
                      ) : null}
                      <span className="num shrink-0 text-ink-3">{formatBytes(file.sizeBytes)}</span>
                    </div>
                  );
                })}
                {plan.files.length === 0 ? (
                  <div className="px-2 py-4 text-center text-[11px] text-ink-3">没有可隔离的文件。</div>
                ) : null}
              </div>
            </div>

            {plan.truncated ? (
              <div className="rounded-[7px] border border-warning/25 bg-warning-soft px-2.5 py-2 text-[10.5px] leading-relaxed text-ink-2">
                <div className="flex items-center gap-1.5 font-medium text-warning">
                  <AlertTriangle className="size-3.5" />
                  预览清单已达上限（最多 {plan.files.length} 条）
                </div>
                <div className="mt-0.5">
                  未列出的文件本次不会被移动，仍保留在原位置；可缩小目录范围或分批清理。
                </div>
              </div>
            ) : null}

            {plan.protectedExamples.length > 0 ? (
              <div className="rounded-[7px] border border-warning/25 bg-warning-soft px-2.5 py-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-warning">
                  <ShieldAlert className="size-3.5" />
                  已按保护规则跳过（不会移动）
                </div>
                <ul className="mt-1 space-y-0.5">
                  {plan.protectedExamples.slice(0, 4).map((item) => (
                    <li key={item.path} className="truncate text-[10.5px] text-ink-2">
                      {item.path} · {item.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="flex items-start gap-2 rounded-[7px] border border-line bg-panel-alt px-2.5 py-2 text-[11px] leading-relaxed text-ink-2">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
              文件会移动到应用数据目录下的隔离区，可随时恢复；本次操作的实际释放空间为 0，只有永久删除才计入释放。
            </div>
          </div>
        )}
      </Dialog>

      {/* 永久删除二次确认 */}
      <Dialog
        open={purgeTarget !== null}
        onClose={() => {
          setPurgeTarget(null);
          setPurgeConfirmed(false);
        }}
        title="永久删除隔离文件"
        description={
          purgeTarget
            ? `将永久删除 ${purgeTarget.quarantinedCount} 个文件（${formatBytes(
                purgeTarget.totalBytes,
              )}），此操作无法撤销。`
            : undefined
        }
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setPurgeTarget(null);
                setPurgeConfirmed(false);
              }}
            >
              取消
            </Button>
            <Button variant="danger" icon={<Trash2 />} disabled={!purgeConfirmed} onClick={purgeBatch}>
              确认永久删除
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <div className="rounded-[7px] border border-danger/25 bg-danger-soft px-2.5 py-2 text-[11px] leading-relaxed text-danger">
            永久删除只针对已隔离的副本，不会影响原位置之外的文件。请确认不再需要还原这些文件。
          </div>
          <label className="flex items-start gap-2 rounded-[7px] border border-line px-2.5 py-2 text-[11.5px] text-ink-2">
            <Checkbox
              checked={purgeConfirmed}
              onChange={setPurgeConfirmed}
              label="确认永久删除隔离文件"
            />
            <span>我已确认永久删除这批隔离文件，理解此操作不可恢复。</span>
          </label>
        </div>
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 结果卡片                                                            */
/* ------------------------------------------------------------------ */

function ResultCard({ report, onRescan }: { report: RealCleanupReport; onRescan: () => void }) {
  const partial = report.failedFiles > 0;
  return (
    <Panel className="px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-2.5">
          <span
            className={cn(
              "flex size-8 items-center justify-center rounded-full border",
              partial ? "border-warning/25 bg-warning-soft text-warning" : "border-success/25 bg-success-soft text-success",
            )}
          >
            {partial ? <AlertTriangle className="size-4" /> : <CheckCircle2 className="size-4" />}
          </span>
          <div>
            <div className="text-[13px] font-semibold text-ink">
              {partial ? "部分文件已隔离" : "已移入隔离区"}
            </div>
            <div className="mt-0.5 text-[11px] text-ink-3">
              批次 {report.batchId} · 成功 {report.movedFiles} 个 · 失败 {report.failedFiles} 个 · 跳过{" "}
              {report.skippedFiles} 个
            </div>
          </div>
        </div>
        <div className="flex items-baseline gap-5">
          <div>
            <div className="text-[10.5px] text-ink-3">已隔离（可恢复）</div>
            <div className="num text-[20px] font-semibold leading-7 text-ink">
              {formatBytes(report.quarantinedBytes)}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] text-ink-3">实际释放</div>
            <div className="num text-[20px] font-semibold leading-7 text-ink">{formatBytes(report.freedBytes)}</div>
          </div>
        </div>
        <Button size="sm" variant="outline" icon={<RefreshCw />} onClick={onRescan}>
          重新扫描
        </Button>
      </div>

      {partial ? (
        <div className="mt-3 rounded-[7px] border border-warning/25 bg-warning-soft px-3 py-2">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-warning">
            <AlertTriangle className="size-3.5" />
            以下文件未能隔离，已保留在原位置
          </div>
          <ul className="mt-1 space-y-0.5">
            {report.failures.slice(0, 6).map((item) => (
              <li key={item.path} className="truncate text-[11px] text-ink-2">
                {item.path} · {item.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-2 truncate text-[10.5px] text-ink-3">操作日志：{report.logPath}</div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* 隔离区                                                              */
/* ------------------------------------------------------------------ */

function QuarantinePanel({
  batches,
  usage,
  usageError,
  busy,
  onRefresh,
  onRestore,
  onPurge,
}: {
  batches: CleanupBatch[];
  usage: QuarantineUsage | null;
  usageError: boolean;
  busy: string | null;
  onRefresh: () => void;
  onRestore: (batch: CleanupBatch) => void;
  onPurge: (batch: CleanupBatch) => void;
}) {
  const ratio = usage && usage.limitBytes > 0 ? Math.min(1, usage.usedBytes / usage.limitBytes) : 0;
  const full = Boolean(usage && usage.limitBytes > 0 && usage.usedBytes >= usage.limitBytes);
  const near = Boolean(usage && !full && ratio >= 0.8);

  return (
    <Panel>
      <PanelHeader
        title="隔离区"
        subtitle="清理的文件先移入隔离区，可恢复；永久删除需要单独确认。"
        actions={
          <Button size="sm" variant="ghost" icon={<RefreshCw />} onClick={onRefresh}>
            刷新
          </Button>
        }
      />
      <div className="border-b border-line-soft px-4 py-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[11px] text-ink-3">
          <span className="flex items-center gap-1.5">
            <HardDrive className="size-3.5" />
            隔离区占用
            <span className="num font-medium text-ink">
              {usage ? formatBytes(usage.usedBytes) : "—"}
            </span>
            <span>/ 上限 {usage ? formatBytes(usage.limitBytes) : "—"}</span>
          </span>
          <span className={cn(full ? "text-danger" : near ? "text-warning" : "text-ink-3")}>
            {usage
              ? full
                ? "已达上限：新的清理会被拒绝，请先恢复或永久删除已有批次"
                : near
                  ? "已接近上限，建议先恢复或永久删除不再需要的批次"
                  : `${usage.itemCount} 个文件 · ${usage.batchCount} 个批次`
              : usageError
                ? "占用统计不可用（需要桌面端）"
                : "正在读取占用…"}
          </span>
        </div>
        {usage ? (
          <Progress
            className="mt-1.5"
            value={ratio * 100}
            tone={full ? "danger" : near ? "warning" : "brand"}
            height={4}
          />
        ) : null}
      </div>
      {batches.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck />}
          title="隔离区为空"
          description="执行清理后，文件会先移入这里，随时可以恢复。"
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse">
            <thead>
              <tr className="border-b border-line-soft bg-panel-alt/60 text-[10.5px] text-ink-3">
                <th className="px-4 py-2 text-left font-medium">批次时间</th>
                <th className="w-[96px] px-3 py-2 text-right font-medium">文件数</th>
                <th className="w-[110px] px-3 py-2 text-right font-medium">占用</th>
                <th className="w-[150px] px-3 py-2 text-left font-medium">状态</th>
                <th className="w-[190px] px-4 py-2 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((batch) => {
                const active = batch.quarantinedCount > 0;
                return (
                  <tr key={batch.batchId} className="border-b border-line-soft text-[12px] last:border-0">
                    <td className="px-4 py-2">
                      <div className="font-medium text-ink">{formatTime(batch.createdMs)}</div>
                      <div className="mt-0.5 truncate text-[10.5px] text-ink-3">{batch.batchId}</div>
                    </td>
                    <td className="num px-3 py-2 text-right text-ink-2">
                      {batch.quarantinedCount}/{batch.itemCount}
                    </td>
                    <td className="num px-3 py-2 text-right text-ink-2">{formatBytes(batch.totalBytes)}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {active ? <Badge tone="brand" dot>可恢复</Badge> : null}
                        {batch.restoredCount > 0 ? <Badge tone="success">已恢复 {batch.restoredCount}</Badge> : null}
                        {batch.purgedCount > 0 ? <Badge tone="neutral">已删除 {batch.purgedCount}</Badge> : null}
                        {batch.failedCount > 0 ? <Badge tone="warning">失败 {batch.failedCount}</Badge> : null}
                      </div>
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          icon={<RotateCcw />}
                          disabled={!active || busy !== null}
                          onClick={() => onRestore(batch)}
                        >
                          {busy === batch.batchId ? "处理中…" : "恢复全部"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Trash2 />}
                          disabled={!active || busy !== null}
                          onClick={() => onPurge(batch)}
                          className="text-danger hover:bg-danger-soft hover:text-danger"
                        >
                          永久删除
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* 汇总                                                                */
/* ------------------------------------------------------------------ */

function SummaryCell({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  tone?: "success" | "warning" | "danger";
}) {
  const toneClass = {
    success: "text-success",
    warning: "text-warning",
    danger: "text-danger",
  } as const;
  return (
    <Panel className="px-4 py-3">
      <div className="flex items-center justify-between">
        <span className="text-[11.5px] text-ink-2">{label}</span>
        {tone ? <span className={cn("size-1.5 rounded-full bg-current", toneClass[tone])} /> : null}
      </div>
      <div className="mt-1.5 flex items-baseline gap-1">
        <span className="num text-[22px] font-semibold leading-7 tracking-[-0.02em] text-ink">{value}</span>
      </div>
      <div className="mt-0.5 text-[10.5px] text-ink-3">{note}</div>
    </Panel>
  );
}
