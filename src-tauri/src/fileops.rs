//! 真实文件操作：打开、资源管理器定位、重命名、新建目录、复制与移动。
//!
//! 安全策略（与 AGENTS.md / docs/security.md 保持一致）：
//! - 所有写操作只作用于用户显式选择的位置，并经过路径安全校验；
//! - 拒绝盘符根目录、Windows / Program Files / ProgramData、回收站、卷信息目录；
//! - 不跟随符号链接与目录联接点：复制与移动遇到重解析点直接拒绝；
//! - 不提供永久删除接口，删除统一交由 `cleanup::cleanup_trash_paths` 移入可恢复隔离区。

use serde::Serialize;
use std::ffi::OsStr;
use std::fs;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use winapi::um::shellapi::ShellExecuteW;

const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
const SW_SHOWNORMAL: i32 = 1;
const INVALID_NAME_CHARS: &[char] = &['<', '>', ':', '"', '/', '\\', '|', '?', '*'];

/// 系统与程序目录：任何写操作都默认拒绝。
const RESTRICTED_COMPONENTS: &[&str] = &[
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

fn wide(value: &str) -> Vec<u16> {
    OsStr::new(value)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

fn is_reparse(meta: &fs::Metadata) -> bool {
    meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 || meta.file_type().is_symlink()
}

fn normalize_lower(path: &str) -> String {
    let mut text = path.replace('/', "\\").to_lowercase();
    while text.ends_with('\\') && text.len() > 2 {
        text.pop();
    }
    text
}

/// 拒绝空路径、相对路径、`..` 跳转、盘符根目录与系统目录。
fn guard(path: &str) -> Result<PathBuf, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("路径为空".to_string());
    }
    let bytes = trimmed.as_bytes();
    let absolute = bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/');
    if !absolute {
        return Err("只支持本机驱动器上的绝对路径".to_string());
    }
    let normalized = normalize_lower(trimmed);
    if normalized.len() <= 2 {
        return Err("不允许直接操作驱动器根目录".to_string());
    }
    let components: Vec<String> = normalized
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
        .any(|part| RESTRICTED_COMPONENTS.contains(&part.as_str()))
    {
        return Err("该路径位于受保护的系统或程序目录内".to_string());
    }
    for variable in ["SYSTEMROOT", "WINDIR", "PROGRAMFILES", "PROGRAMW6432", "PROGRAMDATA"] {
        if let Some(root) = std::env::var_os(variable) {
            let root = normalize_lower(&root.to_string_lossy());
            if !root.is_empty() && (normalized == root || normalized.starts_with(&format!("{root}\\"))) {
                return Err("该路径位于受保护的系统目录内".to_string());
            }
        }
    }
    Ok(PathBuf::from(trimmed))
}

/// 校验用户输入的单层名称，不允许包含分隔符或非法字符。
fn guard_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("名称不能为空".to_string());
    }
    if trimmed == "." || trimmed == ".." {
        return Err("名称不合法".to_string());
    }
    if trimmed.chars().any(|ch| INVALID_NAME_CHARS.contains(&ch) || ch.is_control()) {
        return Err("名称包含非法字符".to_string());
    }
    if trimmed.chars().count() > 120 {
        return Err("名称过长".to_string());
    }
    if trimmed.ends_with('.') {
        return Err("名称不能以点结尾".to_string());
    }
    Ok(trimmed.to_string())
}

fn friendly(error: &std::io::Error) -> String {
    match error.raw_os_error() {
        Some(2) | Some(3) => "文件已不存在".to_string(),
        Some(5) => "访问被拒绝（权限校验未通过）".to_string(),
        Some(32) => "文件正被其他程序占用".to_string(),
        Some(80) | Some(183) => "目标位置已存在同名项".to_string(),
        Some(112) => "磁盘空间不足".to_string(),
        Some(206) => "路径过长".to_string(),
        _ => format!("操作失败（错误代码 {:?}）", error.raw_os_error()),
    }
}

/// 递归复制，返回复制的字节数；遇到重解析点直接拒绝，避免跟随联接点。
fn copy_tree(from: &Path, to: &Path) -> Result<u64, String> {
    let meta = fs::symlink_metadata(from).map_err(|error| friendly(&error))?;
    if is_reparse(&meta) {
        return Err("符号链接与目录联接点不参与复制".to_string());
    }
    if meta.is_dir() {
        fs::create_dir_all(to).map_err(|error| friendly(&error))?;
        let mut bytes = 0u64;
        let reader = fs::read_dir(from).map_err(|error| friendly(&error))?;
        for entry in reader.flatten() {
            let child_from = entry.path();
            let name = match child_from.file_name() {
                Some(value) => value.to_os_string(),
                None => continue,
            };
            bytes = bytes.saturating_add(copy_tree(&child_from, &to.join(name))?);
        }
        Ok(bytes)
    } else if meta.is_file() {
        let copied = fs::copy(from, to).map_err(|error| friendly(&error))?;
        Ok(copied)
    } else {
        Err("不支持的文件类型".to_string())
    }
}

fn remove_tree(path: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(path).map_err(|error| friendly(&error))?;
    if is_reparse(&meta) {
        return Err("符号链接与目录联接点不会被删除".to_string());
    }
    if meta.is_dir() {
        let reader = fs::read_dir(path).map_err(|error| friendly(&error))?;
        for entry in reader.flatten() {
            remove_tree(&entry.path())?;
        }
        fs::remove_dir(path).map_err(|error| friendly(&error))
    } else {
        fs::remove_file(path).map_err(|error| friendly(&error))
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TransferFailure {
    pub path: String,
    pub reason: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TransferReport {
    pub succeeded: u64,
    pub failed: u64,
    pub bytes: u64,
    pub failures: Vec<TransferFailure>,
}

#[tauri::command]
pub async fn open_path(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || open_path_sync(path))
        .await
        .map_err(|error| format!("打开文件失败：{error}"))?
}

fn open_path_sync(path: String) -> Result<(), String> {
    let target = guard(&path)?;
    if !target.exists() {
        return Err("文件已不存在".to_string());
    }
    let verb = wide("open");
    let file = wide(&target.to_string_lossy());
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            file.as_ptr(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize <= 32 {
        return Err("系统默认应用无法打开该文件".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn reveal_path(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || reveal_path_sync(path))
        .await
        .map_err(|error| format!("定位文件失败：{error}"))?
}

fn reveal_path_sync(path: String) -> Result<(), String> {
    let target = guard(&path)?;
    if !target.exists() {
        return Err("文件已不存在".to_string());
    }
    let verb = wide("open");
    let explorer = wide("explorer.exe");
    let params = wide(&format!("/select,\"{}\"", target.to_string_lossy()));
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            explorer.as_ptr(),
            params.as_ptr(),
            std::ptr::null_mut(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize <= 32 {
        return Err("无法在资源管理器中定位该文件".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn rename_entry(path: String, new_name: String) -> Result<String, String> {
    let source = guard(&path)?;
    let name = guard_name(&new_name)?;
    let parent = source
        .parent()
        .ok_or_else(|| "无法定位父目录".to_string())?;
    let target = parent.join(&name);
    if target == source {
        return Ok(source.to_string_lossy().into_owned());
    }
    if target.exists() {
        return Err("目标位置已存在同名项".to_string());
    }
    fs::rename(&source, &target).map_err(|error| friendly(&error))?;
    Ok(target.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn create_folder(parent: String, name: String) -> Result<String, String> {
    let dir = guard(&parent)?;
    if !dir.is_dir() {
        return Err("目标位置不是有效目录".to_string());
    }
    let name = guard_name(&name)?;
    let target = dir.join(&name);
    if target.exists() {
        return Err("当前目录已存在同名文件夹".to_string());
    }
    fs::create_dir(&target).map_err(|error| friendly(&error))?;
    Ok(target.to_string_lossy().into_owned())
}

fn transfer(paths: &[String], target_dir: &str, moving: bool) -> Result<TransferReport, String> {
    let dir = guard(target_dir)?;
    if !dir.is_dir() {
        return Err("目标位置不是有效目录".to_string());
    }
    if paths.is_empty() {
        return Err("没有选中任何项目".to_string());
    }
    if paths.len() > 500 {
        return Err("单次最多处理 500 项".to_string());
    }

    let mut report = TransferReport {
        succeeded: 0,
        failed: 0,
        bytes: 0,
        failures: Vec::new(),
    };

    for raw in paths {
        let source = match guard(raw) {
            Ok(value) => value,
            Err(reason) => {
                report.failed += 1;
                report.failures.push(TransferFailure {
                    path: raw.clone(),
                    reason,
                });
                continue;
            }
        };
        let name = match source.file_name() {
            Some(value) => value.to_os_string(),
            None => {
                report.failed += 1;
                report.failures.push(TransferFailure {
                    path: raw.clone(),
                    reason: "无法读取名称".to_string(),
                });
                continue;
            }
        };
        let target = dir.join(&name);
        if target == source {
            report.failed += 1;
            report.failures.push(TransferFailure {
                path: raw.clone(),
                reason: "目标位置与源位置相同".to_string(),
            });
            continue;
        }
        if target.exists() {
            report.failed += 1;
            report.failures.push(TransferFailure {
                path: raw.clone(),
                reason: "目标位置已存在同名项".to_string(),
            });
            continue;
        }

        let result = if moving {
            match fs::rename(&source, &target) {
                Ok(()) => Ok(0u64),
                // 跨卷移动：先完整复制，再删除源
                Err(error) if error.raw_os_error() == Some(17) || error.raw_os_error() == Some(1) => {
                    copy_tree(&source, &target).and_then(|bytes| {
                        remove_tree(&source).map_err(|reason| {
                            format!("已复制到目标位置，但删除源失败：{reason}")
                        })?;
                        Ok(bytes)
                    })
                }
                Err(error) => Err(friendly(&error)),
            }
        } else {
            copy_tree(&source, &target)
        };

        match result {
            Ok(bytes) => {
                report.succeeded += 1;
                report.bytes = report.bytes.saturating_add(bytes);
            }
            Err(reason) => {
                report.failed += 1;
                if report.failures.len() < 100 {
                    report.failures.push(TransferFailure {
                        path: raw.clone(),
                        reason,
                    });
                }
            }
        }
    }

    Ok(report)
}

#[tauri::command]
pub async fn copy_entries(paths: Vec<String>, target_dir: String) -> Result<TransferReport, String> {
    tauri::async_runtime::spawn_blocking(move || transfer(&paths, &target_dir, false))
        .await
        .map_err(|error| format!("复制失败：{error}"))?
}

#[tauri::command]
pub async fn move_entries(paths: Vec<String>, target_dir: String) -> Result<TransferReport, String> {
    tauri::async_runtime::spawn_blocking(move || transfer(&paths, &target_dir, true))
        .await
        .map_err(|error| format!("移动失败：{error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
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
            .join(format!("FileMindFileOpsTest-{tag}-{}-{seq}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).expect("创建临时测试目录");
        root
    }

    #[test]
    fn guard_rejects_system_and_relative_paths() {
        let local = std::env::var("LOCALAPPDATA").expect("LOCALAPPDATA");
        assert!(guard("").is_err());
        assert!(guard("relative\\path").is_err());
        assert!(guard("C:\\").is_err());
        assert!(guard("C:\\Windows\\Temp").is_err());
        assert!(guard("C:\\Program Files\\App\\a.txt").is_err());
        assert!(guard(&format!("{local}\\..\\Windows\\x")).is_err());
        assert!(guard(&format!("{local}\\Temp\\FileMind\\a.txt")).is_ok());
    }

    #[test]
    fn guard_name_rejects_separators_and_dots() {
        assert!(guard_name("").is_err());
        assert!(guard_name("..").is_err());
        assert!(guard_name("a/b").is_err());
        assert!(guard_name("a:b").is_err());
        assert!(guard_name("正常名称.txt").is_ok());
    }

    #[test]
    fn copy_and_move_roundtrip_in_temp_dir() {
        let root = test_root("transfer");
        let source_dir = root.join("source");
        fs::create_dir_all(source_dir.join("nested")).expect("创建源目录");
        fs::write(source_dir.join("a.txt"), b"hello").expect("写入文件");
        fs::write(source_dir.join("nested").join("b.bin"), [3u8; 32]).expect("写入子文件");

        let copy_target = root.join("copied");
        fs::create_dir_all(&copy_target).expect("创建复制目标");
        let report = transfer(
            &[source_dir.to_string_lossy().into_owned()],
            &copy_target.to_string_lossy(),
            false,
        )
        .expect("复制目录");
        assert_eq!(report.succeeded, 1);
        assert_eq!(report.bytes, 37);
        assert!(copy_target.join("source").join("nested").join("b.bin").exists());
        assert!(source_dir.exists(), "复制不得删除源");

        let move_target = root.join("moved");
        fs::create_dir_all(&move_target).expect("创建移动目标");
        let report = transfer(
            &[source_dir.to_string_lossy().into_owned()],
            &move_target.to_string_lossy(),
            true,
        )
        .expect("移动目录");
        assert_eq!(report.succeeded, 1);
        assert!(!source_dir.exists(), "移动后源应消失");
        assert!(move_target.join("source").join("a.txt").exists());

        let _ = fs::remove_dir_all(&root);
    }
}
