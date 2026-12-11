//! FluidSearch：本地持久化文件索引（SQLite）与真实文件名搜索。
//!
//! 安全策略：
//! - 只读遍历：仅读取目录项与元数据，不修改任何用户文件。
//! - 不跟随重解析点（符号链接、目录联接点），避免循环与越界访问。
//! - 跳过回收站与卷信息目录：系统拒绝访问且没有检索价值。
//! - 索引库位于应用数据目录 `fluidsearch.db`，可随时重建，不写入卷内。
//!
//! 当前枚举方式为目录遍历（directory-walk），USN/MFT 增量索引尚未接入，
//! 因此索引统计中的 `method` 会如实标注，不做「已使用 MFT」的虚假声明。

use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use std::fs;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::scan::{
    allocated_size, extension_of, is_reparse_point, millis, next_task_id, ScanControl, ScanRegistry,
};

const INSERT_BATCH: usize = 1000;
const MAX_ERRORS: usize = 30;
const DEFAULT_LIMIT: u32 = 200;
const MAX_LIMIT: u32 = 500;
const METHOD_WALK: &str = "directory-walk";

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

fn database_path(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))?;
    Ok(base.join("fluidsearch.db"))
}

fn open_database(path: &Path) -> Result<Connection, String> {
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

fn search_impl(conn: &Connection, query: &str, limit: u32) -> SearchResponse {
    let started = Instant::now();
    let limit = limit.clamp(1, MAX_LIMIT);
    let trimmed = query.trim();
    let indexed = get_meta(conn, "built_ms").is_some();
    if trimmed.is_empty() {
        return SearchResponse {
            query: query.to_string(),
            elapsed_ms: started.elapsed().as_millis() as u64,
            total: 0,
            limit,
            indexed,
            hits: Vec::new(),
        };
    }

    let escaped = escape_like(&trimmed.to_lowercase());
    let contains = format!("%{escaped}%");
    let prefix = format!("{escaped}%");

    let total: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM files WHERE name_lower LIKE ?1 ESCAPE '\\'",
            params![contains],
            |row| row.get(0),
        )
        .unwrap_or(0);

    let mut hits: Vec<SearchHit> = Vec::new();
    if let Ok(mut statement) = conn.prepare(
        "SELECT path, name, ext, size, allocated, created_ms, modified_ms, is_dir, volume, parent
         FROM files
         WHERE name_lower LIKE ?1 ESCAPE '\\'
         ORDER BY
           CASE
             WHEN name_lower = ?2 THEN 0
             WHEN name_lower LIKE ?3 ESCAPE '\\' THEN 1
             ELSE 2
           END,
           is_dir DESC,
           modified_ms DESC
         LIMIT ?4",
    ) {
        let rows = statement.query_map(
            params![contains, escaped, prefix, limit as i64],
            |row| {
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
            },
        );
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
pub fn index_build(
    app: AppHandle,
    registry: State<'_, ScanRegistry>,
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
    let thread_registry = registry.inner().clone();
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
        thread_registry.remove(&thread_id);
    });

    Ok(task_id)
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
pub fn index_stats(app: AppHandle) -> Result<IndexStats, String> {
    let path = database_path(&app)?;
    collect_stats(&path)
}

#[tauri::command]
pub fn search_files(
    app: AppHandle,
    query: String,
    limit: Option<u32>,
) -> Result<SearchResponse, String> {
    let path = database_path(&app)?;
    let limit = limit.unwrap_or(DEFAULT_LIMIT);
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
    Ok(search_impl(&conn, &query, limit))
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

        let response = search_impl(&conn, "q3", 50);
        assert_eq!(response.total, 1);
        assert!(response.indexed);
        assert_eq!(response.hits[0].name, "Q3-Report.pdf");
        assert!(!response.hits[0].is_dir);
        assert_eq!(response.hits[0].size_bytes, 512);

        // 目录名同样可检索，且「包含匹配」会同时命中报告目录
        let dir_response = search_impl(&conn, "EMPTY", 50);
        assert_eq!(dir_response.total, 1);
        assert!(dir_response.hits[0].is_dir);
        assert_eq!(search_impl(&conn, "report", 50).total, 2);

        // 通配符按字面量处理，不会匹配全部记录
        assert_eq!(search_impl(&conn, "%", 50).total, 0);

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
}
