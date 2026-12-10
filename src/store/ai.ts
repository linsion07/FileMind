import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  MODEL_CATALOG_SOURCE,
  getProviderPreset,
  type AiProtocol,
  type PrivacyLevel,
  type ProviderPreset,
  type ProviderRegion,
  type SeedModel,
} from "@/data/providers";

export type ModelSource = "seed" | "remote" | "manual";

export interface AiModel {
  /** 实际请求使用的 Model ID */
  modelId: string;
  /** 官方展示名称，可能与 Model ID 不同 */
  displayName?: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  capabilities: string[];
  favorite: boolean;
  source: ModelSource;
  sourceLabel: string;
  addedAt: number;
}

export interface AiRequestConfig {
  temperature: number;
  maxTokens: number;
  topP: number;
  timeoutMs: number;
  /** 额外请求体（JSON 字符串），与协议默认字段合并 */
  extraBody: string;
}

export interface AiProviderConfig {
  id: string;
  presetId: string | null;
  name: string;
  vendor: string;
  region: ProviderRegion;
  protocol: AiProtocol;
  baseUrl: string;
  docsUrl: string;
  privacy: PrivacyLevel;
  requiresKey: boolean;
  enabled: boolean;
  models: AiModel[];
  modelsSource: string;
  modelsUpdatedAt: string | null;
  modelsUpdatedMs: number | null;
  request: AiRequestConfig;
  /** 由 Windows 凭据状态同步而来，不写入 localStorage */
  hasCredential: boolean;
}

export type AiRole = "fast" | "deep";

export interface AiRoleBinding {
  providerId: string;
  modelId: string;
}

export const ROLE_LABELS: Record<AiRole, string> = {
  fast: "快速模型",
  deep: "深度分析模型",
};

const DEFAULT_REQUEST: AiRequestConfig = {
  temperature: 0.3,
  maxTokens: 1024,
  topP: 1,
  timeoutMs: 60_000,
  extraBody: "",
};

const SEED_LABEL = `内置种子目录 · ${MODEL_CATALOG_SOURCE}`;

function seedToModel(seed: SeedModel, updatedAt: string): AiModel {
  return {
    modelId: seed.modelId,
    displayName: seed.displayName,
    capabilities: seed.capabilities,
    favorite: false,
    source: "seed",
    sourceLabel: `${SEED_LABEL} · ${updatedAt}`,
    addedAt: 0,
  };
}

function fromPreset(preset: ProviderPreset): AiProviderConfig {
  return {
    id: preset.id,
    presetId: preset.id,
    name: preset.name,
    vendor: preset.vendor,
    region: preset.region,
    protocol: preset.protocol,
    baseUrl: preset.baseUrl,
    docsUrl: preset.docsUrl,
    privacy: preset.privacy,
    requiresKey: preset.requiresKey,
    enabled: true,
    models: preset.seedModels.map((seed) => seedToModel(seed, preset.updatedAt)),
    modelsSource: preset.seedModels.length ? SEED_LABEL : "尚未获取",
    modelsUpdatedAt: preset.seedModels.length ? preset.updatedAt : null,
    modelsUpdatedMs: null,
    request: { ...DEFAULT_REQUEST },
    hasCredential: false,
  };
}

export interface ImportResult {
  added: number;
  updated: number;
  skipped: number;
}

interface AiState {
  providers: AiProviderConfig[];
  activeProviderId: string | null;
  roles: { fast: AiRoleBinding | null; deep: AiRoleBinding | null };

  selectProvider: (id: string | null) => void;
  addProviderFromPreset: (presetId: string) => string | null;
  addCustomProvider: (name: string) => string;
  updateProvider: (id: string, patch: Partial<Omit<AiProviderConfig, "id" | "models">>) => void;
  updateRequest: (id: string, patch: Partial<AiRequestConfig>) => void;
  removeProvider: (id: string) => void;
  setCredentialState: (id: string, hasCredential: boolean) => void;

  setDiscoveredModels: (
    id: string,
    models: { modelId: string; displayName?: string | null; contextWindow?: number | null; maxOutputTokens?: number | null; capabilities: string[] }[],
    source: string,
  ) => void;
  addManualModel: (id: string, modelId: string, displayName?: string) => boolean;
  removeModel: (id: string, modelId: string) => void;
  toggleFavorite: (id: string, modelId: string) => void;
  toggleEnabled: (id: string) => void;

  setRole: (role: AiRole, binding: AiRoleBinding | null) => void;
  exportConfig: () => string;
  importConfig: (raw: string) => ImportResult;
}

function resolveBinding(models: AiModel[], binding: AiRoleBinding | null): AiRoleBinding | null {
  if (!binding) return null;
  return models.some((model) => model.modelId === binding.modelId) ? binding : null;
}

export const useAiStore = create<AiState>()(
  persist(
    (set, get) => ({
      providers: [],
      activeProviderId: null,
      roles: { fast: null, deep: null },

      selectProvider: (id) => set({ activeProviderId: id }),

      addProviderFromPreset: (presetId) => {
        const existing = get().providers.find((provider) => provider.id === presetId);
        if (existing) {
          set({ activeProviderId: existing.id });
          return existing.id;
        }
        const preset = getProviderPreset(presetId);
        if (!preset) return null;
        const provider = fromPreset(preset);
        set({ providers: [...get().providers, provider], activeProviderId: provider.id });
        return provider.id;
      },

      addCustomProvider: (name) => {
        const id = `custom-${Date.now().toString(36)}`;
        const provider: AiProviderConfig = {
          id,
          presetId: null,
          name: name.trim() || "自定义服务",
          vendor: "自定义",
          region: "local",
          protocol: "openai-compatible",
          baseUrl: "",
          docsUrl: "",
          privacy: "cloud",
          requiresKey: false,
          enabled: true,
          models: [],
          modelsSource: "尚未获取",
          modelsUpdatedAt: null,
          modelsUpdatedMs: null,
          request: { ...DEFAULT_REQUEST },
          hasCredential: false,
        };
        set({ providers: [...get().providers, provider], activeProviderId: id });
        return id;
      },

      updateProvider: (id, patch) =>
        set({
          providers: get().providers.map((provider) =>
            provider.id === id ? { ...provider, ...patch } : provider,
          ),
        }),

      updateRequest: (id, patch) =>
        set({
          providers: get().providers.map((provider) =>
            provider.id === id
              ? { ...provider, request: { ...provider.request, ...patch } }
              : provider,
          ),
        }),

      removeProvider: (id) => {
        const roles = get().roles;
        set({
          providers: get().providers.filter((provider) => provider.id !== id),
          activeProviderId:
            get().activeProviderId === id
              ? get().providers.find((provider) => provider.id !== id)?.id ?? null
              : get().activeProviderId,
          roles: {
            fast: roles.fast?.providerId === id ? null : roles.fast,
            deep: roles.deep?.providerId === id ? null : roles.deep,
          },
        });
      },

      setCredentialState: (id, hasCredential) =>
        set({
          providers: get().providers.map((provider) =>
            provider.id === id ? { ...provider, hasCredential } : provider,
          ),
        }),

      setDiscoveredModels: (id, discovered, source) => {
        const now = Date.now();
        const stamp = new Date(now).toISOString().slice(0, 16).replace("T", " ");
        const providers = get().providers.map((provider) => {
          if (provider.id !== id) return provider;
          const previous = new Map(provider.models.map((model) => [model.modelId, model]));
          const models: AiModel[] = discovered.map((item) => {
            const old = previous.get(item.modelId);
            return {
              modelId: item.modelId,
              displayName: item.displayName ?? old?.displayName,
              contextWindow: item.contextWindow ?? old?.contextWindow ?? undefined,
              maxOutputTokens: item.maxOutputTokens ?? old?.maxOutputTokens ?? undefined,
              capabilities: item.capabilities.length
                ? item.capabilities
                : old?.capabilities ?? ["chat"],
              favorite: old?.favorite ?? false,
              source: "remote",
              sourceLabel: `${source} · ${stamp}`,
              addedAt: old?.addedAt ?? now,
            };
          });
          // 保留用户手动添加但接口未返回的模型
          for (const model of provider.models) {
            if (model.source === "manual" && !models.some((item) => item.modelId === model.modelId)) {
              models.push(model);
            }
          }
          return {
            ...provider,
            models,
            modelsSource: source,
            modelsUpdatedAt: stamp,
            modelsUpdatedMs: now,
          };
        });
        const target = providers.find((provider) => provider.id === id);
        const roles = get().roles;
        set({
          providers,
          roles: {
            fast: target ? resolveBinding(target.models, roles.fast) : roles.fast,
            deep: target ? resolveBinding(target.models, roles.deep) : roles.deep,
          },
        });
      },

      addManualModel: (id, modelId, displayName) => {
        const trimmed = modelId.trim();
        if (!trimmed) return false;
        const provider = get().providers.find((item) => item.id === id);
        if (!provider) return false;
        if (provider.models.some((model) => model.modelId === trimmed)) return false;
        const model: AiModel = {
          modelId: trimmed,
          displayName: displayName?.trim() || undefined,
          capabilities: ["chat"],
          favorite: false,
          source: "manual",
          sourceLabel: "手动添加",
          addedAt: Date.now(),
        };
        set({
          providers: get().providers.map((item) =>
            item.id === id ? { ...item, models: [...item.models, model] } : item,
          ),
        });
        return true;
      },

      removeModel: (id, modelId) => {
        const providers = get().providers.map((provider) =>
          provider.id === id
            ? { ...provider, models: provider.models.filter((model) => model.modelId !== modelId) }
            : provider,
        );
        const target = providers.find((provider) => provider.id === id);
        const roles = get().roles;
        set({
          providers,
          roles: {
            fast: target ? resolveBinding(target.models, roles.fast) : roles.fast,
            deep: target ? resolveBinding(target.models, roles.deep) : roles.deep,
          },
        });
      },

      toggleFavorite: (id, modelId) =>
        set({
          providers: get().providers.map((provider) =>
            provider.id === id
              ? {
                  ...provider,
                  models: provider.models.map((model) =>
                    model.modelId === modelId
                      ? { ...model, favorite: !model.favorite }
                      : model,
                  ),
                }
              : provider,
          ),
        }),

      toggleEnabled: (id) =>
        set({
          providers: get().providers.map((provider) =>
            provider.id === id ? { ...provider, enabled: !provider.enabled } : provider,
          ),
        }),

      setRole: (role, binding) => set({ roles: { ...get().roles, [role]: binding } }),

      exportConfig: () => {
        const payload = {
          app: "FileMind",
          kind: "ai-providers",
          version: 1,
          exportedAt: new Date().toISOString(),
          note: "不包含 API Key；密钥保存在 Windows 凭据管理器中，需要重新填写。",
          providers: get().providers.map((provider) => ({
            ...provider,
            hasCredential: false,
          })),
          roles: get().roles,
        };
        return JSON.stringify(payload, null, 2);
      },

      importConfig: (raw) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          throw new Error("文件不是有效的 JSON");
        }
        const data = parsed as {
          kind?: string;
          providers?: Partial<AiProviderConfig>[];
          roles?: { fast?: AiRoleBinding | null; deep?: AiRoleBinding | null };
        };
        if (!data || data.kind !== "ai-providers" || !Array.isArray(data.providers)) {
          throw new Error("不是 FileMind 模型配置导出文件");
        }

        const current = get().providers;
        const next = [...current];
        let added = 0;
        let updated = 0;
        let skipped = 0;

        for (const incoming of data.providers) {
          if (!incoming || typeof incoming.id !== "string" || typeof incoming.name !== "string") {
            skipped += 1;
            continue;
          }
          const preset = incoming.presetId ? getProviderPreset(incoming.presetId) : undefined;
          const base: AiProviderConfig =
            preset ? fromPreset(preset) : {
              id: incoming.id,
              presetId: null,
              name: incoming.name,
              vendor: incoming.vendor ?? "自定义",
              region: incoming.region ?? "local",
              protocol: incoming.protocol ?? "openai-compatible",
              baseUrl: incoming.baseUrl ?? "",
              docsUrl: incoming.docsUrl ?? "",
              privacy: incoming.privacy ?? "cloud",
              requiresKey: incoming.requiresKey ?? false,
              enabled: incoming.enabled ?? true,
              models: [],
              modelsSource: "尚未获取",
              modelsUpdatedAt: null,
              modelsUpdatedMs: null,
              request: { ...DEFAULT_REQUEST },
              hasCredential: false,
            };

          const merged: AiProviderConfig = {
            ...base,
            name: incoming.name,
            protocol: incoming.protocol ?? base.protocol,
            baseUrl: incoming.baseUrl ?? base.baseUrl,
            privacy: incoming.privacy ?? base.privacy,
            enabled: incoming.enabled ?? base.enabled,
            models: Array.isArray(incoming.models) ? incoming.models : base.models,
            modelsSource: incoming.modelsSource ?? base.modelsSource,
            modelsUpdatedAt: incoming.modelsUpdatedAt ?? base.modelsUpdatedAt,
            modelsUpdatedMs: incoming.modelsUpdatedMs ?? null,
            request: { ...DEFAULT_REQUEST, ...(incoming.request ?? {}) },
            hasCredential: false,
          };

          const index = next.findIndex((provider) => provider.id === merged.id);
          if (index >= 0) {
            next[index] = { ...merged, id: next[index].id };
            updated += 1;
          } else {
            next.push(merged);
            added += 1;
          }
        }

        const roles = data.roles
          ? {
              fast: data.roles.fast ?? null,
              deep: data.roles.deep ?? null,
            }
          : get().roles;

        set({ providers: next, roles, activeProviderId: get().activeProviderId ?? next[0]?.id ?? null });
        return { added, updated, skipped };
      },
    }),
    {
      name: "filemind.ai",
      version: 1,
      partialize: (state) => ({
        providers: state.providers.map((provider) => ({
          ...provider,
          hasCredential: false,
        })),
        activeProviderId: state.activeProviderId,
        roles: state.roles,
      }),
    },
  ),
);

/** 汇总所有服务商下的全部模型，用于快速/深度模型选择 */
export function collectModelOptions(providers: AiProviderConfig[]) {
  return providers
    .filter((provider) => provider.enabled)
    .flatMap((provider) =>
      provider.models.map((model) => ({
        providerId: provider.id,
        providerName: provider.name,
        model,
      })),
    );
}

export function findModel(
  providers: AiProviderConfig[],
  binding: AiRoleBinding | null,
): { provider: AiProviderConfig; model: AiModel } | null {
  if (!binding) return null;
  const provider = providers.find((item) => item.id === binding.providerId);
  const model = provider?.models.find((item) => item.modelId === binding.modelId);
  return provider && model ? { provider, model } : null;
}
