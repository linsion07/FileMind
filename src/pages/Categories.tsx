import { useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCheck,
  FolderTree,
  Play,
  Search,
  Shapes,
  Sparkles,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import {
  Badge,
  Button,
  Panel,
  PanelHeader,
  Progress,
  Segmented,
  Switch,
  TextInput,
} from "@/components/ui";
import { FileGlyph } from "@/components/fileIcons";
import {
  classificationQueue,
  classificationRules,
  type ClassificationItem,
  type ClassificationRule,
} from "@/data/mock";
import { cn } from "@/lib/utils";
import { toast } from "@/store/app";

export default function Categories() {
  const [rules, setRules] = useState<ClassificationRule[]>(classificationRules);
  const [queue, setQueue] = useState<ClassificationItem[]>(classificationQueue);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"queue" | "rules">("queue");

  const visibleQueue = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return queue;
    return queue.filter(
      (item) =>
        item.name.toLowerCase().includes(keyword) ||
        item.suggestedFolder.toLowerCase().includes(keyword),
    );
  }, [queue, query]);

  const enabledRules = rules.filter((rule) => rule.enabled).length;
  const matchedTotal = rules.reduce((sum, rule) => sum + rule.matched, 0);
  const avgConfidence = Math.round(queue.reduce((sum, item) => sum + item.confidence, 0) / (queue.length || 1));

  const applyItem = (item: ClassificationItem) => {
    setQueue((prev) => prev.filter((entry) => entry.id !== item.id));
    toast("已模拟归类", `「${item.name}」→ ${item.suggestedFolder}（演示，不会移动真实文件）。`, "success");
  };

  const applyAll = () => {
    const count = queue.length;
    setQueue([]);
    toast("已模拟应用全部建议", `共处理 ${count} 个文件，演示环境未移动真实文件。`, "success");
  };

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="智能分类"
        subtitle="让 FileMind 自动识别文件类型与用途，保持目录整洁。"
        actions={
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
              <TextInput
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索待归类文件"
                className="w-[200px] pl-8"
                aria-label="搜索待归类文件"
              />
            </div>
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: "queue", label: "待归类" },
                { value: "rules", label: "分类规则" },
              ]}
              size="sm"
            />
            <Button variant="primary" icon={<CheckCheck />} onClick={applyAll} disabled={queue.length === 0}>
              应用全部建议
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCell label="已启用规则" value={String(enabledRules)} unit={`/ ${rules.length}`} note="覆盖常见文件类型" />
        <StatCell label="本月自动归类" value={matchedTotal.toLocaleString("en-US")} unit="个文件" note="按已启用规则统计" />
        <StatCell label="待确认归类" value={String(queue.length)} unit="个文件" note="等待人工确认" />
        <StatCell label="平均置信度" value={`${avgConfidence}%`} unit="" note="基于文件名与内容特征" />
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className={cn("flex flex-col", view === "rules" ? "xl:col-span-12" : "xl:col-span-5")}>
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <FolderTree className="size-3.5 text-ink-3" />
                分类规则
              </span>
            }
            subtitle="规则按顺序执行，可随时停用"
            actions={<Badge tone="neutral">{enabledRules} 条启用</Badge>}
          />
          <div className="flex-1 divide-y divide-line-soft border-t border-line-soft">
            {rules.map((rule) => (
              <div key={rule.id} className="flex items-start gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[12.5px] font-medium text-ink">{rule.name}</span>
                    <Badge tone="neutral" className="h-[18px] text-[10px]">
                      命中 {rule.matched.toLocaleString("en-US")}
                    </Badge>
                  </div>
                  <div className="mt-0.5 text-[11px] text-ink-3">{rule.condition}</div>
                  <div className="mt-1 flex items-center gap-1 text-[11px] text-ink-2">
                    <ArrowRight className="size-3 text-ink-3" />
                    {rule.target}
                  </div>
                </div>
                <Switch
                  checked={rule.enabled}
                  label={`切换规则 ${rule.name}`}
                  onChange={(checked) => {
                    setRules((prev) =>
                      prev.map((entry) => (entry.id === rule.id ? { ...entry, enabled: checked } : entry)),
                    );
                    toast(checked ? "已启用规则" : "已停用规则", rule.name);
                  }}
                />
              </div>
            ))}
          </div>
          <div className="border-t border-line-soft px-4 py-2.5">
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-center"
              icon={<Play />}
              onClick={() => toast("规则试运行完成", "演示环境共匹配 4,864 个文件，未执行任何移动。", "success")}
            >
              试运行全部规则
            </Button>
          </div>
        </Panel>

        <Panel className={cn("flex flex-col", view === "rules" ? "hidden" : "xl:col-span-7")}>
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <Sparkles className="size-3.5 text-brand" />
                待确认归类
              </span>
            }
            subtitle="AI 根据文件名、路径与内容特征给出建议目录"
            actions={<Badge tone="brand">{queue.length} 个文件</Badge>}
          />
          {visibleQueue.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
              <span className="mb-3 flex size-10 items-center justify-center rounded-[10px] border border-line bg-panel-alt text-success">
                <CheckCheck className="size-[18px]" />
              </span>
              <div className="text-[13px] font-medium text-ink">全部归类已完成</div>
              <div className="mt-1 text-xs text-ink-3">新的文件会在下次扫描后出现在这里。</div>
            </div>
          ) : (
            <div className="flex-1 divide-y divide-line-soft border-t border-line-soft">
              {visibleQueue.map((item) => (
                <div key={item.id} className="group flex items-center gap-3 px-4 py-2.5">
                  <FileGlyph kind={item.kind} size={28} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] text-ink">{item.name}</div>
                    <div className="mt-0.5 flex items-center gap-1 text-[10.5px] text-ink-3">
                      <span className="truncate">{item.currentPath}</span>
                      <ArrowRight className="size-2.5 shrink-0" />
                      <span className="shrink-0 text-ink-2">{item.suggestedFolder}</span>
                    </div>
                    <div className="mt-1 w-full max-w-[380px]">
                      <div className="flex items-center gap-2">
                        <Progress value={item.confidence} height={3} tone={item.confidence >= 90 ? "success" : "brand"} />
                        <span className="num w-8 shrink-0 text-right text-[10px] text-ink-3">{item.confidence}%</span>
                      </div>
                    </div>
                  </div>
                  <div className="hidden w-[168px] shrink-0 text-[10.5px] leading-[1.5] text-ink-3 lg:block">
                    {item.reason}
                  </div>
                  <Button size="sm" variant="outline" onClick={() => applyItem(item)}>
                    确认
                  </Button>
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between border-t border-line-soft px-4 py-2 text-[10.5px] text-ink-3">
            <span className="flex items-center gap-1.5">
              <Shapes className="size-3" />
              归类建议由本地模拟模型生成，不会上传文件内容
            </span>
            <span>{visibleQueue.length} / {queue.length} 项</span>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function StatCell({ label, value, unit, note }: { label: string; value: string; unit: string; note: string }) {
  return (
    <Panel className="px-4 py-3">
      <div className="text-[11.5px] text-ink-2">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1">
        <span className="num text-[24px] font-semibold leading-7 tracking-[-0.02em] text-ink">{value}</span>
        {unit ? <span className="text-[11px] text-ink-3">{unit}</span> : null}
      </div>
      <div className="mt-0.5 text-[10.5px] text-ink-3">{note}</div>
    </Panel>
  );
}
