import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Bot,
  BrainCircuit,
  ChevronRight,
  Copy,
  Eye,
  Gauge,
  MessageSquarePlus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  SquarePen,
  X,
  Zap,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import {
  Badge,
  Button,
  CustomSelect,
  Dialog,
  IconButton,
  Panel,
  Segmented,
  Switch,
  TextInput,
} from "@/components/ui";
import type { ChatMessage, ChatSession } from "@/data/types";
import { cn } from "@/lib/utils";
import { formatBytes, formatNumber } from "@/lib/format";
import {
  CACHE_EXPLANATION_QUESTION,
  RECENT_CACHE_QUESTION,
  cacheGrowthModelMessages,
  describeCacheGrowth,
} from "@/lib/cacheGrowth";
import {
  LOCAL_INTENT_LABELS,
  classifyLocalIntent,
  computeCost,
  createCacheKey,
  estimateTokens,
  findCachedAnswer,
  formatCost,
  groupQuestionsByIntent,
  isLocalOnlyIntent,
  localDayKey,
  maskSensitiveText,
  quotaState,
  type LocalIntent,
  type PriceCurrency,
} from "@/lib/aiPolicy";
import { findModel, priceKey, useAiStore, type AiRole, type AiUsageRecord } from "@/store/ai";
import { cancelChat, chat, newRequestId, type ChatMessageInput } from "@/services/ai";
import { readCacheGrowth } from "@/services/cleanup";
import { isDesktop, listVolumes } from "@/services/system";
import { toast, useAppStore } from "@/store/app";

function uid() {
  return `msg-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function nowTime() {
  return new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

/** 提示词版本：修改系统提示词后递增，旧缓存自动失效 */
const PROMPT_VERSION = "v1";

const SYSTEM_PROMPT = [
  "你是 FileMind 的存储分析助手，运行在 Windows 桌面应用中。",
  "只依据用户的问题与给出的目录范围作答，不编造不存在的文件、路径或容量数据。",
  "无法确认时明确说明需要用户在本地扫描后确认，不要猜测。",
  "回答使用简体中文，先给结论，再给分点步骤，避免客套话。",
].join("\n");

interface ChatEntry extends ChatMessage {
  /** local = 本地规则，cloud = 云端/本地模型调用，cache = 命中分析缓存 */
  source?: "local" | "cloud" | "cache";
  meta?: string;
  /** 可直接重试的原始问题 */
  retry?: string;
  error?: boolean;
  cacheGrowth?: boolean;
}

interface Session extends Omit<ChatSession, "messages"> {
  messages: ChatEntry[];
}

/** 快捷提示词：只是输入引导文案，不包含任何虚构数值或虚构文件 */
const quickPrompts = [
  "我现在的磁盘空间还剩多少？",
  "哪些缓存可以安全清理？",
  RECENT_CACHE_QUESTION,
  "帮我检查一下是否存在重复文件",
  "怎样归档长期不用的文件？",
];

const PRICE_CURRENCIES: { value: PriceCurrency; label: string }[] = [
  { value: "CNY", label: "人民币 CNY" },
  { value: "USD", label: "美元 USD" },
];

function parseExtraBody(raw: string): Record<string, unknown> | undefined {
  if (!raw.trim()) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* 非法 JSON 时忽略自定义参数，不影响默认请求体 */
  }
  return undefined;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}


export default function AIAssistant() {
  const navigate = useAppStore((state) => state.navigate);
  const pendingPrompt = useAppStore((state) => state.assistantPrompt);
  const clearPrompt = useAppStore((state) => state.clearAssistantPrompt);

  const providers = useAiStore((state) => state.providers);
  const roles = useAiStore((state) => state.roles);
  const usage = useAiStore((state) => state.usage);
  const quota = useAiStore((state) => state.quota);
  const privacy = useAiStore((state) => state.privacy);
  const prices = useAiStore((state) => state.prices);
  const cache = useAiStore((state) => state.cache);
  const recordUsage = useAiStore((state) => state.recordUsage);
  const putCache = useAiStore((state) => state.putCache);
  const setQuota = useAiStore((state) => state.setQuota);
  const setPrivacy = useAiStore((state) => state.setPrivacy);
  const setPrice = useAiStore((state) => state.setPrice);
  const clearUsage = useAiStore((state) => state.clearUsage);
  const clearCache = useAiStore((state) => state.clearCache);

  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [activeRequest, setActiveRequest] = useState<string | null>(null);
  const [role, setRole] = useState<AiRole>("fast");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [cachePreview, setCachePreview] = useState<{ sessionId: string; messages: ChatMessageInput[] } | null>(null);
  const [usageOpen, setUsageOpen] = useState(false);
  const [scopeDraft, setScopeDraft] = useState("");
  const [priceDraft, setPriceDraft] = useState({ input: "", output: "" });
  const scrollRef = useRef<HTMLDivElement>(null);
  const requestIdRef = useRef<string | null>(null);
  const cancelledRef = useRef(false);

  const active = sessions.find((session) => session.id === activeId) ?? sessions[0] ?? null;
  const binding = findModel(providers, roles[role]);
  const today = localDayKey();
  const todayRecords = usage.filter((record) => record.day === today);
  const cloudToday = todayRecords.filter((record) => record.source === "cloud");
  const quotaInfo = quotaState(
    cloudToday.map((record) => record.day),
    quota.dailyRequests,
    today,
  );
  const todayTokens = todayRecords.reduce((sum, record) => sum + record.totalTokens, 0);
  const todayCostKnown = todayRecords.some((record) => record.cost != null);
  const todayCost = todayRecords.reduce((sum, record) => sum + (record.cost ?? 0), 0);
  const currentPrice = binding ? prices[priceKey(binding.provider.id, binding.model.modelId)] : undefined;
  const sessionGroups = useMemo(
    () =>
      groupQuestionsByIntent(
        (active?.messages ?? [])
          .filter((message) => message.role === "user")
          .map((message) => message.content),
      ),
    [active],
  );

  const addScope = () => {
    const value = scopeDraft.trim();
    if (!value) return;
    if (privacy.scopeDirectories.some((dir) => dir.toLowerCase() === value.toLowerCase())) {
      setScopeDraft("");
      return;
    }
    setPrivacy({ scopeDirectories: [...privacy.scopeDirectories, value] });
    setScopeDraft("");
  };

  const savePrice = () => {
    if (!binding) return;
    const parse = (raw: string) => {
      const value = Number(raw.trim());
      return raw.trim() === "" || !Number.isFinite(value) || value < 0 ? null : value;
    };
    setPrice(binding.provider.id, binding.model.modelId, {
      inputPerMillion: parse(priceDraft.input),
      outputPerMillion: parse(priceDraft.output),
    });
    toast("价格已保存", "单价仅保存在本机，用于估算调用成本。", "success");
  };

  useEffect(() => {
    if (!usageOpen) return;
    setPriceDraft({
      input: currentPrice?.inputPerMillion != null ? String(currentPrice.inputPerMillion) : "",
      output: currentPrice?.outputPerMillion != null ? String(currentPrice.outputPerMillion) : "",
    });
  }, [usageOpen, currentPrice?.inputPerMillion, currentPrice?.outputPerMillion]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [active?.messages.length, busy, activeId]);

  const pushMessage = (entry: Omit<ChatEntry, "id" | "time">, sessionId: string) => {
    const message: ChatEntry = { ...entry, id: uid(), time: nowTime() };
    setSessions((prev) =>
      prev.map((session) =>
        session.id === sessionId
          ? {
              ...session,
              title: session.messages.length === 0 ? message.content.slice(0, 18) : session.title,
              preview: message.content.split("\n")[0].slice(0, 40),
              time: "刚刚",
              messages: [...session.messages, message],
            }
          : session,
      ),
    );
  };

  /** 新建会话；对话列表默认是空的，首条消息会创建对应会话 */
  const startSession = (firstMessage?: string) => {
    const session: Session = {
      id: `chat-${Date.now()}`,
      title: firstMessage ? firstMessage.slice(0, 18) : "新的分析",
      preview: firstMessage ? firstMessage.slice(0, 40) : "尚未开始对话",
      time: "刚刚",
      messages: [],
    };
    setSessions((prev) => [session, ...prev]);
    setActiveId(session.id);
    return session.id;
  };

  const mask = (text: string) => (privacy.maskPaths ? maskSensitiveText(text).text : text);

  const outgoingMessages = (question: string) => {
    const scope = privacy.scopeDirectories;
    const system = [
      SYSTEM_PROMPT,
      scope.length
        ? `用户允许分析的目录范围：\n${scope.map((dir) => `- ${mask(dir)}`).join("\n")}`
        : "用户未限定允许分析的目录范围，请不要假设已经扫描过任何目录。",
    ].join("\n\n");
    return [
      { role: "system" as const, content: system },
      { role: "user" as const, content: mask(question) },
    ];
  };

  const logUsage = (input: {
    providerId: string;
    modelId: string;
    role: AiRole;
    source: "cloud" | "cache";
    promptTokens: number;
    completionTokens: number;
    latencyMs: number;
    cost: number | null;
    currency: PriceCurrency | null;
  }) => {
    const record: AiUsageRecord = {
      id: uid(),
      at: Date.now(),
      day: localDayKey(),
      totalTokens: input.promptTokens + input.completionTokens,
      ...input,
    };
    recordUsage(record);
  };

  const pushLocalAnswer = async (intent: LocalIntent, sessionId: string) => {
    const content = await buildLocalAnswer(intent);
    pushMessage(
      {
        role: "assistant",
        content,
        source: "local",
        cacheGrowth: intent === "cache-growth" && isDesktop,
        meta: `本地规则 · ${LOCAL_INTENT_LABELS[intent]} · 未调用大模型`,
      },
      sessionId,
    );
  };

  const openCachePreview = async (sessionId: string) => {
    if (busy) return;
    if (!privacy.scopeDirectories.length) {
      setUsageOpen(true);
      toast("先选择允许分析的目录", "模型解读只使用覆盖到的缓存位置的类别统计。");
      return;
    }
    setBusy(true);
    try {
      const { report, error } = await readCacheGrowth();
      const messages = report && !error ? cacheGrowthModelMessages(report, privacy.scopeDirectories) : null;
      if (messages) {
        setCachePreview({ sessionId, messages });
      } else {
        toast("允许范围内暂无可解读的缓存增长", "可在「缓存清理」查看本地观察状态。");
      }
    } catch (error) {
      toast("无法读取近期缓存记录", errorText(error), "warning");
    } finally {
      setBusy(false);
    }
  };

  const runAi = async (
    question: string,
    selectedRole: AiRole,
    sessionId: string,
    prepared?: ChatMessageInput[],
  ) => {
    const target = findModel(providers, roles[selectedRole]);
    const roleLabel = selectedRole === "fast" ? "快速模型" : "深度分析模型";
    const intent = classifyLocalIntent(question);

    if (!target || !target.provider.enabled) {
      pushMessage(
        {
          role: "assistant",
          content: `尚未配置可用的${roleLabel}，本次仅返回本地规则结果。前往「模型设置」完成服务商与模型绑定后即可启用 AI 分析。`,
          error: true,
          source: "local",
          meta: "未配置模型 · 未发起请求",
        },
        sessionId,
      );
      await pushLocalAnswer(intent, sessionId);
      return;
    }

    if (!isDesktop) {
      pushMessage(
        {
          role: "assistant",
          content: "浏览器预览不会发起真实模型请求，本次仅返回本地规则结果。真实调用请在 FileMind 桌面版中验证。",
          source: "local",
          meta: "浏览器预览 · 未发起请求",
        },
        sessionId,
      );
      await pushLocalAnswer(intent, sessionId);
      return;
    }

    if (quota.enabled && quotaInfo.exceeded) {
      pushMessage(
        {
          role: "assistant",
          content: `今日调用额度已用完（${quotaInfo.used}/${quotaInfo.limit} 次）。本地文件管理功能不受影响，可在顶部「用量与额度」中调整上限或清空统计。`,
          error: true,
          source: "local",
          meta: "额度限制 · 未发起请求",
        },
        sessionId,
      );
      await pushLocalAnswer(intent, sessionId);
      return;
    }

    const cacheKey = createCacheKey({
      question: prepared ? JSON.stringify(prepared) : question,
      modelId: prepared ? `${target.provider.id}/${target.model.modelId}` : target.model.modelId,
      scope: privacy.scopeDirectories,
      masked: prepared ? true : privacy.maskPaths,
      promptVersion: prepared ? "cache-growth-v1" : PROMPT_VERSION,
    });
    const cached = findCachedAnswer(cache, cacheKey, Date.now());
    if (cached) {
      pushMessage(
        {
          role: "assistant",
          content: cached.answer,
          source: "cache",
          meta: `缓存命中 · ${target.model.modelId} · 未产生新费用`,
        },
        sessionId,
      );
      logUsage({
        providerId: target.provider.id,
        modelId: target.model.modelId,
        role: selectedRole,
        source: "cache",
        promptTokens: 0,
        completionTokens: 0,
        latencyMs: 0,
        cost: null,
        currency: null,
      });
      return;
    }

    setBusy(true);
    cancelledRef.current = false;
    try {
      const requestId = await newRequestId();
      requestIdRef.current = requestId;
      setActiveRequest(requestId);
      const messages = prepared ?? outgoingMessages(question);
      const result = await chat({
        requestId,
        protocol: target.provider.protocol,
        baseUrl: target.provider.baseUrl,
        modelId: target.model.modelId,
        providerId: target.provider.id,
        messages,
        temperature: target.provider.request.temperature,
        maxTokens: target.provider.request.maxTokens,
        topP: target.provider.request.topP,
        timeoutMs: target.provider.request.timeoutMs,
        extraBody: prepared ? undefined : parseExtraBody(target.provider.request.extraBody),
      });
      const promptTokens =
        result.promptTokens ?? estimateTokens(messages.map((message) => message.content).join("\n"));
      const completionTokens = result.completionTokens ?? estimateTokens(result.content);
      const price = prices[priceKey(target.provider.id, target.model.modelId)] ?? null;
      const cost = computeCost({ promptTokens, completionTokens }, price);
      logUsage({
        providerId: target.provider.id,
        modelId: target.model.modelId,
        role: selectedRole,
        source: "cloud",
        promptTokens,
        completionTokens,
        latencyMs: result.latencyMs,
        cost,
        currency: price?.currency ?? null,
      });
      putCache({
        key: cacheKey,
        answer: result.content,
        providerId: target.provider.id,
        modelId: target.model.modelId,
        at: Date.now(),
      });
      const meta = [
        target.model.modelId,
        `${formatNumber(promptTokens + completionTokens)} tokens`,
        `${(result.latencyMs / 1000).toFixed(1)}s`,
        result.attempts > 1 ? `重试 ${result.attempts - 1} 次` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      pushMessage({ role: "assistant", content: result.content, source: "cloud", meta }, sessionId);
    } catch (error) {
      if (cancelledRef.current) {
        pushMessage(
          {
            role: "assistant",
            content: "已取消本次模型请求，未写入分析缓存。",
            source: "local",
            meta: "用户取消",
          },
          sessionId,
        );
      } else {
        pushMessage(
          {
            role: "assistant",
            content: `模型调用失败：${errorText(error)}\n\n本地文件管理功能不受影响。请检查 API Key、Base URL 与网络后重试，或直接使用本地规则结果。`,
            error: true,
            retry: prepared ? undefined : question,
            meta: "调用失败 · 未写入缓存",
          },
          sessionId,
        );
      }
    } finally {
      requestIdRef.current = null;
      setActiveRequest(null);
      setBusy(false);
    }
  };

  const send = async (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text || busy) return;
    setInput("");
    const sessionId = active ? active.id : startSession(text);
    pushMessage({ role: "user", content: text }, sessionId);
    const intent = classifyLocalIntent(text);
    if (isLocalOnlyIntent(intent)) {
      setBusy(true);
      try {
        await pushLocalAnswer(intent, sessionId);
      } finally {
        setBusy(false);
      }
      return;
    }
    await runAi(text, role, sessionId);
  };

  const cancel = async () => {
    const requestId = requestIdRef.current;
    if (!requestId) return;
    cancelledRef.current = true;
    await cancelChat(requestId).catch(() => false);
  };

  useEffect(() => {
    if (!pendingPrompt) return;
    clearPrompt();
    void send(pendingPrompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt]);

  const newChat = () => {
    startSession();
    setInput("");
  };

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="AI 助手"
        subtitle="本地规则优先回答容量与清理问题，复杂分析调用已配置的模型。"
        demo={false}
        actions={
          <>
            <Button variant="ghost" icon={<Settings2 />} onClick={() => navigate("settings")}>
              模型设置
            </Button>
            <Button variant="primary" icon={<MessageSquarePlus />} onClick={newChat}>
              新建对话
            </Button>
          </>
        }
      />

      <div className="flex h-[calc(100vh-208px)] min-h-[540px] gap-3">
        {/* History */}
        <Panel className="hidden w-[228px] shrink-0 flex-col overflow-hidden md:flex">
          <div className="flex h-10 items-center justify-between border-b border-line px-3">
            <span className="text-[11px] font-medium text-ink-2">对话历史</span>
            <IconButton label="新建对话" icon={<SquarePen />} onClick={newChat} className="size-6" />
          </div>
          <div className="scroll-thin flex-1 overflow-y-auto p-1.5">
            {sessions.length === 0 ? (
              <div className="px-2 py-6 text-center text-[10.5px] leading-relaxed text-ink-3">
                暂无对话
                <br />
                发送第一条问题后会在这里生成记录
              </div>
            ) : (
              sessions.map((session) => (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => setActiveId(session.id)}
                  className={cn(
                    "mb-0.5 flex w-full flex-col gap-0.5 rounded-[6px] px-2 py-2 text-left transition-colors duration-150",
                    session.id === activeId ? "bg-active" : "hover:bg-hover",
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12px] font-medium text-ink">{session.title}</span>
                    <span className="shrink-0 text-[9.5px] text-ink-3">{session.time.split(" ")[0]}</span>
                  </span>
                  <span className="truncate text-[10.5px] text-ink-3">{session.preview}</span>
                </button>
              ))
            )}
          </div>
          <div className="border-t border-line p-2.5">
            <div className="flex items-center justify-between text-[10px] text-ink-3">
              <span className="flex items-center gap-1.5">
                <span className={cn("size-1.5 rounded-full", binding ? "bg-success" : "bg-warning")} />
                {binding ? (binding.provider.privacy === "local" ? "本地模型" : "云端模型") : "仅本地规则"}
              </span>
              <button
                type="button"
                onClick={() => setUsageOpen(true)}
                className="text-[10px] text-ink-2 underline-offset-2 hover:text-ink hover:underline"
              >
                用量与额度
              </button>
            </div>
            <div className="mt-1.5 text-[10px] leading-relaxed text-ink-3">
              今日 {cloudToday.length} 次调用
              {quotaInfo.limit > 0 ? ` / ${quotaInfo.limit} 次额度` : " · 不限额"}
              {todayTokens ? ` · ${formatNumber(todayTokens)} tokens` : ""}
            </div>
            <div className="mt-0.5 text-[10px] leading-relaxed text-ink-3">
              {binding ? `${binding.provider.name} · ${binding.model.modelId}` : "尚未绑定快速/深度模型，仅使用本地规则。"}
            </div>
          </div>
        </Panel>

        {/* Chat */}
        <Panel className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-line px-4">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex size-6 items-center justify-center rounded-[6px] bg-brand-soft text-brand">
                <Sparkles className="size-3.5" />
              </span>
              <span className="truncate text-[12.5px] font-medium text-ink">
                {active ? active.title : "新对话"}
              </span>
              {binding ? (
                <Badge tone={binding.provider.privacy === "local" ? "success" : "neutral"} className="hidden sm:inline-flex">
                  {binding.provider.privacy === "local" ? "本地模型" : "云端模型"}
                </Badge>
              ) : (
                <Badge tone="warning" className="hidden sm:inline-flex">未配置模型</Badge>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <Segmented
                size="sm"
                value={role}
                onChange={setRole}
                options={[
                  { value: "fast", label: <span className="flex items-center gap-1"><Zap className="size-3" />快速</span> },
                  { value: "deep", label: <span className="flex items-center gap-1"><BrainCircuit className="size-3" />深度</span> },
                ]}
              />
              <span className="hidden max-w-[150px] truncate text-[10px] text-ink-3 lg:inline">
                {binding ? binding.model.modelId : "未绑定模型"}
              </span>
              <IconButton label="用量与额度" icon={<Gauge />} onClick={() => setUsageOpen(true)} />
              <IconButton
                label="复制对话"
                icon={<Copy />}
                disabled={!active || active.messages.length === 0}
                onClick={() => {
                  if (!active) return;
                  void navigator.clipboard
                    ?.writeText(
                      active.messages.map((message) => `${message.role}: ${message.content}`).join("\n\n"),
                    )
                    .then(() => toast("已复制对话", "内容已写入剪贴板。", "success"))
                    .catch(() => toast("复制失败", "剪贴板不可用，请手动选择文本。", "warning"));
                }}
              />
            </div>
          </div>

          <div ref={scrollRef} className="scroll-thin flex-1 overflow-y-auto">
            {!active || active.messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-6 py-10">
                <div className="flex size-10 items-center justify-center rounded-[10px] border border-line bg-panel-alt text-ink-2">
                  <Sparkles className="size-[18px]" />
                </div>
                <h2 className="mt-3 text-[16px] font-semibold tracking-[-0.01em] text-ink">
                  开始一次存储分析
                </h2>
                <p className="mt-1 max-w-[360px] text-center text-[11.5px] leading-relaxed text-ink-3">
                  容量、缓存与文件查找会优先由本地规则回答；复杂分析才会调用你在「模型设置」中绑定的模型。
                </p>
                <div className="mt-5 grid w-full max-w-[460px] grid-cols-1 gap-2 sm:grid-cols-2">
                  {quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => send(prompt)}
                      className="flex items-center justify-between gap-2 rounded-[7px] border border-line bg-panel px-3 py-2.5 text-left text-[11.5px] text-ink-2 transition-colors hover:border-line-strong hover:bg-panel-alt hover:text-ink"
                    >
                      {prompt}
                      <ChevronRight className="size-3 shrink-0 text-ink-3" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-[720px] space-y-5 px-5 py-5">
                {active.messages.map((message) =>
                  message.role === "user" ? (
                    <div key={message.id} className="flex justify-end">
                      <div className="max-w-[82%]">
                        <div className="rounded-[10px] rounded-br-[4px] bg-ink px-3.5 py-2.5 text-[12.5px] leading-relaxed text-panel">
                          {message.content}
                        </div>
                        <div className="mt-1 text-right text-[9.5px] text-ink-3">{message.time}</div>
                      </div>
                    </div>
                  ) : (
                    <div key={message.id} className="flex gap-2.5">
                      <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-[6px] border border-line bg-panel-alt text-ink-2">
                        <Bot className="size-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-medium text-ink">FileMind</span>
                          <span className="text-[9.5px] text-ink-3">{message.time}</span>
                          {message.source ? (
                            <Badge
                              tone={
                                message.source === "cloud"
                                  ? "brand"
                                  : message.source === "cache"
                                    ? "neutral"
                                    : "success"
                              }
                            >
                              {message.source === "cloud"
                                ? "模型回答"
                                : message.source === "cache"
                                  ? "缓存结果"
                                  : "本地规则"}
                            </Badge>
                          ) : null}
                        </div>
                        <div
                          className={cn(
                            "markdown text-[12.5px] leading-[1.75]",
                            message.error ? "text-danger" : "text-ink-2",
                          )}
                        >
                          <Markdown content={message.content} />
                        </div>
                        {message.error && message.retry ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={<RefreshCw className="size-3.5" />}
                            className="mt-1.5"
                            disabled={busy}
                            onClick={() => {
                              const target = message.retry;
                              const sessionId = active.id;
                              if (target) void runAi(target, role, sessionId);
                            }}
                          >
                            重试
                          </Button>
                        ) : null}
                        {message.meta ? <div className="mt-1.5 text-[9.5px] text-ink-3">{message.meta}</div> : null}
                        {message.cacheGrowth ? (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            <Button size="sm" variant="ghost" onClick={() => navigate("cache")}>
                              打开缓存清理
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              icon={<Eye />}
                              disabled={busy}
                              onClick={() => void openCachePreview(active.id)}
                            >
                              预览模型解读
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ),
                )}

                {busy ? (
                  <div className="flex gap-2.5">
                    <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-[6px] border border-line bg-panel-alt text-ink-2">
                      <Bot className="size-3.5" />
                    </div>
                    <div className="flex items-center gap-2 rounded-[7px] border border-line bg-panel-alt px-3 py-2">
                      <span className="flex items-center gap-1">
                        {[0, 1, 2].map((dot) => (
                          <span
                            key={dot}
                            className="size-1.5 animate-pulse rounded-full bg-ink-3"
                            style={{ animationDelay: `${dot * 140}ms` }}
                          />
                        ))}
                      </span>
                      <span className="text-[10.5px] text-ink-3">
                        {activeRequest ? "正在等待模型响应" : "正在汇总本地数据"}
                      </span>
                      {activeRequest ? (
                        <button
                          type="button"
                          onClick={() => void cancel()}
                          className="flex items-center gap-1 rounded-[5px] border border-line bg-panel px-1.5 py-0.5 text-[10px] text-ink-2 transition-colors hover:text-ink"
                        >
                          <Square className="size-2.5" />
                          取消
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-line bg-panel px-4 py-3">
            {active && active.messages.length > 0 ? (
              <div className="scroll-thin mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
                {quickPrompts.slice(0, 3).map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => send(prompt)}
                    className="shrink-0 rounded-full border border-line bg-panel px-2.5 py-1 text-[10.5px] text-ink-2 transition-colors hover:border-line-strong hover:bg-panel-alt hover:text-ink"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-ink-3">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className={cn("size-3", privacy.maskPaths ? "text-success" : "text-warning")} />
                {privacy.maskPaths ? "路径与用户名已脱敏" : "路径未脱敏"}
                <span className="text-ink-3/70">·</span>
                {privacy.scopeDirectories.length
                  ? `允许分析 ${privacy.scopeDirectories.length} 个目录`
                  : "未限定目录范围"}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className="flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 transition-colors hover:bg-hover hover:text-ink"
                >
                  <Eye className="size-3" />
                  发送预览
                </button>
                <button
                  type="button"
                  onClick={() => setUsageOpen(true)}
                  className="flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 transition-colors hover:bg-hover hover:text-ink"
                >
                  <Gauge className="size-3" />
                  用量与额度
                </button>
              </div>
            </div>
            <div className="rounded-[9px] border border-line bg-panel focus-within:border-brand/50">
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    send();
                  }
                }}
                rows={2}
                placeholder="询问关于存储、文件或清理建议的问题…"
                className="w-full resize-none bg-transparent px-3 pt-2.5 text-[12.5px] leading-relaxed text-ink placeholder:text-ink-3 focus:outline-none"
              />
              <div className="flex items-center justify-between px-2 pb-2">
                <span className="ml-1 text-[10px] text-ink-3">Enter 发送 · Shift+Enter 换行</span>
                {busy && activeRequest ? (
                  <button
                    type="button"
                    onClick={() => void cancel()}
                    aria-label="取消请求"
                    className="flex size-7 items-center justify-center rounded-[6px] border border-line bg-panel-alt text-ink-2 transition-colors hover:text-ink"
                  >
                    <Square className="size-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void send()}
                    disabled={!input.trim() || busy}
                    aria-label="发送"
                    className="flex size-7 items-center justify-center rounded-[6px] bg-ink text-panel transition-opacity disabled:opacity-35"
                  >
                    <ArrowUp className="size-4" />
                  </button>
                )}
              </div>
            </div>
            <div className="mt-1.5 text-center text-[9.5px] text-ink-3">
              本地规则优先；仅未知问题与复杂分析会调用模型。AI 不可用时本地文件管理与清理功能不受影响。
            </div>
          </div>
        </Panel>
      </div>

      <Dialog
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="发送预览"
        description="以下是本次请求会实际发送给模型的内容。FileMind 不上传文件正文，也不发送历史对话正文。"
        width={560}
        footer={<Button onClick={() => setPreviewOpen(false)}>关闭</Button>}
      >
        <div className="scroll-thin max-h-[46vh] space-y-3 overflow-y-auto">
          <div className="rounded-[7px] border border-line bg-panel-alt p-3">
            <div className="mb-1 text-[10px] text-ink-3">目标模型</div>
            <div className="text-[12px] text-ink">
              {binding
                ? `${binding.provider.name} · ${binding.model.modelId}`
                : "未绑定模型，本次不会发起请求"}
            </div>
          </div>
          {classifyLocalIntent(input) === "cache-growth" ? (
            <p className="text-[12px] text-ink-2">这条问题会读取本机缓存记录，无需发送给模型。</p>
          ) : outgoingMessages(input.trim() || "（当前输入为空，仅展示系统提示与目录范围）").map(
            (message, index) => (
              <div key={index} className="rounded-[7px] border border-line p-3">
                <div className="mb-1 flex items-center justify-between text-[10px] text-ink-3">
                  <span>{message.role === "system" ? "系统提示词" : "用户问题"}</span>
                  <span>{privacy.maskPaths ? "已脱敏" : "未脱敏"}</span>
                </div>
                <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-ink-2">
                  {message.content}
                </pre>
              </div>
            ),
          )}
          <p className="text-[10.5px] leading-relaxed text-ink-3">
            分析结果会按问题、模型与目录范围缓存在本机 30 分钟，命中缓存不会产生新的调用。
          </p>
        </div>
      </Dialog>

      <Dialog
        open={cachePreview !== null}
        onClose={() => setCachePreview(null)}
        title="发送缓存统计给模型"
        description="请确认接收模型和下列消息。发送内容限于已允许目录中的缓存类别、文件数量和大小变化。"
        width={560}
        footer={
          <>
            <Button onClick={() => setCachePreview(null)}>取消</Button>
            <Button
              variant="primary"
              disabled={busy || !binding?.provider.enabled || (quota.enabled && quotaInfo.exceeded)}
              onClick={() => {
                if (!cachePreview) return;
                const { sessionId, messages } = cachePreview;
                setCachePreview(null);
                pushMessage({ role: "user", content: CACHE_EXPLANATION_QUESTION }, sessionId);
                void runAi(CACHE_EXPLANATION_QUESTION, role, sessionId, messages);
              }}
            >
              确认发送
            </Button>
          </>
        }
      >
        <div className="scroll-thin max-h-[46vh] space-y-2.5 overflow-y-auto">
          <p className="text-[12px] text-ink-2">
            {!binding?.provider.enabled
              ? "请先配置并绑定可用模型。"
              : `目标模型 · ${binding.provider.name} · ${binding.model.modelId}`}
          </p>
          {quota.enabled && quotaInfo.exceeded ? <p className="text-[11px] text-warning">今日模型调用额度已用完。</p> : null}
          {cachePreview?.messages.map((message) => (
            <pre key={message.role} className="whitespace-pre-wrap rounded-md border border-line bg-panel-alt p-3 text-[11px] text-ink-2">
              {message.content}
            </pre>
          ))}
        </div>
      </Dialog>

      <Dialog
        open={usageOpen}
        onClose={() => setUsageOpen(false)}
        title="用量与额度"
        description="调用统计与价格只保存在本机，不包含任何密钥或文件内容。"
        width={560}
        footer={<Button onClick={() => setUsageOpen(false)}>完成</Button>}
      >
        <div className="scroll-thin max-h-[52vh] space-y-3 overflow-y-auto pr-0.5">
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "今日调用", value: String(cloudToday.length) },
              {
                label: "每日额度",
                value: quotaInfo.limit > 0 ? `${quotaInfo.used}/${quotaInfo.limit}` : "不限额",
              },
              { label: "今日 Tokens", value: formatNumber(todayTokens) },
            ].map((item) => (
              <div key={item.label} className="rounded-[7px] border border-line bg-panel-alt px-3 py-2">
                <div className="text-[10px] text-ink-3">{item.label}</div>
                <div className="mt-0.5 text-[13px] font-medium text-ink">{item.value}</div>
              </div>
            ))}
          </div>

          <div className="rounded-[7px] border border-line p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[12px] font-medium text-ink">每日调用额度</div>
                <div className="mt-0.5 text-[10.5px] text-ink-3">按本地日期重置，0 表示不限额。</div>
              </div>
              <Switch
                checked={quota.enabled}
                onChange={(value) => setQuota({ enabled: value })}
                label="启用每日额度"
              />
            </div>
            <div className="mt-2 flex items-center gap-2">
              <TextInput
                type="number"
                min={0}
                value={String(quota.dailyRequests)}
                onChange={(event) =>
                  setQuota({ dailyRequests: Math.max(0, Number(event.target.value) || 0) })
                }
                className="w-24"
                aria-label="每日调用次数上限"
              />
              <span className="text-[11px] text-ink-3">次 / 天</span>
            </div>
          </div>

          <div className="rounded-[7px] border border-line p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[12px] font-medium text-ink">发送前脱敏</div>
                <div className="mt-0.5 text-[10.5px] text-ink-3">
                  替换用户目录名称与邮箱地址后再发送。
                </div>
              </div>
              <Switch
                checked={privacy.maskPaths}
                onChange={(value) => setPrivacy({ maskPaths: value })}
                label="启用路径脱敏"
              />
            </div>
            <div className="mt-3 text-[11px] font-medium text-ink">允许分析的目录</div>
            <div className="mt-1 flex items-center gap-1.5">
              <TextInput
                value={scopeDraft}
                onChange={(event) => setScopeDraft(event.target.value)}
                placeholder="例如 D:\\Projects"
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addScope();
                  }
                }}
              />
              <Button size="sm" onClick={addScope} disabled={!scopeDraft.trim()}>
                添加
              </Button>
            </div>
            <div className="mt-2 space-y-1">
              {privacy.scopeDirectories.length === 0 ? (
                <div className="text-[10.5px] text-ink-3">尚未限定目录，模型只会收到问题文本。</div>
              ) : (
                privacy.scopeDirectories.map((dir) => (
                  <div
                    key={dir}
                    className="flex items-center justify-between gap-2 rounded-[5px] border border-line-soft px-2 py-1"
                  >
                    <span className="truncate font-mono text-[10.5px] text-ink-2">
                      {privacy.maskPaths ? maskSensitiveText(dir).text : dir}
                    </span>
                    <button
                      type="button"
                      aria-label={`移除 ${dir}`}
                      onClick={() =>
                        setPrivacy({
                          scopeDirectories: privacy.scopeDirectories.filter((item) => item !== dir),
                        })
                      }
                      className="text-ink-3 transition-colors hover:text-danger"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-[7px] border border-line p-3">
            <div className="text-[12px] font-medium text-ink">模型价格</div>
            <div className="mt-0.5 text-[10.5px] text-ink-3">
              {binding
                ? `${binding.model.modelId} · 每百万 Token 单价，未知价格显示「未配置」`
                : "请先在模型设置中绑定模型"}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[10px] text-ink-3">输入价格</span>
                <TextInput
                  value={priceDraft.input}
                  onChange={(event) => setPriceDraft((prev) => ({ ...prev, input: event.target.value }))}
                  placeholder="例如 2"
                  inputMode="decimal"
                  disabled={!binding}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] text-ink-3">输出价格</span>
                <TextInput
                  value={priceDraft.output}
                  onChange={(event) => setPriceDraft((prev) => ({ ...prev, output: event.target.value }))}
                  placeholder="例如 8"
                  inputMode="decimal"
                  disabled={!binding}
                />
              </label>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <CustomSelect
                value={currentPrice?.currency ?? "CNY"}
                onChange={(value) => {
                  if (!binding) return;
                  setPrice(binding.provider.id, binding.model.modelId, { currency: value });
                }}
                options={PRICE_CURRENCIES}
                ariaLabel="价格币种"
                size="sm"
                disabled={!binding}
                className="w-32"
              />
              <Button size="sm" onClick={savePrice} disabled={!binding}>
                保存价格
              </Button>
              <span className="ml-auto text-[10.5px] text-ink-3">
                今日成本 {todayCostKnown ? formatCost(todayCost) : "未配置"}
              </span>
            </div>
          </div>

          <div className="rounded-[7px] border border-line p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[12px] font-medium text-ink">本会话问题聚合</div>
              <span className="text-[10px] text-ink-3">同类问题复用本地结果</span>
            </div>
            <div className="mt-2 space-y-1">
              {sessionGroups.length === 0 ? (
                <div className="text-[10.5px] text-ink-3">本会话暂无问题。</div>
              ) : (
                sessionGroups.map((group) => (
                  <div key={group.intent} className="flex items-center justify-between text-[10.5px]">
                    <span className="text-ink-2">{group.label}</span>
                    <span className="text-ink-3">{group.questions.length} 个问题</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] text-ink-3">
              缓存 {cache.length} 条 · 30 分钟有效 · 不包含密钥
            </span>
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="ghost" onClick={clearCache}>
                清空缓存
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  clearUsage();
                  toast("已清空用量统计", "本地调用记录已删除。", "success");
                }}
              >
                清空用量
              </Button>
            </div>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

/**
 * 本地规则回答：容量、基础清理、重复文件、大文件与查找都走这里，不产生任何模型调用。
 * 只使用真实数据（桌面端卷枚举 / 真实扫描入口）；取不到真实数据时明确说明，
 * 不拼装任何演示设备或虚构容量。
 */
async function buildLocalAnswer(intent: LocalIntent): Promise<string> {
  if (intent === "cache-growth") {
    if (!isDesktop) return "近期缓存增长需要在 FileMind 桌面端的「缓存清理」查看。";
    try {
      return describeCacheGrowth(await readCacheGrowth());
    } catch {
      return "暂时无法读取本机缓存观察记录，请在「缓存清理」重试。";
    }
  }

  if (intent === "capacity") {
    const volumes = await listVolumes().catch(() => []);
    const ready = volumes.filter((volume) => volume.ready && volume.totalBytes > 0);
    if (ready.length) {
      const total = ready.reduce((sum, volume) => sum + volume.totalBytes, 0);
      const used = ready.reduce((sum, volume) => sum + volume.usedBytes, 0);
      const lines = ready.map((volume) => {
        const percent = volume.totalBytes
          ? Math.round((volume.usedBytes / volume.totalBytes) * 100)
          : 0;
        return `- ${volume.name}（${volume.mount}）：已用 ${formatBytes(volume.usedBytes)} / ${formatBytes(volume.totalBytes)}（${percent}%），可用 ${formatBytes(volume.freeBytes)}`;
      });
      return [
        "**本地规则结果** · 读取本机卷信息，未调用大模型",
        "",
        `本机共 ${ready.length} 个可用卷，合计 ${formatBytes(total)}，已用 ${formatBytes(used)}（${total ? Math.round((used / total) * 100) : 0}%）。`,
        "",
        ...lines,
        "",
        "如需分析增长原因或生成报告，请切换到「深度」模型，并在用量面板中配置允许分析的目录范围。",
      ].join("\n");
    }
    return [
      "**本地规则结果** · 未获取到真实磁盘数据，未调用大模型",
      "",
      isDesktop
        ? "本机卷信息读取失败或没有可用卷，请稍后重试。"
        : "浏览器预览无法读取本机磁盘，请在 FileMind 桌面端查看真实容量。",
      "",
      "当前版本不提供演示容量，也不会用虚构设备拼装回答。",
    ].join("\n");
  }

  if (intent === "cleanup") {
    return [
      "**本地规则结果** · 未获取到真实缓存数据，未调用大模型",
      "",
      "缓存清理需要真实扫描结果：请前往「缓存清理」页扫描缓存位置，系统会按保护规则列出可清理项与占用大小。",
      "",
      "- 扫描只读取明确的缓存目录（Temp、浏览器缓存、包管理器缓存等），全部在本机完成；",
      "- 清理默认移入可恢复隔离区，永久删除需要单独确认。",
    ].join("\n");
  }

  if (intent === "duplicates") {
    return [
      "**本地规则结果** · 未获取到真实重复文件数据，未调用大模型",
      "",
      "重复文件整理尚未接入真实扫描，因此这里不返回任何分组或可回收容量。",
      "接入后识别会完全在本地完成，不会为此调用云端模型。",
    ].join("\n");
  }

  if (intent === "large-files") {
    return [
      "**本地规则结果** · 未获取到真实文件数据，未调用大模型",
      "",
      "大文件统计依赖真实扫描：请前往「文件管理」页选择目录执行扫描，扫描与汇总都在本机完成。",
      "扫描结果不会上传，AI 助手只在你明确触发时发送问题文本与允许的目录范围。",
    ].join("\n");
  }

  return [
    "**本地规则结果** · 未调用大模型",
    "",
    "文件查找由本地扫描完成：请前往「文件管理」页按名称或路径搜索。",
    "AI 助手不会上传完整文件清单，只会在你明确触发时发送问题文本与允许的目录范围。",
  ].join("\n");
}


/* ------------------------------------------------------------------ */
/* Lightweight markdown renderer (headings, lists, tables, bold)        */
/* ------------------------------------------------------------------ */

function inline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index} className="font-semibold text-ink">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={index} className="rounded-[3px] border border-line bg-panel-alt px-1 py-px font-mono text-[11px] text-ink">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={index}>{part}</span>;
  });
}

function Markdown({ content }: { content: string }) {
  const lines = content.split("\n");
  const blocks: React.ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (line.startsWith("## ")) {
      blocks.push(
        <h3 key={index} className="mb-1 mt-1 text-[13.5px] font-semibold text-ink">
          {line.slice(3)}
        </h3>,
      );
      index += 1;
      continue;
    }
    if (line.startsWith("### ")) {
      blocks.push(
        <h4 key={index} className="mb-1 mt-1 text-[12.5px] font-semibold text-ink">
          {line.slice(4)}
        </h4>,
      );
      index += 1;
      continue;
    }
    if (line.startsWith("|")) {
      const rows: string[][] = [];
      while (index < lines.length && lines[index].startsWith("|")) {
        const row = lines[index]
          .split("|")
          .slice(1, -1)
          .map((cell) => cell.trim());
        if (!row.every((cell) => /^-+$/.test(cell))) rows.push(row);
        index += 1;
      }
      const [head, ...body] = rows;
      blocks.push(
        <div key={`table-${index}`} className="my-2 overflow-hidden rounded-[6px] border border-line">
          <table className="w-full border-collapse text-[11.5px]">
            <thead className="bg-panel-alt text-ink-2">
              <tr>
                {head?.map((cell, cellIndex) => (
                  <th key={cellIndex} className="border-b border-line px-2.5 py-1.5 text-left font-medium">
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-b border-line-soft last:border-0">
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className="px-2.5 py-1.5 text-ink-2">
                      {inline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\d+\.\s/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\d+\.\s/.test(lines[index])) {
        items.push(lines[index].replace(/^\d+\.\s/, ""));
        index += 1;
      }
      blocks.push(
        <ol key={index} className="my-1.5 list-decimal space-y-1 pl-4">
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{inline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }
    if (line.startsWith("- ")) {
      const items: string[] = [];
      while (index < lines.length && lines[index].startsWith("- ")) {
        items.push(lines[index].slice(2));
        index += 1;
      }
      blocks.push(
        <ul key={index} className="my-1.5 list-disc space-y-1 pl-4">
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{inline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (line.trim() === "") {
      index += 1;
      continue;
    }
    blocks.push(
      <p key={index} className="my-1">
        {inline(line)}
      </p>,
    );
    index += 1;
  }

  return <>{blocks}</>;
}
