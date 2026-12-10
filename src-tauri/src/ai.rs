//! 大模型服务商适配层：动态模型发现、连接测试、对话补全与 Windows 凭据存储。
//!
//! 设计原则：
//! - 不内置固定模型清单；模型列表优先来自各服务商官方 Models API，失败时由用户手动补充 Model ID。
//! - 只实现协议适配（OpenAI 兼容 / OpenAI / Anthropic / Gemini / Ollama），新增厂商只需增加预设，
//!   不需要修改本文件。
//! - API Key 只写入 Windows 凭据管理器（Credential Manager），不写入配置文件、日志或返回值。
//! - 所有返回给前端的错误文本都会脱敏，不会包含完整密钥。
//! - 对话请求支持超时、取消与 429/5xx 指数退避重试。

use keyring::Entry;
use reqwest::{Client, Method};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::State;
use tokio::sync::oneshot;

const KEYRING_SERVICE: &str = "FileMind";
const ANTHROPIC_VERSION: &str = "2023-06-01";
const DEFAULT_TIMEOUT_MS: u64 = 60_000;
const MAX_RETRIES: u32 = 2;
const ERROR_BODY_LIMIT: usize = 300;
const MODEL_SAMPLE_LIMIT: usize = 8;

static REQUEST_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub enum Protocol {
    #[serde(rename = "openai")]
    OpenAi,
    #[serde(rename = "openai-compatible")]
    OpenAiCompatible,
    #[serde(rename = "anthropic")]
    Anthropic,
    #[serde(rename = "gemini")]
    Gemini,
    #[serde(rename = "ollama")]
    Ollama,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AuthStyle {
    Bearer,
    Anthropic,
    Google,
}

fn auth_style(protocol: Protocol) -> AuthStyle {
    match protocol {
        Protocol::Anthropic => AuthStyle::Anthropic,
        Protocol::Gemini => AuthStyle::Google,
        _ => AuthStyle::Bearer,
    }
}

/* ------------------------------------------------------------------ */
/* 凭据：Windows 凭据管理器                                             */
/* ------------------------------------------------------------------ */

fn credential_entry(provider_id: &str) -> Result<Entry, String> {
    Entry::new(KEYRING_SERVICE, &format!("ai:{provider_id}"))
        .map_err(|error| format!("无法访问 Windows 凭据管理器：{error}"))
}

fn read_credential(provider_id: &str) -> Result<String, String> {
    let entry = credential_entry(provider_id)?;
    match entry.get_password() {
        Ok(secret) => Ok(secret),
        Err(keyring::Error::NoEntry) => Err("尚未保存 API Key".to_string()),
        Err(error) => Err(format!("读取凭据失败：{error}")),
    }
}

/// 优先使用调用方传入的临时密钥（保存前测试），否则读取系统凭据。
fn resolve_secret(
    provider_id: Option<&str>,
    api_key: Option<&str>,
) -> Result<Option<String>, String> {
    if let Some(key) = api_key.map(str::trim).filter(|value| !value.is_empty()) {
        return Ok(Some(key.to_string()));
    }
    match provider_id.map(str::trim).filter(|value| !value.is_empty()) {
        Some(id) => match read_credential(id) {
            Ok(secret) if !secret.trim().is_empty() => Ok(Some(secret)),
            Ok(_) => Ok(None),
            Err(_) => Ok(None),
        },
        None => Ok(None),
    }
}

#[tauri::command]
pub fn ai_save_credential(provider_id: String, secret: String) -> Result<(), String> {
    let secret = secret.trim();
    if secret.is_empty() {
        return Err("API Key 不能为空".to_string());
    }
    let entry = credential_entry(&provider_id)?;
    entry
        .set_password(secret)
        .map_err(|error| format!("写入 Windows 凭据管理器失败：{error}"))
}

#[tauri::command]
pub fn ai_load_credential(provider_id: String) -> Result<String, String> {
    read_credential(&provider_id)
}

#[tauri::command]
pub fn ai_delete_credential(provider_id: String) -> Result<(), String> {
    let entry = credential_entry(&provider_id)?;
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!("删除凭据失败：{error}")),
    }
}

/// 返回已保存密钥的服务商 ID 列表，用于界面显示「已保存」状态，不返回密钥本身。
#[tauri::command]
pub fn ai_credential_status(provider_ids: Vec<String>) -> Vec<String> {
    provider_ids
        .into_iter()
        .filter(|id| read_credential(id).map(|key| !key.trim().is_empty()).unwrap_or(false))
        .collect()
}

/* ------------------------------------------------------------------ */
/* 脱敏与错误处理                                                       */
/* ------------------------------------------------------------------ */

fn redact(text: &str, secret: Option<&str>) -> String {
    let mut output = text.to_string();
    if let Some(secret) = secret.map(str::trim).filter(|value| value.len() >= 6) {
        output = output.replace(secret, "[已隐藏密钥]");
    }
    // 兜底：常见密钥前缀，避免第三方返回体回显
    for prefix in ["sk-", "Bearer ", "x-api-key"] {
        if prefix == "Bearer " {
            continue;
        }
        let mut rest = output.as_str();
        let mut rebuilt = String::with_capacity(output.len());
        while let Some(index) = rest.find(prefix) {
            rebuilt.push_str(&rest[..index]);
            let tail = &rest[index..];
            let end = tail
                .find(|c: char| c.is_whitespace() || c == '"' || c == '\'')
                .unwrap_or(tail.len());
            rebuilt.push_str("[已隐藏密钥]");
            rest = &tail[end..];
        }
        rebuilt.push_str(rest);
        output = rebuilt;
    }
    output
}

fn truncate(text: &str, limit: usize) -> String {
    let mut chars = text.chars();
    let collected: String = chars.by_ref().take(limit).collect();
    if chars.next().is_some() {
        format!("{collected}…")
    } else {
        collected
    }
}

/// 从服务商错误响应中提取可读信息，并去除密钥。
fn describe_error(body: &str, status: u16, secret: Option<&str>) -> String {
    let parsed: Option<Value> = serde_json::from_str(body).ok();
    let message = parsed
        .as_ref()
        .and_then(|value| {
            value
                .pointer("/error/message")
                .and_then(Value::as_str)
                .or_else(|| value.pointer("/error").and_then(Value::as_str))
                .or_else(|| value.pointer("/message").and_then(Value::as_str))
                .or_else(|| value.pointer("/msg").and_then(Value::as_str))
        })
        .map(|value| value.to_string())
        .unwrap_or_else(|| truncate(body.trim(), ERROR_BODY_LIMIT));
    let hint = match status {
        401 | 403 => "（请检查 API Key 是否有效且具备模型列表权限）",
        404 => "（请检查 Base URL 与协议是否匹配）",
        429 => "（触发服务商限流，请稍后重试）",
        _ => "",
    };
    let text = if message.is_empty() {
        format!("HTTP {status}")
    } else {
        format!("HTTP {status} · {message}{hint}")
    };
    redact(&text, secret)
}

/* ------------------------------------------------------------------ */
/* 请求执行：超时、重试、退避                                             */
/* ------------------------------------------------------------------ */

fn join_url(base: &str, path: &str) -> String {
    let base = base.trim().trim_end_matches('/');
    if path.starts_with('/') {
        format!("{base}{path}")
    } else {
        format!("{base}/{path}")
    }
}

fn clamp_timeout(value: Option<u64>) -> Duration {
    let ms = value.unwrap_or(DEFAULT_TIMEOUT_MS).clamp(5_000, 300_000);
    Duration::from_millis(ms)
}

fn backoff(attempt: u32) -> Duration {
    Duration::from_millis(500u64 * 3u64.pow(attempt))
}

fn build_client() -> Result<Client, String> {
    Client::builder()
        .user_agent("FileMind/0.3 (+desktop)")
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|error| format!("初始化网络客户端失败：{error}"))
}

/// 执行一次带鉴权的请求；429 与 5xx 最多重试 2 次并指数退避。
async fn execute(
    client: &Client,
    method: Method,
    url: &str,
    protocol: Protocol,
    secret: Option<&str>,
    body: Option<&Value>,
    timeout: Duration,
    attempts: &mut u32,
) -> Result<String, String> {
    let style = auth_style(protocol);
    let mut last_error = String::new();

    for attempt in 0..=MAX_RETRIES {
        *attempts += 1;
        let mut request = client.request(method.clone(), url).timeout(timeout);

        if let Some(key) = secret {
            request = match style {
                AuthStyle::Bearer => request.bearer_auth(key),
                AuthStyle::Anthropic => request
                    .header("x-api-key", key)
                    .header("anthropic-version", ANTHROPIC_VERSION),
                AuthStyle::Google => request.header("x-goog-api-key", key),
            };
        } else if style == AuthStyle::Anthropic {
            request = request.header("anthropic-version", ANTHROPIC_VERSION);
        }

        if let Some(payload) = body {
            request = request.json(payload);
        }

        match request.send().await {
            Ok(response) => {
                let status = response.status();
                let text = response.text().await.unwrap_or_default();
                if status.is_success() {
                    return Ok(text);
                }
                let retryable = status.as_u16() == 429 || status.is_server_error();
                let message = describe_error(&text, status.as_u16(), secret);
                if retryable && attempt < MAX_RETRIES {
                    tokio::time::sleep(backoff(attempt)).await;
                    last_error = message;
                    continue;
                }
                return Err(message);
            }
            Err(error) => {
                let message = redact(
                    &format!(
                        "网络请求失败：{}",
                        if error.is_timeout() {
                            "请求超时".to_string()
                        } else if error.is_connect() {
                            "无法连接服务商，请检查 Base URL 与网络".to_string()
                        } else {
                            error.to_string()
                        }
                    ),
                    secret,
                );
                if attempt < MAX_RETRIES {
                    tokio::time::sleep(backoff(attempt)).await;
                    last_error = message;
                    continue;
                }
                return Err(message);
            }
        }
    }

    Err(last_error)
}

fn parse_json(body: &str, secret: Option<&str>) -> Result<Value, String> {
    serde_json::from_str::<Value>(body).map_err(|_| {
        redact(
            &format!("服务商返回内容不是有效 JSON：{}", truncate(body.trim(), 180)),
            secret,
        )
    })
}

/* ------------------------------------------------------------------ */
/* 模型发现                                                             */
/* ------------------------------------------------------------------ */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelListRequest {
    pub protocol: Protocol,
    pub base_url: String,
    #[serde(default)]
    pub provider_id: Option<String>,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredModel {
    pub model_id: String,
    pub display_name: Option<String>,
    pub owned_by: Option<String>,
    pub context_window: Option<u64>,
    pub max_output_tokens: Option<u64>,
    pub capabilities: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelListResult {
    pub models: Vec<DiscoveredModel>,
    pub latency_ms: u64,
    pub source: String,
}

fn capability_of(model_id: &str, methods: &[String]) -> Vec<String> {
    let mut caps: Vec<String> = Vec::new();

    for method in methods {
        match method.as_str() {
            "generateContent" | "streamGenerateContent" | "chat" => caps.push("chat".to_string()),
            "embedContent" | "batchEmbedContents" => caps.push("embedding".to_string()),
            _ => {}
        }
    }

    if caps.is_empty() {
        let lower = model_id.to_ascii_lowercase();
        if lower.contains("embed") {
            caps.push("embedding".to_string());
        } else if lower.contains("whisper")
            || lower.contains("tts")
            || lower.contains("audio")
            || lower.contains("dall")
            || lower.contains("image")
            || lower.contains("video")
        {
            caps.push("multimodal".to_string());
        } else {
            caps.push("chat".to_string());
        }
    }

    caps
}

fn parse_model_list(protocol: Protocol, payload: &Value) -> Vec<DiscoveredModel> {
    let mut models: Vec<DiscoveredModel> = Vec::new();

    match protocol {
        Protocol::OpenAi | Protocol::OpenAiCompatible => {
            if let Some(items) = payload.get("data").and_then(Value::as_array) {
                for item in items {
                    let id = item
                        .get("id")
                        .and_then(Value::as_str)
                        .or_else(|| item.get("model").and_then(Value::as_str))
                        .unwrap_or_default()
                        .to_string();
                    if id.is_empty() {
                        continue;
                    }
                    let owned_by = item
                        .get("owned_by")
                        .and_then(Value::as_str)
                        .map(|value| value.to_string());
                    models.push(DiscoveredModel {
                        capabilities: capability_of(&id, &[]),
                        display_name: item
                            .get("display_name")
                            .and_then(Value::as_str)
                            .map(|value| value.to_string()),
                        owned_by,
                        context_window: item
                            .pointer("/context_window")
                            .and_then(Value::as_u64)
                            .or_else(|| item.pointer("/context_length").and_then(Value::as_u64)),
                        max_output_tokens: item
                            .pointer("/max_output_tokens")
                            .and_then(Value::as_u64),
                        model_id: id,
                    });
                }
            }
        }
        Protocol::Anthropic => {
            if let Some(items) = payload.get("data").and_then(Value::as_array) {
                for item in items {
                    let id = item
                        .get("id")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string();
                    if id.is_empty() {
                        continue;
                    }
                    models.push(DiscoveredModel {
                        capabilities: capability_of(&id, &[]),
                        display_name: item
                            .get("display_name")
                            .and_then(Value::as_str)
                            .map(|value| value.to_string()),
                        owned_by: item
                            .get("type")
                            .and_then(Value::as_str)
                            .map(|value| value.to_string()),
                        context_window: None,
                        max_output_tokens: None,
                        model_id: id,
                    });
                }
            }
        }
        Protocol::Gemini => {
            if let Some(items) = payload.get("models").and_then(Value::as_array) {
                for item in items {
                    let raw = item
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .trim_start_matches("models/")
                        .to_string();
                    if raw.is_empty() {
                        continue;
                    }
                    let methods: Vec<String> = item
                        .get("supportedGenerationMethods")
                        .and_then(Value::as_array)
                        .map(|list| {
                            list.iter()
                                .filter_map(|value| value.as_str().map(|text| text.to_string()))
                                .collect()
                        })
                        .unwrap_or_default();
                    models.push(DiscoveredModel {
                        capabilities: capability_of(&raw, &methods),
                        display_name: item
                            .get("displayName")
                            .and_then(Value::as_str)
                            .map(|value| value.to_string()),
                        owned_by: None,
                        context_window: item.get("inputTokenLimit").and_then(Value::as_u64),
                        max_output_tokens: item.get("outputTokenLimit").and_then(Value::as_u64),
                        model_id: raw,
                    });
                }
            }
        }
        Protocol::Ollama => {
            if let Some(items) = payload.get("models").and_then(Value::as_array) {
                for item in items {
                    let id = item
                        .get("name")
                        .and_then(Value::as_str)
                        .or_else(|| item.get("model").and_then(Value::as_str))
                        .unwrap_or_default()
                        .to_string();
                    if id.is_empty() {
                        continue;
                    }
                    let parameter_size = item
                        .pointer("/details/parameter_size")
                        .and_then(Value::as_str)
                        .map(|value| value.to_string());
                    models.push(DiscoveredModel {
                        capabilities: vec!["chat".to_string()],
                        display_name: parameter_size,
                        owned_by: None,
                        context_window: None,
                        max_output_tokens: None,
                        model_id: id,
                    });
                }
            }
        }
    }

    models.sort_by(|a, b| a.model_id.to_lowercase().cmp(&b.model_id.to_lowercase()));
    models.dedup_by(|a, b| a.model_id == b.model_id);
    models
}

fn models_path(protocol: Protocol) -> &'static str {
    match protocol {
        Protocol::Anthropic => "/models",
        Protocol::Gemini => "/models",
        Protocol::Ollama => "/api/tags",
        _ => "/models",
    }
}

#[tauri::command]
pub async fn ai_list_models(request: ModelListRequest) -> Result<ModelListResult, String> {
    let secret = resolve_secret(request.provider_id.as_deref(), request.api_key.as_deref())?;
    let client = build_client()?;
    let url = join_url(&request.base_url, models_path(request.protocol));
    let started = Instant::now();
    let mut attempts = 0u32;

    let body = execute(
        &client,
        Method::GET,
        &url,
        request.protocol,
        secret.as_deref(),
        None,
        clamp_timeout(request.timeout_ms),
        &mut attempts,
    )
    .await?;

    let payload = parse_json(&body, secret.as_deref())?;
    let models = parse_model_list(request.protocol, &payload);
    if models.is_empty() {
        return Err(redact(
            "服务商返回的模型列表为空，请确认接口地址与账号权限，或手动填写 Model ID。",
            secret.as_deref(),
        ));
    }

    Ok(ModelListResult {
        models,
        latency_ms: started.elapsed().as_millis() as u64,
        source: format!("{} · Models API", request.base_url.trim_end_matches('/')),
    })
}

/* ------------------------------------------------------------------ */
/* 连接测试                                                             */
/* ------------------------------------------------------------------ */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestRequest {
    pub protocol: Protocol,
    pub base_url: String,
    #[serde(default)]
    pub provider_id: Option<String>,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub model_count: usize,
    pub sample: Vec<String>,
    pub message: String,
}

#[tauri::command]
pub async fn ai_test_connection(request: TestRequest) -> Result<TestResult, String> {
    let secret = resolve_secret(request.provider_id.as_deref(), request.api_key.as_deref())?;
    let client = build_client()?;
    let url = join_url(&request.base_url, models_path(request.protocol));
    let started = Instant::now();
    let mut attempts = 0u32;

    let body = execute(
        &client,
        Method::GET,
        &url,
        request.protocol,
        secret.as_deref(),
        None,
        clamp_timeout(request.timeout_ms),
        &mut attempts,
    )
    .await?;

    let payload = parse_json(&body, secret.as_deref())?;
    let models = parse_model_list(request.protocol, &payload);
    let sample: Vec<String> = models
        .iter()
        .take(MODEL_SAMPLE_LIMIT)
        .map(|model| model.model_id.clone())
        .collect();

    let message = if models.is_empty() {
        "接口可访问，但未返回模型；可手动填写 Model ID 后使用。".to_string()
    } else {
        format!("连接成功，发现 {} 个模型。", models.len())
    };

    Ok(TestResult {
        ok: true,
        latency_ms: started.elapsed().as_millis() as u64,
        model_count: models.len(),
        sample,
        message,
    })
}

/* ------------------------------------------------------------------ */
/* 对话补全：超时、取消、重试                                             */
/* ------------------------------------------------------------------ */

#[derive(Clone, Default)]
pub struct AiRegistry(Arc<Mutex<HashMap<String, oneshot::Sender<()>>>>);

impl AiRegistry {
    pub fn insert(&self, id: String, cancel: oneshot::Sender<()>) {
        if let Ok(mut map) = self.0.lock() {
            map.insert(id, cancel);
        }
    }

    pub fn remove(&self, id: &str) {
        if let Ok(mut map) = self.0.lock() {
            map.remove(id);
        }
    }

    pub fn cancel(&self, id: &str) -> bool {
        let sender = self.0.lock().ok().and_then(|mut map| map.remove(id));
        match sender {
            Some(sender) => sender.send(()).is_ok(),
            None => false,
        }
    }
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRequest {
    #[serde(default)]
    pub request_id: Option<String>,
    pub protocol: Protocol,
    pub base_url: String,
    pub model_id: String,
    #[serde(default)]
    pub provider_id: Option<String>,
    #[serde(default)]
    pub api_key: Option<String>,
    pub messages: Vec<ChatMessage>,
    #[serde(default)]
    pub temperature: Option<f64>,
    #[serde(default)]
    pub max_tokens: Option<u64>,
    #[serde(default)]
    pub top_p: Option<f64>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
    #[serde(default)]
    pub extra_body: Option<Value>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatResponse {
    pub content: String,
    pub model_id: String,
    pub prompt_tokens: Option<u64>,
    pub completion_tokens: Option<u64>,
    pub total_tokens: Option<u64>,
    pub latency_ms: u64,
    pub attempts: u32,
}

fn merge_extra(payload: &mut Value, extra: Option<&Value>) {
    if let (Some(target), Some(extra)) = (payload.as_object_mut(), extra.and_then(Value::as_object)) {
        for (key, value) in extra {
            target.insert(key.clone(), value.clone());
        }
    }
}

fn text_of_parts(item: &Value, pointer: &str) -> String {
    item.pointer(pointer)
        .and_then(Value::as_array)
        .map(|parts| {
            parts
                .iter()
                .filter_map(|part| part.get("text").and_then(Value::as_str))
                .collect::<Vec<_>>()
                .join("")
        })
        .unwrap_or_default()
}

fn build_chat_request(request: &ChatRequest) -> Result<(String, Value), String> {
    let model = request.model_id.trim();
    if model.is_empty() {
        return Err("请先选择或填写 Model ID".to_string());
    }

    let temperature = request.temperature;
    let max_tokens = request.max_tokens.unwrap_or(1024).clamp(1, 32_768);

    match request.protocol {
        Protocol::OpenAi | Protocol::OpenAiCompatible => {
            let mut payload = json!({
                "model": model,
                "messages": request.messages.iter().map(|message| json!({
                    "role": message.role,
                    "content": message.content,
                })).collect::<Vec<_>>(),
                "stream": false,
                "max_tokens": max_tokens,
            });
            if let Some(value) = temperature {
                payload["temperature"] = json!(value);
            }
            if let Some(value) = request.top_p {
                payload["top_p"] = json!(value);
            }
            merge_extra(&mut payload, request.extra_body.as_ref());
            Ok((
                join_url(&request.base_url, "/chat/completions"),
                payload,
            ))
        }
        Protocol::Anthropic => {
            let system: Vec<&str> = request
                .messages
                .iter()
                .filter(|message| message.role == "system")
                .map(|message| message.content.as_str())
                .collect();
            let messages: Vec<Value> = request
                .messages
                .iter()
                .filter(|message| message.role != "system")
                .map(|message| {
                    json!({
                        "role": if message.role == "assistant" { "assistant" } else { "user" },
                        "content": message.content,
                    })
                })
                .collect();
            let mut payload = json!({
                "model": model,
                "max_tokens": max_tokens,
                "messages": messages,
            });
            if !system.is_empty() {
                payload["system"] = json!(system.join("\n\n"));
            }
            if let Some(value) = temperature {
                payload["temperature"] = json!(value);
            }
            if let Some(value) = request.top_p {
                payload["top_p"] = json!(value);
            }
            merge_extra(&mut payload, request.extra_body.as_ref());
            Ok((join_url(&request.base_url, "/messages"), payload))
        }
        Protocol::Gemini => {
            let system: Vec<&str> = request
                .messages
                .iter()
                .filter(|message| message.role == "system")
                .map(|message| message.content.as_str())
                .collect();
            let contents: Vec<Value> = request
                .messages
                .iter()
                .filter(|message| message.role != "system")
                .map(|message| {
                    json!({
                        "role": if message.role == "assistant" { "model" } else { "user" },
                        "parts": [{ "text": message.content }],
                    })
                })
                .collect();
            let mut generation = json!({ "maxOutputTokens": max_tokens });
            if let Some(value) = temperature {
                generation["temperature"] = json!(value);
            }
            if let Some(value) = request.top_p {
                generation["topP"] = json!(value);
            }
            let mut payload = json!({
                "contents": contents,
                "generationConfig": generation,
            });
            if !system.is_empty() {
                payload["systemInstruction"] = json!({ "parts": [{ "text": system.join("\n\n") }] });
            }
            merge_extra(&mut payload, request.extra_body.as_ref());
            Ok((
                join_url(
                    &request.base_url,
                    &format!("/models/{model}:generateContent"),
                ),
                payload,
            ))
        }
        Protocol::Ollama => {
            let mut options = Map::new();
            if let Some(value) = temperature {
                options.insert("temperature".to_string(), json!(value));
            }
            if let Some(value) = request.top_p {
                options.insert("top_p".to_string(), json!(value));
            }
            options.insert("num_predict".to_string(), json!(max_tokens));
            let mut payload = json!({
                "model": model,
                "messages": request.messages.iter().map(|message| json!({
                    "role": message.role,
                    "content": message.content,
                })).collect::<Vec<_>>(),
                "stream": false,
                "options": Value::Object(options),
            });
            merge_extra(&mut payload, request.extra_body.as_ref());
            Ok((join_url(&request.base_url, "/api/chat"), payload))
        }
    }
}

fn extract_chat(protocol: Protocol, payload: &Value) -> Result<ChatResponse, String> {
    let (content, prompt, completion, total) = match protocol {
        Protocol::OpenAi | Protocol::OpenAiCompatible => {
            let message = payload.pointer("/choices/0/message");
            let content = message
                .and_then(|value| value.get("content"))
                .map(|value| match value {
                    Value::String(text) => text.clone(),
                    Value::Array(parts) => parts
                        .iter()
                        .filter_map(|part| part.get("text").and_then(Value::as_str))
                        .collect::<Vec<_>>()
                        .join(""),
                    _ => String::new(),
                })
                .unwrap_or_default();
            (
                content,
                payload.pointer("/usage/prompt_tokens").and_then(Value::as_u64),
                payload
                    .pointer("/usage/completion_tokens")
                    .and_then(Value::as_u64),
                payload.pointer("/usage/total_tokens").and_then(Value::as_u64),
            )
        }
        Protocol::Anthropic => {
            let content = payload
                .get("content")
                .and_then(Value::as_array)
                .map(|blocks| {
                    blocks
                        .iter()
                        .filter(|block| block.get("type").and_then(Value::as_str) == Some("text"))
                        .filter_map(|block| block.get("text").and_then(Value::as_str))
                        .collect::<Vec<_>>()
                        .join("")
                })
                .unwrap_or_default();
            let prompt = payload.pointer("/usage/input_tokens").and_then(Value::as_u64);
            let completion = payload
                .pointer("/usage/output_tokens")
                .and_then(Value::as_u64);
            let total = match (prompt, completion) {
                (Some(input), Some(output)) => Some(input + output),
                _ => None,
            };
            (content, prompt, completion, total)
        }
        Protocol::Gemini => {
            let content = text_of_parts(
                payload,
                "/candidates/0/content/parts",
            );
            (
                content,
                payload
                    .pointer("/usageMetadata/promptTokenCount")
                    .and_then(Value::as_u64),
                payload
                    .pointer("/usageMetadata/candidatesTokenCount")
                    .and_then(Value::as_u64),
                payload
                    .pointer("/usageMetadata/totalTokenCount")
                    .and_then(Value::as_u64),
            )
        }
        Protocol::Ollama => {
            let content = payload
                .pointer("/message/content")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let prompt = payload.get("prompt_eval_count").and_then(Value::as_u64);
            let completion = payload.get("eval_count").and_then(Value::as_u64);
            let total = match (prompt, completion) {
                (Some(input), Some(output)) => Some(input + output),
                _ => None,
            };
            (content, prompt, completion, total)
        }
    };

    if content.trim().is_empty() {
        return Err("模型未返回文本内容，请检查 Model ID 是否支持对话能力。".to_string());
    }

    let model_id = payload
        .get("model")
        .and_then(Value::as_str)
        .or_else(|| payload.pointer("/modelVersion").and_then(Value::as_str))
        .unwrap_or_default()
        .to_string();

    Ok(ChatResponse {
        content,
        model_id,
        prompt_tokens: prompt,
        completion_tokens: completion,
        total_tokens: total,
        latency_ms: 0,
        attempts: 0,
    })
}

#[tauri::command]
pub async fn ai_chat(
    registry: State<'_, AiRegistry>,
    request: ChatRequest,
) -> Result<ChatResponse, String> {
    let secret = resolve_secret(request.provider_id.as_deref(), request.api_key.as_deref())?;
    let request_id = request.request_id.clone().unwrap_or_else(|| {
        format!(
            "ai-{}-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|value| value.as_millis())
                .unwrap_or(0),
            REQUEST_SEQ.fetch_add(1, Ordering::Relaxed)
        )
    });

    let (url, payload) = build_chat_request(&request)?;
    let client = build_client()?;
    let timeout = clamp_timeout(request.timeout_ms);
    let started = Instant::now();

    let (tx, rx) = oneshot::channel::<()>();
    registry.insert(request_id.clone(), tx);

    let secret_for_task = secret.clone();
    let task = async {
        let mut attempts = 0u32;
        let body = execute(
            &client,
            Method::POST,
            &url,
            request.protocol,
            secret_for_task.as_deref(),
            Some(&payload),
            timeout,
            &mut attempts,
        )
        .await?;
        let parsed = parse_json(&body, secret_for_task.as_deref())?;
        let mut response = extract_chat(request.protocol, &parsed)?;
        response.latency_ms = started.elapsed().as_millis() as u64;
        response.attempts = attempts;
        Ok::<ChatResponse, String>(response)
    };

    let result = tokio::select! {
        biased;
        _ = rx => Err("请求已取消".to_string()),
        outcome = task => outcome,
    };

    registry.remove(&request_id);
    result
}

#[tauri::command]
pub fn ai_cancel(registry: State<'_, AiRegistry>, request_id: String) -> bool {
    registry.cancel(&request_id)
}

/// 生成一个请求 ID，供前端在发起对话前占位并用于取消。
#[tauri::command]
pub fn ai_new_request_id() -> String {
    format!(
        "ai-{}-{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_millis())
            .unwrap_or(0),
        REQUEST_SEQ.fetch_add(1, Ordering::Relaxed)
    )
}
