//! 只读重复文件识别：先按体积分组预筛，再对同体积候选计算 SHA-256 内容指纹。
//!
//! 安全策略：
//! - 全程只读：只读取元数据与文件内容，不移动、不删除任何文件。
//! - 不跟随重解析点，跳过回收站与卷信息目录，避免循环与无效读取。
//! - 体积为 0 的文件与小于阈值（默认 1 MiB）的文件不参与比对。
//! - 分组结果只做展示与建议保留项，删除必须走 `cleanup_trash_paths` 的隔离链路。

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

use crate::scan::{
    allocated_size, is_reparse_point, millis, next_task_id, ScanControl, ScanError, ScanRegistry,
};

const MAX_ERRORS: usize = 50;
const GROUP_LIMIT: usize = 300;
const FILES_PER_GROUP_LIMIT: usize = 50;
const CHUNK_BYTES: usize = 1024 * 1024;
const DEFAULT_MIN_SIZE: u64 = 1024 * 1024;
const SKIPPED_DIRS: &[&str] = &["$recycle.bin", "system volume information"];

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateFile {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub allocated_bytes: u64,
    pub modified_ms: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    /// 内容指纹（SHA-256 十六进制），仅用于本地比对，不上传
    pub hash: String,
    pub size_bytes: u64,
    pub count: u64,
    /// 保留一份后，其余副本的磁盘占用总和（移入隔离区后才会释放）
    pub wasted_bytes: u64,
    pub files: Vec<DuplicateFile>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DuplicatesProgress {
    pub task_id: String,
    pub root: String,
    pub scanned_files: u64,
    pub candidate_files: u64,
    pub total_hashes: u64,
    pub hashed_files: u64,
    pub hashed_bytes: u64,
    pub groups_found: u64,
    pub wasted_bytes: u64,
    pub current_path: String,
    pub errors: u64,
    pub paused: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DuplicatesReport {
    pub task_id: String,
    pub root: String,
    pub min_size: u64,
    pub scanned_files: u64,
    pub candidate_files: u64,
    pub total_hashes: u64,
    pub hashed_files: u64,
    pub hashed_bytes: u64,
    pub group_count: u64,
    pub duplicate_count: u64,
    pub wasted_bytes: u64,
    pub elapsed_ms: u64,
    pub cancelled: bool,
    pub truncated: bool,
    pub errors: Vec<ScanError>,
    pub groups: Vec<DuplicateGroup>,
}

fn hex_digest(digest: &[u8]) -> String {
    let mut text = String::with_capacity(digest.len() * 2);
    for byte in digest {
        text.push_str(&format!("{byte:02x}"));
    }
    text
}

fn hash_file(path: &Path, control: &ScanControl) -> Result<String, String> {
    let mut file = File::open(path).map_err(|error| error.to_string())?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; CHUNK_BYTES];
    loop {
        if !control.wait() {
            return Err("已取消".to_string());
        }
        let read = file.read(&mut buffer).map_err(|error| error.to_string())?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hex_digest(&hasher.finalize()))
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// 遍历目录，收集体积不小于阈值的文件，按体积分组。
fn collect_by_size(
    root: &Path,
    min_size: u64,
    control: &ScanControl,
    errors: &mut Vec<ScanError>,
    on_progress: &mut impl FnMut(u64, String),
) -> (HashMap<u64, Vec<PathBuf>>, u64) {
    let mut buckets: HashMap<u64, Vec<PathBuf>> = HashMap::new();
    let mut stack: Vec<PathBuf> = vec![root.to_path_buf()];
    let mut scanned: u64 = 0;

    while let Some(dir) = stack.pop() {
        if !control.wait() {
            break;
        }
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
            if !control.wait() {
                return (buckets, scanned);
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

            if is_reparse_point(&path, metadata.file_attributes()) {
                continue;
            }

            if metadata.is_dir() {
                let name = file_name(&path).to_lowercase();
                if SKIPPED_DIRS.contains(&name.as_str()) {
                    continue;
                }
                stack.push(path);
                continue;
            }
            if !metadata.is_file() {
                continue;
            }

            let size = metadata.len();
            if size < min_size.max(1) {
                continue;
            }
            scanned += 1;
            buckets.entry(size).or_default().push(path.clone());
            if scanned % 512 == 0 {
                on_progress(scanned, path.to_string_lossy().into_owned());
            }
        }
    }

    (buckets, scanned)
}

fn analyze_duplicates(
    root: &Path,
    task_id: &str,
    min_size: u64,
    control: &ScanControl,
    mut on_progress: impl FnMut(DuplicatesProgress),
) -> DuplicatesReport {
    let started = Instant::now();
    let root_text = root.to_string_lossy().into_owned();
    let threshold = min_size.max(1);
    let mut errors: Vec<ScanError> = Vec::new();
    let mut last_emit = Instant::now();
    let mut emitted_scanned: u64 = 0;

    let (buckets, scanned_files) = {
        let mut tick = |scanned: u64, current: String| {
            emitted_scanned = scanned;
            if last_emit.elapsed() >= Duration::from_millis(150) {
                on_progress(DuplicatesProgress {
                    task_id: task_id.to_string(),
                    root: root_text.clone(),
                    scanned_files: scanned,
                    candidate_files: 0,
                    total_hashes: 0,
                    hashed_files: 0,
                    hashed_bytes: 0,
                    groups_found: 0,
                    wasted_bytes: 0,
                    current_path: current,
                    errors: 0,
                    paused: control.paused_now(),
                });
                last_emit = Instant::now();
            }
        };
        collect_by_size(root, threshold, control, &mut errors, &mut tick)
    };

    // 只保留体积相同的文件多于一个的分组，其余文件不可能有重复副本
    let mut candidates: Vec<(u64, Vec<PathBuf>)> = buckets
        .into_iter()
        .filter(|(_, paths)| paths.len() > 1)
        .collect();
    candidates.sort_by(|a, b| a.0.cmp(&b.0));

    let candidate_files: u64 = candidates.iter().map(|(_, paths)| paths.len() as u64).sum();
    let total_hashes = candidate_files;

    let mut hashed_files: u64 = 0;
    let mut hashed_bytes: u64 = 0;
    let mut groups: Vec<DuplicateGroup> = Vec::new();
    let mut cancelled = false;

    'outer: for (size, paths) in &candidates {
        let mut by_hash: HashMap<String, Vec<DuplicateFile>> = HashMap::new();
        for path in paths {
            if !control.wait() {
                cancelled = true;
                break 'outer;
            }
            let metadata = match fs::metadata(path) {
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
            let digest = match hash_file(path, control) {
                Ok(value) => value,
                Err(reason) => {
                    if reason == "已取消" {
                        cancelled = true;
                        break 'outer;
                    }
                    if errors.len() < MAX_ERRORS {
                        errors.push(ScanError {
                            path: path.to_string_lossy().into_owned(),
                            message: reason,
                        });
                    }
                    continue;
                }
            };
            hashed_files += 1;
            hashed_bytes = hashed_bytes.saturating_add(*size);
            by_hash.entry(digest).or_default().push(DuplicateFile {
                path: path.to_string_lossy().into_owned(),
                name: file_name(path),
                size_bytes: *size,
                allocated_bytes: allocated_size(path).unwrap_or(*size),
                modified_ms: millis(metadata.modified()),
            });

            if last_emit.elapsed() >= Duration::from_millis(150) {
                on_progress(DuplicatesProgress {
                    task_id: task_id.to_string(),
                    root: root_text.clone(),
                    scanned_files: emitted_scanned.max(scanned_files),
                    candidate_files,
                    total_hashes,
                    hashed_files,
                    hashed_bytes,
                    groups_found: groups.len() as u64,
                    wasted_bytes: groups.iter().map(|item| item.wasted_bytes).sum(),
                    current_path: path.to_string_lossy().into_owned(),
                    errors: errors.len() as u64,
                    paused: control.paused_now(),
                });
                last_emit = Instant::now();
            }
        }

        for (hash, mut files) in by_hash {
            if files.len() < 2 {
                continue;
            }
            // 建议保留修改时间最早的一份，其余副本计入可回收空间
            files.sort_by_key(|item| item.modified_ms);
            let allocated: Vec<u64> = files.iter().map(|item| item.allocated_bytes).collect();
            let wasted_bytes: u64 = allocated.iter().skip(1).sum();
            let count = files.len() as u64;
            let duplicated: Vec<DuplicateFile> = if files.len() > FILES_PER_GROUP_LIMIT {
                files.into_iter().take(FILES_PER_GROUP_LIMIT).collect()
            } else {
                files
            };
            groups.push(DuplicateGroup {
                hash,
                size_bytes: *size,
                count,
                wasted_bytes,
                files: duplicated,
            });
        }
    }

    let mut truncated = false;
    groups.sort_by(|a, b| b.wasted_bytes.cmp(&a.wasted_bytes));
    if groups.len() > GROUP_LIMIT {
        groups.truncate(GROUP_LIMIT);
        truncated = true;
    }

    let group_count = groups.iter().filter(|item| item.count > 1).count() as u64;
    let duplicate_count: u64 = groups.iter().map(|item| item.count - 1).sum();
    let wasted_bytes: u64 = groups.iter().map(|item| item.wasted_bytes).sum();

    let report = DuplicatesReport {
        task_id: task_id.to_string(),
        root: root_text.clone(),
        min_size: threshold,
        scanned_files: scanned_files.max(emitted_scanned),
        candidate_files,
        total_hashes,
        hashed_files,
        hashed_bytes,
        group_count,
        duplicate_count,
        wasted_bytes,
        elapsed_ms: started.elapsed().as_millis() as u64,
        cancelled,
        truncated,
        errors,
        groups,
    };

    on_progress(DuplicatesProgress {
        task_id: task_id.to_string(),
        root: root_text,
        scanned_files: report.scanned_files,
        candidate_files,
        total_hashes,
        hashed_files,
        hashed_bytes,
        groups_found: group_count,
        wasted_bytes,
        current_path: String::new(),
        errors: report.errors.len() as u64,
        paused: false,
    });

    report
}

#[tauri::command]
pub async fn duplicates_scan(
    app: AppHandle,
    registry: State<'_, ScanRegistry>,
    root: String,
    min_size: Option<u64>,
) -> Result<String, String> {
    let registry = registry.inner().clone();
    tauri::async_runtime::spawn_blocking(move || duplicates_scan_sync(app, registry, root, min_size))
        .await
        .map_err(|error| format!("无法开始重复文件识别：{error}"))?
}

fn duplicates_scan_sync(
    app: AppHandle,
    registry: ScanRegistry,
    root: String,
    min_size: Option<u64>,
) -> Result<String, String> {
    let path = PathBuf::from(&root);
    let metadata = fs::metadata(&path).map_err(|error| format!("无法读取目录：{error}"))?;
    if !metadata.is_dir() {
        return Err("重复文件识别目标不是目录".to_string());
    }

    let task_id = next_task_id("duplicates");
    let control = ScanControl::new();
    registry.insert(task_id.clone(), control.clone());

    let thread_app = app.clone();
    let thread_id = task_id.clone();
    let thread_registry = registry.clone();
    let threshold = min_size.unwrap_or(DEFAULT_MIN_SIZE).max(1);
    std::thread::spawn(move || {
        let result = analyze_duplicates(&path, &thread_id, threshold, &control, |value| {
            let _ = thread_app.emit("duplicates://progress", &value);
        });
        let _ = thread_app.emit("duplicates://done", &result);
        thread_registry.remove(&thread_id);
    });

    Ok(task_id)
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
        let path = base
            .join("Temp")
            .join(format!("FileMindDuplicatesTest-{tag}-{}", seq));
        fs::create_dir_all(&path).unwrap();
        path
    }

    fn write_file(path: &Path, bytes: &[u8]) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        let mut file = File::create(path).unwrap();
        file.write_all(bytes).unwrap();
    }

    #[test]
    fn groups_identical_content_only() {
        let root = test_root("group");
        let payload = vec![b'a'; 2000];
        write_file(&root.join("dup").join("a.bin"), &payload);
        write_file(&root.join("dup").join("b.bin"), &payload);
        write_file(&root.join("dup").join("sub").join("c.bin"), &payload);
        // 同体积但内容不同，不应归入同一组
        write_file(&root.join("other").join("x.bin"), &vec![b'x'; 2000]);
        write_file(&root.join("other").join("y.bin"), &vec![b'y'; 2000]);
        // 空文件与小于阈值的文件不参与比对
        write_file(&root.join("empty-1.bin"), b"");
        write_file(&root.join("empty-2.bin"), b"");
        write_file(&root.join("tiny-1.bin"), b"ab");
        write_file(&root.join("tiny-2.bin"), b"ab");

        let report = analyze_duplicates(&root, "duplicates-test", 1024, &ScanControl::new(), |_| {});

        assert_eq!(report.group_count, 1, "只有内容完全一致的三个文件应形成一组");
        assert_eq!(report.duplicate_count, 2);
        let group = &report.groups[0];
        assert_eq!(group.count, 3);
        assert_eq!(group.size_bytes, 2000);
        assert_eq!(group.files.len(), 3);
        let expected_wasted: u64 = group.files.iter().skip(1).map(|item| item.allocated_bytes).sum();
        assert_eq!(group.wasted_bytes, expected_wasted);
        assert!(group.hash.len() == 64, "SHA-256 指纹应为 64 位十六进制");
        assert!(report.errors.is_empty());

        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn reports_empty_when_no_candidates() {
        let root = test_root("empty");
        write_file(&root.join("only.bin"), &vec![b'z'; 4096]);

        let report = analyze_duplicates(&root, "duplicates-test", 1, &ScanControl::new(), |_| {});

        assert_eq!(report.group_count, 0);
        assert_eq!(report.wasted_bytes, 0);
        assert_eq!(report.scanned_files, 1);
        assert_eq!(report.candidate_files, 0);
        assert!(!report.cancelled);

        fs::remove_dir_all(&root).ok();
    }

    /// 性能实测（默认忽略，手动执行）：`cargo test --lib -- --ignored measure_duplicates`
    ///
    /// 在 `%LOCALAPPDATA%\Temp\FileMindDuplicatesTest-perf-*` 生成 40 组 × 3 份 1 MiB 文件，
    /// 实测本机 SHA-256 内容指纹吞吐；结束后删除临时目录。
    #[test]
    #[ignore = "性能实测，手动执行"]
    fn measure_duplicate_hashing_throughput() {
        let root = test_root("perf");
        let base: Vec<u8> = (0..(1024 * 1024)).map(|index| (index % 251) as u8).collect();
        for group in 0..40u8 {
            let mut payload = base.clone();
            payload[0] = group;
            for copy in 0..3 {
                write_file(&root.join(format!("g{group:02}-{copy}.bin")), &payload);
            }
        }

        let started = std::time::Instant::now();
        let report = analyze_duplicates(&root, "perf", 1024 * 1024, &ScanControl::new(), |_| {});
        let elapsed = started.elapsed();
        let seconds = elapsed.as_secs_f64();
        println!(
            "duplicates perf: groups={} hashed_files={} hashed_bytes={} elapsed={:.1}ms throughput={:.1}MiB/s",
            report.group_count,
            report.hashed_files,
            report.hashed_bytes,
            seconds * 1000.0,
            report.hashed_bytes as f64 / (1024.0 * 1024.0) / seconds,
        );
        assert_eq!(report.group_count, 40);
        assert_eq!(report.duplicate_count, 80);

        fs::remove_dir_all(&root).ok();
    }
}
