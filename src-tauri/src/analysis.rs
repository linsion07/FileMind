//! 真实空间分析：单次只读遍历，聚合顶层子项、文件类别、目录深度与大文件。
//!
//! 与扫描一致的安全策略：
//! - 不跟随任何重解析点（符号链接、目录联接点）。
//! - 只读取元数据，不修改任何文件。
//! - 硬链接按文件标识去重，同一份数据只统计一次；稀疏/压缩文件用实际分配大小修正。
//! - 权限不足的路径记录后跳过，不中断整体分析。

use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};
use winapi::um::fileapi::{CreateFileW, GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, OPEN_EXISTING};
use winapi::um::handleapi::{CloseHandle, INVALID_HANDLE_VALUE};
use winapi::um::winbase::{FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT};
use winapi::um::winnt::{FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE};

use crate::scan::{
    allocated_size, extension_of, is_reparse_point, millis, next_task_id, FileEntry, ScanControl,
    ScanError, ScanProgress, ScanRegistry,
};

const MAX_ERRORS: usize = 50;
const LARGEST_LIMIT: usize = 100;
const CHILD_LIMIT: usize = 60;
const UNCLASSIFIED_LIMIT: usize = 50;
const OTHER_CHILD_NAME: &str = "其他（合并显示）";

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzeChild {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub bytes: u64,
    pub allocated_bytes: u64,
    pub files: u64,
    pub dirs: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CategoryStat {
    pub id: String,
    pub bytes: u64,
    pub allocated_bytes: u64,
    pub files: u64,
    pub top_extensions: Vec<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DepthStat {
    pub depth: u32,
    pub bytes: u64,
    pub files: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzeResult {
    pub task_id: String,
    pub root: String,
    pub total_bytes: u64,
    pub allocated_bytes: u64,
    pub file_count: u64,
    pub dir_count: u64,
    pub elapsed_ms: u64,
    pub cancelled: bool,
    pub errors: Vec<ScanError>,
    pub children: Vec<AnalyzeChild>,
    pub categories: Vec<CategoryStat>,
    pub depths: Vec<DepthStat>,
    pub largest: Vec<FileEntry>,
    pub unclassified: Vec<FileEntry>,
    /// 硬链接去重后避免重复统计的字节数
    pub hardlink_saved_bytes: u64,
    /// 被识别为重复硬链接而跳过计数的文件数
    pub hardlink_skipped: u64,
}

/// 本地分类规则：仅按真实扩展名归类，不做内容猜测。
fn category_of(extension: &str) -> &'static str {
    match extension {
        "jpg" | "jpeg" | "png" | "gif" | "bmp" | "webp" | "svg" | "ico" | "tif" | "tiff"
        | "heic" | "heif" | "raw" | "cr2" | "nef" | "psd" | "ai" => "image",
        "mp4" | "mkv" | "avi" | "mov" | "wmv" | "flv" | "webm" | "m4v" | "mpg" | "mpeg"
        | "rmvb" | "rm" | "3gp" | "m2ts" => "video",
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "m4a" | "wma" | "ape" | "opus" | "mid" => "audio",
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "md" | "rtf"
        | "csv" | "odt" | "ods" | "odp" | "epub" | "mobi" | "pages" | "numbers" => "document",
        "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "iso" | "cab" | "tgz" => "archive",
        "rs" | "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "py" | "java" | "kt" | "c" | "cc"
        | "cpp" | "h" | "hpp" | "cs" | "go" | "rb" | "php" | "html" | "htm" | "css" | "scss"
        | "less" | "json" | "xml" | "yml" | "yaml" | "toml" | "ini" | "sh" | "ps1" | "bat"
        | "sql" | "vue" | "svelte" | "lua" | "dart" | "swift" => "code",
        "exe" | "msi" | "msix" | "appx" | "apk" | "dmg" | "pkg" | "deb" | "rpm" => "installer",
        "ttf" | "otf" | "woff" | "woff2" | "eot" => "font",
        "db" | "sqlite" | "sqlite3" | "mdb" | "accdb" | "dbf" => "database",
        "dll" | "sys" | "lib" | "so" | "dylib" | "pdb" | "bin" | "dat" | "obj" | "o" => "binary",
        _ => "other",
    }
}

/// 读取文件唯一标识与硬链接数；失败时返回 None 并按普通文件统计。
fn file_identity(path: &Path) -> Option<(u32, u64, u32)> {
    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        let handle = CreateFileW(
            wide.as_ptr(),
            0,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            std::ptr::null_mut(),
            OPEN_EXISTING,
            FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT,
            std::ptr::null_mut(),
        );
        if handle == INVALID_HANDLE_VALUE {
            return None;
        }
        let mut info: BY_HANDLE_FILE_INFORMATION = std::mem::zeroed();
        let ok = GetFileInformationByHandle(handle, &mut info);
        CloseHandle(handle);
        if ok == 0 {
            return None;
        }
        let index = ((info.nFileIndexHigh as u64) << 32) | info.nFileIndexLow as u64;
        Some((info.dwVolumeSerialNumber, index, info.nNumberOfLinks))
    }
}

struct DirFrame {
    path: PathBuf,
    /// 顶层子项名称；根目录为空
    top: String,
    /// 当前目录深度，根目录为 0
    depth: u32,
}

fn analyze_tree(
    root: &Path,
    task_id: &str,
    control: &ScanControl,
    mut on_progress: impl FnMut(ScanProgress),
) -> AnalyzeResult {
    let started = Instant::now();
    let root_text = root.to_string_lossy().into_owned();
    let mut stack: Vec<DirFrame> = vec![DirFrame {
        path: root.to_path_buf(),
        top: String::new(),
        depth: 0,
    }];

    let mut children: HashMap<String, AnalyzeChild> = HashMap::new();
    let mut depths: HashMap<u32, (u64, u64)> = HashMap::new();
    let mut categories: HashMap<&'static str, (u64, u64, u64)> = HashMap::new();
    let mut category_exts: HashMap<&'static str, HashMap<String, (u64, u64)>> = HashMap::new();
    let mut largest: Vec<FileEntry> = Vec::new();
    let mut unclassified: Vec<FileEntry> = Vec::new();
    let mut hardlink_seen: HashSet<(u32, u64)> = HashSet::new();

    let mut hardlink_saved_bytes: u64 = 0;
    let mut hardlink_skipped: u64 = 0;
    let mut file_count: u64 = 0;
    let mut dir_count: u64 = 0;
    let mut total_bytes: u64 = 0;
    let mut allocated_bytes: u64 = 0;
    let mut errors: Vec<ScanError> = Vec::new();
    let mut cancelled = false;
    let mut last_emit = Instant::now();

    while let Some(frame) = stack.pop() {
        if !control.wait() {
            cancelled = true;
            break;
        }
        dir_count += 1;

        if !frame.top.is_empty() {
            let bucket = children
                .entry(frame.top.clone())
                .or_insert_with(|| AnalyzeChild {
                    name: frame.top.clone(),
                    path: root.join(&frame.top).to_string_lossy().into_owned(),
                    is_dir: true,
                    bytes: 0,
                    allocated_bytes: 0,
                    files: 0,
                    dirs: 0,
                });
            bucket.dirs += 1;
        }

        let entries = match fs::read_dir(&frame.path) {
            Ok(value) => value,
            Err(error) => {
                if errors.len() < MAX_ERRORS {
                    errors.push(ScanError {
                        path: frame.path.to_string_lossy().into_owned(),
                        message: error.to_string(),
                    });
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
                        errors.push(ScanError {
                            path: frame.path.to_string_lossy().into_owned(),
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

            let name = path
                .file_name()
                .map(|value| value.to_string_lossy().into_owned())
                .unwrap_or_default();
            let depth = frame.depth + 1;
            let top = if frame.top.is_empty() {
                name.clone()
            } else {
                frame.top.clone()
            };

            if metadata.is_dir() {
                stack.push(DirFrame {
                    path,
                    top,
                    depth,
                });
                continue;
            }
            if !metadata.is_file() {
                continue;
            }

            let size = metadata.len();
            let allocated = allocated_size(&path).unwrap_or(size);

            // 硬链接去重：同一份数据只统计一次，但仍计入文件数量
            let mut counts_bytes = true;
            if let Some((serial, index, links)) = file_identity(&path) {
                if links > 1 && !hardlink_seen.insert((serial, index)) {
                    counts_bytes = false;
                    hardlink_skipped += 1;
                    hardlink_saved_bytes = hardlink_saved_bytes.saturating_add(size);
                }
            }

            file_count += 1;

            let bucket = children.entry(top.clone()).or_insert_with(|| AnalyzeChild {
                name: top.clone(),
                path: root.join(&top).to_string_lossy().into_owned(),
                is_dir: depth > 1,
                bytes: 0,
                allocated_bytes: 0,
                files: 0,
                dirs: 0,
            });
            bucket.files += 1;

            let extension = extension_of(&path);
            let category = category_of(&extension);

            if counts_bytes {
                total_bytes = total_bytes.saturating_add(size);
                allocated_bytes = allocated_bytes.saturating_add(allocated);
                bucket.bytes = bucket.bytes.saturating_add(size);
                bucket.allocated_bytes = bucket.allocated_bytes.saturating_add(allocated);

                let depth_bucket = depths.entry(depth.min(8)).or_insert((0, 0));
                depth_bucket.0 = depth_bucket.0.saturating_add(size);
                depth_bucket.1 += 1;

                let stat = categories.entry(category).or_insert((0, 0, 0));
                stat.0 = stat.0.saturating_add(size);
                stat.1 = stat.1.saturating_add(allocated);
                stat.2 += 1;

                let ext_bucket = category_exts
                    .entry(category)
                    .or_default()
                    .entry(extension.clone())
                    .or_insert((0, 0));
                ext_bucket.0 = ext_bucket.0.saturating_add(size);
                ext_bucket.1 += 1;
            }

            let file_entry = FileEntry {
                name: name.clone(),
                path: path.to_string_lossy().into_owned(),
                size_bytes: size,
                allocated_bytes: allocated,
                extension: extension.clone(),
                created_ms: millis(metadata.created()),
                modified_ms: millis(metadata.modified()),
            };

            largest.push(file_entry.clone());
            if largest.len() >= LARGEST_LIMIT * 4 {
                largest.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
                largest.truncate(LARGEST_LIMIT * 2);
            }

            if category == "other" && size > 0 {
                unclassified.push(file_entry);
                if unclassified.len() >= UNCLASSIFIED_LIMIT * 4 {
                    unclassified.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
                    unclassified.truncate(UNCLASSIFIED_LIMIT * 2);
                }
            }

            if last_emit.elapsed() >= Duration::from_millis(150) {
                on_progress(ScanProgress {
                    task_id: task_id.to_string(),
                    root: root_text.clone(),
                    scanned_files: file_count,
                    scanned_dirs: dir_count,
                    total_bytes,
                    allocated_bytes,
                    current_path: path.to_string_lossy().into_owned(),
                    errors: errors.len() as u64,
                    paused: control.paused_now(),
                });
                last_emit = Instant::now();
            }
        }

        if cancelled {
            break;
        }
    }

    // 顶层子项：按占用排序，超出上限的合并为「其他」，保证树图总和与总量一致
    let mut child_list: Vec<AnalyzeChild> = children.into_values().collect();
    child_list.sort_by(|a, b| b.bytes.cmp(&a.bytes));
    if child_list.len() > CHILD_LIMIT {
        let rest = child_list.split_off(CHILD_LIMIT);
        let mut merged = AnalyzeChild {
            name: OTHER_CHILD_NAME.to_string(),
            path: String::new(),
            is_dir: true,
            bytes: 0,
            allocated_bytes: 0,
            files: 0,
            dirs: 0,
        };
        for item in rest {
            merged.bytes = merged.bytes.saturating_add(item.bytes);
            merged.allocated_bytes = merged.allocated_bytes.saturating_add(item.allocated_bytes);
            merged.files += item.files;
            merged.dirs += item.dirs;
        }
        child_list.push(merged);
    }

    let mut category_list: Vec<CategoryStat> = categories
        .into_iter()
        .map(|(id, (bytes, allocated, files))| {
            let mut extensions: Vec<(String, u64)> = category_exts
                .remove(id)
                .map(|map| map.into_iter().map(|(ext, (size, _))| (ext, size)).collect())
                .unwrap_or_default();
            extensions.sort_by(|a, b| b.1.cmp(&a.1));
            CategoryStat {
                id: id.to_string(),
                bytes,
                allocated_bytes: allocated,
                files,
                top_extensions: extensions.into_iter().take(5).map(|(ext, _)| ext).collect(),
            }
        })
        .collect();
    category_list.sort_by(|a, b| b.bytes.cmp(&a.bytes));

    let mut depth_list: Vec<DepthStat> = depths
        .into_iter()
        .map(|(depth, (bytes, files))| DepthStat {
            depth,
            bytes,
            files,
        })
        .collect();
    depth_list.sort_by_key(|item| item.depth);

    largest.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    largest.truncate(LARGEST_LIMIT);
    unclassified.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    unclassified.truncate(UNCLASSIFIED_LIMIT);

    let result = AnalyzeResult {
        task_id: task_id.to_string(),
        root: root_text.clone(),
        total_bytes,
        allocated_bytes,
        file_count,
        dir_count,
        elapsed_ms: started.elapsed().as_millis() as u64,
        cancelled,
        errors,
        children: child_list,
        categories: category_list,
        depths: depth_list,
        largest,
        unclassified,
        hardlink_saved_bytes,
        hardlink_skipped,
    };

    on_progress(ScanProgress {
        task_id: task_id.to_string(),
        root: root_text,
        scanned_files: file_count,
        scanned_dirs: dir_count,
        total_bytes,
        allocated_bytes,
        current_path: String::new(),
        errors: result.errors.len() as u64,
        paused: false,
    });

    result
}

#[tauri::command]
pub async fn analyze_directory(
    app: AppHandle,
    registry: State<'_, ScanRegistry>,
    root: String,
) -> Result<String, String> {
    let registry = registry.inner().clone();
    tauri::async_runtime::spawn_blocking(move || analyze_directory_sync(app, registry, root))
        .await
        .map_err(|error| format!("无法开始分析：{error}"))?
}

fn analyze_directory_sync(
    app: AppHandle,
    registry: ScanRegistry,
    root: String,
) -> Result<String, String> {
    let path = PathBuf::from(&root);
    let metadata = fs::metadata(&path).map_err(|error| format!("无法读取目录：{error}"))?;
    if !metadata.is_dir() {
        return Err("分析目标不是目录".to_string());
    }

    let task_id = next_task_id("analysis");
    let control = ScanControl::new();
    registry.insert(task_id.clone(), control.clone());

    let thread_app = app.clone();
    let thread_id = task_id.clone();
    let thread_registry = registry.clone();
    std::thread::spawn(move || {
        let result = analyze_tree(&path, &thread_id, &control, |value| {
            let _ = thread_app.emit("analysis://progress", &value);
        });
        let _ = thread_app.emit("analysis://done", &result);
        thread_registry.remove(&thread_id);
    });

    Ok(task_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn temp_root(tag: &str) -> PathBuf {
        let base = std::env::var("LOCALAPPDATA").unwrap_or_else(|_| "C:\\Temp".to_string());
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|value| value.as_millis())
            .unwrap_or(0);
        let path = PathBuf::from(base)
            .join("Temp")
            .join(format!("FileMindAnalysisTest-{tag}-{unique}"));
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
    fn analyze_aggregates_children_categories_and_hardlinks() {
        let root = temp_root("aggregate");
        write_file(&root.join("notes").join("readme.md"), 100);
        write_file(&root.join("notes").join("manual.pdf"), 300);
        write_file(&root.join("media").join("photo.jpg"), 200);
        write_file(&root.join("root.txt"), 50);
        fs::hard_link(
            root.join("media").join("photo.jpg"),
            root.join("media").join("photo-copy.jpg"),
        )
        .unwrap();

        let result = analyze_tree(&root, "analysis-test", &ScanControl::new(), |_| {});

        assert_eq!(result.total_bytes, 650, "硬链接副本不应重复计入占用");
        assert_eq!(result.file_count, 5);
        assert!(result.hardlink_skipped >= 1);
        assert_eq!(result.dir_count, 3);

        let media = result
            .children
            .iter()
            .find(|item| item.name == "media")
            .expect("media 应出现在顶层子项");
        assert_eq!(media.bytes, 200);
        assert_eq!(media.files, 2);
        assert!(media.is_dir);

        let document = result
            .categories
            .iter()
            .find(|item| item.id == "document")
            .expect("txt / md / pdf 应归类为文档");
        assert_eq!(document.files, 3);
        assert_eq!(document.bytes, 450);

        let image = result
            .categories
            .iter()
            .find(|item| item.id == "image")
            .expect("jpg 应归类为图片");
        assert_eq!(image.bytes, 200);

        assert_eq!(result.depths.iter().map(|item| item.depth).max(), Some(2));
        assert!(result.errors.is_empty());

        fs::remove_dir_all(&root).ok();
    }

    /// 性能实测（默认忽略，手动执行）：`cargo test --lib -- --ignored measure_analysis`
    ///
    /// 在 `%LOCALAPPDATA%\Temp\FileMindAnalysisTest-perf-*` 下生成 3000 个 128 B 文件，
    /// 实测本机目录分析的遍历吞吐；结束后删除临时目录。文档中的数字必须来自该测试输出。
    #[test]
    #[ignore = "性能实测，手动执行"]
    fn measure_analysis_throughput() {
        let root = temp_root("perf");
        let files: usize = 3000;
        for index in 0..files {
            let dir = root.join(format!("dir-{:02}", index % 30));
            write_file(&dir.join(format!("file-{index:05}.bin")), 128);
        }

        let started = std::time::Instant::now();
        let result = analyze_tree(&root, "perf", &ScanControl::new(), |_| {});
        let elapsed = started.elapsed();
        let ms = elapsed.as_secs_f64() * 1000.0;
        println!(
            "analysis perf: files={} dirs={} elapsed={:.1}ms per_file={:.3}ms files_per_sec={:.0}",
            result.file_count,
            result.dir_count,
            ms,
            ms / result.file_count.max(1) as f64,
            result.file_count as f64 / elapsed.as_secs_f64(),
        );
        assert_eq!(result.file_count as usize, files);

        fs::remove_dir_all(&root).ok();
    }
}
