//! 真实磁盘枚举：卷标、盘符、文件系统、容量与设备类型。
//!
//! 仅调用只读的 Win32 API，不进行任何写入或清理操作。

use serde::Serialize;
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use winapi::um::fileapi::{
    GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW,
};
use winapi::um::winbase::{
    DRIVE_CDROM, DRIVE_FIXED, DRIVE_NO_ROOT_DIR, DRIVE_RAMDISK, DRIVE_REMOTE, DRIVE_REMOVABLE,
    DRIVE_UNKNOWN,
};
use winapi::um::winnt::ULARGE_INTEGER;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct VolumeInfo {
    /// 盘符，如 `C:`
    pub id: String,
    /// 展示名称：优先卷标，否则使用设备类型描述
    pub name: String,
    /// 挂载路径，如 `C:\`
    pub mount: String,
    /// local / external / network / cdrom / ram / unknown
    pub kind: String,
    pub file_system: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub used_bytes: u64,
    pub ready: bool,
    pub removable: bool,
}

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}

fn read_wide(buffer: &[u16]) -> String {
    let end = buffer.iter().position(|c| *c == 0).unwrap_or(buffer.len());
    OsString::from_wide(&buffer[..end])
        .to_string_lossy()
        .into_owned()
}

fn kind_label(drive_type: u32) -> &'static str {
    match drive_type {
        DRIVE_FIXED => "local",
        DRIVE_REMOVABLE => "external",
        DRIVE_REMOTE => "network",
        DRIVE_CDROM => "cdrom",
        DRIVE_RAMDISK => "ram",
        _ => "unknown",
    }
}

fn default_name(drive_type: u32, letter: char) -> String {
    match drive_type {
        DRIVE_FIXED => format!("本地磁盘 ({letter}:)"),
        DRIVE_REMOVABLE => format!("可移动磁盘 ({letter}:)"),
        DRIVE_REMOTE => format!("网络驱动器 ({letter}:)"),
        DRIVE_CDROM => format!("光盘驱动器 ({letter}:)"),
        DRIVE_RAMDISK => format!("内存盘 ({letter}:)"),
        _ => format!("存储设备 ({letter}:)"),
    }
}

/// 枚举当前系统可见的所有逻辑卷并读取只读容量信息。
pub fn collect_volumes() -> Vec<VolumeInfo> {
    let mut volumes = Vec::new();
    let mask = unsafe { GetLogicalDrives() };

    for index in 0..26u32 {
        if mask & (1 << index) == 0 {
            continue;
        }
        let letter = (b'A' + index as u8) as char;
        let mount = format!("{letter}:\\");
        let root = wide(&mount);
        let drive_type = unsafe { GetDriveTypeW(root.as_ptr()) };
        if drive_type == DRIVE_NO_ROOT_DIR || drive_type == DRIVE_UNKNOWN {
            continue;
        }

        let mut free_to_caller: u64 = 0;
        let mut total: u64 = 0;
        let mut total_free: u64 = 0;
        let ready = unsafe {
            GetDiskFreeSpaceExW(
                root.as_ptr(),
                &mut free_to_caller as *mut u64 as *mut ULARGE_INTEGER,
                &mut total as *mut u64 as *mut ULARGE_INTEGER,
                &mut total_free as *mut u64 as *mut ULARGE_INTEGER,
            )
        } != 0;

        let mut label = [0u16; 261];
        let mut fs_name = [0u16; 261];
        let mut serial = 0u32;
        let mut max_component = 0u32;
        let mut flags = 0u32;
        let has_info = unsafe {
            GetVolumeInformationW(
                root.as_ptr(),
                label.as_mut_ptr(),
                label.len() as u32,
                &mut serial,
                &mut max_component,
                &mut flags,
                fs_name.as_mut_ptr(),
                fs_name.len() as u32,
            )
        } != 0;

        let volume_label = if has_info { read_wide(&label) } else { String::new() };
        let file_system = if has_info { read_wide(&fs_name) } else { String::new() };
        let name = if volume_label.trim().is_empty() {
            default_name(drive_type, letter)
        } else {
            volume_label
        };

        let used = total.saturating_sub(total_free);
        volumes.push(VolumeInfo {
            id: format!("{letter}:"),
            name,
            mount,
            kind: kind_label(drive_type).to_string(),
            file_system,
            total_bytes: total,
            free_bytes: free_to_caller,
            used_bytes: used,
            ready,
            removable: drive_type == DRIVE_REMOVABLE,
        });
    }

    volumes
}

#[tauri::command]
pub fn list_volumes() -> Vec<VolumeInfo> {
    collect_volumes()
}
