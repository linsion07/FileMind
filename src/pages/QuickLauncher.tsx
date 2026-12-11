/**
 * Alt+Space 全局快速搜索浮窗。
 *
 * - 复用主界面的设计令牌，不引入新的导航结构；窗口本身由 Rust 侧创建与显隐。
 * - 检索走本地索引（`searchFiles`），自然语言条件由本地规则解析；
 *   只有用户显式点击「AI 解析」才会把检索语句发给已配置的模型，且不发送任何路径。
 * - 浮窗不做任何写入操作：Enter 打开、Ctrl+Enter 定位到资源管理器、Esc 隐藏。
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  CornerDownLeft,
  FolderSearch,
  LoaderCircle,
  MapPin,
  Search as SearchIcon,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui";
import { FileGlyph, kindOfExtension } from "@/components/fileIcons";
import { computeCost, estimateTokens, localDayKey, quotaState } from "@/lib/aiPolicy";
import { formatBytes } from "@/lib/format";
import {
  describePlan,
  hasStructuredFilters,
  parseAiFilters,
  parseQuery,
  type QueryPlan,
} from "@/lib/nlQuery";
import { cn } from "@/lib/utils";
import { chat, newRequestId } from "@/services/ai";
import {
  onQuickShow,
  quickHide,
  searchFiles,
  type SearchHit,
  type SearchResponse,
} from "@/services/search";
import { openPath, revealPath } from "@/services/system";
import { findModel, priceKey, useAiStore } from "@/store/ai";

const RESULT_LIMIT = 60;
const AI_TIMEOUT_MS = 30_000;

const AI_SYSTEM_PROMPT = [
  "你是文件检索条件解析器：把用户的检索意图转换为 JSON，只输出 JSON，不要解释。",
  '字段：{"keyword":string,"kinds":string[],"extensions":string[],"minSize":number,"maxSize":number,"modifiedAfterMs":number,"modifiedBeforeMs":number,"dirsOnly":boolean,"filesOnly":boolean,"sort":"size"|"modified"}',
  "kinds 只允许 image、video、audio、document、sheet、slide、archive、code、app。",
  "大小单位为字节，时间单位为毫秒时间戳；无法确定的字段直接省略。",
].join("\n");

const SUGGESTIONS = [
  "最近 7 天大于 100MB 的视频",
  "昨天的 .pdf 文件",
  "最大的文件",
  "最近一个月改过的表格",
];

function timeLabel(ms: number): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" });
}

export default function QuickLauncher() {
  const [query, setQuery] = useState("");
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [aiPlan, setAiPlan] = useState<QueryPlan | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  const requestToken = useRef(0);

  const providers = useAiStore((state) => state.providers);
  const roles = useAiStore((state) => state.roles);
  const usage = useAiStore((state) => state.usage);
  const quota = useAiStore((state) => state.quota);
  const prices = useAiStore((state) => state.prices);
  const recordUsage = useAiStore((state) => state.recordUsage);

  const aiTarget = useMemo(() => findModel(providers, roles.fast), [providers, roles.fast]);
  const plan = useMemo(() => aiPlan ?? parseQuery(query), [aiPlan, query]);
  const chips = useMemo(() => describePlan(plan), [plan]);
  const hits = response?.hits ?? [];

  // 热键每次唤起都把浮窗恢复到初始状态
  useEffect(() => {
    let dispose: (() => void) | undefined;
    void onQuickShow(() => {
      setQuery("");
      setAiPlan(null);
      setAiNote(null);
      setError(null);
      setResponse(null);
      setSelected(0);
      setFocusKey((value) => value + 1);
    }).then((unlisten) => {
      dispose = unlisten;
    });
    return () => dispose?.();
  }, []);

  // 输入即检索：150ms 防抖，token 丢弃过期响应
  useEffect(() => {
    if (!plan.keyword && !hasStructuredFilters(plan)) {
      setResponse(null);
      setError(null);
      return;
    }
    const timer = window.setTimeout(() => {
      const token = ++requestToken.current;
      setSearching(true);
      searchFiles(plan.keyword, RESULT_LIMIT, {
        extensions: plan.extensions,
        kinds: plan.kinds,
        minSize: plan.minSize,
        maxSize: plan.maxSize,
        modifiedAfterMs: plan.modifiedAfterMs,
        modifiedBeforeMs: plan.modifiedBeforeMs,
        dirsOnly: plan.dirsOnly,
        filesOnly: plan.filesOnly,
        sort: plan.sort,
      })
        .then((result) => {
          if (token !== requestToken.current) return;
          setResponse(result);
          setSelected(0);
          setError(null);
        })
        .catch((reason: unknown) => {
          if (token !== requestToken.current) return;
          setResponse(null);
          setError(reason instanceof Error ? reason.message : String(reason));
        })
        .finally(() => {
          if (token === requestToken.current) setSearching(false);
        });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [plan]);

  useEffect(() => {
    if (selected <= 0) return;
    document.getElementById(`quick-hit-${selected}`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const openHit = async (hit: SearchHit, reveal: boolean) => {
    try {
      if (reveal || hit.isDir) await revealPath(hit.path);
      else await openPath(hit.path);
      await quickHide();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const runAiParse = async () => {
    const trimmed = query.trim();
    if (!trimmed || aiBusy) return;
    if (!aiTarget) {
      setAiNote("尚未绑定可用的快速模型，请先在「设置 · AI 助手」中绑定。");
      return;
    }
    if (aiTarget.provider.requiresKey && !aiTarget.provider.hasCredential) {
      setAiNote("该服务商尚未保存 API Key，无法发起 AI 解析。");
      return;
    }
    if (quota.enabled) {
      const state = quotaState(
        usage.map((item) => item.day),
        quota.dailyRequests,
        localDayKey(),
      );
      if (state.exceeded) {
        setAiNote(`已达到今日额度（${quota.dailyRequests} 次），明日恢复。`);
        return;
      }
    }

    setAiBusy(true);
    setAiNote(null);
    const messages = [
      { role: "system" as const, content: AI_SYSTEM_PROMPT },
      { role: "user" as const, content: `${trimmed}\n\n当前毫秒时间戳：${Date.now()}` },
    ];
    try {
      const requestId = await newRequestId();
      const result = await chat({
        requestId,
        protocol: aiTarget.provider.protocol,
        baseUrl: aiTarget.provider.baseUrl,
        modelId: aiTarget.model.modelId,
        providerId: aiTarget.provider.id,
        messages,
        temperature: 0,
        maxTokens: Math.min(aiTarget.provider.request.maxTokens, 400),
        topP: 1,
        timeoutMs: Math.min(aiTarget.provider.request.timeoutMs, AI_TIMEOUT_MS),
      });
      const fallback = parseQuery(trimmed);
      const parsed = parseAiFilters(result.content, fallback);
      if (!parsed) {
        setAiNote("AI 返回内容无法解析为检索条件，已保留本地解析结果。");
        return;
      }
      setAiPlan(parsed);
      const promptTokens =
        result.promptTokens ?? estimateTokens(messages.map((message) => message.content).join("\n"));
      const completionTokens = result.completionTokens ?? estimateTokens(result.content);
      const price = prices[priceKey(aiTarget.provider.id, aiTarget.model.modelId)] ?? null;
      recordUsage({
        id: requestId,
        at: Date.now(),
        day: localDayKey(),
        providerId: aiTarget.provider.id,
        modelId: aiTarget.model.modelId,
        role: "fast",
        source: "cloud",
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
        latencyMs: result.latencyMs,
        cost: computeCost({ promptTokens, completionTokens }, price),
        currency: price?.currency ?? null,
      });
      setAiNote(`已由 ${aiTarget.model.displayName} 解析条件（仅发送检索语句，不含路径）`);
    } catch (reason) {
      setAiNote(`AI 解析失败：${reason instanceof Error ? reason.message : String(reason)}`);
    } finally {
      setAiBusy(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      void quickHide();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (hits.length === 0) return;
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setSelected((index) => Math.min(Math.max(index + delta, 0), hits.length - 1));
      return;
    }
    if (event.key === "Enter") {
      const hit = hits[selected];
      if (!hit) return;
      event.preventDefault();
      void openHit(hit, event.ctrlKey || event.metaKey);
    }
  };

  const status = searching
    ? "检索中…"
    : response
      ? `${response.total} 条结果 · ${response.elapsedMs} ms`
      : "输入关键词或自然语言条件";

  return (
    <div
      className="flex h-screen flex-col overflow-hidden border border-line-strong bg-app text-ink"
      onKeyDown={onKeyDown}
    >
      <div data-tauri-drag-region className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <SearchIcon className="size-4 shrink-0 text-ink-3" />
        <input
          key={focusKey}
          autoFocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setAiPlan(null);
            setAiNote(null);
          }}
          placeholder="试试：最近 7 天大于 100MB 的视频"
          aria-label="快速搜索"
          className="h-8 min-w-0 flex-1 bg-transparent text-[14px] text-ink placeholder:text-ink-3 focus:outline-none"
        />
        {searching ? <LoaderCircle className="size-3.5 shrink-0 animate-spin text-ink-3" /> : null}
        <kbd className="shrink-0 rounded-[4px] border border-line bg-panel px-1.5 py-0.5 text-[10px] text-ink-3">
          Esc
        </kbd>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 text-[10px] text-ink-3">
          {chips.length > 0 ? (
            chips.map((label) => (
              <Badge key={label} tone="neutral">
                {label}
              </Badge>
            ))
          ) : (
            <span>本地规则优先；输入自然语言可直接筛选类型、大小与修改时间。</span>
          )}
          <button
            type="button"
            onClick={() => void runAiParse()}
            disabled={aiBusy || !query.trim() || !aiTarget}
            className={cn(
              "ml-auto inline-flex items-center gap-1 rounded-[5px] border border-line bg-panel px-1.5 py-0.5 text-[10px] transition-colors duration-150",
              aiBusy || !query.trim() || !aiTarget
                ? "cursor-not-allowed text-ink-3 opacity-60"
                : "text-ink-2 hover:border-line-strong hover:text-ink",
            )}
            title="仅在点击时把检索语句发给已配置的模型，不发送任何路径"
          >
            {aiBusy ? (
              <LoaderCircle className="size-3 animate-spin" />
            ) : (
              <Sparkles className="size-3" />
            )}
            AI 解析
          </button>
        </div>

        {aiNote ? <div className="px-3 pb-1.5 text-[10px] text-ink-3">{aiNote}</div> : null}
        {error ? <div className="px-3 pb-1.5 text-[10px] text-danger">{error}</div> : null}

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
          {hits.length > 0 ? (
            hits.map((hit, index) => (
              <button
                key={hit.path}
                id={`quick-hit-${index}`}
                type="button"
                onMouseEnter={() => setSelected(index)}
                onClick={() => void openHit(hit, false)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-left transition-colors duration-100",
                  index === selected ? "bg-panel-alt" : "hover:bg-panel-alt/70",
                )}
              >
                <FileGlyph kind={kindOfExtension(hit.ext, hit.isDir)} size={24} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] text-ink">{hit.name}</div>
                  <div className="truncate text-[10px] text-ink-3">{hit.parent}</div>
                </div>
                <div className="shrink-0 text-right text-[10px] text-ink-3">
                  <div>{hit.isDir ? "文件夹" : formatBytes(hit.sizeBytes)}</div>
                  <div>{timeLabel(hit.modifiedMs)}</div>
                </div>
              </button>
            ))
          ) : !query.trim() ? (
            <div className="px-2.5 py-3">
              <div className="mb-1.5 text-[11px] text-ink-2">可以这样问</div>
              <div className="space-y-1">
                {SUGGESTIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => {
                      setQuery(item);
                      setAiPlan(null);
                      setAiNote(null);
                    }}
                    className="block w-full rounded-[6px] px-2 py-1 text-left text-[11.5px] text-ink-2 transition-colors duration-100 hover:bg-panel-alt hover:text-ink"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ) : searching ? (
            <div className="px-3 py-6 text-center text-[11px] text-ink-3">正在检索本地索引…</div>
          ) : response && !response.indexed ? (
            <div className="px-3 py-6 text-center text-[11px] text-ink-3">
              索引尚未建立，请先到「全局搜索」页选择磁盘建立索引。
            </div>
          ) : (
            <div className="px-3 py-6 text-center text-[11px] text-ink-3">
              {response ? "没有命中任何已索引的文件。" : "等待输入…"}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3 border-t border-line px-3 py-1.5 text-[10px] text-ink-3">
        <span className="inline-flex items-center gap-1">
          <CornerDownLeft className="size-3" /> 打开
        </span>
        <span className="inline-flex items-center gap-1">
          <MapPin className="size-3" /> Ctrl+Enter 定位
        </span>
        <span className="inline-flex items-center gap-1">
          <FolderSearch className="size-3" /> 文件夹直接定位
        </span>
        <span className="ml-auto">{status}</span>
      </div>
    </div>
  );
}
