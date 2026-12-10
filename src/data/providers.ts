/**
 * 大模型服务商预设与可更新模型目录。
 *
 * 约定：
 * - 预设只记录「协议、Base URL、鉴权方式、文档地址」，不内置固定模型清单。
 * - 模型优先通过各厂商官方 Models API 动态发现；不支持自动发现的服务使用可更新的种子目录。
 * - 种子目录只收录已在厂商官方文档中核实过的 Model ID，并标注来源与核实日期，不凭记忆编造。
 * - 官方模型名称（displayName）、API Model ID 与中转平台自定义名称分开记录。
 */

export type AiProtocol =
  | "openai"
  | "openai-compatible"
  | "anthropic"
  | "gemini"
  | "ollama";

export type ProviderRegion = "international" | "china" | "local";

/** official = 官方文档明确提供模型列表接口；compatible = 兼容协议通常可用但未逐一核实；manual = 需手动填写 */
export type DiscoveryMode = "official" | "compatible" | "manual";

export type PrivacyLevel = "cloud" | "local";

export interface SeedModel {
  /** 实际请求使用的 Model ID */
  modelId: string;
  /** 官方展示名称（可能与 Model ID 不同） */
  displayName?: string;
  capabilities: string[];
  note?: string;
}

export interface ProviderPreset {
  id: string;
  name: string;
  vendor: string;
  region: ProviderRegion;
  protocol: AiProtocol;
  baseUrl: string;
  docsUrl: string;
  discovery: DiscoveryMode;
  /** 模型发现能力说明，直接展示给用户，避免夸大 */
  discoveryNote: string;
  privacy: PrivacyLevel;
  requiresKey: boolean;
  notes: string;
  seedModels: SeedModel[];
  source: string;
  updatedAt: string;
}

export const MODEL_CATALOG_UPDATED_AT = "2026-12-11";
export const MODEL_CATALOG_SOURCE = "厂商官方文档";

export const PROTOCOL_LABELS: Record<AiProtocol, string> = {
  openai: "OpenAI 原生协议",
  "openai-compatible": "OpenAI 兼容协议",
  anthropic: "Anthropic Messages 协议",
  gemini: "Google Gemini 协议",
  ollama: "Ollama 原生协议",
};

export const PROTOCOL_HINTS: Record<AiProtocol, string> = {
  openai: "请求 /models 与 /chat/completions，使用 Bearer 鉴权",
  "openai-compatible": "第三方或自建服务按 OpenAI 格式提供 /models 与 /chat/completions",
  anthropic: "请求 /models 与 /messages，使用 x-api-key 与 anthropic-version 头",
  gemini: "请求 /models 与 /models/{model}:generateContent，使用 x-goog-api-key 头",
  ollama: "请求 /api/tags 与 /api/chat，本地地址无需密钥",
};

export const REGION_LABELS: Record<ProviderRegion, string> = {
  international: "国际服务",
  china: "国内服务",
  local: "本地与自建",
};

const SEED_SOURCE = `${MODEL_CATALOG_SOURCE} · ${MODEL_CATALOG_UPDATED_AT}`;

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "openai",
    name: "OpenAI",
    vendor: "OpenAI",
    region: "international",
    protocol: "openai",
    baseUrl: "https://api.openai.com/v1",
    docsUrl: "https://platform.openai.com/docs/api-reference/models",
    discovery: "official",
    discoveryNote: "官方 Models API（GET /v1/models）返回当前密钥可用模型。",
    privacy: "cloud",
    requiresKey: true,
    notes: "模型列表随账号权限变化，使用「刷新模型列表」获取最新结果。",
    seedModels: [],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "anthropic",
    name: "Anthropic Claude",
    vendor: "Anthropic",
    region: "international",
    protocol: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    docsUrl: "https://docs.anthropic.com/en/api/models-list",
    discovery: "official",
    discoveryNote: "官方 Models API（GET /v1/models），需要 x-api-key 与 anthropic-version 头。",
    privacy: "cloud",
    requiresKey: true,
    notes: "Claude 系列模型 ID 由接口返回，不在客户端写死。",
    seedModels: [],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "gemini",
    name: "Google Gemini",
    vendor: "Google",
    region: "international",
    protocol: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    docsUrl: "https://ai.google.dev/api/models",
    discovery: "official",
    discoveryNote: "官方 Models API（GET /v1beta/models），返回上下文与输出 Token 上限。",
    privacy: "cloud",
    requiresKey: true,
    notes: "按 Google AI Studio 生成的 API Key 鉴权，请勿使用 OAuth 客户端密钥。",
    seedModels: [],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "xai",
    name: "xAI Grok",
    vendor: "xAI",
    region: "international",
    protocol: "openai-compatible",
    baseUrl: "https://api.x.ai/v1",
    docsUrl: "https://docs.x.ai/docs/api-reference",
    discovery: "compatible",
    discoveryNote: "OpenAI 兼容接口，通常可读取 /v1/models；若返回为空请手动填写 Model ID。",
    privacy: "cloud",
    requiresKey: true,
    notes: "Grok 新模型通常先出现在控制台，可直接手动填写 Model ID 使用。",
    seedModels: [
      { modelId: "grok-4.7", displayName: "Grok 4.7", capabilities: ["chat"] },
    ],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "mistral",
    name: "Mistral AI",
    vendor: "Mistral",
    region: "international",
    protocol: "openai-compatible",
    baseUrl: "https://api.mistral.ai/v1",
    docsUrl: "https://docs.mistral.ai/api/",
    discovery: "compatible",
    discoveryNote: "官方提供模型列表接口，兼容 OpenAI 格式；刷新失败时可手动填写。",
    privacy: "cloud",
    requiresKey: true,
    notes: "部分模型仅开放给特定账号，列表以刷新结果为准。",
    seedModels: [],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    vendor: "OpenRouter",
    region: "international",
    protocol: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    docsUrl: "https://openrouter.ai/docs/api-reference/list-available-models",
    discovery: "official",
    discoveryNote: "公开模型列表（GET /api/v1/models），无需密钥即可读取。",
    privacy: "cloud",
    requiresKey: true,
    notes: "模型 ID 形如 vendor/model，属于中转平台命名，与厂商官方 Model ID 不同。",
    seedModels: [],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    vendor: "DeepSeek",
    region: "china",
    protocol: "openai-compatible",
    baseUrl: "https://api.deepseek.com",
    docsUrl: "https://api-docs.deepseek.com/api/list-models",
    discovery: "official",
    discoveryNote: "官方 Models API（GET /models），返回当前可用模型。",
    privacy: "cloud",
    requiresKey: true,
    notes: "Base URL 也可写为 https://api.deepseek.com/v1，两种写法均指向同一接口。",
    seedModels: [
      { modelId: "deepseek-flash", displayName: "DeepSeek Flash", capabilities: ["chat"] },
      { modelId: "deepseek-v4-pro", displayName: "DeepSeek V4 Pro", capabilities: ["chat"] },
    ],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "minimax",
    name: "MiniMax",
    vendor: "MiniMax",
    region: "china",
    protocol: "openai-compatible",
    baseUrl: "https://api.minimax.cn/v1",
    docsUrl: "https://platform.minimaxi.com/document",
    discovery: "manual",
    discoveryNote: "未确认模型列表接口，请在控制台查看 Model ID 后手动填写。",
    privacy: "cloud",
    requiresKey: true,
    notes: "对话接口兼容 OpenAI 格式；模型 ID 以控制台为准。",
    seedModels: [
      { modelId: "MiniMax-M3", displayName: "MiniMax M3", capabilities: ["chat"] },
    ],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "moonshot",
    name: "Moonshot AI / Kimi",
    vendor: "Moonshot",
    region: "china",
    protocol: "openai-compatible",
    baseUrl: "https://api.moonshot.cn/v1",
    docsUrl: "https://platform.moonshot.cn/docs/api/chat",
    discovery: "official",
    discoveryNote: "官方 Models API（GET /v1/models）返回可用模型。",
    privacy: "cloud",
    requiresKey: true,
    notes: "Kimi 系列与其他 Moonshot 模型统一走同一 Base URL。",
    seedModels: [],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "aliyun-bailian",
    name: "阿里云百炼 / 通义千问",
    vendor: "Alibaba Cloud",
    region: "china",
    protocol: "openai-compatible",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    docsUrl:
      "https://help.aliyun.com/zh/model-studio/developer-reference/compatibility-of-openai-with-dashscope",
    discovery: "compatible",
    discoveryNote: "兼容模式地址支持 OpenAI 格式请求；模型列表接口未逐一核实，失败时手动填写。",
    privacy: "cloud",
    requiresKey: true,
    notes:
      "账号专属地址形如 https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1，可按需替换。",
    seedModels: [],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "zhipu",
    name: "智谱 GLM",
    vendor: "智谱 AI",
    region: "china",
    protocol: "openai-compatible",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    docsUrl: "https://docs.bigmodel.cn/api-reference",
    discovery: "manual",
    discoveryNote: "未确认模型列表接口，请在控制台查看 Model ID 后手动填写。",
    privacy: "cloud",
    requiresKey: true,
    notes: "GLM 系列按控制台版本号命名，新模型发布后可直接手动填写使用。",
    seedModels: [
      { modelId: "glm-5.3", displayName: "GLM-5.3", capabilities: ["chat"] },
      { modelId: "glm-5.2", displayName: "GLM-5.2", capabilities: ["chat"] },
    ],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "volcengine-ark",
    name: "火山引擎 / 豆包",
    vendor: "ByteDance",
    region: "china",
    protocol: "openai-compatible",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    docsUrl: "https://www.volcengine.com/docs/82379",
    discovery: "compatible",
    discoveryNote: "方舟兼容 OpenAI 格式；模型常以推理接入点 ID（ep-…）形式调用。",
    privacy: "cloud",
    requiresKey: true,
    notes: "若控制台只提供推理接入点，请把接入点 ID 作为 Model ID 填写。",
    seedModels: [],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "baidu-qianfan",
    name: "百度千帆",
    vendor: "Baidu",
    region: "china",
    protocol: "openai-compatible",
    baseUrl: "https://qianfan.baidubce.com/v2",
    docsUrl: "https://cloud.baidu.com/doc/qianfan-api/index.html",
    discovery: "compatible",
    discoveryNote: "千帆 V2 提供 OpenAI 兼容接口；模型列表能力以控制台为准。",
    privacy: "cloud",
    requiresKey: true,
    notes: "使用千帆 API Key（非百度云 AK/SK）进行 Bearer 鉴权。",
    seedModels: [],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "tencent-hunyuan",
    name: "腾讯混元",
    vendor: "Tencent",
    region: "china",
    protocol: "openai-compatible",
    baseUrl: "https://api.hunyuan.cloud.tencent.com/v1",
    docsUrl: "https://cloud.tencent.com/document/api/1729",
    discovery: "compatible",
    discoveryNote: "混元提供 OpenAI 兼容接口；模型列表能力未逐一核实。",
    privacy: "cloud",
    requiresKey: true,
    notes: "请在腾讯云控制台创建 API Key 后填入。",
    seedModels: [
      { modelId: "hunyuan-turbo", displayName: "Hunyuan Turbo", capabilities: ["chat"] },
    ],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "huawei-maas",
    name: "华为云 MaaS",
    vendor: "Huawei Cloud",
    region: "china",
    protocol: "openai-compatible",
    baseUrl: "https://api.modelarts-maas.com/openai/v1",
    docsUrl: "https://support.huaweicloud.com/modelarts/index.html",
    discovery: "compatible",
    discoveryNote: "ModelArts MaaS 提供 OpenAI 兼容接口；模型列表与鉴权方式以控制台为准。",
    privacy: "cloud",
    requiresKey: true,
    notes: "部分区域端点不同，可在控制台复制专属 Base URL 后替换。",
    seedModels: [],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "ollama",
    name: "Ollama（本地）",
    vendor: "Ollama",
    region: "local",
    protocol: "ollama",
    baseUrl: "http://localhost:11434",
    docsUrl: "https://github.com/ollama/ollama/blob/main/docs/api.md",
    discovery: "official",
    discoveryNote: "本地 /api/tags 返回已下载模型，无需密钥。",
    privacy: "local",
    requiresKey: false,
    notes: "本地模型不会上传任何内容；Base URL 不含 /v1，请保持默认。",
    seedModels: [],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "lmstudio",
    name: "LM Studio（本地）",
    vendor: "LM Studio",
    region: "local",
    protocol: "openai-compatible",
    baseUrl: "http://localhost:1234/v1",
    docsUrl: "https://lmstudio.ai/docs/app/api/endpoints/openai",
    discovery: "compatible",
    discoveryNote: "本地 OpenAI 兼容服务，读取 /v1/models；需在 LM Studio 中启动 Server。",
    privacy: "local",
    requiresKey: false,
    notes: "默认不需要密钥；如启用了鉴权，可自行保存 API Key。",
    seedModels: [],
    source: SEED_SOURCE,
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "custom-openai",
    name: "自定义 OpenAI Compatible",
    vendor: "自定义",
    region: "local",
    protocol: "openai-compatible",
    baseUrl: "",
    docsUrl: "",
    discovery: "compatible",
    discoveryNote: "按 OpenAI 兼容格式请求 /models 与 /chat/completions。",
    privacy: "cloud",
    requiresKey: false,
    notes: "适用于中转平台、代理网关与自建服务；请确认服务方隐私政策后再使用。",
    seedModels: [],
    source: "用户自行配置",
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
  {
    id: "self-hosted",
    name: "自建模型服务",
    vendor: "自建",
    region: "local",
    protocol: "openai-compatible",
    baseUrl: "http://127.0.0.1:8000/v1",
    docsUrl: "",
    discovery: "compatible",
    discoveryNote: "vLLM、SGLang、FastChat 等自建服务通常提供 /v1/models。",
    privacy: "local",
    requiresKey: false,
    notes: "自建服务默认视为本地隐私环境；如经公网暴露请按云端数据处理。",
    seedModels: [],
    source: "用户自行配置",
    updatedAt: MODEL_CATALOG_UPDATED_AT,
  },
];

export function getProviderPreset(id: string): ProviderPreset | undefined {
  return PROVIDER_PRESETS.find((preset) => preset.id === id);
}

export const PRESET_GROUPS: { region: ProviderRegion; presets: ProviderPreset[] }[] = (
  ["international", "china", "local"] as ProviderRegion[]
).map((region) => ({
  region,
  presets: PROVIDER_PRESETS.filter((preset) => preset.region === region),
}));
