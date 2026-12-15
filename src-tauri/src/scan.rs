//! 只读目录扫描：真实文件元数据、逻辑大小与实际占用、进度、暂停与取消。
//!
//! 安全策略：
//! - 不跟随任何重解析点（符号链接、目录联接点），避免循环与越界访问。
//! - 只读取元数据，不修改、不删除任何文件。
//! - 权限不足、文件被占用等错误记录后继续，不中断整体扫描。

use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};
use winapi::um::fileapi::GetCompressedFileSizeW;

const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
const MAX_ERRORS: usize = 50;
const LARGEST_LIMIT: usize = 100;

static TASK_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Clone, Default)]
pub struct ScanControl {
    paused: Arc<AtomicBool>,
    cancelled: Arc<AtomicBool>,
}

impl ScanControl {
    pub(crate) fn new() -> Self {
        Self::default()
    }

    /// 等待暂停解除；返回 false 表示任务已被取消。
    pub(crate) fn wait(&self) -> bool {
        wait_if_paused(self)
    }

    pub(crate) fn paused_now(&self) -> bool {
        self.paused.load(Ordering::Relaxed)
    }

    pub(crate) fn cancel(&self) {
        self.cancelled.store(true, Ordering::Relaxed);
    }
}

/// 生成任务 ID，扫描与分析共用同一注册表。
pub(crate) fn next_task_id(prefix: &str) -> String {
    format!(
        "{}-{}-{}",
        prefix,
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_millis())
            .unwrap_or(0),
        TASK_SEQ.fetch_add(1, Ordering::Relaxed)
    )
}

#[derive(Clone, Default)]
pub struct ScanRegistry(Arc<Mutex<HashMap<String, ScanControl>>>);

impl ScanRegistry {
    pub fn insert(&self, id: String, control: ScanControl) {
        if let Ok(mut map) = self.0.lock() {
            map.insert(id, control);
        }
    }

    pub fn get(&self, id: &str) -> Option<ScanControl> {
        self.0.lock().ok().and_then(|map| map.get(id).cloned())
    }

    pub fn remove(&self, id: &str) {
        if let Ok(mut map) = self.0.lock() {
            map.remove(id);
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub task_id: String,
    pub root: String,
    pub scanned_files: u64,
    pub scanned_dirs: u64,
    pub total_bytes: u64,
    pub allocated_bytes: u64,
    pub current_path: String,
    pub errors: u64,
    pub paused: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScanError {
    pub path: String,
    pub message: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub allocated_bytes: u64,
    pub extension: String,
    pub created_ms: u64,
    pub modified_ms: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CategoryUsage {
    pub extension: String,
    pub bytes: u64,
    pub count: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScanSummary {
    pub task_id: String,
    pub root: String,
    pub total_bytes: u64,
    pub allocated_bytes: u64,
    pub file_count: u64,
    pub dir_count: u64,
    pub elapsed_ms: u64,
    pub cancelled: bool,
    pub errors: Vec<ScanError>,
    pub categories: Vec<CategoryUsage>,
    pub largest: Vec<FileEntry>,
}

pub(crate) fn millis(time: std::io::Result<SystemTime>) -> u64 {
    time.ok()
        .and_then(|value| value.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

/// 实际磁盘占用（压缩/稀疏文件按真实分配计算）。
pub(crate) fn allocated_size(path: &Path) -> Option<u64> {
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut high: u32 = 0;
    let low = unsafe { GetCompressedFileSizeW(wide.as_ptr(), &mut high) };
    if low == u32::MAX && high == u32::MAX {
        return None;
    }
    Some(((high as u64) << 32) | low as u64)
}

pub(crate) fn extension_of(path: &Path) -> String {
    path.extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "(无扩展名)".to_string())
}

fn relative_name(path: &Path) -> String {
    path.file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_default()
}

pub(crate) fn is_reparse_point(path: &Path, attributes: u32) -> bool {
    attributes & FILE_ATTRIBUTE_REPARSE_POINT != 0
        || fs::symlink_metadata(path)
            .map(|meta| meta.file_type().is_symlink())
            .unwrap_or(false)
}

/// 等待暂停解除；返回 false 表示扫描已被取消。
fn wait_if_paused(control: &ScanControl) -> bool {
    while control.paused.load(Ordering::Relaxed) {
        if control.cancelled.load(Ordering::Relaxed) {
            return false;
        }
        std::thread::sleep(Duration::from_millis(60));
    }
    !control.cancelled.load(Ordering::Relaxed)
}

fn emit_progress(app: &AppHandle, progress: &ScanProgress) {
    let _ = app.emit("scan://progress", progress);
}

fn run_scan(
    app: &AppHandle,
    task_id: &str,
    root: &Path,
    control: &ScanControl,
) -> ScanSummary {
    let started = Instant::now();
    let root_text = root.to_string_lossy().into_owned();
    let mut stack: Vec<PathBuf> = vec![root.to_path_buf()];

    let mut file_count: u64 = 0;
    let mut dir_count: u64 = 0;
    let mut total_bytes: u64 = 0;
    let mut allocated_bytes: u64 = 0;
    let mut errors: Vec<ScanError> = Vec::new();
    let mut categories: HashMap<String, (u64, u64)> = HashMap::new();
    let mut largest: Vec<FileEntry> = Vec::new();
    let mut cancelled = false;
    let mut last_emit = Instant::now();

    while let Some(dir) = stack.pop() {
        if !wait_if_paused(control) {
            cancelled = true;
            break;
        }
        dir_count += 1;

        let entries = match fs::read_dir(&dir) {
            Ok(value) => value,
            Err(error) => {
                if errors.len() < MAX_ERRORS {
                    errors.push(ScanError {
                        path: dir.to_string_lossy().into_owned(),
                        message: error.to_string(),
                    });
                }
                continue;
            }
        };

        for entry in entries {
            if !wait_if_paused(control) {
                cancelled = true;
                break;
            }
            let entry = match entry {
                Ok(value) => value,
                Err(error) => {
                    if errors.len() < MAX_ERRORS {
                        errors.push(ScanError {
                            path: dir.to_string_lossy().into_owned(),
                            message: error.to_string(),
                        });
                    }
                    continue;
                }
            };
            let path = entry.path();

            let metadata = match entry.metadata() {
                Ok(value) => value,
                Err(error) => {
                    if errors.len() < MAX_ERRORS {
                        errors.push(ScanError {
                            path: path.to_string_lossy().into_owned(),
                            message: error.to_string(),
                        });
                    }
                    continue;
                }
            };

            // 跳过重解析点：不读取、不递归，避免循环与越界
            if is_reparse_point(&path, metadata.file_attributes()) {
                continue;
            }

            if metadata.is_dir() {
                stack.push(path);
                continue;
            }
            if !metadata.is_file() {
                continue;
            }

            let size = metadata.len();
            let allocated = allocated_size(&path).unwrap_or(size);
            file_count += 1;
            total_bytes = total_bytes.saturating_add(size);
            allocated_bytes = allocated_bytes.saturating_add(allocated);

            let extension = extension_of(&path);
            let bucket = categories.entry(extension.clone()).or_insert((0, 0));
            bucket.0 = bucket.0.saturating_add(size);
            bucket.1 += 1;

            largest.push(FileEntry {
                name: relative_name(&path),
                path: path.to_string_lossy().into_owned(),
                size_bytes: size,
                allocated_bytes: allocated,
                extension,
                created_ms: millis(metadata.created()),
                modified_ms: millis(metadata.modified()),
            });
            if largest.len() >= LARGEST_LIMIT * 4 {
                largest.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
                largest.truncate(LARGEST_LIMIT * 2);
            }

            if last_emit.elapsed() >= Duration::from_millis(150) {
                emit_progress(
                    app,
                    &ScanProgress {
                        task_id: task_id.to_string(),
                        root: root_text.clone(),
                        scanned_files: file_count,
                        scanned_dirs: dir_count,
                        total_bytes,
                        allocated_bytes,
                        current_path: path.to_string_lossy().into_owned(),
                        errors: errors.len() as u64,
                        paused: control.paused.load(Ordering::Relaxed),
                    },
                );
                last_emit = Instant::now();
            }
        }

        if cancelled {
            break;
        }
    }

    let mut category_list: Vec<CategoryUsage> = categories
        .into_iter()
        .map(|(extension, (bytes, count))| CategoryUsage {
            extension,
            bytes,
            count,
        })
        .collect();
    category_list.sort_by(|a, b| b.bytes.cmp(&a.bytes));
    if category_list.len() > 12 {
        let rest = category_list.split_off(12);
        let bytes = rest.iter().map(|item| item.bytes).sum();
        let count = rest.iter().map(|item| item.count).sum();
        category_list.push(CategoryUsage {
            extension: "其他".to_string(),
            bytes,
            count,
        });
    }

    largest.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    largest.truncate(LARGEST_LIMIT);

    let summary = ScanSummary {
        task_id: task_id.to_string(),
        root: root_text.clone(),
        total_bytes,
        allocated_bytes,
        file_count,
        dir_count,
        elapsed_ms: started.elapsed().as_millis() as u64,
        cancelled,
        errors,
        categories: category_list,
        largest,
    };

    emit_progress(
        app,
        &ScanProgress {
            task_id: task_id.to_string(),
            root: root_text,
            scanned_files: file_count,
            scanned_dirs: dir_count,
            total_bytes,
            allocated_bytes,
            current_path: String::new(),
            errors: summary.errors.len() as u64,
            paused: false,
        },
    );

    summary
}

#[tauri::command]
pub async fn start_scan(
    app: AppHandle,
    registry: State<'_, ScanRegistry>,
    root: String,
) -> Result<String, String> {
    let registry = registry.inner().clone();
    tauri::async_runtime::spawn_blocking(move || start_scan_sync(app, registry, root))
        .await
        .map_err(|error| format!("无法开始扫描：{error}"))?
}

fn start_scan_sync(app: AppHandle, registry: ScanRegistry, root: String) -> Result<String, String> {
    let path = PathBuf::from(&root);
    let metadata = fs::metadata(&path).map_err(|error| format!("无法读取目录：{error}"))?;
    if !metadata.is_dir() {
        return Err("扫描目标不是目录".to_string());
    }

    let task_id = next_task_id("scan");
    let control = ScanControl::new();
    registry.insert(task_id.clone(), control.clone());

    let thread_app = app.clone();
    let thread_id = task_id.clone();
    let thread_registry = registry.clone();
    std::thread::spawn(move || {
        let summary = run_scan(&thread_app, &thread_id, &path, &control);
        let _ = thread_app.emit("scan://done", &summary);
        thread_registry.remove(&thread_id);
    });

    Ok(task_id)
}

#[tauri::command]
pub fn set_scan_paused(registry: State<'_, ScanRegistry>, task_id: String, paused: bool) -> bool {
    match registry.get(&task_id) {
        Some(control) => {
            control.paused.store(paused, Ordering::Relaxed);
            true
        }
        None => false,
    }
}

#[tauri::command]
pub fn cancel_scan(registry: State<'_, ScanRegistry>, task_id: String) -> bool {
    match registry.get(&task_id) {
        Some(control) => {
            control.cancelled.store(true, Ordering::Relaxed);
            true
        }
        None => false,
    }
}
