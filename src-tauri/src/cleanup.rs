//! 真实文件隔离清理：预览、二次校验、移入可恢复隔离区、恢复与永久删除。
//!
//! 安全策略（与 AGENTS.md / docs/security.md 保持一致）：
//! - 默认只把文件移入 `<app_data>/quarantine/<batchId>/`，不永久删除；
//!   永久删除必须显式传入 `confirm = true`，并由界面完成二次确认。
//! - 隔离移动不等于释放空间：报告分别返回「已隔离（可恢复）」与「实际释放」，
//!   隔离操作的实际释放恒为 0，只有永久删除才计入实际释放。
//! - 保护规则：Windows 系统目录、Program Files、ProgramData、用户个人目录、浏览器登录凭据、
//!   Git / 版本库、虚拟机磁盘、数据库与私钥文件一律拒绝；系统目录采用默认拒绝策略，
//!   只有明确识别的缓存子目录（Temp / Cache / GPUCache / Code Cache / npm-cache 等）才允许。
//! - 执行前逐项复检：路径规范化、重解析点检查、保护规则复检、只读与占用错误分类。
//! - 不跟随符号链接与目录联接点；只清理文件，不删除目录本身。

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use winapi::um::fileapi::GetCompressedFileSizeW;

#[path = "cache_growth.rs"]
pub(crate) mod growth;

const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
const MAX_MEASURE_FILES: u64 = 60_000;
const PLAN_FILE_LIMIT: usize = 4_000;
const PLAN_PROTECTED_LIMIT: usize = 80;
const FAILURE_LIMIT: usize = 200;
const CANDIDATE_LIMIT: usize = 32;
const GENERIC_DIR_LIMIT: usize = 900;
const PROGRESS_INTERVAL_MS: u128 = 120;

/// 允许清理的目录名（小写）：系统目录与用户目录默认拒绝，只有这些缓存子目录例外。
const CACHE_COMPONENTS: &[&str] = &[
    "cache",
    "caches",
    "cacheddata",
    "gpucache",
    "code cache",
    "dawncache",
    "shadercache",
    "temp",
    "tmp",
    "npm-cache",
    "_cacache",
    "yarn-cache",
];

const PERSONAL_DIRS: &[&str] = &[
    "documents",
    "desktop",
    "downloads",
    "pictures",
    "music",
    "videos",
    "onedrive",
    "favorites",
    "contacts",
    "links",
    "saved games",
    "searches",
];

const SENSITIVE_FILE_NAMES: &[&str] = &[
    "pagefile.sys",
    "hiberfil.sys",
    "swapfile.sys",
    "ntuser.dat",
    "boot.ini",
    "bcd",
    "bootmgr",
    "login data",
    "login data for account",
    "cookies",
    "web data",
    "local state",
    "key4.db",
    "key3.db",
    "logins.json",
    "signons.sqlite",
];

const SENSITIVE_EXTENSIONS: &[&str] = &[
    // 虚拟机磁盘
    "vhd", "vhdx", "vmdk", "qcow2", "vdi", // 数据库
    "db", "sqlite", "sqlite3", "mdb", "accdb", "mdf", "ldf", // 证书与私钥
    "kdbx", "pfx", "p12", "pem", "key",
];

/* ------------------------------------------------------------------ */
/* 工具函数                                                            */
/* ------------------------------------------------------------------ */

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis() as u64)
        .unwrap_or(0)
}

fn millis(time: std::io::Result<SystemTime>) -> u64 {
    time.ok()
        .and_then(|value| value.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

/// 实际磁盘占用（压缩 / 稀疏文件按真实分配计算）。
fn allocated_size(path: &Path) -> Option<u64> {
    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut high: u32 = 0;
    let low = unsafe { GetCompressedFileSizeW(wide.as_ptr(), &mut high) };
    if low == u32::MAX && high == u32::MAX {
        return None;
    }
    Some(((high as u64) << 32) | low as u64)
}

/// 统一为小写、反斜杠分隔的绝对路径文本，便于做前缀与成分比较。
fn normalize(path: &Path) -> String {
    let mut text = path.to_string_lossy().replace('/', "\\").to_lowercase();
    while text.ends_with('\\') && text.len() > 3 {
        text.pop();
    }
    text
}

fn under(text: &str, root: &str) -> bool {
    if root.is_empty() {
        return false;
    }
    let mut base = root.to_string();
    while base.ends_with('\\') && base.len() > 3 {
        base.pop();
    }
    if text == base {
        return true;
    }
    let mut prefix = base.clone();
    if !prefix.ends_with('\\') {
        prefix.push('\\');
    }
    text.starts_with(&prefix)
}

fn env_dir(name: &str) -> Option<PathBuf> {
    std::env::var_os(name)
        .map(PathBuf::from)
        .filter(|path| path.as_os_str().len() > 0)
}

fn is_reparse(meta: &fs::Metadata) -> bool {
    meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 || meta.file_type().is_symlink()
}

fn file_name_lower(path: &Path) -> String {
    path.file_name()
        .map(|value| value.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

fn last_label(path: &Path) -> String {
    path.file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

/* ------------------------------------------------------------------ */
/* 保护规则                                                            */
/* ------------------------------------------------------------------ */

/// 返回 `Ok(())` 表示允许清理；返回 `Err(原因)` 表示受保护，默认拒绝。
pub fn classify(path: &Path) -> Result<(), String> {
    let text = normalize(path);
    let bytes = text.as_bytes();
    if bytes.len() < 4 || !bytes[0].is_ascii_alphabetic() || bytes[1] != b':' || bytes[2] != b'\\' {
        return Err("仅支持本地磁盘的绝对路径".to_string());
    }

    let parts: Vec<&str> = text.split('\\').filter(|part| !part.is_empty()).collect();
    if parts.iter().any(|part| *part == "..") {
        return Err("路径包含上级跳转符，拒绝执行".to_string());
    }
    if parts.len() < 2 {
        return Err("不能直接清理磁盘根目录".to_string());
    }

    // 系统目录默认拒绝
    if let Some(root) = env_dir("SystemRoot") {
        if under(&text, &normalize(&root)) {
            return Err("Windows 系统目录默认拒绝（仅允许明确识别的缓存子目录）".to_string());
        }
    }
    for name in ["ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"] {
        if let Some(root) = env_dir(name) {
            if under(&text, &normalize(&root)) {
                return Err("程序安装目录受保护（Program Files）".to_string());
            }
        }
    }
    for name in ["ProgramData", "ALLUSERSPROFILE"] {
        if let Some(root) = env_dir(name) {
            if under(&text, &normalize(&root)) {
                return Err("ProgramData 等公共目录默认拒绝".to_string());
            }
        }
    }

    // 回收站、系统卷信息、恢复分区等：任意盘符都拒绝
    if let Some(second) = parts.get(1) {
        let guarded = [
            "$recycle.bin",
            "system volume information",
            "recovery",
            "boot",
            "perflogs",
        ];
        if guarded.contains(second) {
            return Err("系统保留目录受保护".to_string());
        }
    }

    // 用户个人目录
    if let Some(profile) = env_dir("USERPROFILE") {
        let profile_text = normalize(&profile);
        if text == profile_text {
            return Err("用户主目录本身不允许清理".to_string());
        }
        for dir in PERSONAL_DIRS {
            let target = format!("{profile_text}\\{dir}");
            if under(&text, &target) {
                return Err("用户个人文件目录受保护".to_string());
            }
        }
    }

    // 版本库
    for part in &parts {
        if matches!(*part, ".git" | ".svn" | ".hg") {
            return Err("Git / 版本库目录受保护".to_string());
        }
    }

    // 敏感文件名
    let file_name = parts.last().copied().unwrap_or_default();
    if SENSITIVE_FILE_NAMES.contains(&file_name) {
        return Err("系统核心文件或浏览器登录凭据受保护".to_string());
    }
    if let Some(ext) = Path::new(file_name)
        .extension()
        .map(|value| value.to_string_lossy().to_lowercase())
    {
        if SENSITIVE_EXTENSIONS.contains(&ext.as_str()) {
            return Err(format!("扩展名 .{ext} 属于数据库、虚拟机磁盘或私钥，受保护"));
        }
    }

    // 默认拒绝：只有明确识别的缓存子目录才允许
    if !parts
        .iter()
        .any(|part| CACHE_COMPONENTS.contains(part))
    {
        return Err("不是已识别的缓存目录，默认拒绝".to_string());
    }

    Ok(())
}

/// 路径链路上是否存在重解析点（符号链接 / 目录联接点）。
fn chain_has_reparse(path: &Path) -> bool {
    let mut current = PathBuf::new();
    for component in path.components() {
        current.push(component);
        if let Ok(meta) = fs::symlink_metadata(&current) {
            if is_reparse(&meta) {
                return true;
            }
        }
    }
    false
}

/* ------------------------------------------------------------------ */
/* 候选缓存位置发现                                                    */
/* ------------------------------------------------------------------ */

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CleanupCandidate {
    pub id: String,
    pub path: String,
    pub label: String,
    pub kind: String,
    pub risk: String,
    pub file_count: u64,
    pub total_bytes: u64,
    pub allocated_bytes: u64,
    pub truncated: bool,
    pub note: String,
    pub blocked_reason: Option<String>,
}

struct Seed {
    path: PathBuf,
    label: String,
    kind: &'static str,
    risk: &'static str,
    note: &'static str,
}

fn push_seed(
    seeds: &mut Vec<Seed>,
    seen: &mut HashSet<String>,
    path: PathBuf,
    label: String,
    kind: &'static str,
    risk: &'static str,
    note: &'static str,
) {
    if classify(&path).is_err() || chain_has_reparse(&path) || !path.is_dir() {
        return;
    }
    let key = normalize(&path);
    if !seen.insert(key) {
        return;
    }
    seeds.push(Seed {
        path,
        label,
        kind,
        risk,
        note,
    });
}

fn profile_dirs(root: &Path) -> Vec<PathBuf> {
    let mut profiles = Vec::new();
    let Ok(entries) = profile_entries(root) else {
        return profiles;
    };
    for entry in entries.flatten().take(24) {
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if !meta.is_dir() || is_reparse(&meta) {
            continue;
        }
        let name = file_name_lower(&path);
        if name == "default" || name.starts_with("profile ") {
            profiles.push(path);
        }
    }
    profiles
}

fn discover_generic(
    base: Option<&Path>,
    seeds: &mut Vec<Seed>,
    seen: &mut HashSet<String>,
) {
    let Some(base) = base else {
        return;
    };
    if chain_has_reparse(base) {
        return;
    }
    let mut queue: Vec<(PathBuf, usize)> = vec![(base.to_path_buf(), 0)];
    let mut visited = 0usize;

    while let Some((dir, depth)) = queue.pop() {
        if depth >= 3 || visited >= GENERIC_DIR_LIMIT || seeds.len() >= CANDIDATE_LIMIT * 2 {
            continue;
        }
        visited += 1;
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten().take(80) {
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            if !meta.is_dir() || is_reparse(&meta) {
                continue;
            }
            let name = file_name_lower(&path);
            if CACHE_COMPONENTS.contains(&name.as_str()) {
                let parent = path
                    .parent()
                    .and_then(|value| value.file_name())
                    .map(|value| value.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "应用".to_string());
                push_seed(
                    seeds,
                    seen,
                    path,
                    format!("{parent} · 缓存"),
                    "app-cache",
                    "caution",
                    "清理后应用首次启动会重新生成缓存，可能略慢",
                );
                continue;
            }
            queue.push((path, depth + 1));
        }
    }
}

fn measure(path: &Path) -> (u64, u64, u64, bool) {
    let mut files = 0u64;
    let mut total = 0u64;
    let mut allocated = 0u64;
    let mut truncated = false;
    let mut stack = vec![path.to_path_buf()];

    while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let child = entry.path();
            let Ok(meta) = fs::symlink_metadata(&child) else {
                continue;
            };
            if is_reparse(&meta) {
                continue;
            }
            if meta.is_dir() {
                stack.push(child);
                continue;
            }
            if !meta.is_file() {
                continue;
            }
            files += 1;
            let size = meta.len();
            total = total.saturating_add(size);
            allocated = allocated.saturating_add(allocated_size(&child).unwrap_or(size));
            if files >= MAX_MEASURE_FILES {
                truncated = true;
                return (files, total, allocated, truncated);
            }
        }
    }

    (files, total, allocated, truncated)
}

fn discover_seeds(drive: Option<&str>) -> Vec<Seed> {
    let on_drive = |path: &PathBuf| drive.map_or(true, |drive| under(&normalize(path), drive));
    let local = env_dir("LOCALAPPDATA").filter(on_drive);
    let roaming = env_dir("APPDATA").filter(on_drive);
    let mut seeds: Vec<Seed> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    if let Some(temp) = env_dir("TEMP")
        .filter(on_drive)
        .or_else(|| local.as_ref().map(|base| base.join("Temp")))
    {
        push_seed(
            &mut seeds,
            &mut seen,
            temp,
            "用户临时文件 (Temp)".to_string(),
            "user-temp",
            "caution",
            "正在被程序占用的临时文件会失败并跳过，可稍后重试",
        );
    }

    if let Some(base) = &local {
        let packages = [
            (base.join("npm-cache"), "npm 包缓存"),
            (base.join("pip").join("Cache"), "pip 包缓存"),
            (base.join("Yarn").join("Cache"), "Yarn 包缓存"),
            (base.join("pnpm-cache"), "pnpm 包缓存"),
        ];
        for (path, label) in packages {
            push_seed(
                &mut seeds,
                &mut seen,
                path,
                label.to_string(),
                "package-cache",
                "safe",
                "包管理器缓存，删除后按需重新下载",
            );
        }

        let browsers = [
            (base.join("Google").join("Chrome").join("User Data"), "Chrome"),
            (base.join("Microsoft").join("Edge").join("User Data"), "Edge"),
            (
                base.join("BraveSoftware").join("Brave-Browser").join("User Data"),
                "Brave",
            ),
            (base.join("Chromium").join("User Data"), "Chromium"),
        ];
        let cache_dirs = ["Cache", "Code Cache", "GPUCache", "ShaderCache", "DawnCache"];
        for (root, browser) in browsers {
            for profile in profile_dirs(&root) {
                for name in cache_dirs {
                    push_seed(
                        &mut seeds,
                        &mut seen,
                        profile.join(name),
                        format!("{browser} 浏览器缓存"),
                        "browser-cache",
                        "safe",
                        "浏览器缓存，不影响书签、已保存密码与登录状态",
                    );
                }
            }
        }

        let firefox_profiles = base.join("Mozilla").join("Firefox").join("Profiles");
        if let Ok(profiles) = profile_entries(&firefox_profiles) {
            for entry in profiles.flatten().take(12) {
                push_seed(
                    &mut seeds,
                    &mut seen,
                    entry.path().join("cache2"),
                    "Firefox 浏览器缓存".to_string(),
                    "browser-cache",
                    "safe",
                    "浏览器缓存，不影响书签、已保存密码与登录状态",
                );
            }
        }
    }

    discover_generic(local.as_deref(), &mut seeds, &mut seen);
    discover_generic(roaming.as_deref(), &mut seeds, &mut seen);
    seeds
}

fn profile_entries(root: &Path) -> std::io::Result<fs::ReadDir> {
    if chain_has_reparse(root) {
        return Err(std::io::Error::from(std::io::ErrorKind::PermissionDenied));
    }
    fs::read_dir(root)
}

fn discover_candidates() -> Vec<CleanupCandidate> {
    let mut candidates: Vec<CleanupCandidate> = Vec::new();
    for seed in discover_seeds(None) {
        let (files, total, allocated, truncated) = measure(&seed.path);
        if files == 0 {
            continue;
        }
        candidates.push(CleanupCandidate {
            id: normalize(&seed.path),
            path: seed.path.to_string_lossy().into_owned(),
            label: seed.label,
            kind: seed.kind.to_string(),
            risk: seed.risk.to_string(),
            file_count: files,
            total_bytes: total,
            allocated_bytes: allocated,
            truncated,
            note: seed.note.to_string(),
            blocked_reason: None,
        });
    }

    candidates.sort_by(|a, b| b.allocated_bytes.cmp(&a.allocated_bytes));
    candidates.truncate(CANDIDATE_LIMIT);
    candidates
}

/* ------------------------------------------------------------------ */
/* 预览计划                                                            */
/* ------------------------------------------------------------------ */

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PlanRoot {
    pub root: String,
    pub label: String,
    pub exists: bool,
    pub file_count: u64,
    pub total_bytes: u64,
    pub allocated_bytes: u64,
    pub truncated: bool,
    pub protected_reason: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PlanFile {
    pub root: String,
    pub path: String,
    pub size_bytes: u64,
    pub allocated_bytes: u64,
    pub modified_ms: u64,
    pub protected_reason: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PlanProtected {
    pub path: String,
    pub reason: String,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct CleanupPlan {
    pub roots: Vec<PlanRoot>,
    pub files: Vec<PlanFile>,
    pub total_files: u64,
    pub total_bytes: u64,
    pub allocated_bytes: u64,
    pub protected_files: u64,
    pub protected_bytes: u64,
    pub truncated: bool,
    pub protected_examples: Vec<PlanProtected>,
}

fn cleanup_plan_inner(roots: &[String]) -> CleanupPlan {
    let mut plan = CleanupPlan::default();

    for raw in roots {
        let root = PathBuf::from(raw);
        let mut info = PlanRoot {
            root: raw.clone(),
            label: last_label(&root),
            exists: false,
            file_count: 0,
            total_bytes: 0,
            allocated_bytes: 0,
            truncated: false,
            protected_reason: None,
        };

        if !root.is_dir() {
            plan.roots.push(info);
            continue;
        }
        info.exists = true;

        if let Err(reason) = classify(&root) {
            info.protected_reason = Some(reason);
            plan.roots.push(info);
            continue;
        }
        if chain_has_reparse(&root) {
            info.protected_reason = Some("路径包含符号链接或目录联接点，已拒绝".to_string());
            plan.roots.push(info);
            continue;
        }

        let mut stack = vec![root.clone()];
        while let Some(dir) = stack.pop() {
            let Ok(entries) = fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let child = entry.path();
                let Ok(meta) = fs::symlink_metadata(&child) else {
                    continue;
                };
                if is_reparse(&meta) {
                    continue;
                }
                if meta.is_dir() {
                    stack.push(child);
                    continue;
                }
                if !meta.is_file() {
                    continue;
                }

                info.file_count += 1;
                let size = meta.len();
                let allocated = allocated_size(&child).unwrap_or(size);
                info.total_bytes = info.total_bytes.saturating_add(size);
                info.allocated_bytes = info.allocated_bytes.saturating_add(allocated);
                plan.total_files += 1;
                plan.total_bytes = plan.total_bytes.saturating_add(size);
                plan.allocated_bytes = plan.allocated_bytes.saturating_add(allocated);

                let protected = classify(&child).err();
                if let Some(reason) = &protected {
                    plan.protected_files += 1;
                    plan.protected_bytes = plan.protected_bytes.saturating_add(allocated);
                    if plan.protected_examples.len() < PLAN_PROTECTED_LIMIT {
                        plan.protected_examples.push(PlanProtected {
                            path: child.to_string_lossy().into_owned(),
                            reason: reason.clone(),
                        });
                    }
                }

                if plan.files.len() < PLAN_FILE_LIMIT {
                    plan.files.push(PlanFile {
                        root: raw.clone(),
                        path: child.to_string_lossy().into_owned(),
                        size_bytes: size,
                        allocated_bytes: allocated,
                        modified_ms: millis(meta.modified()),
                        protected_reason: protected,
                    });
                } else {
                    plan.truncated = true;
                    info.truncated = true;
                }

                if info.file_count >= MAX_MEASURE_FILES {
                    info.truncated = true;
                    plan.truncated = true;
                    break;
                }
            }
            if info.file_count >= MAX_MEASURE_FILES {
                break;
            }
        }

        plan.roots.push(info);
    }

    plan
}

/* ------------------------------------------------------------------ */
/* 隔离区与操作日志                                                    */
/* ------------------------------------------------------------------ */

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ManifestItem {
    original: String,
    stored: String,
    size_bytes: u64,
    allocated_bytes: u64,
    moved_ms: u64,
    status: String,
    #[serde(default)]
    restored_ms: u64,
    #[serde(default)]
    purged_ms: u64,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ManifestFailure {
    path: String,
    reason: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    batch_id: String,
    created_ms: u64,
    app_version: String,
    /// 批次来源：`cleanup`（缓存清理）或 `fileops`（文件管理中的安全删除）
    #[serde(default)]
    origin: String,
    items: Vec<ManifestItem>,
    failures: Vec<ManifestFailure>,
}

/// 隔离区容量上限：超过后拒绝新的清理，必须先恢复或永久删除已有批次。
const QUARANTINE_LIMIT_BYTES: u64 = 20 * 1024 * 1024 * 1024;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct QuarantineUsage {
    pub used_bytes: u64,
    pub limit_bytes: u64,
    pub batch_count: u64,
    pub item_count: u64,
}

fn human_bytes(bytes: u64) -> String {
    const UNITS: [&str; 4] = ["B", "KB", "MB", "GB"];
    let mut value = bytes as f64;
    let mut unit = 0usize;
    while value >= 1024.0 && unit < UNITS.len() - 1 {
        value /= 1024.0;
        unit += 1;
    }
    if unit == 0 {
        format!("{} {}", bytes, UNITS[unit])
    } else {
        format!("{value:.1} {}", UNITS[unit])
    }
}

/// 统计隔离区中仍可恢复的条目占用（只读，不修改清单）。
fn quarantine_usage_in(root: &Path) -> QuarantineUsage {
    let mut usage = QuarantineUsage {
        used_bytes: 0,
        limit_bytes: QUARANTINE_LIMIT_BYTES,
        batch_count: 0,
        item_count: 0,
    };
    let Ok(entries) = fs::read_dir(root) else {
        return usage;
    };
    for entry in entries.flatten() {
        let manifest_path = entry.path().join("manifest.json");
        let Ok(manifest) = read_manifest(&manifest_path) else {
            continue;
        };
        usage.batch_count += 1;
        for item in manifest.items.iter().filter(|item| item.status == "quarantined") {
            usage.item_count += 1;
            usage.used_bytes = usage.used_bytes.saturating_add(item.allocated_bytes);
        }
    }
    usage
}

fn quarantine_root(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))?;
    Ok(base.join("quarantine"))
}

fn sanitize_batch_id(batch_id: &str) -> Result<String, String> {
    let trimmed = batch_id.trim();
    if trimmed.is_empty()
        || trimmed.contains('\\')
        || trimmed.contains('/')
        || trimmed.contains("..")
    {
        return Err("无效的隔离批次编号".to_string());
    }
    Ok(trimmed.to_string())
}

fn read_manifest(path: &Path) -> Result<Manifest, String> {
    let bytes = fs::read(path).map_err(|error| format!("无法读取操作日志：{error}"))?;
    serde_json::from_slice(&bytes).map_err(|error| format!("操作日志格式异常：{error}"))
}

fn write_manifest(path: &Path, manifest: &Manifest) -> Result<(), String> {
    let bytes =
        serde_json::to_vec_pretty(manifest).map_err(|error| format!("无法序列化操作日志：{error}"))?;
    fs::write(path, bytes).map_err(|error| format!("无法写入操作日志：{error}"))
}

fn friendly_move_error(error: &std::io::Error) -> String {
    match error.raw_os_error() {
        Some(2) | Some(3) => "文件已不存在".to_string(),
        Some(5) => "访问被拒绝（权限校验未通过）".to_string(),
        Some(32) => "文件正被其他程序占用".to_string(),
        Some(33) => "文件被锁定，无法移动".to_string(),
        Some(112) => "磁盘空间不足".to_string(),
        Some(145) => "目录不为空".to_string(),
        Some(183) => "目标位置已存在同名文件".to_string(),
        Some(206) => "路径过长，无法移动".to_string(),
        _ => format!("移动失败（错误代码 {:?}）", error.raw_os_error()),
    }
}

/// 默认使用重命名；跨卷时先复制并校验大小，成功后再删除源文件。
fn move_file(from: &Path, to: &Path) -> Result<(), String> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("无法创建隔离目录：{error}"))?;
    }
    match fs::rename(from, to) {
        Ok(()) => Ok(()),
        Err(error) if error.raw_os_error() == Some(17) => {
            fs::copy(from, to).map_err(|error| format!("跨卷复制失败：{}", friendly_move_error(&error)))?;
            let source_len = fs::symlink_metadata(from)
                .map(|meta| meta.len())
                .unwrap_or(0);
            let stored_len = fs::symlink_metadata(to)
                .map(|meta| meta.len())
                .unwrap_or(0);
            if source_len != stored_len {
                let _ = fs::remove_file(to);
                return Err("跨卷复制校验失败，已保留源文件".to_string());
            }
            fs::remove_file(from).map_err(|error| format!("跨卷复制后删除源文件失败：{}", friendly_move_error(&error)))
        }
        Err(error) => Err(friendly_move_error(&error)),
    }
}

fn sanitize_file_name(name: &str) -> String {
    let mut cleaned: String = name
        .chars()
        .map(|ch| match ch {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            ch if ch.is_control() => '_',
            ch => ch,
        })
        .collect();
    if cleaned.len() > 120 {
        cleaned.truncate(120);
    }
    if cleaned.trim().is_empty() {
        cleaned = "file".to_string();
    }
    cleaned
}

fn prune_empty_dirs(root: &Path) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.is_dir() {
            prune_empty_dirs(&path);
            let _ = fs::remove_dir(&path);
        }
    }
}

/* ------------------------------------------------------------------ */
/* 执行清理                                                            */
/* ------------------------------------------------------------------ */

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CleanupProgress {
    pub batch_id: String,
    pub processed: u64,
    pub total: u64,
    pub current_path: String,
    pub quarantined_bytes: u64,
    pub failed: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CleanupFailure {
    pub path: String,
    pub reason: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CleanupRootResult {
    pub root: String,
    pub moved_files: u64,
    pub skipped_files: u64,
    pub failed_files: u64,
    pub quarantined_bytes: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CleanupReport {
    pub batch_id: String,
    pub created_ms: u64,
    pub roots: Vec<CleanupRootResult>,
    pub moved_files: u64,
    pub failed_files: u64,
    pub skipped_files: u64,
    pub quarantined_bytes: u64,
    pub freed_bytes: u64,
    pub failures: Vec<CleanupFailure>,
    pub log_path: String,
}

struct PendingFile {
    root: String,
    path: PathBuf,
    size: u64,
    allocated: u64,
}

fn execute_roots_core(
    roots: &[String],
    quarantine: &Path,
    app: Option<&AppHandle>,
    include: Option<&HashSet<String>>,
) -> Result<CleanupReport, String> {
    let batch_id = format!("cleanup-{}", now_ms());
    let batch_dir = quarantine.join(&batch_id);
    let files_dir = batch_dir.join("files");
    fs::create_dir_all(&files_dir).map_err(|error| format!("无法创建隔离区：{error}"))?;

    let mut manifest = Manifest {
        batch_id: batch_id.clone(),
        created_ms: now_ms(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        origin: "cleanup".to_string(),
        items: Vec::new(),
        failures: Vec::new(),
    };
    let mut root_results: Vec<CleanupRootResult> = Vec::new();
    let mut queue: Vec<PendingFile> = Vec::new();
    let mut skipped_files = 0u64;
    let mut early_failures: Vec<CleanupFailure> = Vec::new();

    // 二次校验：路径、保护规则、重解析点
    for raw in roots {
        let root = PathBuf::from(raw);
        let mut result = CleanupRootResult {
            root: raw.clone(),
            moved_files: 0,
            skipped_files: 0,
            failed_files: 0,
            quarantined_bytes: 0,
        };

        if !root.is_dir() {
            result.failed_files += 1;
            early_failures.push(CleanupFailure {
                path: raw.clone(),
                reason: "目录不存在或不是目录".to_string(),
            });
            root_results.push(result);
            continue;
        }
        if let Err(reason) = classify(&root) {
            result.failed_files += 1;
            early_failures.push(CleanupFailure {
                path: raw.clone(),
                reason,
            });
            root_results.push(result);
            continue;
        }
        if chain_has_reparse(&root) {
            result.failed_files += 1;
            early_failures.push(CleanupFailure {
                path: raw.clone(),
                reason: "路径包含符号链接或目录联接点，已拒绝".to_string(),
            });
            root_results.push(result);
            continue;
        }

        let mut stack = vec![root.clone()];
        while let Some(dir) = stack.pop() {
            let Ok(entries) = fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let child = entry.path();
                let Ok(meta) = fs::symlink_metadata(&child) else {
                    continue;
                };
                if is_reparse(&meta) {
                    skipped_files += 1;
                    result.skipped_files += 1;
                    continue;
                }
                if meta.is_dir() {
                    stack.push(child);
                    continue;
                }
                if !meta.is_file() {
                    continue;
                }
                if classify(&child).is_err() {
                    skipped_files += 1;
                    result.skipped_files += 1;
                    continue;
                }
                // 预览中逐项勾选：只移动用户显式保留在清单里的文件
                if let Some(allowed) = include {
                    if !allowed.contains(&normalize(&child)) {
                        skipped_files += 1;
                        result.skipped_files += 1;
                        continue;
                    }
                }
                queue.push(PendingFile {
                    root: raw.clone(),
                    size: meta.len(),
                    allocated: allocated_size(&child).unwrap_or(meta.len()),
                    path: child,
                });
            }
        }

        root_results.push(result);
    }

    let total = queue.len() as u64;
    let mut processed = 0u64;
    let mut moved_files = 0u64;
    let mut failed_files = early_failures.len() as u64;
    let mut quarantined_bytes = 0u64;
    let mut failures = early_failures;
    let mut last_emit = Instant::now();

    for pending in queue {
        processed += 1;

        let meta = match fs::symlink_metadata(&pending.path) {
            Ok(value) => value,
            Err(_) => {
                failed_files += 1;
                if failures.len() < FAILURE_LIMIT {
                    failures.push(CleanupFailure {
                        path: pending.path.to_string_lossy().into_owned(),
                        reason: "文件已不存在".to_string(),
                    });
                }
                continue;
            }
        };

        if !meta.is_file() || is_reparse(&meta) {
            skipped_files += 1;
            continue;
        }
        if meta.permissions().readonly() {
            failed_files += 1;
            if failures.len() < FAILURE_LIMIT {
                failures.push(CleanupFailure {
                    path: pending.path.to_string_lossy().into_owned(),
                    reason: "文件为只读，权限校验未通过，已跳过".to_string(),
                });
            }
            continue;
        }

        let sequence = manifest.items.len() + 1;
        let stored_rel = format!(
            "files/{:06}_{}",
            sequence,
            sanitize_file_name(&file_name_lower(&pending.path))
        );
        let stored = batch_dir.join(&stored_rel);

        match move_file(&pending.path, &stored) {
            Ok(()) => {
                moved_files += 1;
                quarantined_bytes = quarantined_bytes.saturating_add(pending.allocated);
                manifest.items.push(ManifestItem {
                    original: pending.path.to_string_lossy().into_owned(),
                    stored: stored_rel,
                    size_bytes: pending.size,
                    allocated_bytes: pending.allocated,
                    moved_ms: now_ms(),
                    status: "quarantined".to_string(),
                    restored_ms: 0,
                    purged_ms: 0,
                });
                if let Some(result) = root_results.iter_mut().find(|item| item.root == pending.root) {
                    result.moved_files += 1;
                    result.quarantined_bytes = result.quarantined_bytes.saturating_add(pending.allocated);
                }
            }
            Err(reason) => {
                failed_files += 1;
                if failures.len() < FAILURE_LIMIT {
                    failures.push(CleanupFailure {
                        path: pending.path.to_string_lossy().into_owned(),
                        reason,
                    });
                }
                if let Some(result) = root_results.iter_mut().find(|item| item.root == pending.root) {
                    result.failed_files += 1;
                }
            }
        }

        if last_emit.elapsed().as_millis() >= PROGRESS_INTERVAL_MS {
            if let Some(handle) = app {
                let _ = handle.emit(
                    "cleanup://progress",
                    CleanupProgress {
                        batch_id: batch_id.clone(),
                        processed,
                        total,
                        current_path: pending.path.to_string_lossy().into_owned(),
                        quarantined_bytes,
                        failed: failed_files,
                    },
                );
            }
            last_emit = Instant::now();
        }
    }

    let log_path = batch_dir.join("manifest.json");
    manifest.failures = failures
        .iter()
        .map(|item| ManifestFailure {
            path: item.path.clone(),
            reason: item.reason.clone(),
        })
        .collect();
    write_manifest(&log_path, &manifest)?;

    let _ = app.map(|handle| {
        handle.emit(
            "cleanup://progress",
            CleanupProgress {
                batch_id: batch_id.clone(),
                processed,
                total,
                current_path: String::new(),
                quarantined_bytes,
                failed: failed_files,
            },
        )
    });

    Ok(CleanupReport {
        batch_id,
        created_ms: manifest.created_ms,
        roots: root_results,
        moved_files,
        failed_files,
        skipped_files,
        quarantined_bytes,
        // 隔离到可恢复隔离区不等于释放磁盘空间
        freed_bytes: 0,
        failures,
        log_path: log_path.to_string_lossy().into_owned(),
    })
}

/* ------------------------------------------------------------------ */
/* 隔离区列表 / 恢复 / 永久删除                                        */
/* ------------------------------------------------------------------ */

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CleanupBatch {
    pub batch_id: String,
    pub created_ms: u64,
    /// cleanup / fileops
    pub origin: String,
    pub item_count: u64,
    pub quarantined_count: u64,
    pub restored_count: u64,
    pub purged_count: u64,
    pub total_bytes: u64,
    pub freed_bytes: u64,
    pub failed_count: u64,
    pub log_path: String,
}

fn list_batches(app: &AppHandle) -> Result<Vec<CleanupBatch>, String> {
    let root = quarantine_root(app)?;
    let mut batches: Vec<CleanupBatch> = Vec::new();
    let Ok(entries) = fs::read_dir(&root) else {
        return Ok(batches);
    };
    for entry in entries.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let manifest_path = dir.join("manifest.json");
        if !manifest_path.is_file() {
            continue;
        }
        let manifest = match read_manifest(&manifest_path) {
            Ok(value) => value,
            Err(_) => continue,
        };
        let mut batch = CleanupBatch {
            batch_id: manifest.batch_id.clone(),
            created_ms: manifest.created_ms,
            origin: if manifest.origin.is_empty() {
                "cleanup".to_string()
            } else {
                manifest.origin.clone()
            },
            item_count: manifest.items.len() as u64,
            quarantined_count: 0,
            restored_count: 0,
            purged_count: 0,
            total_bytes: 0,
            freed_bytes: 0,
            failed_count: manifest.failures.len() as u64,
            log_path: manifest_path.to_string_lossy().into_owned(),
        };
        for item in &manifest.items {
            batch.total_bytes = batch.total_bytes.saturating_add(item.allocated_bytes);
            match item.status.as_str() {
                "restored" => batch.restored_count += 1,
                "purged" => {
                    batch.purged_count += 1;
                    batch.freed_bytes = batch.freed_bytes.saturating_add(item.allocated_bytes);
                }
                _ => batch.quarantined_count += 1,
            }
        }
        batches.push(batch);
    }
    batches.sort_by(|a, b| b.created_ms.cmp(&a.created_ms));
    Ok(batches)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RestoreReport {
    pub batch_id: String,
    pub restored_files: u64,
    pub failed_files: u64,
    pub restored_bytes: u64,
    pub failures: Vec<CleanupFailure>,
    #[serde(skip)]
    restored_paths: Vec<PathBuf>,
}

fn restore_batch_core(batch_id: &str, root: &Path) -> Result<RestoreReport, String> {
    let batch_id = sanitize_batch_id(batch_id)?;
    let batch_dir = root.join(&batch_id);
    let manifest_path = batch_dir.join("manifest.json");
    let mut manifest = read_manifest(&manifest_path)?;
    let canonical_batch =
        fs::canonicalize(&batch_dir).map_err(|error| format!("无法定位隔离批次：{error}"))?;

    let mut report = RestoreReport {
        batch_id: batch_id.clone(),
        restored_files: 0,
        failed_files: 0,
        restored_bytes: 0,
        failures: Vec::new(),
        restored_paths: Vec::new(),
    };

    for item in manifest.items.iter_mut() {
        if item.status != "quarantined" {
            continue;
        }
        let stored = match fs::canonicalize(canonical_batch.join(&item.stored)) {
            Ok(value) => value,
            Err(_) => {
                report.failed_files += 1;
                report.failures.push(CleanupFailure {
                    path: item.original.clone(),
                    reason: "隔离区副本缺失，无法恢复".to_string(),
                });
                continue;
            }
        };
        if !stored.starts_with(&canonical_batch) {
            report.failed_files += 1;
            report.failures.push(CleanupFailure {
                path: item.original.clone(),
                reason: "隔离区路径校验失败，已拒绝恢复".to_string(),
            });
            continue;
        }
        let original = PathBuf::from(&item.original);
        if original.exists() {
            report.failed_files += 1;
            report.failures.push(CleanupFailure {
                path: item.original.clone(),
                reason: "原位置已存在同名文件，已保留隔离副本".to_string(),
            });
            continue;
        }
        match move_file(&stored, &original) {
            Ok(()) => {
                item.status = "restored".to_string();
                item.restored_ms = now_ms();
                report.restored_files += 1;
                report.restored_bytes = report.restored_bytes.saturating_add(item.allocated_bytes);
                report.restored_paths.push(original);
            }
            Err(reason) => {
                report.failed_files += 1;
                report.failures.push(CleanupFailure {
                    path: item.original.clone(),
                    reason,
                });
            }
        }
    }

    write_manifest(&manifest_path, &manifest)?;
    prune_empty_dirs(&batch_dir.join("files"));
    Ok(report)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PurgeReport {
    pub batch_id: String,
    pub deleted_files: u64,
    pub freed_bytes: u64,
    pub failures: Vec<CleanupFailure>,
}

fn purge_batch_core(batch_id: &str, confirm: bool, root: &Path) -> Result<PurgeReport, String> {
    if !confirm {
        return Err("永久删除需要明确确认（confirm = true）".to_string());
    }
    let batch_id = sanitize_batch_id(batch_id)?;
    let batch_dir = root.join(&batch_id);
    let manifest_path = batch_dir.join("manifest.json");
    let mut manifest = read_manifest(&manifest_path)?;
    let canonical_batch =
        fs::canonicalize(&batch_dir).map_err(|error| format!("无法定位隔离批次：{error}"))?;

    let mut report = PurgeReport {
        batch_id: batch_id.clone(),
        deleted_files: 0,
        freed_bytes: 0,
        failures: Vec::new(),
    };

    for item in manifest.items.iter_mut() {
        if item.status != "quarantined" {
            continue;
        }
        let stored = match fs::canonicalize(canonical_batch.join(&item.stored)) {
            Ok(value) => value,
            Err(_) => {
                item.status = "purged".to_string();
                item.purged_ms = now_ms();
                continue;
            }
        };
        if !stored.starts_with(&canonical_batch) {
            report.failures.push(CleanupFailure {
                path: item.original.clone(),
                reason: "隔离区路径校验失败，已拒绝删除".to_string(),
            });
            continue;
        }
        match fs::remove_file(&stored) {
            Ok(()) => {
                item.status = "purged".to_string();
                item.purged_ms = now_ms();
                report.deleted_files += 1;
                report.freed_bytes = report.freed_bytes.saturating_add(item.allocated_bytes);
            }
            Err(error) => {
                report.failures.push(CleanupFailure {
                    path: item.original.clone(),
                    reason: friendly_move_error(&error),
                });
            }
        }
    }

    write_manifest(&manifest_path, &manifest)?;
    prune_empty_dirs(&batch_dir.join("files"));
    Ok(report)
}

/* ------------------------------------------------------------------ */
/* 文件管理中的安全删除（移入隔离区，可恢复）                          */
/* ------------------------------------------------------------------ */

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TrashReport {
    pub batch_id: String,
    pub moved_items: u64,
    pub failed_items: u64,
    pub quarantined_bytes: u64,
    pub failures: Vec<CleanupFailure>,
}

const TRASH_BLOCKED_COMPONENTS: &[&str] = &[
    "windows",
    "program files",
    "program files (x86)",
    "programdata",
    "$recycle.bin",
    "system volume information",
    "recovery",
    "boot",
    "perflogs",
];

/// 用户显式删除的路径校验：拒绝系统目录、盘符根目录、重解析点与隔离区自身。
fn trash_guard(raw: &str, quarantine: &Path) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("路径为空".to_string());
    }
    let path = PathBuf::from(trimmed);
    let text = normalize(&path);
    if !text.contains('\\') || text.len() <= 3 {
        return Err("不允许直接删除驱动器根目录".to_string());
    }
    let components: Vec<String> = text
        .split('\\')
        .skip(1)
        .filter(|part| !part.is_empty())
        .map(|part| part.to_string())
        .collect();
    if components.iter().any(|part| part == ".." || part == ".") {
        return Err("路径包含非法跳转成分".to_string());
    }
    if components
        .iter()
        .any(|part| TRASH_BLOCKED_COMPONENTS.contains(&part.as_str()))
    {
        return Err("该路径位于受保护的系统或程序目录内".to_string());
    }
    for variable in ["SYSTEMROOT", "WINDIR", "PROGRAMFILES", "PROGRAMW6432", "PROGRAMDATA"] {
        if let Some(root) = env_dir(variable) {
            if under(&text, &normalize(&root)) {
                return Err("该路径位于受保护的系统目录内".to_string());
            }
        }
    }
    let quarantine_text = normalize(quarantine);
    if under(&text, &quarantine_text) {
        return Err("不能删除 FileMind 隔离区中的内容".to_string());
    }

    let meta = fs::symlink_metadata(&path).map_err(|error| format!("无法读取文件：{error}"))?;
    if is_reparse(&meta) {
        return Err("符号链接与目录联接点不会被删除".to_string());
    }
    if !meta.is_file() {
        return Err("当前仅支持删除文件，文件夹请先在资源管理器中处理".to_string());
    }
    Ok(path)
}

fn trash_core(paths: &[String], quarantine: &Path) -> Result<TrashReport, String> {
    if paths.is_empty() {
        return Err("没有选中任何文件".to_string());
    }
    if paths.len() > 2000 {
        return Err("单次最多删除 2000 个文件".to_string());
    }

    let batch_id = format!("fileops-{}", now_ms());
    let batch_dir = quarantine.join(&batch_id);
    fs::create_dir_all(batch_dir.join("files")).map_err(|error| format!("无法创建隔离区：{error}"))?;

    let mut manifest = Manifest {
        batch_id: batch_id.clone(),
        created_ms: now_ms(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        origin: "fileops".to_string(),
        items: Vec::new(),
        failures: Vec::new(),
    };

    let mut report = TrashReport {
        batch_id: batch_id.clone(),
        moved_items: 0,
        failed_items: 0,
        quarantined_bytes: 0,
        failures: Vec::new(),
    };

    for raw in paths {
        let path = match trash_guard(raw, quarantine) {
            Ok(value) => value,
            Err(reason) => {
                report.failed_items += 1;
                if report.failures.len() < FAILURE_LIMIT {
                    report.failures.push(CleanupFailure {
                        path: raw.clone(),
                        reason,
                    });
                }
                continue;
            }
        };
        let meta = match fs::symlink_metadata(&path) {
            Ok(value) => value,
            Err(error) => {
                report.failed_items += 1;
                if report.failures.len() < FAILURE_LIMIT {
                    report.failures.push(CleanupFailure {
                        path: raw.clone(),
                        reason: format!("无法读取文件：{error}"),
                    });
                }
                continue;
            }
        };
        if meta.permissions().readonly() {
            report.failed_items += 1;
            if report.failures.len() < FAILURE_LIMIT {
                report.failures.push(CleanupFailure {
                    path: raw.clone(),
                    reason: "文件为只读，已跳过".to_string(),
                });
            }
            continue;
        }

        let allocated = allocated_size(&path).unwrap_or(meta.len());
        let sequence = manifest.items.len() + 1;
        let stored_rel = format!(
            "files/{:06}_{}",
            sequence,
            sanitize_file_name(&file_name_lower(&path))
        );
        let stored = batch_dir.join(&stored_rel);

        match move_file(&path, &stored) {
            Ok(()) => {
                report.moved_items += 1;
                report.quarantined_bytes = report.quarantined_bytes.saturating_add(allocated);
                manifest.items.push(ManifestItem {
                    original: path.to_string_lossy().into_owned(),
                    stored: stored_rel,
                    size_bytes: meta.len(),
                    allocated_bytes: allocated,
                    moved_ms: now_ms(),
                    status: "quarantined".to_string(),
                    restored_ms: 0,
                    purged_ms: 0,
                });
            }
            Err(reason) => {
                report.failed_items += 1;
                if report.failures.len() < FAILURE_LIMIT {
                    report.failures.push(CleanupFailure {
                        path: raw.clone(),
                        reason,
                    });
                }
            }
        }
    }

    write_manifest(&batch_dir.join("manifest.json"), &manifest)?;
    Ok(report)
}

/* ------------------------------------------------------------------ */
/* Tauri 命令                                                          */
/* ------------------------------------------------------------------ */

#[tauri::command]
pub async fn cleanup_scan() -> Result<Vec<CleanupCandidate>, String> {
    // 需要统计缓存目录体积，可能扫描大量文件，不能占用窗口主线程
    tauri::async_runtime::spawn_blocking(|| Ok(discover_candidates()))
        .await
        .map_err(|error| format!("扫描缓存位置失败：{error}"))?
}

#[tauri::command]
pub async fn cleanup_plan(roots: Vec<String>) -> Result<CleanupPlan, String> {
    tauri::async_runtime::spawn_blocking(move || Ok(cleanup_plan_inner(&roots)))
        .await
        .map_err(|error| format!("生成清理预览失败：{error}"))?
}

#[tauri::command]
pub async fn cleanup_execute(
    app: AppHandle,
    roots: Vec<String>,
    include: Option<Vec<String>>,
) -> Result<CleanupReport, String> {
    tauri::async_runtime::spawn_blocking(move || cleanup_execute_sync(app, roots, include))
        .await
        .map_err(|error| format!("隔离执行失败：{error}"))?
}

fn cleanup_execute_sync(
    app: AppHandle,
    roots: Vec<String>,
    include: Option<Vec<String>>,
) -> Result<CleanupReport, String> {
    let quarantine = quarantine_root(&app)?;
    let usage = quarantine_usage_in(&quarantine);
    if usage.used_bytes >= usage.limit_bytes {
        return Err(format!(
            "隔离区已占用 {}，达到上限 {}；请先在「清理」页恢复或永久删除已有批次。",
            human_bytes(usage.used_bytes),
            human_bytes(usage.limit_bytes)
        ));
    }
    let allow = match include {
        Some(paths) => {
            if paths.is_empty() {
                return Err("未选择任何文件，已取消执行".to_string());
            }
            Some(
                paths
                    .iter()
                    .map(|path| normalize(Path::new(path)))
                    .collect::<HashSet<String>>(),
            )
        }
        None => None,
    };
    let report = execute_roots_core(&roots, &quarantine, Some(&app), allow.as_ref())?;
    if report.moved_files > 0 {
        growth::request_refresh(&app);
    }
    Ok(report)
}

#[tauri::command]
pub async fn cleanup_quarantine_usage(app: AppHandle) -> Result<QuarantineUsage, String> {
    tauri::async_runtime::spawn_blocking(move || cleanup_quarantine_usage_sync(app))
        .await
        .map_err(|error| format!("读取隔离区占用失败：{error}"))?
}

fn cleanup_quarantine_usage_sync(app: AppHandle) -> Result<QuarantineUsage, String> {
    let quarantine = quarantine_root(&app)?;
    Ok(quarantine_usage_in(&quarantine))
}

#[tauri::command]
pub async fn cleanup_batches(app: AppHandle) -> Result<Vec<CleanupBatch>, String> {
    tauri::async_runtime::spawn_blocking(move || list_batches(&app))
        .await
        .map_err(|error| format!("读取隔离区批次失败：{error}"))?
}

#[tauri::command]
pub async fn cleanup_restore(app: AppHandle, batch_id: String) -> Result<RestoreReport, String> {
    tauri::async_runtime::spawn_blocking(move || cleanup_restore_sync(app, batch_id))
        .await
        .map_err(|error| format!("恢复批次失败：{error}"))?
}

fn cleanup_restore_sync(app: AppHandle, batch_id: String) -> Result<RestoreReport, String> {
    let quarantine = quarantine_root(&app)?;
    let report = restore_batch_core(&batch_id, &quarantine)?;
    if !report.restored_paths.is_empty() {
        growth::record_restore(&app, &report.restored_paths);
    }
    Ok(report)
}

#[tauri::command]
pub async fn cleanup_purge(
    app: AppHandle,
    batch_id: String,
    confirm: bool,
) -> Result<PurgeReport, String> {
    tauri::async_runtime::spawn_blocking(move || cleanup_purge_sync(app, batch_id, confirm))
        .await
        .map_err(|error| format!("永久删除失败：{error}"))?
}

fn cleanup_purge_sync(
    app: AppHandle,
    batch_id: String,
    confirm: bool,
) -> Result<PurgeReport, String> {
    let quarantine = quarantine_root(&app)?;
    purge_batch_core(&batch_id, confirm, &quarantine)
}

/// 文件管理页的安全删除：只把用户显式选择的文件移入可恢复隔离区。
#[tauri::command]
pub async fn cleanup_trash_paths(app: AppHandle, paths: Vec<String>) -> Result<TrashReport, String> {
    tauri::async_runtime::spawn_blocking(move || cleanup_trash_paths_sync(app, paths))
        .await
        .map_err(|error| format!("移入隔离区失败：{error}"))?
}

fn cleanup_trash_paths_sync(
    app: AppHandle,
    paths: Vec<String>,
) -> Result<TrashReport, String> {
    let quarantine = quarantine_root(&app)?;
    let report = trash_core(&paths, &quarantine)?;
    if report.moved_items > 0 {
        growth::request_refresh(&app);
    }
    Ok(report)
}

/* ------------------------------------------------------------------ */
/* 测试：只在临时目录创建文件，不触碰用户真实文件                      */
/* ------------------------------------------------------------------ */

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_SEQ: AtomicU64 = AtomicU64::new(1);

    fn test_root(tag: &str) -> PathBuf {
        let base = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .filter(|path| path.is_dir())
            .unwrap_or_else(std::env::temp_dir);
        let seq = TEST_SEQ.fetch_add(1, Ordering::SeqCst);
        let root = base
            .join("Temp")
            .join(format!("FileMindCleanupTest-{tag}-{}-{seq}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).expect("创建临时测试目录");
        root
    }

    fn write_file(path: &Path, content: &[u8]) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("创建父目录");
        }
        let mut file = fs::File::create(path).expect("创建测试文件");
        file.write_all(content).expect("写入测试文件");
    }

    fn execute_for_test(roots: &[String], quarantine: &Path) -> CleanupReport {
        execute_roots_core(roots, quarantine, None, None).expect("执行隔离清理")
    }

    #[test]
    fn guard_allows_only_cache_directories() {
        let root = test_root("guard");
        let cache = root.join("cache");
        write_file(&cache.join("a.txt"), b"a");
        assert!(classify(&cache).is_ok(), "临时目录下的 cache 应允许");

        assert!(classify(Path::new("C:\\Windows\\Temp\\x.tmp")).is_err());
        assert!(classify(Path::new("C:\\Windows\\SoftwareDistribution\\Download")).is_err());
        assert!(classify(Path::new("C:\\Program Files\\App\\cache")).is_err());
        assert!(classify(Path::new("D:\\Projects\\FileMind\\src")).is_err());

        let profile = std::env::var("USERPROFILE").expect("USERPROFILE");
        assert!(classify(Path::new(&format!("{profile}\\Documents\\cache\\a"))).is_err());
        assert!(classify(Path::new(&format!("{profile}\\Documents\\report.docx"))).is_err());

        assert!(classify(&root.join("repo").join(".git").join("cache")).is_err());
        assert_eq!(classify(Path::new("cache")), Err("仅支持本地磁盘的绝对路径".to_string()));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn guard_blocks_sensitive_files() {
        let root = test_root("sensitive");
        let cache = root.join("Cache");
        write_file(&cache.join("disk.vhdx"), b"x");
        write_file(&cache.join("data.sqlite"), b"x");
        write_file(&cache.join("Cookies"), b"x");
        write_file(&cache.join("private.pem"), b"x");
        write_file(&cache.join("plain.tmp"), b"x");

        assert!(classify(&cache.join("disk.vhdx")).is_err());
        assert!(classify(&cache.join("data.sqlite")).is_err());
        assert!(classify(&cache.join("Cookies")).is_err());
        assert!(classify(&cache.join("private.pem")).is_err());
        assert!(classify(&cache.join("plain.tmp")).is_ok());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn include_filter_moves_only_selected_files() {
        let root = test_root("include");
        let cache = root.join("cache");
        write_file(&cache.join("keep.txt"), b"keep");
        write_file(&cache.join("move.txt"), b"move");
        let quarantine = root.join("quarantine");
        let include: HashSet<String> = [normalize(&cache.join("move.txt"))].into_iter().collect();

        let report = execute_roots_core(
            &[cache.to_string_lossy().into_owned()],
            &quarantine,
            None,
            Some(&include),
        )
        .expect("按清单执行隔离清理");

        assert_eq!(report.moved_files, 1);
        assert_eq!(report.skipped_files, 1);
        assert!(cache.join("keep.txt").is_file(), "未勾选的文件必须保留");
        assert!(!cache.join("move.txt").exists());

        let usage = quarantine_usage_in(&quarantine);
        assert_eq!(usage.batch_count, 1);
        assert_eq!(usage.item_count, 1);
        assert!(usage.used_bytes > 0);
        assert_eq!(usage.limit_bytes, QUARANTINE_LIMIT_BYTES);

        let restored = restore_batch_core(&report.batch_id, &quarantine).expect("恢复隔离批次");
        assert_eq!(restored.restored_files, 1);
        let after = quarantine_usage_in(&quarantine);
        assert_eq!(after.item_count, 0);
        assert_eq!(after.used_bytes, 0, "恢复后不应继续占用隔离额度");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn plan_execute_restore_and_purge_roundtrip() {
        let root = test_root("roundtrip");
        let cache = root.join("cache");
        write_file(&cache.join("a.txt"), b"hello-filemind");
        write_file(&cache.join("nested").join("b.bin"), &[7u8; 64]);
        write_file(&cache.join("Cookies"), b"protected");
        let quarantine = root.join("quarantine");

        let plan = cleanup_plan_inner(&[cache.to_string_lossy().into_owned()]);
        assert_eq!(plan.total_files, 3);
        assert_eq!(plan.protected_files, 1, "Cookies 应被保护规则跳过");
        assert_eq!(plan.roots.len(), 1);
        assert!(plan.roots[0].protected_reason.is_none());

        let report = execute_for_test(&[cache.to_string_lossy().into_owned()], &quarantine);
        assert_eq!(report.moved_files, 2);
        assert_eq!(report.freed_bytes, 0, "隔离不等于释放空间");
        assert!(report.quarantined_bytes > 0);
        assert!(cache.join("Cookies").exists(), "受保护文件必须保留");
        assert!(!cache.join("a.txt").exists());
        assert!(Path::new(&report.log_path).is_file());

        let batch_dir = quarantine.join(&report.batch_id);
        assert!(batch_dir.join("manifest.json").is_file());

        let restored = restore_batch_core(&report.batch_id, &quarantine).expect("恢复隔离批次");
        assert_eq!(restored.restored_files, 2);
        assert_eq!(
            fs::read(cache.join("a.txt")).expect("读取恢复文件"),
            b"hello-filemind"
        );
        assert!(cache.join("nested").join("b.bin").is_file());

        let second = execute_for_test(&[cache.to_string_lossy().into_owned()], &quarantine);
        assert_eq!(second.moved_files, 2);

        let denied = purge_batch_core(&second.batch_id, false, &quarantine);
        assert!(denied.is_err(), "未确认时必须拒绝永久删除");

        let purged = purge_batch_core(&second.batch_id, true, &quarantine).expect("永久删除");
        assert_eq!(purged.deleted_files, 2);
        assert!(purged.freed_bytes > 0);
        assert!(!cache.join("a.txt").exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn readonly_file_is_reported_and_kept() {
        let root = test_root("readonly");
        let cache = root.join("cache");
        write_file(&cache.join("keep.txt"), b"readonly");
        let mut permissions = fs::metadata(cache.join("keep.txt"))
            .expect("读取元数据")
            .permissions();
        permissions.set_readonly(true);
        fs::set_permissions(cache.join("keep.txt"), permissions).expect("设置只读");

        let report = execute_for_test(&[cache.to_string_lossy().into_owned()], &root.join("quarantine"));
        assert_eq!(report.moved_files, 0);
        assert_eq!(report.failed_files, 1);
        assert!(
            report
                .failures
                .iter()
                .any(|item| item.reason.contains("只读")),
            "只读文件应记录为失败"
        );
        assert!(cache.join("keep.txt").exists());

        let mut permissions = fs::metadata(cache.join("keep.txt"))
            .expect("读取元数据")
            .permissions();
        permissions.set_readonly(false);
        let _ = fs::set_permissions(cache.join("keep.txt"), permissions);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn trash_paths_quarantine_and_restore() {
        let root = test_root("trash");
        let quarantine = root.join("quarantine");
        let doc = root.join("我的资料").join("季度报告.xlsx");
        write_file(&doc, b"filemind-user-file");
        let folder = root.join("普通文件夹");
        fs::create_dir_all(&folder).expect("创建测试文件夹");
        let readonly = root.join("只读.txt");
        write_file(&readonly, b"readonly");
        let mut permissions = fs::metadata(&readonly).expect("读取元数据").permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&readonly, permissions).expect("设置只读");

        let report = trash_core(
            &[
                doc.to_string_lossy().into_owned(),
                folder.to_string_lossy().into_owned(),
                "C:\\Windows\\System32\\config\\system".to_string(),
                readonly.to_string_lossy().into_owned(),
                quarantine
                    .join("fileops-1")
                    .join("files")
                    .to_string_lossy()
                    .into_owned(),
            ],
            &quarantine,
        )
        .expect("执行安全删除");

        assert_eq!(report.moved_items, 1, "只允许隔离普通文件");
        assert_eq!(report.failed_items, 4, "文件夹、系统目录、只读文件与隔离区均应拒绝");
        assert!(!doc.exists(), "文件应已移入隔离区");
        assert!(folder.exists(), "文件夹不得被删除");
        assert!(readonly.exists(), "只读文件不得被删除");
        assert!(report.quarantined_bytes > 0);

        let restore = restore_batch_core(&report.batch_id, &quarantine).expect("恢复隔离文件");
        assert_eq!(restore.restored_files, 1);
        assert!(doc.exists(), "恢复后文件应回到原路径");

        let mut permissions = fs::metadata(&readonly).expect("读取元数据").permissions();
        permissions.set_readonly(false);
        let _ = fs::set_permissions(&readonly, permissions);
        let _ = fs::remove_dir_all(&root);
    }
}
