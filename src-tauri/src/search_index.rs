//! FluidSearch：本地持久化文件索引（SQLite）与真实文件名搜索。
//!
//! 安全策略：
//! - 只读遍历：仅读取目录项与元数据，不修改任何用户文件。
//! - 不跟随重解析点（符号链接、目录联接点），避免循环与越界访问。
//! - 跳过回收站与卷信息目录：系统拒绝访问且没有检索价值。
//! - 索引库位于应用数据目录 `fluidsearch.db`，可随时重建，不写入卷内。
//!
//! 全量枚举方式为目录遍历（directory-walk）；全量完成后由 `ReadDirectoryChangesW`
//! 递归监听各索引根目录，把新增 / 修改 / 删除 / 重命名增量写回同一个库。
//! USN/MFT 尚未接入，因此索引统计中的 `method` 仍如实标注，不做「已使用 MFT」的虚假声明。

use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::ffi::OsStr;
use std::fs;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
use winapi::shared::minwindef::{DWORD, LPVOID};
use winapi::um::errhandlingapi::GetLastError;
use winapi::um::fileapi::{CreateFileW, OPEN_EXISTING};
use winapi::um::handleapi::{CloseHandle, INVALID_HANDLE_VALUE};
use winapi::um::ioapiset::{CancelIo, GetOverlappedResult};
use winapi::um::minwinbase::OVERLAPPED;
use winapi::um::synchapi::{CreateEventW, WaitForSingleObject};
use winapi::um::winbase::{
    ReadDirectoryChangesW, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OVERLAPPED, WAIT_FAILED,
    WAIT_OBJECT_0,
};
use winapi::um::winnt::{
    FILE_ACTION_ADDED, FILE_ACTION_MODIFIED, FILE_ACTION_REMOVED, FILE_ACTION_RENAMED_NEW_NAME,
    FILE_ACTION_RENAMED_OLD_NAME, FILE_LIST_DIRECTORY, FILE_NOTIFY_CHANGE_DIR_NAME,
    FILE_NOTIFY_CHANGE_FILE_NAME, FILE_NOTIFY_CHANGE_LAST_WRITE, FILE_NOTIFY_CHANGE_SIZE,
    FILE_NOTIFY_INFORMATION, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, HANDLE,
};

use crate::scan::{
    allocated_size, extension_of, is_reparse_point, millis, next_task_id, ScanControl, ScanRegistry,
};

const INSERT_BATCH: usize = 1000;
const MAX_ERRORS: usize = 30;
const DEFAULT_LIMIT: u32 = 200;
const MAX_LIMIT: u32 = 500;
const METHOD_WALK: &str = "directory-walk";
const FILES_COUNT_KEY: &str = "files_count";
const DIRS_COUNT_KEY: &str = "dirs_count";

/// 单个根目录的变更缓冲区大小；整卷递归监听事件密集，256 KB 可显著减少缓冲区溢出丢事件。
const WATCH_BUFFER_BYTES: usize = 256 * 1024;
/// overlapped 等待切片：每轮都要检查停止标志，不能用无限等待。
const WATCH_WAIT_MS: u32 = 500;
/// 前端事件节流：最多每 400ms 推送一次，未推送的计数不丢。
const WATCH_EMIT_INTERVAL_MS: u64 = 400;
/// 增量合并窗口：窗口内同一路径的多次变更只写一次库，避免整卷监听的写放大。
const WATCH_FLUSH_MS: u64 = 250;
/// 单次刷盘的最大变更数，防止事件爆发时事务过大。
const WATCH_FLUSH_MAX: usize = 2000;
/// FILE_NOTIFY_INFORMATION 的 FileName 固定位于 3 个 DWORD 之后（结构体含 1 个 WCHAR 填充）。
const NOTIFY_NAME_OFFSET: usize = 12;

const SCHEMA: &str = "
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS files (
  path TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_lower TEXT NOT NULL,
  ext TEXT NOT NULL,
  size INTEGER NOT NULL,
  allocated INTEGER NOT NULL,
  created_ms INTEGER NOT NULL,
  modified_ms INTEGER NOT NULL,
  is_dir INTEGER NOT NULL,
  volume TEXT NOT NULL,
  parent TEXT NOT NULL,
  root TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_files_name_lower ON files(name_lower);
CREATE INDEX IF NOT EXISTS idx_files_root ON files(root);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
";

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct IndexProgress {
    pub task_id: String,
    pub root: String,
    pub files: u64,
    pub dirs: u64,
    pub current_path: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct IndexBuildResult {
    pub task_id: String,
    pub roots: Vec<String>,
    pub files: u64,
    pub dirs: u64,
    pub elapsed_ms: u64,
    pub cancelled: bool,
    pub errors: Vec<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct IndexStats {
    pub ready: bool,
    pub complete: bool,
    pub file_count: i64,
    pub dir_count: i64,
    pub db_bytes: u64,
    pub built_ms: u64,
    pub built_elapsed_ms: u64,
    pub roots: Vec<String>,
    pub method: String,
    pub database_path: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub name: String,
    pub ext: String,
    pub size_bytes: u64,
    pub allocated_bytes: u64,
    pub created_ms: u64,
    pub modified_ms: u64,
    pub is_dir: bool,
    pub volume: String,
    pub parent: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub query: String,
    pub elapsed_ms: u64,
    pub total: u64,
    pub limit: u32,
    pub indexed: bool,
    pub hits: Vec<SearchHit>,
}

/// 结构化检索条件：由前端自然语言解析（本地规则或用户显式触发的 AI 解析）得出。
/// 全部字段可选，缺省时与旧版纯关键词检索完全一致。
#[derive(Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct SearchFilters {
    /// 扩展名白名单，不带点，大小写不敏感
    pub extensions: Vec<String>,
    /// 文件大类：image / video / audio / document / sheet / slide / archive / code / app
    pub kinds: Vec<String>,
    pub min_size: Option<u64>,
    pub max_size: Option<u64>,
    pub modified_after_ms: Option<u64>,
    pub modified_before_ms: Option<u64>,
    pub dirs_only: bool,
    pub files_only: bool,
    /// 限定卷根目录，例如 `C:\`
    pub root: Option<String>,
    /// size / modified；缺省按名称匹配度
    pub sort: Option<String>,
}

/// 大类到扩展名的固定映射；新增大类必须同步前端 `nlQuery.ts` 与 `Search.tsx`。
const KIND_EXTENSIONS: &[(&str, &[&str])] = &[
    (
        "image",
        &["jpg", "jpeg", "png", "gif", "bmp", "webp", "tif", "tiff", "heic", "svg", "ico", "raw"],
    ),
    (
        "video",
        &["mp4", "mkv", "avi", "mov", "wmv", "flv", "webm", "m4v", "mpg", "mpeg"],
    ),
    ("audio", &["mp3", "wav", "flac", "aac", "ogg", "m4a", "wma", "opus"]),
    (
        "document",
        &["pdf", "doc", "docx", "txt", "md", "rtf", "odt", "epub", "log"],
    ),
    ("sheet", &["xls", "xlsx", "xlsm", "csv", "ods"]),
    ("slide", &["ppt", "pptx", "key", "odp"]),
    ("archive", &["zip", "rar", "7z", "tar", "gz", "bz2", "xz", "iso"]),
    (
        "code",
        &[
            "rs", "ts", "tsx", "js", "jsx", "py", "java", "c", "cpp", "h", "hpp", "cs", "go", "rb",
            "php", "kt", "swift", "json", "toml", "yaml", "yml", "html", "css", "scss", "sql",
            "sh", "ps1",
        ],
    ),
    ("app", &["exe", "msi", "dll", "appx", "msix"]),
];

struct IndexRow {
    path: String,
    name: String,
    name_lower: String,
    ext: String,
    size: u64,
    allocated: u64,
    created_ms: u64,
    modified_ms: u64,
    is_dir: bool,
    volume: String,
    parent: String,
    root: String,
}

/// ReadDirectoryChangesW 报告的变更类型；重命名成对出现（旧名 + 新名）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum NotifyAction {
    Added,
    Removed,
    Modified,
    RenamedOld,
    RenamedNew,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct IndexChangeEvent {
    pub roots: Vec<String>,
    pub changes: u64,
    pub last_event_ms: u64,
    pub files: i64,
    pub dirs: i64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct IndexWatchStatus {
    pub active: bool,
    pub roots: Vec<String>,
    pub changes: u64,
    pub last_event_ms: u64,
    /// 监听线程最近一次失败原因；为空表示没有记录到错误
    pub last_error: Option<String>,
}

#[derive(Clone)]
struct WatchEntry {
    root: String,
    stop: Arc<AtomicBool>,
}

/// 增量监听注册表：每个索引根目录一个后台线程，线程只轮询自己的停止标志。
#[derive(Clone, Default)]
pub struct IndexWatchRegistry {
    entries: Arc<Mutex<Vec<WatchEntry>>>,
    changes: Arc<AtomicU64>,
    last_event_ms: Arc<AtomicU64>,
    last_error: Arc<Mutex<Option<String>>>,
}

impl IndexWatchRegistry {
    fn stop_all(&self) {
        if let Ok(mut list) = self.entries.lock() {
            for entry in list.iter() {
                entry.stop.store(true, Ordering::SeqCst);
            }
            list.clear();
        }
    }

    fn add_entry(&self, root: String, stop: Arc<AtomicBool>) {
        if let Ok(mut list) = self.entries.lock() {
            list.push(WatchEntry { root, stop });
        }
    }

    fn roots(&self) -> Vec<String> {
        self.entries
            .lock()
            .map(|list| list.iter().map(|entry| entry.root.clone()).collect())
            .unwrap_or_default()
    }

    fn record_changes(&self, count: u64, at: u64) {
        self.changes.fetch_add(count, Ordering::Relaxed);
        self.last_event_ms.store(at, Ordering::Relaxed);
    }

    fn changed_count(&self) -> u64 {
        self.changes.load(Ordering::Relaxed)
    }

    fn last_event_ms(&self) -> u64 {
        self.last_event_ms.load(Ordering::Relaxed)
    }

    fn set_error(&self, message: Option<String>) {
        if let Ok(mut slot) = self.last_error.lock() {
            *slot = message;
        }
    }

    fn error(&self) -> Option<String> {
        self.last_error.lock().ok().and_then(|slot| slot.clone())
    }

    fn status(&self) -> IndexWatchStatus {
        IndexWatchStatus {
            active: self
                .entries
                .lock()
                .map(|list| !list.is_empty())
                .unwrap_or(false),
            roots: self.roots(),
            changes: self.changed_count(),
            last_event_ms: self.last_event_ms(),
            last_error: self.error(),
        }
    }
}

pub(crate) fn database_path(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))?;
    Ok(base.join("fluidsearch.db"))
}

pub(crate) fn open_database(path: &Path) -> Result<Connection, String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("无法创建索引目录：{error}"))?;
    }
    let conn = Connection::open(path).map_err(|error| format!("无法打开索引库：{error}"))?;
    conn.execute_batch(SCHEMA)
        .map_err(|error| format!("无法初始化索引库：{error}"))?;
    Ok(conn)
}

/// 只读连接：统计与检索不需要建表或切换 journal 模式。
/// 建索引线程仍在运行时，写连接会持有 WAL 锁；此处的只读打开避免与之争抢，
/// 保证索引完成事件到达后前端立即刷新统计也能读到最新数据。
fn open_reader(path: &Path) -> Result<Connection, String> {
    Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| format!("无法读取索引库：{error}"))
}

fn as_i64(value: u64) -> i64 {
    i64::try_from(value).unwrap_or(i64::MAX)
}

fn volume_of(root_text: &str) -> String {
    let mut chars = root_text.chars();
    match (chars.next(), chars.next()) {
        (Some(letter), Some(':')) => format!("{}:", letter.to_ascii_uppercase()),
        _ => root_text.to_string(),
    }
}

fn parent_text(path: &Path) -> String {
    path.parent()
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// 回收站与卷信息目录：系统拒绝访问，且没有检索价值。
fn is_skipped_dir(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "$recycle.bin" | "recycler" | "system volume information"
    )
}

fn escape_like(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '\\' | '%' | '_' => {
                escaped.push('\\');
                escaped.push(ch);
            }
            _ => escaped.push(ch),
        }
    }
    escaped
}

fn set_meta(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT OR REPLACE INTO meta (key, value) VALUES (?1, ?2)",
        params![key, value],
    )
    .map_err(|error| format!("无法写入索引元数据：{error}"))?;
    Ok(())
}

fn get_meta(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row(
        "SELECT value FROM meta WHERE key = ?1",
        params![key],
        |row| row.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
}

fn count_meta(conn: &Connection, key: &str) -> Option<i64> {
    get_meta(conn, key).and_then(|value| value.parse::<i64>().ok())
}

fn flush_rows(conn: &mut Connection, rows: &mut Vec<IndexRow>) -> Result<(), String> {
    if rows.is_empty() {
        return Ok(());
    }
    let transaction = conn
        .transaction()
        .map_err(|error| format!("无法开启索引事务：{error}"))?;
    {
        let mut statement = transaction
            .prepare(
                "INSERT OR REPLACE INTO files
                 (path, name, name_lower, ext, size, allocated, created_ms, modified_ms, is_dir, volume, parent, root)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            )
            .map_err(|error| format!("无法准备索引写入：{error}"))?;
        for item in rows.iter() {
            statement
                .execute(params![
                    item.path,
                    item.name,
                    item.name_lower,
                    item.ext,
                    as_i64(item.size),
                    as_i64(item.allocated),
                    as_i64(item.created_ms),
                    as_i64(item.modified_ms),
                    if item.is_dir { 1 } else { 0 },
                    item.volume,
                    item.parent,
                    item.root
                ])
                .map_err(|error| format!("无法写入索引：{error}"))?;
        }
    }
    transaction
        .commit()
        .map_err(|error| format!("无法提交索引：{error}"))?;
    rows.clear();
    Ok(())
}

/// 写入或替换单行，返回对 (files, dirs) 计数的增量（旧行类型变化时先抵扣旧类型）。
fn upsert_row(conn: &Connection, row: &IndexRow) -> Result<(i64, i64), String> {
    let previous = conn
        .query_row("SELECT is_dir FROM files WHERE path = ?1", params![row.path], |value| {
            value.get::<_, i64>(0)
        })
        .optional()
        .map_err(|error| format!("无法读取索引行：{error}"))?;

    conn.execute(
        "INSERT OR REPLACE INTO files
         (path, name, name_lower, ext, size, allocated, created_ms, modified_ms, is_dir, volume, parent, root)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
            row.path,
            row.name,
            row.name_lower,
            row.ext,
            as_i64(row.size),
            as_i64(row.allocated),
            as_i64(row.created_ms),
            as_i64(row.modified_ms),
            if row.is_dir { 1 } else { 0 },
            row.volume,
            row.parent,
            row.root
        ],
    )
    .map_err(|error| format!("无法写入索引：{error}"))?;

    Ok(match previous {
        None => {
            if row.is_dir {
                (0, 1)
            } else {
                (1, 0)
            }
        }
        Some(old) => {
            let was_dir = old != 0;
            if was_dir == row.is_dir {
                (0, 0)
            } else if row.is_dir {
                (-1, 1)
            } else {
                (1, -1)
            }
        }
    })
}

/// 按磁盘现状构造一行；重解析点、既非文件也非目录、读取失败一律返回 None（不写入）。
fn row_for_path(path: &Path, root: &str) -> Option<IndexRow> {
    let metadata = fs::metadata(path).ok()?;
    if is_reparse_point(path, metadata.file_attributes()) {
        return None;
    }
    let name = path
        .file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .filter(|value| !value.is_empty())?;

    let base = IndexRow {
        path: path.to_string_lossy().into_owned(),
        name_lower: name.to_lowercase(),
        ext: String::new(),
        size: 0,
        allocated: 0,
        created_ms: millis(metadata.created()),
        modified_ms: millis(metadata.modified()),
        is_dir: false,
        volume: volume_of(root),
        parent: parent_text(path),
        name,
        root: root.to_string(),
    };

    if metadata.is_dir() {
        if is_skipped_dir(&base.name) {
            return None;
        }
        Some(IndexRow {
            is_dir: true,
            ..base
        })
    } else if metadata.is_file() {
        let size = metadata.len();
        Some(IndexRow {
            ext: extension_of(path),
            size,
            allocated: allocated_size(path).unwrap_or(size),
            ..base
        })
    } else {
        None
    }
}

/// 删除路径自身与整棵子树，返回被删掉的 (files, dirs)。
fn remove_rows(conn: &Connection, path_text: &str) -> Result<(i64, i64), String> {
    let mut files: i64 = 0;
    let mut dirs: i64 = 0;

    let own = conn
        .query_row("SELECT is_dir FROM files WHERE path = ?1", params![path_text], |value| {
            value.get::<_, i64>(0)
        })
        .optional()
        .map_err(|error| format!("无法读取索引行：{error}"))?;
    if let Some(is_dir) = own {
        if is_dir != 0 {
            dirs += 1;
        } else {
            files += 1;
        }
        conn.execute("DELETE FROM files WHERE path = ?1", params![path_text])
            .map_err(|error| format!("无法删除索引行：{error}"))?;
    }

    // 目录被删除或重命名时，子项路径都以 `<path>\` 开头。
    // 这里必须用主键范围查询而不是 LIKE：带 ESCAPE 的 LIKE 会退化为全表扫描
    // （1.6M 行约 300ms/次），一批删除事件叠加后会彻底阻塞监听线程。
    let (lower, upper) = prefix_bounds(path_text);
    let subtree = conn
        .query_row(
            "SELECT
               COALESCE(SUM(CASE WHEN is_dir = 0 THEN 1 ELSE 0 END), 0),
               COALESCE(SUM(CASE WHEN is_dir = 1 THEN 1 ELSE 0 END), 0)
             FROM files WHERE path >= ?1 AND path < ?2",
            params![lower, upper],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
        )
        .map_err(|error| format!("无法统计索引子树：{error}"))?;
    if subtree.0 > 0 || subtree.1 > 0 {
        conn.execute(
            "DELETE FROM files WHERE path >= ?1 AND path < ?2",
            params![lower, upper],
        )
        .map_err(|error| format!("无法删除索引子树：{error}"))?;
        files += subtree.0;
        dirs += subtree.1;
    }

    Ok((files, dirs))
}

/// 计算 `<path>\` 前缀区间的下界与上界：`'\'`(0x5C) 换成 `']'`(0x5D) 即可覆盖所有子项。
fn prefix_bounds(path_text: &str) -> (String, String) {
    let mut lower = path_text.to_string();
    if !lower.ends_with('\\') {
        lower.push('\\');
    }
    let mut upper = lower.clone();
    upper.pop();
    upper.push(']');
    (lower, upper)
}

/// 按增量修正 meta 计数。缺少键时用一次 COUNT(*) 校准且不再叠加本次增量，避免计数漂移。
fn bump_count(conn: &Connection, key: &str, delta: i64) -> Result<(), String> {
    if delta == 0 {
        return Ok(());
    }
    let next = match count_meta(conn, key) {
        Some(current) => (current + delta).max(0),
        None => {
            let is_dir = if key == DIRS_COUNT_KEY { 1 } else { 0 };
            conn.query_row(
                "SELECT COUNT(*) FROM files WHERE is_dir = ?1",
                params![is_dir],
                |row| row.get::<_, i64>(0),
            )
            .map_err(|error| format!("无法统计索引行数：{error}"))?
        }
    };
    set_meta(conn, key, &next.to_string())
}

/// 递归重走目录子树（新增目录、或重命名到新路径时需要补回子项）。
fn upsert_subtree(conn: &Connection, dir: &Path, root: &str) -> Result<(i64, i64), String> {
    let mut files: i64 = 0;
    let mut dirs: i64 = 0;
    let mut stack: Vec<PathBuf> = vec![dir.to_path_buf()];

    while let Some(current) = stack.pop() {
        let entries = match fs::read_dir(&current) {
            Ok(value) => value,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let row = match row_for_path(&path, root) {
                Some(value) => value,
                None => continue,
            };
            let (delta_files, delta_dirs) = upsert_row(conn, &row)?;
            files += delta_files;
            dirs += delta_dirs;
            if row.is_dir {
                stack.push(path);
            }
        }
    }

    Ok((files, dirs))
}

/// 在一个事务内按顺序应用一批变更；返回本批次的 (files, dirs) 计数增量。
fn apply_changes(
    conn: &mut Connection,
    root: &str,
    changes: &[(NotifyAction, String)],
) -> Result<(i64, i64), String> {
    if changes.is_empty() {
        return Ok((0, 0));
    }
    conn.execute_batch("BEGIN IMMEDIATE")
        .map_err(|error| format!("无法开启增量索引事务：{error}"))?;

    let mut files: i64 = 0;
    let mut dirs: i64 = 0;
    let outcome = (|| -> Result<(), String> {
        for (action, path_text) in changes {
            let (delta_files, delta_dirs) = match action {
                NotifyAction::Removed | NotifyAction::RenamedOld => {
                    let (removed_files, removed_dirs) = remove_rows(conn, path_text)?;
                    (-removed_files, -removed_dirs)
                }
                NotifyAction::Added | NotifyAction::RenamedNew => {
                    let path = Path::new(path_text);
                    match row_for_path(path, root) {
                        Some(row) => {
                            let (delta_files, delta_dirs) = upsert_row(conn, &row)?;
                            // 新增 / 改名到新路径的目录需要补回整个子树
                            if row.is_dir {
                                let (sub_files, sub_dirs) = upsert_subtree(conn, path, root)?;
                                (delta_files + sub_files, delta_dirs + sub_dirs)
                            } else {
                                (delta_files, delta_dirs)
                            }
                        }
                        // 事件滞后或已无权限读取：磁盘上确实不存在时按删除处理，避免幽灵行
                        None => {
                            let (removed_files, removed_dirs) = remove_rows(conn, path_text)?;
                            (-removed_files, -removed_dirs)
                        }
                    }
                }
                // MODIFIED 对目录只在子项变化时触发，不能重走子树：
                // 整卷监听下 Temp 这类大目录会因此阻塞监听线程数十秒，丢掉后续真实事件
                NotifyAction::Modified => match row_for_path(Path::new(path_text), root) {
                    Some(row) => upsert_row(conn, &row)?,
                    None => {
                        let (removed_files, removed_dirs) = remove_rows(conn, path_text)?;
                        (-removed_files, -removed_dirs)
                    }
                },
            };
            files += delta_files;
            dirs += delta_dirs;
            bump_count(conn, FILES_COUNT_KEY, delta_files)?;
            bump_count(conn, DIRS_COUNT_KEY, delta_dirs)?;
        }
        Ok(())
    })();

    match outcome {
        Ok(()) => {
            if let Err(error) = conn.execute_batch("COMMIT") {
                let _ = conn.execute_batch("ROLLBACK");
                return Err(format!("无法提交增量索引：{error}"));
            }
            Ok((files, dirs))
        }
        Err(message) => {
            let _ = conn.execute_batch("ROLLBACK");
            Err(message)
        }
    }
}

/// 建立单个卷（目录）的索引；先清除该卷的旧记录，保证重复建立幂等。
fn index_root(
    conn: &mut Connection,
    root: &Path,
    root_text: &str,
    task_id: &str,
    control: &ScanControl,
    on_progress: &mut dyn FnMut(IndexProgress),
) -> Result<(u64, u64, Vec<String>, bool), String> {
    conn.execute("DELETE FROM files WHERE root = ?1", params![root_text])
        .map_err(|error| format!("无法清除旧索引：{error}"))?;

    let volume = volume_of(root_text);
    let mut stack: Vec<PathBuf> = vec![root.to_path_buf()];
    let mut rows: Vec<IndexRow> = Vec::with_capacity(INSERT_BATCH);
    let mut files: u64 = 0;
    let mut dirs: u64 = 0;
    let mut errors: Vec<String> = Vec::new();
    let mut cancelled = false;
    let mut last_emit = Instant::now();

    while let Some(dir) = stack.pop() {
        if !control.wait() {
            cancelled = true;
            break;
        }
        dirs += 1;

        let dir_text = dir.to_string_lossy().into_owned();
        let dir_name = dir
            .file_name()
            .map(|value| value.to_string_lossy().into_owned())
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| dir_text.clone());
        let dir_meta = fs::metadata(&dir).ok();
        rows.push(IndexRow {
            path: dir_text.clone(),
            name_lower: dir_name.to_lowercase(),
            name: dir_name,
            ext: String::new(),
            size: 0,
            allocated: 0,
            created_ms: dir_meta
                .as_ref()
                .map(|meta| millis(meta.created()))
                .unwrap_or(0),
            modified_ms: dir_meta
                .as_ref()
                .map(|meta| millis(meta.modified()))
                .unwrap_or(0),
            is_dir: true,
            volume: volume.clone(),
            parent: parent_text(&dir),
            root: root_text.to_string(),
        });

        let entries = match fs::read_dir(&dir) {
            Ok(value) => value,
            Err(error) => {
                if errors.len() < MAX_ERRORS {
                    errors.push(format!("{}：{error}", dir_text));
                }
                continue;
            }
        };

        for entry in entries {
            if !control.wait() {
                cancelled = true;
                break;
            }
            let entry = match entry {
                Ok(value) => value,
                Err(error) => {
                    if errors.len() < MAX_ERRORS {
                        errors.push(format!("{}：{error}", dir_text));
                    }
                    continue;
                }
            };
            let path = entry.path();
            let metadata = match entry.metadata() {
                Ok(value) => value,
                Err(error) => {
                    if errors.len() < MAX_ERRORS {
                        errors.push(format!("{}：{error}", path.to_string_lossy()));
                    }
                    continue;
                }
            };
            if is_reparse_point(&path, metadata.file_attributes()) {
                continue;
            }

            let name = path
                .file_name()
                .map(|value| value.to_string_lossy().into_owned())
                .unwrap_or_default();
            if name.is_empty() {
                continue;
            }
            let path_text = path.to_string_lossy().into_owned();

            if metadata.is_dir() {
                if is_skipped_dir(&name) {
                    continue;
                }
                stack.push(path);
                continue;
            }
            if !metadata.is_file() {
                continue;
            }

            let size = metadata.len();
            files += 1;
            rows.push(IndexRow {
                name_lower: name.to_lowercase(),
                name,
                ext: extension_of(&path),
                size,
                allocated: allocated_size(&path).unwrap_or(size),
                created_ms: millis(metadata.created()),
                modified_ms: millis(metadata.modified()),
                is_dir: false,
                volume: volume.clone(),
                parent: parent_text(&path),
                root: root_text.to_string(),
                path: path_text.clone(),
            });

            if rows.len() >= INSERT_BATCH {
                flush_rows(conn, &mut rows)?;
            }

            if last_emit.elapsed() >= Duration::from_millis(150) {
                on_progress(IndexProgress {
                    task_id: task_id.to_string(),
                    root: root_text.to_string(),
                    files,
                    dirs,
                    current_path: path_text,
                });
                last_emit = Instant::now();
            }
        }

        if cancelled {
            break;
        }
        if rows.len() >= INSERT_BATCH {
            flush_rows(conn, &mut rows)?;
        }
    }

    flush_rows(conn, &mut rows)?;

    on_progress(IndexProgress {
        task_id: task_id.to_string(),
        root: root_text.to_string(),
        files,
        dirs,
        current_path: String::new(),
    });

    Ok((files, dirs, errors, cancelled))
}

fn search_impl(conn: &Connection, query: &str, limit: u32, filters: &SearchFilters) -> SearchResponse {
    let started = Instant::now();
    let limit = limit.clamp(1, MAX_LIMIT);
    let trimmed = query.trim();
    let indexed = get_meta(conn, "built_ms").is_some();
    let keyword = trimmed.to_lowercase();
    let contains = if keyword.is_empty() {
        None
    } else {
        Some(format!("%{}%", escape_like(&keyword)))
    };
    let prefix = if keyword.is_empty() {
        None
    } else {
        Some(format!("{}%", escape_like(&keyword)))
    };

    let mut conditions: Vec<String> = Vec::new();
    let mut args: Vec<Value> = Vec::new();

    if let Some(value) = &contains {
        conditions.push("name_lower LIKE ? ESCAPE '\\'".to_string());
        args.push(Value::Text(value.clone()));
    }

    let mut extensions: Vec<String> = filters
        .extensions
        .iter()
        .map(|item| item.trim().trim_start_matches('.').to_ascii_lowercase())
        .filter(|item| !item.is_empty())
        .collect();
    for kind in &filters.kinds {
        if let Some((_, list)) = KIND_EXTENSIONS
            .iter()
            .find(|(name, _)| name.eq_ignore_ascii_case(kind.trim()))
        {
            extensions.extend(list.iter().map(|value| value.to_string()));
        }
    }
    extensions.sort();
    extensions.dedup();
    if !extensions.is_empty() {
        let placeholders = vec!["?"; extensions.len()].join(",");
        conditions.push(format!("ext IN ({placeholders})"));
        for value in extensions {
            args.push(Value::Text(value));
        }
    }

    if let Some(value) = filters.min_size {
        conditions.push("size >= ?".to_string());
        args.push(Value::Integer(as_i64(value)));
    }
    if let Some(value) = filters.max_size {
        conditions.push("size <= ?".to_string());
        args.push(Value::Integer(as_i64(value)));
    }
    if let Some(value) = filters.modified_after_ms {
        conditions.push("modified_ms >= ?".to_string());
        args.push(Value::Integer(as_i64(value)));
    }
    if let Some(value) = filters.modified_before_ms {
        conditions.push("modified_ms < ?".to_string());
        args.push(Value::Integer(as_i64(value)));
    }
    if filters.dirs_only {
        conditions.push("is_dir = 1".to_string());
    } else if filters.files_only {
        conditions.push("is_dir = 0".to_string());
    }
    if let Some(root) = filters
        .root
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        conditions.push("LOWER(root) = LOWER(?)".to_string());
        args.push(Value::Text(root.to_string()));
    }

    // 既没有关键词也没有可用条件时不查库，避免把整表当成结果返回
    if conditions.is_empty() {
        return SearchResponse {
            query: query.to_string(),
            elapsed_ms: started.elapsed().as_millis() as u64,
            total: 0,
            limit,
            indexed,
            hits: Vec::new(),
        };
    }

    let where_sql = conditions.join(" AND ");
    let total: i64 = conn
        .query_row(
            &format!("SELECT COUNT(*) FROM files WHERE {where_sql}"),
            params_from_iter(args.iter()),
            |row| row.get(0),
        )
        .unwrap_or(0);

    let (order_sql, order_args): (String, Vec<Value>) = match filters.sort.as_deref() {
        Some("size") => ("is_dir ASC, size DESC, modified_ms DESC".to_string(), Vec::new()),
        Some("modified") | Some("recent") => {
            ("is_dir ASC, modified_ms DESC".to_string(), Vec::new())
        }
        _ => match &contains {
            Some(_) => (
                "CASE WHEN name_lower = ? THEN 0 WHEN name_lower LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END, is_dir DESC, modified_ms DESC"
                    .to_string(),
                vec![
                    Value::Text(keyword.clone()),
                    Value::Text(prefix.clone().unwrap_or_default()),
                ],
            ),
            None => ("is_dir DESC, modified_ms DESC".to_string(), Vec::new()),
        },
    };

    let mut all_args = args;
    all_args.extend(order_args);
    all_args.push(Value::Integer(limit as i64));

    let sql = format!(
        "SELECT path, name, ext, size, allocated, created_ms, modified_ms, is_dir, volume, parent
         FROM files
         WHERE {where_sql}
         ORDER BY {order_sql}
         LIMIT ?"
    );

    let mut hits: Vec<SearchHit> = Vec::new();
    if let Ok(mut statement) = conn.prepare(&sql) {
        let rows = statement.query_map(params_from_iter(all_args.iter()), |row| {
            Ok(SearchHit {
                path: row.get(0)?,
                name: row.get(1)?,
                ext: row.get(2)?,
                size_bytes: row.get::<_, i64>(3)? as u64,
                allocated_bytes: row.get::<_, i64>(4)? as u64,
                created_ms: row.get::<_, i64>(5)? as u64,
                modified_ms: row.get::<_, i64>(6)? as u64,
                is_dir: row.get::<_, i64>(7)? != 0,
                volume: row.get(8)?,
                parent: row.get(9)?,
            })
        });
        if let Ok(rows) = rows {
            hits.extend(rows.flatten());
        }
    }

    SearchResponse {
        query: query.to_string(),
        elapsed_ms: started.elapsed().as_millis() as u64,
        total: total.max(0) as u64,
        limit,
        indexed,
        hits,
    }
}

fn collect_stats(path: &Path) -> Result<IndexStats, String> {
    let empty = IndexStats {
        ready: false,
        complete: false,
        file_count: 0,
        dir_count: 0,
        db_bytes: 0,
        built_ms: 0,
        built_elapsed_ms: 0,
        roots: Vec::new(),
        method: METHOD_WALK.to_string(),
        database_path: path.to_string_lossy().into_owned(),
    };
    if !path.exists() {
        return Ok(empty);
    }

    let conn = open_reader(path)?;
    // 计数在建立索引结束时写入 meta，避免每次读取状态都全表扫描 1.4M 行；
    // 旧库没有这两个键时退回 COUNT(*)，保证向后兼容。
    let file_count: i64 = count_meta(&conn, "files_count").unwrap_or_else(|| {
        conn.query_row("SELECT COUNT(*) FROM files WHERE is_dir = 0", [], |row| row.get(0))
            .unwrap_or(0)
    });
    let dir_count: i64 = count_meta(&conn, "dirs_count").unwrap_or_else(|| {
        conn.query_row("SELECT COUNT(*) FROM files WHERE is_dir = 1", [], |row| row.get(0))
            .unwrap_or(0)
    });

    let mut db_bytes = fs::metadata(path).map(|meta| meta.len()).unwrap_or(0);
    for suffix in ["-wal", "-shm"] {
        let sidecar = PathBuf::from(format!("{}{suffix}", path.to_string_lossy()));
        if let Ok(meta) = fs::metadata(&sidecar) {
            db_bytes = db_bytes.saturating_add(meta.len());
        }
    }

    let roots: Vec<String> = get_meta(&conn, "roots")
        .and_then(|value| serde_json::from_str::<Vec<String>>(&value).ok())
        .unwrap_or_default();
    let built_ms = get_meta(&conn, "built_ms")
        .and_then(|value| value.parse::<u64>().ok())
        .unwrap_or(0);

    Ok(IndexStats {
        ready: built_ms > 0,
        complete: get_meta(&conn, "cancelled").as_deref() != Some("1"),
        file_count,
        dir_count,
        db_bytes,
        built_ms,
        built_elapsed_ms: get_meta(&conn, "elapsed_ms")
            .and_then(|value| value.parse::<u64>().ok())
            .unwrap_or(0),
        roots,
        method: get_meta(&conn, "method").unwrap_or_else(|| METHOD_WALK.to_string()),
        database_path: path.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub async fn index_build(
    app: AppHandle,
    registry: State<'_, ScanRegistry>,
    watch: State<'_, IndexWatchRegistry>,
    roots: Vec<String>,
) -> Result<String, String> {
    let registry = registry.inner().clone();
    let watch = watch.inner().clone();
    tauri::async_runtime::spawn_blocking(move || index_build_sync(app, registry, watch, roots))
        .await
        .map_err(|error| format!("无法开始建索引：{error}"))?
}

fn index_build_sync(
    app: AppHandle,
    registry: ScanRegistry,
    watch: IndexWatchRegistry,
    roots: Vec<String>,
) -> Result<String, String> {
    if roots.is_empty() {
        return Err("请选择至少一个要建立索引的卷".to_string());
    }
    let mut targets: Vec<PathBuf> = Vec::new();
    let mut root_texts: Vec<String> = Vec::new();
    for root in &roots {
        let path = PathBuf::from(root);
        let metadata = fs::metadata(&path).map_err(|error| format!("无法读取 {root}：{error}"))?;
        if !metadata.is_dir() {
            return Err(format!("{root} 不是目录"));
        }
        root_texts.push(path.to_string_lossy().into_owned());
        targets.push(path);
    }

    let db_path = database_path(&app)?;
    let task_id = next_task_id("index");
    let control = ScanControl::new();
    registry.insert(task_id.clone(), control.clone());

    let thread_app = app.clone();
    let thread_id = task_id.clone();
    let thread_registry = registry.clone();
    let thread_watch = watch.clone();
    std::thread::spawn(move || {
        let started = Instant::now();
        let mut result = IndexBuildResult {
            task_id: thread_id.clone(),
            roots: root_texts.clone(),
            files: 0,
            dirs: 0,
            elapsed_ms: 0,
            cancelled: false,
            errors: Vec::new(),
        };

        match open_database(&db_path) {
            Ok(mut conn) => {
                for (index, root) in targets.iter().enumerate() {
                    let root_text = root_texts[index].clone();
                    let mut emit = |progress: IndexProgress| {
                        let _ = thread_app.emit("index://progress", &progress);
                    };
                    match index_root(&mut conn, root, &root_text, &thread_id, &control, &mut emit) {
                        Ok((files, dirs, errors, cancelled)) => {
                            result.files += files;
                            result.dirs += dirs;
                            result.errors.extend(errors);
                            result.cancelled = cancelled;
                        }
                        Err(message) => {
                            result.errors.push(message);
                            result.cancelled = true;
                        }
                    }
                    if result.cancelled {
                        break;
                    }
                }

                result.elapsed_ms = started.elapsed().as_millis() as u64;
                let meta = [
                    ("built_ms", now_millis().to_string()),
                    ("elapsed_ms", result.elapsed_ms.to_string()),
                    ("files_count", result.files.to_string()),
                    ("dirs_count", result.dirs.to_string()),
                    (
                        "roots",
                        serde_json::to_string(&result.roots).unwrap_or_else(|_| "[]".to_string()),
                    ),
                    ("method", METHOD_WALK.to_string()),
                    (
                        "cancelled",
                        if result.cancelled { "1" } else { "0" }.to_string(),
                    ),
                ];
                for (key, value) in meta {
                    let _ = set_meta(&conn, key, &value);
                }
            }
            Err(message) => {
                result.errors.push(message);
                result.cancelled = true;
            }
        }

        result.elapsed_ms = started.elapsed().as_millis() as u64;
        let _ = thread_app.emit("index://done", &result);
        // 全量索引成功后接管增量：先停掉旧监听，再按本次根目录重新启动
        if !result.cancelled {
            start_watch(&thread_app, &thread_watch, &db_path, result.roots.clone());
        }
        thread_registry.remove(&thread_id);
    });

    Ok(task_id)
}

fn join_path(root: &str, name: &str) -> String {
    format!("{}\\{}", root.trim_end_matches('\\'), name)
}

/// 索引库自身（`fluidsearch.db` / `-wal` / `-shm`）的变更必须忽略：
/// 否则每批增量写库都会产生新的文件事件，形成自激循环并挤掉真实变更。
fn is_database_file(candidate: &str, db_path: &Path) -> bool {
    let db = db_path.to_string_lossy();
    if candidate.eq_ignore_ascii_case(&db) {
        return true;
    }
    let lower = candidate.to_ascii_lowercase();
    let prefix = format!("{}-", db.to_ascii_lowercase());
    lower.starts_with(&prefix)
}

/// 投递下一次异步目录变更读取；返回 false 表示句柄已失效或参数被拒绝。
fn post_read(handle: HANDLE, buffer: &mut [u8], overlapped: &mut OVERLAPPED) -> bool {
    let ok = unsafe {
        ReadDirectoryChangesW(
            handle,
            buffer.as_mut_ptr() as LPVOID,
            buffer.len() as DWORD,
            1,
            FILE_NOTIFY_CHANGE_FILE_NAME
                | FILE_NOTIFY_CHANGE_DIR_NAME
                | FILE_NOTIFY_CHANGE_SIZE
                | FILE_NOTIFY_CHANGE_LAST_WRITE,
            std::ptr::null_mut(),
            overlapped,
            None,
        )
    };
    ok != 0
}

/// 解析一批 FILE_NOTIFY_INFORMATION；文件名相对根目录，需要拼回绝对路径。
fn parse_notify(buffer: &[u8], transferred: u32, root: &str) -> Vec<(NotifyAction, String)> {
    let total = (transferred as usize).min(buffer.len());
    let mut changes: Vec<(NotifyAction, String)> = Vec::new();
    let mut header = [0u8; std::mem::size_of::<FILE_NOTIFY_INFORMATION>()];
    let mut offset = 0usize;

    while offset + NOTIFY_NAME_OFFSET <= total {
        // 最后一条记录可能只有 12 字节头，先拷贝到对齐的本地缓冲再读，避免越界读取
        let available = (total - offset).min(header.len());
        header[..available].copy_from_slice(&buffer[offset..offset + available]);
        let info: FILE_NOTIFY_INFORMATION =
            unsafe { std::ptr::read_unaligned(header.as_ptr() as *const FILE_NOTIFY_INFORMATION) };

        let action = match info.Action {
            FILE_ACTION_ADDED => Some(NotifyAction::Added),
            FILE_ACTION_REMOVED => Some(NotifyAction::Removed),
            FILE_ACTION_MODIFIED => Some(NotifyAction::Modified),
            FILE_ACTION_RENAMED_OLD_NAME => Some(NotifyAction::RenamedOld),
            FILE_ACTION_RENAMED_NEW_NAME => Some(NotifyAction::RenamedNew),
            _ => None,
        };

        let name_start = offset + NOTIFY_NAME_OFFSET;
        let name_bytes = info.FileNameLength as usize;
        if let Some(action) = action {
            if name_start + name_bytes <= total {
                let units: Vec<u16> = buffer[name_start..name_start + name_bytes]
                    .chunks_exact(2)
                    .map(|pair| u16::from_ne_bytes([pair[0], pair[1]]))
                    .collect();
                let name = String::from_utf16_lossy(&units);
                if !name.is_empty() {
                    changes.push((action, join_path(root, &name)));
                }
            }
        }

        if info.NextEntryOffset == 0 {
            break;
        }
        offset += info.NextEntryOffset as usize;
    }

    changes
}

fn emit_changed(app: &AppHandle, root: &str, registry: &IndexWatchRegistry, conn: &Connection) {
    let mut roots = registry.roots();
    if roots.is_empty() {
        roots.push(root.to_string());
    }
    let payload = IndexChangeEvent {
        roots,
        changes: registry.changed_count(),
        last_event_ms: registry.last_event_ms(),
        files: count_meta(conn, FILES_COUNT_KEY).unwrap_or(0),
        dirs: count_meta(conn, DIRS_COUNT_KEY).unwrap_or(0),
    };
    let _ = app.emit("index://changed", &payload);
}

/// 单个根目录的监听循环：overlapped 读取 + 500ms 切片检查停止标志，失败即退出且不重试。
fn watch_loop(
    app: AppHandle,
    db_path: PathBuf,
    root: String,
    stop: Arc<AtomicBool>,
    registry: IndexWatchRegistry,
) {
    let wide: Vec<u16> = OsStr::new(&root)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let handle: HANDLE = unsafe {
        CreateFileW(
            wide.as_ptr(),
            FILE_LIST_DIRECTORY,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            std::ptr::null_mut(),
            OPEN_EXISTING,
            // 异步读取必须带 FILE_FLAG_OVERLAPPED，否则带 OVERLAPPED 的
            // ReadDirectoryChangesW 会直接返回 ERROR_INVALID_PARAMETER
            FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OVERLAPPED,
            std::ptr::null_mut(),
        )
    };
    if handle.is_null() || handle == INVALID_HANDLE_VALUE {
        let code = unsafe { GetLastError() };
        registry.set_error(Some(format!("无法打开目录句柄 {root}（错误码 {code}）")));
        return;
    }

    let event = unsafe { CreateEventW(std::ptr::null_mut(), 0, 0, std::ptr::null()) };
    if event.is_null() || event == INVALID_HANDLE_VALUE {
        let code = unsafe { GetLastError() };
        registry.set_error(Some(format!("无法创建变更事件对象（错误码 {code}）")));
        unsafe { CloseHandle(handle) };
        return;
    }

    let mut conn = match open_database(&db_path) {
        Ok(value) => value,
        Err(message) => {
            registry.set_error(Some(message));
            unsafe {
                CloseHandle(event);
                CloseHandle(handle);
            }
            return;
        }
    };
    // 监听与全量索引 / 状态读取共享同一 WAL 库，短暂等待优于直接报错丢弃事件
    let _ = conn.busy_timeout(Duration::from_millis(2000));

    let mut buffer: Vec<u8> = vec![0u8; WATCH_BUFFER_BYTES];
    let mut overlapped: OVERLAPPED = unsafe { std::mem::zeroed() };
    overlapped.hEvent = event;

    let mut pending = post_read(handle, &mut buffer, &mut overlapped);
    if !pending {
        let code = unsafe { GetLastError() };
        registry.set_error(Some(format!("无法读取目录变更 {root}（错误码 {code}）")));
    }
    // 按路径去重的待写队列：整卷监听下同一文件会连续产生多次 MODIFIED，
    // 逐个开事务写库会造成严重写放大，合并在一个窗口内一次落盘。
    let mut queued: HashMap<String, NotifyAction> = HashMap::new();
    let mut last_flush = Instant::now();
    let mut pending_emit = false;
    let mut last_emit = Instant::now();

    while pending && !stop.load(Ordering::Relaxed) {
        let mut wait_ms = WATCH_WAIT_MS;
        if pending_emit {
            let elapsed = last_emit.elapsed().as_millis() as u64;
            wait_ms = wait_ms.min(if elapsed >= WATCH_EMIT_INTERVAL_MS {
                0
            } else {
                (WATCH_EMIT_INTERVAL_MS - elapsed) as u32
            });
        }
        if !queued.is_empty() {
            let elapsed = last_flush.elapsed().as_millis() as u64;
            wait_ms = wait_ms.min(if elapsed >= WATCH_FLUSH_MS {
                0
            } else {
                (WATCH_FLUSH_MS - elapsed) as u32
            });
        }

        let signalled = unsafe { WaitForSingleObject(event, wait_ms) };
        if signalled == WAIT_FAILED {
            let code = unsafe { GetLastError() };
            registry.set_error(Some(format!("等待目录变更失败（错误码 {code}）")));
            break;
        }
        if signalled == WAIT_OBJECT_0 {
            let mut transferred: DWORD = 0;
            let completed = unsafe { GetOverlappedResult(handle, &mut overlapped, &mut transferred, 1) };
            if completed == 0 {
                let code = unsafe { GetLastError() };
                registry.set_error(Some(format!("读取目录变更结果失败（错误码 {code}）")));
                break;
            }
            // 重新投递后缓冲区会被覆盖，先把本批事件解析成自有数据
            let changes = parse_notify(&buffer, transferred, &root);
            pending = post_read(handle, &mut buffer, &mut overlapped);
            if !pending {
                let code = unsafe { GetLastError() };
                registry.set_error(Some(format!("无法继续读取目录变更（错误码 {code}）")));
            }
            for (action, path) in changes {
                if is_database_file(&path, &db_path) {
                    continue;
                }
                queued.insert(path, action);
            }
        }

        if !queued.is_empty()
            && (queued.len() >= WATCH_FLUSH_MAX
                || last_flush.elapsed().as_millis() as u64 >= WATCH_FLUSH_MS)
        {
            let batch: Vec<(NotifyAction, String)> =
                queued.drain().map(|(path, action)| (action, path)).collect();
            last_flush = Instant::now();
            let changed = batch.len() as u64;
            match apply_changes(&mut conn, &root, &batch) {
                Ok(_) => {
                    registry.record_changes(changed, now_millis());
                    pending_emit = true;
                }
                Err(message) => registry.set_error(Some(message)),
            }
        }

        if pending_emit && last_emit.elapsed().as_millis() as u64 >= WATCH_EMIT_INTERVAL_MS {
            emit_changed(&app, &root, &registry, &conn);
            last_emit = Instant::now();
            pending_emit = false;
        }
    }

    // 退出前落盘剩余变更并补发尚未节流出去的事件
    if !queued.is_empty() {
        let batch: Vec<(NotifyAction, String)> =
            queued.drain().map(|(path, action)| (action, path)).collect();
        if apply_changes(&mut conn, &root, &batch).is_ok() {
            pending_emit = true;
        }
    }
    if pending_emit {
        emit_changed(&app, &root, &registry, &conn);
    }

    unsafe {
        CancelIo(handle);
        CloseHandle(event);
        CloseHandle(handle);
    }
}

/// 停止所有监听并按给定根目录重新启动；不存在的目录直接跳过。
pub(crate) fn start_watch(
    app: &AppHandle,
    registry: &IndexWatchRegistry,
    db_path: &Path,
    roots: Vec<String>,
) -> IndexWatchStatus {
    registry.stop_all();
    registry.set_error(None);
    let mut accepted: Vec<String> = Vec::new();
    for root in roots {
        if root.is_empty() || accepted.iter().any(|value| value == &root) {
            continue;
        }
        if !Path::new(&root).is_dir() {
            continue;
        }
        let stop = Arc::new(AtomicBool::new(false));
        registry.add_entry(root.clone(), stop.clone());
        accepted.push(root.clone());

        let thread_app = app.clone();
        let thread_db = db_path.to_path_buf();
        let thread_registry = registry.clone();
        let thread_root = root.clone();
        std::thread::spawn(move || {
            // TEMP-DEBUG：GUI 进程没有控制台，panic 会被静默吞掉，这里显式落日志
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                watch_loop(
                    thread_app,
                    thread_db,
                    thread_root.clone(),
                    stop,
                    thread_registry.clone(),
                );
            }));
            if result.is_err() {
                thread_registry.set_error(Some(format!(
                    "监听线程 {thread_root} 异常退出，请重新开启实时监听"
                )));
            }
        });
    }
    registry.status()
}

/// 启动时若已存在完整索引，则恢复增量监听；由 setup 在后台线程调用，不阻塞窗口创建。
pub(crate) fn autostart_watch(app: &AppHandle, registry: &IndexWatchRegistry) {
    let db_path = match database_path(app) {
        Ok(value) => value,
        Err(_) => return,
    };
    let stats = match collect_stats(&db_path) {
        Ok(value) => value,
        Err(_) => return,
    };
    if !stats.ready || !stats.complete || stats.roots.is_empty() {
        return;
    }
    start_watch(app, registry, &db_path, stats.roots);
}

fn indexed_roots(db_path: &Path) -> Vec<String> {
    if !db_path.exists() {
        return Vec::new();
    }
    match open_reader(db_path) {
        Ok(conn) => get_meta(&conn, "roots")
            .and_then(|value| serde_json::from_str::<Vec<String>>(&value).ok())
            .unwrap_or_default(),
        Err(_) => Vec::new(),
    }
}

#[tauri::command]
pub async fn index_watch_start(
    app: AppHandle,
    registry: State<'_, IndexWatchRegistry>,
    roots: Option<Vec<String>>,
) -> Result<IndexWatchStatus, String> {
    let registry = registry.inner().clone();
    tauri::async_runtime::spawn_blocking(move || index_watch_start_sync(app, registry, roots))
        .await
        .map_err(|error| format!("启动实时监听失败：{error}"))?
}

fn index_watch_start_sync(
    app: AppHandle,
    registry: IndexWatchRegistry,
    roots: Option<Vec<String>>,
) -> Result<IndexWatchStatus, String> {
    let db_path = database_path(&app)?;
    let targets = match roots {
        Some(values) if !values.is_empty() => values,
        _ => indexed_roots(&db_path),
    };
    if targets.is_empty() {
        return Err("索引尚未建立，没有可监听的根目录".to_string());
    }
    Ok(start_watch(&app, &registry, &db_path, targets))
}

#[tauri::command]
pub fn index_watch_stop(registry: State<'_, IndexWatchRegistry>) -> IndexWatchStatus {
    registry.stop_all();
    registry.status()
}

#[tauri::command]
pub fn index_watch_status(
    app: AppHandle,
    registry: State<'_, IndexWatchRegistry>,
) -> IndexWatchStatus {
    // 索引库被移除后监听没有意义，直接报告未激活
    let ready = database_path(&app)
        .map(|path| path.exists())
        .unwrap_or(false);
    if !ready {
        return IndexWatchStatus {
            active: false,
            roots: Vec::new(),
            changes: registry.changed_count(),
            last_event_ms: registry.last_event_ms(),
            last_error: registry.error(),
        };
    }
    registry.status()
}

#[tauri::command]
pub fn index_cancel(registry: State<'_, ScanRegistry>, task_id: String) -> bool {
    match registry.get(&task_id) {
        Some(control) => {
            control.cancel();
            true
        }
        None => false,
    }
}

#[tauri::command]
pub async fn index_stats(app: AppHandle) -> Result<IndexStats, String> {
    tauri::async_runtime::spawn_blocking(move || index_stats_sync(app))
        .await
        .map_err(|error| format!("读取索引状态失败：{error}"))?
}

fn index_stats_sync(app: AppHandle) -> Result<IndexStats, String> {
    let path = database_path(&app)?;
    collect_stats(&path)
}

#[tauri::command]
pub async fn search_files(
    app: AppHandle,
    query: String,
    limit: Option<u32>,
    filters: Option<SearchFilters>,
) -> Result<SearchResponse, String> {
    tauri::async_runtime::spawn_blocking(move || search_files_sync(app, query, limit, filters))
        .await
        .map_err(|error| format!("检索失败：{error}"))?
}

fn search_files_sync(
    app: AppHandle,
    query: String,
    limit: Option<u32>,
    filters: Option<SearchFilters>,
) -> Result<SearchResponse, String> {
    let path = database_path(&app)?;
    let limit = limit.unwrap_or(DEFAULT_LIMIT);
    let filters = filters.unwrap_or_default();
    if !path.exists() {
        return Ok(SearchResponse {
            query,
            elapsed_ms: 0,
            total: 0,
            limit,
            indexed: false,
            hits: Vec::new(),
        });
    }
    let conn = open_reader(&path)?;
    Ok(search_impl(&conn, &query, limit, &filters))
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn temp_root(tag: &str) -> PathBuf {
        let base = std::env::var("LOCALAPPDATA").unwrap_or_else(|_| "C:\\Temp".to_string());
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_millis())
            .unwrap_or(0);
        let path = PathBuf::from(base)
            .join("Temp")
            .join(format!("FileMindIndexTest-{tag}-{unique}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    fn write_file(path: &Path, bytes: usize) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        let mut file = fs::File::create(path).unwrap();
        file.write_all(&vec![b'x'; bytes]).unwrap();
    }

    #[test]
    fn build_index_is_idempotent_and_searchable() {
        let base = temp_root("search");
        let root = base.join("data");
        write_file(&root.join("reports").join("Q3-Report.pdf"), 512);
        write_file(&root.join("notes.txt"), 12);
        fs::create_dir_all(root.join("empty")).unwrap();

        let db = base.join("index").join("fluidsearch.db");
        let mut conn = open_database(&db).unwrap();
        let root_text = root.to_string_lossy().into_owned();

        let (files, dirs, errors, cancelled) = index_root(
            &mut conn,
            &root,
            &root_text,
            "index-test",
            &ScanControl::new(),
            &mut |_| {},
        )
        .unwrap();
        assert_eq!(files, 2);
        assert_eq!(dirs, 3);
        assert!(errors.is_empty());
        assert!(!cancelled);

        // index_build 会在完成后写入元数据；测试中同步写入以覆盖「索引已建立」状态
        set_meta(&conn, "built_ms", &now_millis().to_string()).unwrap();

        let response = search_impl(&conn, "q3", 50, &SearchFilters::default());
        assert_eq!(response.total, 1);
        assert!(response.indexed);
        assert_eq!(response.hits[0].name, "Q3-Report.pdf");
        assert!(!response.hits[0].is_dir);
        assert_eq!(response.hits[0].size_bytes, 512);

        // 目录名同样可检索，且「包含匹配」会同时命中报告目录
        let dir_response = search_impl(&conn, "EMPTY", 50, &SearchFilters::default());
        assert_eq!(dir_response.total, 1);
        assert!(dir_response.hits[0].is_dir);
        assert_eq!(
            search_impl(&conn, "report", 50, &SearchFilters::default()).total,
            2
        );

        // 通配符按字面量处理，不会匹配全部记录
        assert_eq!(search_impl(&conn, "%", 50, &SearchFilters::default()).total, 0);

        // 重复建立索引不会产生重复行
        index_root(
            &mut conn,
            &root,
            &root_text,
            "index-test",
            &ScanControl::new(),
            &mut |_| {},
        )
        .unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM files", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 5);

        drop(conn);
        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn filters_restrict_by_kind_size_and_time() {
        let base = temp_root("filters");
        let root = base.join("data");
        write_file(&root.join("pics").join("cover.PNG"), 2_000_000);
        write_file(&root.join("pics").join("icon.png"), 100);
        write_file(&root.join("docs").join("report.pdf"), 1_500_000);
        write_file(&root.join("docs").join("notes.txt"), 10);
        fs::create_dir_all(root.join("空目录")).unwrap();

        let db = base.join("index").join("fluidsearch.db");
        let mut conn = open_database(&db).unwrap();
        let root_text = root.to_string_lossy().into_owned();
        index_root(
            &mut conn,
            &root,
            &root_text,
            "filter-test",
            &ScanControl::new(),
            &mut |_| {},
        )
        .unwrap();
        set_meta(&conn, "built_ms", &now_millis().to_string()).unwrap();

        // 无关键词、仅按大类过滤：两张图片
        let images = SearchFilters {
            kinds: vec!["image".to_string()],
            ..Default::default()
        };
        assert_eq!(search_impl(&conn, "", 50, &images).total, 2);

        // 大类 + 大小下限：只剩大于 1MB 的 cover.PNG
        let large = SearchFilters {
            kinds: vec!["image".to_string()],
            min_size: Some(1_000_000),
            ..Default::default()
        };
        let response = search_impl(&conn, "", 50, &large);
        assert_eq!(response.total, 1);
        assert_eq!(response.hits[0].name, "cover.PNG");

        // 关键词与结构化条件同时生效
        let documents = SearchFilters {
            kinds: vec!["document".to_string()],
            ..Default::default()
        };
        assert_eq!(search_impl(&conn, "report", 50, &documents).total, 1);

        // 仅目录 + 名称关键词
        let dirs = SearchFilters {
            dirs_only: true,
            ..Default::default()
        };
        let response = search_impl(&conn, "空目录", 50, &dirs);
        assert_eq!(response.total, 1);
        assert!(response.hits[0].is_dir);

        // 修改时间下限在未来时没有任何结果
        let future = SearchFilters {
            modified_after_ms: Some(now_millis() + 60_000),
            ..Default::default()
        };
        assert_eq!(search_impl(&conn, "", 50, &future).total, 0);

        // 空关键词且无条件时不做全表返回
        assert_eq!(search_impl(&conn, "", 50, &SearchFilters::default()).total, 0);

        drop(conn);
        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn prefix_bounds_only_covers_children() {
        let (lower, upper) = prefix_bounds("C:\\Data\\Temp");
        assert_eq!(lower, "C:\\Data\\Temp\\");
        assert_eq!(upper, "C:\\Data\\Temp]");
        // 目录自身与同名前缀的兄弟目录都不在区间内，子项全部在区间内
        assert!("C:\\Data\\Temp".to_string() < lower);
        assert!("C:\\Data\\Temp2\\a.txt".to_string() < lower);
        assert!("C:\\Data\\Temp\\a.txt".to_string() >= lower);
        assert!("C:\\Data\\Temp\\a.txt".to_string() < upper);
        assert!("C:\\Data\\Temp\\deep\\b.txt".to_string() < upper);
    }

    #[test]
    fn database_files_are_ignored_by_watch() {
        let db = Path::new("C:\\Data\\App\\fluidsearch.db");
        assert!(is_database_file("C:\\Data\\App\\fluidsearch.db", db));
        assert!(is_database_file("C:\\Data\\App\\fluidsearch.db-wal", db));
        assert!(is_database_file("c:\\data\\app\\FLUIDSEARCH.DB-SHM", db));
        assert!(!is_database_file("C:\\Data\\App\\fluidsearch.db2", db));
        assert!(!is_database_file("C:\\Data\\App\\notes.txt", db));
    }

    #[test]
    fn apply_changes_tracks_create_modify_remove() {
        let base = temp_root("watch");
        let root = base.join("data");
        fs::create_dir_all(&root).unwrap();
        let db = base.join("index").join("fluidsearch.db");
        let mut conn = open_database(&db).unwrap();
        let root_text = root.to_string_lossy().into_owned();
        index_root(
            &mut conn,
            &root,
            &root_text,
            "watch-test",
            &ScanControl::new(),
            &mut |_| {},
        )
        .unwrap();
        set_meta(&conn, FILES_COUNT_KEY, "0").unwrap();
        set_meta(&conn, DIRS_COUNT_KEY, "1").unwrap();

        let dir_text = root.join("inbox").to_string_lossy().into_owned();
        let file_text = root.join("inbox").join("a.txt").to_string_lossy().into_owned();
        fs::create_dir_all(&dir_text).unwrap();
        write_file(Path::new(&file_text), 24);

        let added = apply_changes(
            &mut conn,
            &root_text,
            &[
                (NotifyAction::Added, dir_text.clone()),
                (NotifyAction::Added, file_text.clone()),
            ],
        )
        .unwrap();
        assert_eq!(added, (1, 1));
        assert_eq!(count_meta(&conn, FILES_COUNT_KEY), Some(1));
        assert_eq!(count_meta(&conn, DIRS_COUNT_KEY), Some(2));

        // 修改只更新元数据，不应重复计数
        write_file(Path::new(&file_text), 48);
        let modified = apply_changes(
            &mut conn,
            &root_text,
            &[(NotifyAction::Modified, file_text.clone())],
        )
        .unwrap();
        assert_eq!(modified, (0, 0));
        assert_eq!(count_meta(&conn, FILES_COUNT_KEY), Some(1));
        let size: i64 = conn
            .query_row("SELECT size FROM files WHERE path = ?1", params![file_text], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(size, 48);

        // 删除目录时子项一并移除（范围查询路径，不走全表扫描）
        fs::remove_dir_all(&dir_text).unwrap();
        let removed = apply_changes(
            &mut conn,
            &root_text,
            &[(NotifyAction::Removed, dir_text.clone())],
        )
        .unwrap();
        assert_eq!(removed, (-1, -1));
        assert_eq!(count_meta(&conn, FILES_COUNT_KEY), Some(0));
        assert_eq!(count_meta(&conn, DIRS_COUNT_KEY), Some(1));
        let (lower, upper) = prefix_bounds(&dir_text);
        let left: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM files WHERE path >= ?1 AND path < ?2",
                params![lower, upper],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(left, 0);

        drop(conn);
        fs::remove_dir_all(&base).ok();
    }

    /// 性能实测（默认忽略，手动执行）：`cargo test --lib -- --ignored measure_index`
    ///
    /// 在 `%LOCALAPPDATA%\Temp\FileMindIndexTest-perf-*` 生成 3000 个 64 B 文件，
    /// 实测本机 SQLite 索引建立与关键词查询耗时；结束后删除临时目录。
    #[test]
    #[ignore = "性能实测，手动执行"]
    fn measure_index_throughput() {
        let base = temp_root("perf");
        let root = base.join("data");
        let files: usize = 3000;
        for index in 0..files {
            let dir = root
                .join(format!("dir-{:02}", index % 40))
                .join(format!("sub-{}", index % 7));
            write_file(&dir.join(format!("file-{index:05}.txt")), 64);
        }

        let db = base.join("index").join("fluidsearch.db");
        let mut conn = open_database(&db).unwrap();
        let root_text = root.to_string_lossy().into_owned();

        let started = std::time::Instant::now();
        let (indexed_files, indexed_dirs, errors, cancelled) = index_root(
            &mut conn,
            &root,
            &root_text,
            "perf",
            &ScanControl::new(),
            &mut |_| {},
        )
        .unwrap();
        let elapsed = started.elapsed();
        let ms = elapsed.as_secs_f64() * 1000.0;
        println!(
            "index perf: files={} dirs={} errors={} cancelled={} elapsed={:.1}ms per_file={:.3}ms",
            indexed_files,
            indexed_dirs,
            errors.len(),
            cancelled,
            ms,
            ms / indexed_files.max(1) as f64,
        );

        let started = std::time::Instant::now();
        let mut hits = 0u64;
        for _ in 0..20 {
            hits = search_impl(&conn, "file-01", 50, &SearchFilters::default()).total;
        }
        let query_elapsed = started.elapsed();
        let query_ms = query_elapsed.as_secs_f64() * 1000.0;
        println!(
            "search perf: 20 queries elapsed={:.1}ms per_query={:.2}ms hits={}",
            query_ms,
            query_ms / 20.0,
            hits,
        );
        assert_eq!(indexed_files as usize, files);

        drop(conn);
        fs::remove_dir_all(&base).ok();
    }
}
