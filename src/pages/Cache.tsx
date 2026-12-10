import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Eraser,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import {
  AnimatedNumber,
  animateFromTo,
  animateTo,
  motionDuration,
  useLayoutTransition,
  type MotionHandle,
} from "@/motion";
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  Panel,
  Progress,
  Segmented,
  TextInput,
} from "@/components/ui";
import {
  devices,
  riskMeta,
  type CacheItem,
  type RiskLevel,
} from "@/data/mock";
import { formatGB } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  cleanupItems,
  scanCache,
  type CleanupReport,
  type ScanProgress,
} from "@/services/cleanup";
import { toast } from "@/store/app";
import { RealCleanup } from "@/components/RealCleanup";
import { isDesktop } from "@/services/system";

type Filter = "all" | RiskLevel;
type Phase = "idle" | "scanning" | "scanned" | "cleaning" | "result";

const filters: { value: Filter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "safe", label: "安全" },
  { value: "caution", label: "谨慎" },
  { value: "risky", label: "高风险" },
];

const disk = devices[0];

function DemoCache() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [items, setItems] = useState<CacheItem[]>([]);
  const [scan, setScan] = useState<ScanProgress>({ scanned: 0, total: 0, reclaimableGB: 0 });
  const [clean, setClean] = useState({ processed: 0, total: 0, freedGB: 0 });
  const [report, setReport] = useState<CleanupReport | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());

  // 清理时已处理的行淡出，剩余行平滑重排
  useLayoutTransition(listRef, { duration: motionDuration.normal });

  const visible = useMemo(
    () =>
      items.filter((item) => {
        if (filter !== "all" && item.risk !== filter) return false;
        const keyword = query.trim().toLowerCase();
        if (!keyword) return true;
        return (
          item.path.toLowerCase().includes(keyword) ||
          item.software.toLowerCase().includes(keyword)
        );
      }),
    [items, filter, query],
  );

  const totalGB = items.reduce((sum, item) => sum + item.sizeGB, 0);
  const safeGB = items.filter((item) => item.risk === "safe").reduce((sum, item) => sum + item.sizeGB, 0);
  const cautionGB = items.filter((item) => item.risk === "caution").reduce((sum, item) => sum + item.sizeGB, 0);
  const riskyGB = items.filter((item) => item.risk === "risky").reduce((sum, item) => sum + item.sizeGB, 0);

  const selectedItems = items.filter((item) => selected.has(item.id));
  const selectedGB = selectedItems.reduce((sum, item) => sum + item.sizeGB, 0);
  const allVisibleSelected = visible.length > 0 && visible.every((item) => selected.has(item.id));
  const someVisibleSelected = visible.some((item) => selected.has(item.id));

  const startScan = async () => {
    if (phase === "scanning" || phase === "cleaning") return;
    setPhase("scanning");
    setItems([]);
    setSelected(new Set());
    setReport(null);
    setFilter("all");
    setQuery("");
    setScan({ scanned: 0, total: 0, reclaimableGB: 0 });
    const result = await scanCache((progress) => {
      setScan(progress);
      if (progress.latest) {
        const entry = progress.latest;
        setItems((prev) => [...prev, entry]);
      }
    });
    setItems(result.items);
    setPhase("scanned");
  };

  const toggleAll = (checked: boolean) => {
    if (phase !== "scanned") return;
    const next = new Set(selected);
    visible.forEach((item) => (checked ? next.add(item.id) : next.delete(item.id)));
    setSelected(next);
  };

  const toggleOne = (id: string, checked: boolean) => {
    if (phase !== "scanned") return;
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    setSelected(next);
  };

  const runCleanup = async () => {
    if (phase !== "scanned") return;
    const ids = new Set(selected);
    if (ids.size === 0) return;
    setConfirmOpen(false);
    setPhase("cleaning");
    setClean({ processed: 0, total: ids.size, freedGB: 0 });

    const result = await cleanupItems(ids, (item) => {
      setClean((prev) => ({
        ...prev,
        processed: prev.processed + 1,
        freedGB: prev.freedGB + (item.ok ? item.sizeGB : 0),
      }));
      const row = rowRefs.current.get(item.id);
      const remove = () => setItems((prev) => prev.filter((next) => next.id !== item.id));
      if (row) {
        animateTo(
          row,
          { opacity: 0 },
          { duration: motionDuration.fast },
          { onFinish: remove, onCancel: remove },
        );
      } else {
        remove();
      }
    });

    setSelected(new Set());
    setReport(result);
    setPhase("result");
    if (result.failed.length) {
      toast(
        "部分清理完成",
        `成功 ${result.succeeded.length} 项，失败 ${result.failed.length} 项，释放 ${result.freedGB.toFixed(1)} GB（演示）。`,
        "warning",
      );
    } else {
      toast(
        "清理完成",
        `演示环境未删除真实文件，共释放 ${result.freedGB.toFixed(1)} GB。`,
        "success",
      );
    }
  };

  const statusDetail =
    phase === "idle"
      ? "尚未检测缓存位置，开始扫描后展示可清理项。"
      : phase === "scanning"
        ? `已扫描 ${scan.scanned}/${scan.total || "…"} 个位置 · 已发现可清理 ${scan.reclaimableGB.toFixed(1)} GB`
        : phase === "scanned"
          ? `共 ${items.length} 个缓存位置 · 可清理 ${totalGB.toFixed(1)} GB`
          : phase === "cleaning"
            ? `已处理 ${clean.processed}/${clean.total} 项 · 已释放 ${clean.freedGB.toFixed(1)} GB`
            : "清理流程已结束。";

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="缓存清理"
        subtitle="识别应用缓存与临时文件，安全回收磁盘空间。"
        actions={
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
              <TextInput
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索路径或软件"
                className="w-[200px] pl-8"
                aria-label="搜索缓存"
              />
            </div>
            <Button
              variant="primary"
              icon={<Eraser />}
              disabled={phase !== "scanned" || selected.size === 0}
              onClick={() => setConfirmOpen(true)}
            >
              清理选中{selected.size ? ` · ${formatGB(selectedGB)}` : ""}
            </Button>
          </>
        }
      />

      {phase === "result" && report ? (
        <CleanupResultCard report={report} onRescan={startScan} />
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
                ) : phase === "scanned" ? (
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
                      : phase === "scanned"
                        ? "扫描完成"
                        : "清理中"}
                  {phase === "scanning" || phase === "cleaning" ? (
                    <Badge tone="brand">演示模式</Badge>
                  ) : null}
                </div>
                <div className="mt-0.5 text-[11px] text-ink-3">{statusDetail}</div>
              </div>
            </div>
            {phase === "idle" || phase === "scanned" ? (
              <Button
                size="sm"
                variant={phase === "idle" ? "primary" : "outline"}
                icon={<Search />}
                onClick={startScan}
              >
                {phase === "idle" ? "开始扫描" : "重新扫描"}
              </Button>
            ) : null}
          </div>
          {phase === "scanning" || phase === "cleaning" ? (
            <div className="mt-3 space-y-1.5">
              <Progress
                value={
                  phase === "scanning"
                    ? scan.total
                      ? (scan.scanned / scan.total) * 100
                      : 0
                    : clean.total
                      ? (clean.processed / clean.total) * 100
                      : 0
                }
                tone={phase === "cleaning" ? "success" : "brand"}
              />
              <div className="flex justify-between text-[10.5px] text-ink-3">
                <span>
                  {phase === "scanning"
                    ? `已扫描 ${scan.scanned} 个位置`
                    : `已处理 ${clean.processed}/${clean.total} 项`}
                </span>
                <span>
                  {phase === "scanning"
                    ? `可清理 ${scan.reclaimableGB.toFixed(1)} GB`
                    : `已释放 ${clean.freedGB.toFixed(1)} GB`}
                </span>
              </div>
            </div>
          ) : null}
        </Panel>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <SummaryCell label="可清理总量" value={totalGB} note={`${items.length} 个缓存位置`} />
        <SummaryCell label="安全可清理" value={safeGB} note="不影响应用数据" tone="success" />
        <SummaryCell label="需要确认" value={cautionGB} note="清理后可能变慢" tone="warning" />
        <SummaryCell label="高风险项" value={riskyGB} note="不可恢复，请谨慎" tone="danger" />
      </div>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Segmented value={filter} onChange={setFilter} options={filters} size="sm" />
            <span className="text-[11px] text-ink-3">{visible.length} 项</span>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-ink-3">
            <ShieldCheck className="size-3.5" />
            清理操作仅在此演示中模拟，不会修改磁盘
          </div>
        </div>

        {phase === "idle" ? (
          <EmptyState
            icon={<Search />}
            title="尚未扫描缓存位置"
            description="开始扫描后，将逐个检测应用缓存与临时文件，并给出可清理空间。"
            action={
              <Button variant="primary" size="sm" icon={<Eraser />} onClick={startScan}>
                开始扫描
              </Button>
            }
          />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={phase === "scanning" ? <Search /> : <CheckCircle2 />}
            title={phase === "scanning" ? "正在扫描…" : "没有匹配的缓存项"}
            description={
              phase === "scanning"
                ? "扫描结果会随检测进度实时出现。"
                : "调整筛选条件或搜索关键词后再试。"
            }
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
          <div ref={listRef} className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse">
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
                  <th className="px-2 py-2 text-left font-medium">文件路径 / 所属软件</th>
                  <th className="w-[88px] px-3 py-2 text-right font-medium">大小</th>
                  <th className="w-[84px] px-3 py-2 text-left font-medium">风险</th>
                  <th className="w-[80px] px-3 py-2 text-left font-medium">最近使用</th>
                  <th className="px-3 py-2 text-left font-medium">AI 分析建议</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((item) => {
                  const meta = riskMeta[item.risk];
                  return (
                    <tr
                      key={item.id}
                      ref={(node) => {
                        if (node) rowRefs.current.set(item.id, node);
                        else rowRefs.current.delete(item.id);
                      }}
                      data-motion-key={item.id}
                      className={cn(
                        "hover-row border-b border-line-soft text-[12px] last:border-0",
                        selected.has(item.id) && "bg-brand-soft/40",
                        phase === "cleaning" && "pointer-events-none",
                      )}
                      onClick={() => toggleOne(item.id, !selected.has(item.id))}
                    >
                      <td className="px-3 py-2" onClick={(event) => event.stopPropagation()}>
                        <Checkbox
                          checked={selected.has(item.id)}
                          onChange={(checked) => toggleOne(item.id, checked)}
                          label={`选择 ${item.software}`}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-ink">{item.software}</span>
                          <span className="truncate text-[10.5px] text-ink-3">{item.path}</span>
                        </div>
                      </td>
                      <td className="num px-3 py-2 text-right text-ink-2">{item.sizeGB.toFixed(1)} GB</td>
                      <td className="px-3 py-2">
                        <Badge tone={meta.tone} dot>
                          {meta.label}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-[11px] text-ink-3">{item.lastUsed}</td>
                      <td className="max-w-[320px] px-3 py-2 text-[11px] leading-[1.55] text-ink-2">
                        {item.suggestion}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-line-soft px-4 py-2 text-[11px] text-ink-3">
          <span>
            已选择 <span className="font-medium text-ink">{selectedItems.length}</span> 项 · 预计释放{" "}
            <span className="num font-medium text-ink">{selectedGB.toFixed(1)} GB</span>
          </span>
          <span className="hidden sm:block">风险等级由本地规则与文件访问记录估算</span>
        </div>
      </Panel>

      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="确认模拟清理"
        description={`将清理 ${selected.size} 个缓存位置，预计释放 ${selectedGB.toFixed(1)} GB 空间。此为演示环境，不会删除真实文件。`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
              取消
            </Button>
            <Button variant="primary" icon={<Trash2 />} onClick={runCleanup}>
              确认清理
            </Button>
          </>
        }
      >
        <div className="max-h-[190px] space-y-1 overflow-y-auto scroll-thin rounded-[7px] border border-line bg-panel-alt p-2">
          {selectedItems.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-3 px-1 py-1 text-[11.5px]">
              <span className="truncate text-ink-2">{item.software}</span>
              <span className="num shrink-0 text-ink-3">{item.sizeGB.toFixed(1)} GB</span>
            </div>
          ))}
        </div>
        {selectedItems.some((item) => item.risk !== "safe") ? (
          <div className="mt-2 flex items-start gap-2 rounded-[7px] border border-warning/25 bg-warning-soft px-2.5 py-2 text-[11px] leading-relaxed text-warning">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            选中项包含「谨慎」或「高风险」缓存，正式版本中请逐项确认。
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 清理结果                                                            */
/* ------------------------------------------------------------------ */

function CleanupResultCard({ report, onRescan }: { report: CleanupReport; onRescan: () => void }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const handle = useRef<MotionHandle | null>(null);
  const [display, setDisplay] = useState({ freed: 0, used: disk.usedGB });

  useEffect(() => {
    const element = cardRef.current;
    let disposed = false;
    if (element) {
      void animateFromTo(
        element,
        { opacity: 0, scale: 0.96 },
        { opacity: 1, scale: 1 },
        { type: "spring", preset: "success" },
      ).then((result) => {
        if (disposed) result.cancel();
        else handle.current = result;
      });
    }
    // 先渲染 0，下一帧再交给目标值，让数字从 0 平滑增长
    const frame = requestAnimationFrame(() =>
      setDisplay({ freed: report.freedGB, used: Math.max(0, disk.usedGB - report.freedGB) }),
    );
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      handle.current?.cancel();
    };
  }, [report]);

  const partial = report.failed.length > 0;
  const stroke = partial ? "var(--c-warning)" : "var(--c-success)";
  const availableAfter = disk.totalGB - display.used;

  return (
    <Panel className="px-4 py-4">
      <div ref={cardRef} className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <svg viewBox="0 0 104 104" className="size-[60px] shrink-0" aria-hidden>
          <circle cx="52" cy="52" r="46" fill="none" stroke="var(--c-line)" strokeWidth="6" />
          <circle
            className="cleanup-ring"
            cx="52"
            cy="52"
            r="46"
            fill="none"
            stroke={stroke}
            strokeWidth="6"
            strokeLinecap="round"
            transform="rotate(-90 52 52)"
          />
          <path
            className="cleanup-check"
            d="M33 53 L46 65 L71 40"
            fill="none"
            stroke={stroke}
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>

        <div className="min-w-[180px] flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold text-ink">
              {partial ? "部分清理完成" : "清理完成"}
            </span>
            <Badge tone="warning">演示模式</Badge>
          </div>
          <div className="mt-0.5 text-[11px] text-ink-3">
            成功 {report.succeeded.length} 项 · 失败 {report.failed.length} 项 · 共释放
          </div>
          <div className="mt-1 flex items-baseline gap-1">
            <span className="num text-[26px] font-semibold leading-8 tracking-[-0.02em] text-ink">
              <AnimatedNumber value={display.freed} format={(next) => next.toFixed(1)} />
            </span>
            <span className="text-[11px] text-ink-3">GB</span>
          </div>
        </div>

        <div className="w-full min-w-[210px] max-w-[300px]">
          <div className="flex items-center justify-between text-[10.5px] text-ink-3">
            <span>本地磁盘 C: · 已用（演示）</span>
            <span className="num text-ink-2">
              <AnimatedNumber value={display.used} format={(next) => next.toFixed(1)} /> / {disk.totalGB} GB
            </span>
          </div>
          <div className="mt-1.5">
            <Progress value={(display.used / disk.totalGB) * 100} tone={partial ? "warning" : "success"} />
          </div>
          <div className="mt-1 text-[10.5px] text-ink-3">
            可用空间 {availableAfter.toFixed(1)} GB · 演示数据，不代表真实磁盘
          </div>
        </div>

        <Button size="sm" variant="outline" icon={<Search />} onClick={onRescan}>
          重新扫描
        </Button>
      </div>

      {partial ? (
        <div className="mt-3 rounded-[7px] border border-warning/25 bg-warning-soft px-3 py-2">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-warning">
            <AlertTriangle className="size-3.5" />
            以下项目未能清理
          </div>
          <ul className="mt-1 space-y-0.5">
            {report.failed.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 text-[11px] text-ink-2">
                <span className="truncate">
                  {item.software} · {item.error}
                </span>
                <span className="num shrink-0 text-ink-3">{item.sizeGB.toFixed(1)} GB</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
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
  value: number;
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
        <span className="num text-[24px] font-semibold leading-7 tracking-[-0.02em] text-ink">
          <AnimatedNumber value={value} format={(next) => next.toFixed(1)} />
        </span>
        <span className="text-[11px] text-ink-3">GB</span>
      </div>
      <div className="mt-0.5 text-[10.5px] text-ink-3">{note}</div>
    </Panel>
  );
}

export default function Cache() {
  return isDesktop ? <RealCleanup /> : <DemoCache />;
}
