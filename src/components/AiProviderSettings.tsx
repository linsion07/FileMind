import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BrainCircuit,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  HardDrive,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  Zap,
} from "lucide-react";
import { Badge, Button, CustomSelect, IconButton, Panel, TextInput, type SelectOption } from "@/components/ui";
import { cn } from "@/lib/utils";
import {
  MODEL_CATALOG_SOURCE,
  MODEL_CATALOG_UPDATED_AT,
  PRESET_GROUPS,
  PROTOCOL_HINTS,
  PROTOCOL_LABELS,
  REGION_LABELS,
  type AiProtocol,
} from "@/data/providers";
import {
  collectModelOptions,
  findModel,
  useAiStore,
  type AiModel,
  type AiProviderConfig,
  type AiRole,
} from "@/store/ai";
import {
  AI_DESKTOP_ONLY,
  credentialStatus,
  deleteCredential,
  listModels,
  loadCredential,
  saveCredential,
  testConnection,
} from "@/services/ai";
import { isDesktop } from "@/services/system";
import { toast } from "@/store/app";

type StatusTone = "success" | "danger" | "info";

interface StatusMessage {
  tone: StatusTone;
  text: string;
}

const ROLE_ICONS: Record<AiRole, React.ReactNode> = {
  fast: <Zap className="size-3.5" />,
  deep: <BrainCircuit className="size-3.5" />,
};

const presetOptions: SelectOption[] = PRESET_GROUPS.flatMap((group) =>
  group.presets.map((preset) => ({
    value: preset.id,
    label: preset.name,
    subtitle: `${preset.vendor} · ${REGION_LABELS[group.region]}`,
    keywords: [preset.vendor, group.region, preset.protocol],
  })),
);

const protocolOptions: SelectOption<AiProtocol>[] = (
  ["openai", "openai-compatible", "anthropic", "gemini", "ollama"] as AiProtocol[]
).map((protocol) => ({
  value: protocol,
  label: PROTOCOL_LABELS[protocol],
  subtitle: PROTOCOL_HINTS[protocol],
  keywords: [protocol],
}));

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function privacyBadge(provider: AiProviderConfig) {
  return provider.privacy === "local" ? (
    <Badge tone="success" dot>
      本地运行 · 不出本机
    </Badge>
  ) : (
    <Badge tone="neutral">
      <Cloud className="mr-0.5 size-2.5" />
      云端服务
    </Badge>
  );
}

export function AiProviderSettings() {
  const providers = useAiStore((state) => state.providers);
  const activeProviderId = useAiStore((state) => state.activeProviderId);
  const roles = useAiStore((state) => state.roles);
  const selectProvider = useAiStore((state) => state.selectProvider);
  const addProviderFromPreset = useAiStore((state) => state.addProviderFromPreset);
  const updateProvider = useAiStore((state) => state.updateProvider);
  const removeProvider = useAiStore((state) => state.removeProvider);
  const setCredentialState = useAiStore((state) => state.setCredentialState);
  const setDiscoveredModels = useAiStore((state) => state.setDiscoveredModels);
  const addManualModel = useAiStore((state) => state.addManualModel);
  const removeModel = useAiStore((state) => state.removeModel);
  const toggleFavorite = useAiStore((state) => state.toggleFavorite);
  const setRole = useAiStore((state) => state.setRole);
  const exportConfig = useAiStore((state) => state.exportConfig);
  const importConfig = useAiStore((state) => state.importConfig);

  const [secretDraft, setSecretDraft] = useState("");
  const [secretVisible, setSecretVisible] = useState(false);
  const [testing, setTesting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [status, setStatus] = useState<StatusMessage | null>(null);
  const [query, setQuery] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [manualId, setManualId] = useState("");
  const [presetToAdd, setPresetToAdd] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const active = providers.find((provider) => provider.id === activeProviderId) ?? null;
  const providerIds = useMemo(() => providers.map((provider) => provider.id), [providers]);

  // 凭据状态只在进入页面时从系统读取，密钥本身不出现在前端状态与本地存储
  const providerIdKey = providerIds.join(",");
  useEffect(() => {
    let cancelled = false;
    if (!isDesktop || !providerIdKey) return;
    credentialStatus(providerIdKey.split(","))
      .then((saved) => {
        if (cancelled) return;
        for (const id of providerIdKey.split(",")) {
          setCredentialState(id, saved.includes(id));
        }
      })
      .catch(() => {
        /* 凭据读取失败不阻塞界面 */
      });
    return () => {
      cancelled = true;
    };
  }, [providerIdKey, setCredentialState]);

  useEffect(() => {
    setSecretDraft("");
    setSecretVisible(false);
    setStatus(null);
    setQuery("");
    setManualId("");
  }, [activeProviderId]);

  const filteredModels = useMemo(() => {
    if (!active) return [] as AiModel[];
    const keyword = query.trim().toLowerCase();
    return active.models.filter((model) => {
      if (favoritesOnly && !model.favorite) return false;
      if (!keyword) return true;
      return (
        model.modelId.toLowerCase().includes(keyword) ||
        (model.displayName ?? "").toLowerCase().includes(keyword) ||
        model.capabilities.some((cap) => cap.includes(keyword))
      );
    });
  }, [active, query, favoritesOnly]);

  const roleOptions = useMemo(() => {
    const favorites = collectModelOptions(providers).filter((item) => item.model.favorite);
    const rest = collectModelOptions(providers).filter((item) => !item.model.favorite);
    return [...favorites, ...rest].map((item) => ({
      value: `${item.providerId}::${item.model.modelId}`,
      label: item.model.modelId,
      subtitle: `${item.providerName}${item.model.displayName ? ` · ${item.model.displayName}` : ""}`,
      keywords: [item.providerId, item.providerName],
    }));
  }, [providers]);

  const bindingValue = (role: AiRole) => {
    const binding = roles[role];
    return binding ? `${binding.providerId}::${binding.modelId}` : "";
  };

  const onPickRole = (role: AiRole, value: string) => {
    if (!value) {
      setRole(role, null);
      return;
    }
    const index = value.indexOf("::");
    setRole(role, { providerId: value.slice(0, index), modelId: value.slice(index + 2) });
  };

  const requireBaseUrl = (): boolean => {
    if (!active) return false;
    if (!active.baseUrl.trim()) {
      setStatus({ tone: "danger", text: "请先填写 Base URL。" });
      return false;
    }
    return true;
  };

  const requireKey = (): boolean => {
    if (!active) return false;
    if (active.requiresKey && !active.hasCredential && !secretDraft.trim()) {
      setStatus({ tone: "danger", text: "该服务需要 API Key，请先保存密钥或临时粘贴后测试。" });
      return false;
    }
    return true;
  };

  const saveKey = async () => {
    if (!active) return;
    if (!secretDraft.trim()) {
      setStatus({ tone: "danger", text: "请输入 API Key。" });
      return;
    }
    if (!isDesktop) {
      setStatus({ tone: "danger", text: AI_DESKTOP_ONLY });
      return;
    }
    setSavingKey(true);
    try {
      await saveCredential(active.id, secretDraft.trim());
      setCredentialState(active.id, true);
      setSecretDraft("");
      setSecretVisible(false);
      setStatus({ tone: "success", text: "已保存到 Windows 凭据管理器，不会写入配置文件。" });
    } catch (error) {
      setStatus({ tone: "danger", text: errorText(error) });
    } finally {
      setSavingKey(false);
    }
  };

  const revealKey = async () => {
    if (!active) return;
    if (!isDesktop) {
      setStatus({ tone: "danger", text: AI_DESKTOP_ONLY });
      return;
    }
    try {
      const secret = await loadCredential(active.id);
      setSecretDraft(secret);
      setSecretVisible(true);
      setStatus({ tone: "info", text: "已从系统凭据中读取密钥，仅显示在当前窗口。" });
    } catch (error) {
      setStatus({ tone: "danger", text: errorText(error) });
    }
  };

  const clearKey = async () => {
    if (!active) return;
    try {
      await deleteCredential(active.id);
      setCredentialState(active.id, false);
      setSecretDraft("");
      setStatus({ tone: "info", text: "已删除该服务商在 Windows 凭据管理器中的密钥。" });
    } catch (error) {
      setStatus({ tone: "danger", text: errorText(error) });
    }
  };

  const runTest = async () => {
    if (!active || !requireBaseUrl()) return;
    if (!isDesktop) {
      setStatus({ tone: "danger", text: AI_DESKTOP_ONLY });
      return;
    }
    if (!requireKey()) return;
    setTesting(true);
    setStatus({ tone: "info", text: "正在请求模型列表接口…" });
    try {
      const result = await testConnection({
        protocol: active.protocol,
        baseUrl: active.baseUrl,
        providerId: active.id,
        apiKey: secretDraft.trim() || undefined,
      });
      setStatus({
        tone: "success",
        text: `${result.message} 延迟 ${result.latencyMs} ms${result.sample.length ? ` · 示例：${result.sample.slice(0, 3).join("、")}` : ""}`,
      });
    } catch (error) {
      setStatus({ tone: "danger", text: errorText(error) });
    } finally {
      setTesting(false);
    }
  };

  const refreshModels = async () => {
    if (!active || !requireBaseUrl()) return;
    if (!isDesktop) {
      setStatus({ tone: "danger", text: AI_DESKTOP_ONLY });
      return;
    }
    if (!requireKey()) return;
    setRefreshing(true);
    setStatus({ tone: "info", text: "正在刷新模型列表…" });
    try {
      const result = await listModels({
        protocol: active.protocol,
        baseUrl: active.baseUrl,
        providerId: active.id,
        apiKey: secretDraft.trim() || undefined,
      });
      setDiscoveredModels(active.id, result.models, result.source);
      setStatus({
        tone: "success",
        text: `已更新 ${result.models.length} 个模型（${result.latencyMs} ms），来源：${result.source}`,
      });
    } catch (error) {
      setStatus({ tone: "danger", text: errorText(error) });
    } finally {
      setRefreshing(false);
    }
  };

  const addPreset = (presetId: string) => {
    const id = addProviderFromPreset(presetId);
    setPresetToAdd("");
    if (id) toast("已添加服务商", "填写 Base URL 与 API Key 后即可测试连接。", "success");
  };

  const handleManualAdd = () => {
    if (!active) return;
    const added = addManualModel(active.id, manualId);
    if (added) {
      setManualId("");
      toast("已添加模型", "手动添加的 Model ID 会保留在本地目录中。", "success");
    } else {
      setStatus({ tone: "danger", text: "Model ID 为空或已存在。" });
    }
  };

  const handleExport = () => {
    const blob = new Blob([exportConfig()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `filemind-ai-providers-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast("已导出配置", "导出文件不包含 API Key。", "success");
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const result = importConfig(text);
      toast(
        "配置已导入",
        `新增 ${result.added} 个、更新 ${result.updated} 个服务商${result.skipped ? `，跳过 ${result.skipped} 条无效记录` : ""}。`,
        "success",
      );
    } catch (error) {
      toast("导入失败", errorText(error), "danger");
    }
  };

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
      <Panel className="h-fit lg:col-span-4">
        <div className="flex items-start justify-between gap-2 px-4 pt-3.5 pb-2">
          <div>
            <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
              服务商
              <Badge tone="neutral">{providers.length}</Badge>
            </div>
            <div className="mt-0.5 text-[10.5px] text-ink-3">预设 19 家 · 可添加自定义端点</div>
          </div>
        </div>
        <div className="px-3 pb-2.5">
          <CustomSelect<string>
            value={presetToAdd}
            onChange={addPreset}
            ariaLabel="添加服务商"
            placeholder="添加服务商…"
            searchable
            searchPlaceholder="搜索厂商或区域"
            options={presetOptions}
            className="w-full"
            minMenuWidth={248}
          />
        </div>
        <div className="max-h-[520px] overflow-y-auto border-t border-line-soft">
          {providers.length === 0 ? (
            <div className="px-4 py-6 text-center text-[11.5px] text-ink-3">
              还没有服务商，先从上方添加一家。
            </div>
          ) : null}
          {providers.map((provider) => {
            const activeItem = provider.id === activeProviderId;
            return (
              <button
                key={provider.id}
                type="button"
                onClick={() => selectProvider(provider.id)}
                className={cn(
                  "flex w-full items-center gap-2 border-b border-line-soft px-3 py-2 text-left transition-colors duration-150 last:border-b-0",
                  activeItem ? "bg-active" : "hover:bg-hover",
                )}
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-[6px] border border-line bg-panel-alt text-ink-2">
                  {provider.privacy === "local" ? (
                    <HardDrive className="size-3" />
                  ) : (
                    <Server className="size-3" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[12px] font-medium text-ink">{provider.name}</span>
                    {provider.hasCredential ? (
                      <KeyRound className="size-3 shrink-0 text-success" aria-label="已保存密钥" />
                    ) : null}
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] text-ink-3">
                    {provider.models.length} 个模型 · {REGION_LABELS[provider.region]}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-line-soft px-3 py-2">
          <Button variant="ghost" size="sm" icon={<Upload className="size-3.5" />} onClick={() => fileInputRef.current?.click()}>
            导入
          </Button>
          <Button variant="ghost" size="sm" icon={<Download className="size-3.5" />} onClick={handleExport}>
            导出
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleImportFile(file);
              event.target.value = "";
            }}
          />
        </div>
      </Panel>

      <div className="space-y-3 lg:col-span-8">
        {!isDesktop ? (
          <div className="flex items-start gap-2 rounded-[9px] border border-line bg-panel-alt px-3.5 py-2.5 text-[11px] text-ink-2">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-warning" />
            <span>
              浏览器预览模式：模型配置可以编辑并保存在本地，但测试连接、刷新模型列表与真实调用仅在
              FileMind 桌面版中可用。
            </span>
          </div>
        ) : null}

        {!active ? (
          <Panel>
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
              <Server className="size-6 text-ink-3" />
              <div className="text-[13px] font-medium text-ink">尚未选择服务商</div>
              <div className="max-w-[380px] text-[11px] text-ink-3">
                从左侧添加 OpenAI、Anthropic、Gemini、DeepSeek、Ollama 等服务商，或自定义任意 OpenAI 兼容端点。
              </div>
            </div>
          </Panel>
        ) : (
          <>
            <Panel>
              <div className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-ink">
                    {active.name}
                    {privacyBadge(active)}
                    {active.hasCredential ? <Badge tone="success">密钥已保存</Badge> : null}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-ink-3">
                    {PROTOCOL_LABELS[active.protocol]} · {REGION_LABELS[active.region]}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {active.docsUrl ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<ExternalLink className="size-3.5" />}
                      onClick={() => window.open(active.docsUrl, "_blank", "noopener,noreferrer")}
                    >
                      文档
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Trash2 className="size-3.5" />}
                    onClick={() => {
                      if (window.confirm(`移除「${active.name}」？已保存的系统凭据需要单独删除。`)) {
                        removeProvider(active.id);
                      }
                    }}
                  >
                    移除
                  </Button>
                </div>
              </div>

              <Field label="协议" hint="决定请求路径、鉴权头与响应解析方式。">
                <CustomSelect<AiProtocol>
                  value={active.protocol}
                  onChange={(protocol) => updateProvider(active.id, { protocol })}
                  ariaLabel="协议"
                  className="w-[230px]"
                  minMenuWidth={300}
                  options={protocolOptions}
                />
              </Field>

              <Field label="Base URL" hint="不含 /models 与 /chat/completions 后缀，按服务商文档填写。">
                <TextInput
                  value={active.baseUrl}
                  onChange={(event) => updateProvider(active.id, { baseUrl: event.target.value })}
                  placeholder="https://api.example.com/v1"
                  className="w-[300px] font-mono text-[11.5px]"
                  aria-label="Base URL"
                />
              </Field>

              <Field
                label="API Key"
                hint={
                  active.requiresKey
                    ? "保存到 Windows 凭据管理器，不写入配置文件、日志与导出文件。"
                    : "该服务通常无需密钥；如启用了鉴权可自行保存。"
                }
              >
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <TextInput
                    type={secretVisible ? "text" : "password"}
                    value={secretDraft}
                    onChange={(event) => setSecretDraft(event.target.value)}
                    placeholder={active.hasCredential ? "已保存（点击「显示」查看）" : "粘贴 API Key"}
                    className="w-[210px] font-mono text-[11.5px]"
                    aria-label="API Key"
                  />
                  <Button variant="outline" size="sm" onClick={saveKey} disabled={savingKey}>
                    {savingKey ? <Loader2 className="size-3.5 animate-spin" /> : "保存"}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={revealKey} disabled={!active.hasCredential}>
                    显示
                  </Button>
                  <Button variant="ghost" size="sm" onClick={clearKey} disabled={!active.hasCredential}>
                    删除
                  </Button>
                </div>
              </Field>

              <div className="flex flex-wrap items-center gap-2 border-t border-line-soft px-4 py-2.5">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={runTest}
                  disabled={testing}
                  icon={testing ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
                >
                  测试连接
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={refreshModels}
                  disabled={refreshing}
                  icon={refreshing ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                >
                  刷新模型列表
                </Button>
                <span className="text-[10px] text-ink-3">测试仅请求模型列表，不产生推理费用。</span>
              </div>

              {status ? (
                <div
                  className={cn(
                    "flex items-start gap-1.5 border-t border-line-soft px-4 py-2 text-[10.5px]",
                    status.tone === "success" && "text-success",
                    status.tone === "danger" && "text-danger",
                    status.tone === "info" && "text-ink-2",
                  )}
                >
                  {status.tone === "success" ? (
                    <CheckCircle2 className="mt-0.5 size-3 shrink-0" />
                  ) : status.tone === "danger" ? (
                    <AlertCircle className="mt-0.5 size-3 shrink-0" />
                  ) : (
                    <Loader2 className="mt-0.5 size-3 shrink-0" />
                  )}
                  <span className="min-w-0 break-words">{status.text}</span>
                </div>
              ) : null}
            </Panel>

            <Panel>
              <div className="flex flex-wrap items-start justify-between gap-2 px-4 pt-3.5 pb-2">
                <div>
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                    模型目录
                    <Badge tone="neutral">{active.models.length}</Badge>
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-ink-3">
                    来源：{active.modelsSource}
                    {active.modelsUpdatedAt ? ` · ${active.modelsUpdatedAt}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-ink-3" />
                    <TextInput
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="搜索 Model ID"
                      className="w-[160px] pl-7 text-[11.5px]"
                      aria-label="搜索模型"
                    />
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<Star className={cn("size-3.5", favoritesOnly && "fill-current text-warning")} />}
                    onClick={() => setFavoritesOnly(!favoritesOnly)}
                  >
                    收藏
                  </Button>
                </div>
              </div>

              <div className="max-h-[280px] overflow-y-auto border-t border-line-soft">
                {filteredModels.length === 0 ? (
                  <div className="px-4 py-6 text-center text-[11px] text-ink-3">
                    {active.models.length === 0
                      ? "尚无模型。点击「刷新模型列表」从官方接口获取，或在下方手动填写 Model ID。"
                      : "没有匹配的模型。"}
                  </div>
                ) : null}
                {filteredModels.map((model) => (
                  <div
                    key={model.modelId}
                    className="group flex items-center gap-2 border-b border-line-soft px-3 py-1.5 last:border-b-0 hover:bg-hover"
                  >
                    <IconButton
                      label={model.favorite ? "取消收藏" : "收藏模型"}
                      icon={<Star className={cn("size-3.5", model.favorite && "fill-current text-warning")} />}
                      onClick={() => toggleFavorite(active.id, model.modelId)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-mono text-[11.5px] text-ink">{model.modelId}</span>
                        {model.displayName && model.displayName !== model.modelId ? (
                          <span className="truncate text-[10px] text-ink-3">{model.displayName}</span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[9.5px] text-ink-3">
                        {model.capabilities.map((cap) => (
                          <span key={cap} className="rounded-[3px] border border-line bg-panel-alt px-1">
                            {cap}
                          </span>
                        ))}
                        {model.contextWindow ? <span>上下文 {(model.contextWindow / 1000).toFixed(0)}K</span> : null}
                        <span>· {model.sourceLabel}</span>
                      </div>
                    </div>
                    <IconButton
                      label="从目录移除"
                      icon={<Trash2 className="size-3.5" />}
                      className="opacity-0 group-hover:opacity-100"
                      onClick={() => removeModel(active.id, model.modelId)}
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 border-t border-line-soft px-4 py-2.5">
                <TextInput
                  value={manualId}
                  onChange={(event) => setManualId(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") handleManualAdd();
                  }}
                  placeholder="手动填写 Model ID，例如 vendor-model-2026-01-01"
                  className="w-[300px] font-mono text-[11.5px]"
                  aria-label="手动 Model ID"
                />
                <Button variant="outline" size="sm" icon={<Plus className="size-3.5" />} onClick={handleManualAdd}>
                  添加
                </Button>
                <span className="text-[10px] text-ink-3">厂商发布新模型后可直接填写，无需等待版本更新。</span>
              </div>
            </Panel>

            <Panel>
              <div className="px-4 pt-3.5 pb-2">
                <div className="text-[13px] font-semibold text-ink">模型分工</div>
                <div className="mt-0.5 text-[10.5px] text-ink-3">
                  日常整理使用快速模型，复杂分析使用深度模型；未配置时不会发起任何调用。
                </div>
              </div>
              {(["fast", "deep"] as AiRole[]).map((role) => {
                const binding = findModel(providers, roles[role]);
                return (
                  <Field
                    key={role}
                    label={role === "fast" ? "快速模型" : "深度分析模型"}
                    hint={
                      role === "fast"
                        ? "用于文件归类、命名建议等高频轻量任务。"
                        : "用于空间异常、重复文件聚合等复杂推理。"
                    }
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-ink-3">{ROLE_ICONS[role]}</span>
                      <CustomSelect<string>
                        value={bindingValue(role)}
                        onChange={(value) => onPickRole(role, value)}
                        ariaLabel={role === "fast" ? "快速模型" : "深度分析模型"}
                        placeholder="未配置"
                        searchable
                        searchPlaceholder="搜索模型"
                        options={roleOptions}
                        className="w-[250px]"
                        minMenuWidth={300}
                      />
                      <span className="max-w-[140px] truncate text-[10px] text-ink-3">
                        {binding ? binding.provider.name : "未配置"}
                      </span>
                    </div>
                  </Field>
                );
              })}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft px-4 py-2.5 text-[10px] text-ink-3">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="size-3" />
                  模型目录来源：{MODEL_CATALOG_SOURCE} · 核实日期 {MODEL_CATALOG_UPDATED_AT}
                </span>
                <span>配置导出不包含 API Key</span>
              </div>
            </Panel>
          </>
        )}
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-4 py-2.5">
      <div className="min-w-0 max-w-[300px]">
        <div className="text-[12.5px] text-ink">{label}</div>
        <div className="mt-0.5 text-[10.5px] text-ink-3">{hint}</div>
      </div>
      <div className="ml-auto max-w-full">{children}</div>
    </div>
  );
}
