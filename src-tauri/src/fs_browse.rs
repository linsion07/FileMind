//! 只读目录浏览：返回单个目录的直接子项元数据。
//!
//! 安全策略：
//! - 只读取一层目录，不递归任何子目录。
//! - 使用 `symlink_metadata`，不跟随符号链接与目录联接点。
//! - 只读取元数据，不修改、不删除任何文件。

use serde::Serialize;
use std::fs;
use std::os::windows::fs::MetadataExt;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x10;
const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryInfo {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
    pub modified_ms: u64,
    pub is_reparse: bool,
}

fn millis(time: std::io::Result<SystemTime>) -> u64 {
    time.ok()
        .and_then(|value| value.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

#[tauri::command]
pub async fn list_directory(path: String) -> Result<Vec<DirEntryInfo>, String> {
    // 磁盘繁忙（例如正在分析盘）时读取目录可能明显变慢，放到阻塞线程池执行
    tauri::async_runtime::spawn_blocking(move || list_directory_inner(path))
        .await
        .map_err(|error| format!("读取目录失败：{error}"))?
}

fn list_directory_inner(path: String) -> Result<Vec<DirEntryInfo>, String> {
    let root = PathBuf::from(&path);
    let reader = fs::read_dir(&root).map_err(|error| format!("无法读取目录：{error}"))?;

    let mut entries = Vec::new();
    for entry in reader.flatten() {
        let entry_path = entry.path();
        let metadata = match fs::symlink_metadata(&entry_path) {
            Ok(value) => value,
            Err(_) => continue,
        };
        let attributes = metadata.file_attributes();
        let is_reparse = attributes & FILE_ATTRIBUTE_REPARSE_POINT != 0;
        let is_dir = metadata.is_dir() || attributes & FILE_ATTRIBUTE_DIRECTORY != 0;
        entries.push(DirEntryInfo {
            name: entry_path
                .file_name()
                .map(|value| value.to_string_lossy().into_owned())
                .unwrap_or_default(),
            path: entry_path.to_string_lossy().into_owned(),
            is_dir,
            size_bytes: if is_dir { 0 } else { metadata.len() },
            modified_ms: millis(metadata.modified()),
            is_reparse,
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}
