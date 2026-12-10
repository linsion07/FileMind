import { useMemo, useState } from "react";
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
  Badge,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  Panel,
  Segmented,
  TextInput,
} from "@/components/ui";
import { cacheItems, riskMeta, type CacheItem, type RiskLevel } from "@/data/mock";
import { formatGB } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toast } from "@/store/app";

type Filter = "all" | RiskLevel;

const filters: { value: Filter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "safe", label: "安全" },
  { value: "caution", label: "谨慎" },
  { value: "risky", label: "高风险" },
];

export default function Cache() {
  const [items, setItems] = useState<CacheItem[]>(cacheItems);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);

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

  const toggleAll = (checked: boolean) => {
    const next = new Set(selected);
    visible.forEach((item) => (checked ? next.add(item.id) : next.delete(item.id)));
    setSelected(next);
  };

  const toggleOne = (id: string, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    setSelected(next);
  };

  const runCleanup = () => {
    setItems((prev) => prev.filter((item) => !selected.has(item.id)));
    setSelected(new Set());
    setConfirmOpen(false);
    toast("模拟清理完成", `演示环境未删除任何真实文件，共释放 ${selectedGB.toFixed(1)} GB。`, "success");
  };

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
              disabled={selected.size === 0}
              onClick={() => setConfirmOpen(true)}
            >
              清理选中{selected.size ? ` · ${formatGB(selectedGB)}` : ""}
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <SummaryCell label="可清理总量" value={totalGB.toFixed(1)} unit="GB" note={`${items.length} 个缓存位置`} />
        <SummaryCell label="安全可清理" value={safeGB.toFixed(1)} unit="GB" note="不影响应用数据" tone="success" />
        <SummaryCell label="需要确认" value={cautionGB.toFixed(1)} unit="GB" note="清理后可能变慢" tone="warning" />
        <SummaryCell label="高风险项" value={riskyGB.toFixed(1)} unit="GB" note="不可恢复，请谨慎" tone="danger" />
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

        {visible.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 />}
            title="没有匹配的缓存项"
            description="调整筛选条件或搜索关键词后再试。"
            action={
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
            }
          />
        ) : (
          <div className="overflow-x-auto">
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
                      className={cn(
                        "hover-row border-b border-line-soft text-[12px] last:border-0",
                        selected.has(item.id) && "bg-brand-soft/40",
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
            已选择 <span className="font-medium text-ink">{selected.size}</span> 项 · 预计释放{" "}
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

function SummaryCell({
  label,
  value,
  unit,
  note,
  tone,
}: {
  label: string;
  value: string;
  unit: string;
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
        <span className="num text-[24px] font-semibold leading-7 tracking-[-0.02em] text-ink">{value}</span>
        <span className="text-[11px] text-ink-3">{unit}</span>
      </div>
      <div className="mt-0.5 text-[10.5px] text-ink-3">{note}</div>
    </Panel>
  );
}
