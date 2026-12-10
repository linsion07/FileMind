import { invoke } from "@tauri-apps/api/core";
import { isDesktop } from "@/services/system";
import type { AiProtocol } from "@/data/providers";

/** 浏览器预览不发起任何真实网络请求 */
export const AI_DESKTOP_ONLY = "该能力需要 FileMind 桌面版（Windows），浏览器预览不会发起真实请求。";

export interface DiscoveredModel {
  modelId: string;
  displayName?: string | null;
  ownedBy?: string | null;
  contextWindow?: number | null;
  maxOutputTokens?: number | null;
  capabilities: string[];
}

export interface ModelListResult {
  models: DiscoveredModel[];
  latencyMs: number;
  source: string;
}

export interface ModelListInput {
  protocol: AiProtocol;
  baseUrl: string;
  providerId?: string;
  /** 仅在尚未保存密钥时临时传入，不会写入磁盘 */
  apiKey?: string;
  timeoutMs?: number;
}

export interface ConnectionTestInput extends ModelListInput {
  modelId?: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  modelCount: number;
  sample: string[];
  message: string;
}

export interface ChatMessageInput {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatInput {
  requestId?: string;
  protocol: AiProtocol;
  baseUrl: string;
  modelId: string;
  providerId?: string;
  apiKey?: string;
  messages: ChatMessageInput[];
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  timeoutMs?: number;
  extraBody?: Record<string, unknown>;
}

export interface ChatResult {
  content: string;
  modelId: string;
  promptTokens?: number | null;
  completionTokens?: number | null;
  totalTokens?: number | null;
  latencyMs: number;
  attempts: number;
}

function requireDesktop() {
  if (!isDesktop) throw new Error(AI_DESKTOP_ONLY);
}

export async function listModels(input: ModelListInput): Promise<ModelListResult> {
  requireDesktop();
  return invoke<ModelListResult>("ai_list_models", { request: input });
}

export async function testConnection(input: ConnectionTestInput): Promise<ConnectionTestResult> {
  requireDesktop();
  return invoke<ConnectionTestResult>("ai_test_connection", { request: input });
}

export async function chat(input: ChatInput): Promise<ChatResult> {
  requireDesktop();
  return invoke<ChatResult>("ai_chat", { request: input });
}

export async function newRequestId(): Promise<string> {
  if (!isDesktop) return `browser-${Date.now()}`;
  return invoke<string>("ai_new_request_id");
}

export async function cancelChat(requestId: string): Promise<boolean> {
  if (!isDesktop) return false;
  return invoke<boolean>("ai_cancel", { requestId });
}

export async function saveCredential(providerId: string, secret: string): Promise<void> {
  requireDesktop();
  return invoke("ai_save_credential", { providerId, secret });
}

export async function loadCredential(providerId: string): Promise<string> {
  requireDesktop();
  return invoke<string>("ai_load_credential", { providerId });
}

export async function deleteCredential(providerId: string): Promise<void> {
  requireDesktop();
  return invoke("ai_delete_credential", { providerId });
}

/** 返回已保存密钥的服务商 ID 列表；浏览器预览返回空数组 */
export async function credentialStatus(providerIds: string[]): Promise<string[]> {
  if (!isDesktop || providerIds.length === 0) return [];
  return invoke<string[]>("ai_credential_status", { providerIds });
}
