//! 真实磁盘枚举：卷标、盘符、文件系统、容量与设备类型。
//!
//! 仅调用只读的 Win32 API，不进行任何写入或清理操作。

use serde::Serialize;
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use winapi::um::fileapi::{
    CreateFileW, GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW,
    OPEN_EXISTING,
};
use winapi::um::handleapi::{CloseHandle, INVALID_HANDLE_VALUE};
use winapi::um::ioapiset::DeviceIoControl;
use winapi::um::winbase::{
    DRIVE_CDROM, DRIVE_FIXED, DRIVE_NO_ROOT_DIR, DRIVE_RAMDISK, DRIVE_REMOTE, DRIVE_REMOVABLE,
    DRIVE_UNKNOWN,
};
use winapi::um::winnt::{FILE_SHARE_READ, FILE_SHARE_WRITE, HANDLE, ULARGE_INTEGER};

/// IOCTL_STORAGE_QUERY_PROPERTY
const IOCTL_STORAGE_QUERY_PROPERTY: u32 = 0x0002_D140;
const STORAGE_DEVICE_PROPERTY: u32 = 0;
const STORAGE_DEVICE_SEEK_PENALTY_PROPERTY: u32 = 7;
/// FILE_READ_ATTRIBUTES：普通权限即可读取卷的设备属性
const FILE_READ_ATTRIBUTES: u32 = 0x0000_0080;

#[repr(C)]
struct StoragePropertyQuery {
    property_id: u32,
    query_type: u32,
    additional: [u8; 1],
}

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
    /// nvme / sata / usb / scsi / virtual / network / unknown
    pub bus_type: String,
    /// ssd / hdd / removable / optical / network / unknown
    pub media_type: String,
    pub file_system: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub used_bytes: u64,
    pub ready: bool,
    pub connected: bool,
    pub removable: bool,
}

/// 通过 DeviceIoControl 读取硬件总线类型与「寻道惩罚」标记，失败一律返回 unknown。
fn query_device(letter: char) -> Option<(u32, Option<bool>, bool)> {
    let device: Vec<u16> = format!("\\\\.\\{letter}:")
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let handle: HANDLE = unsafe {
        CreateFileW(
            device.as_ptr(),
            FILE_READ_ATTRIBUTES,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            std::ptr::null_mut(),
            OPEN_EXISTING,
            0,
            std::ptr::null_mut(),
        )
    };
    let handle = if handle == INVALID_HANDLE_VALUE || handle.is_null() {
        // 部分网络/虚拟卷不允许 GENERIC_READ，退回零访问权限再尝试一次
        unsafe {
            CreateFileW(
                device.as_ptr(),
                0,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                std::ptr::null_mut(),
                OPEN_EXISTING,
                0,
                std::ptr::null_mut(),
            )
        }
    } else {
        handle
    };
    if handle == INVALID_HANDLE_VALUE || handle.is_null() {
        return None;
    }

    let mut output = [0u8; 1024];
    let mut returned: u32 = 0;

    let mut query = StoragePropertyQuery {
        property_id: STORAGE_DEVICE_PROPERTY,
        query_type: 0,
        additional: [0],
    };
    let mut bus = 0u32;
    let mut removable = false;
    let ok = unsafe {
        DeviceIoControl(
            handle,
            IOCTL_STORAGE_QUERY_PROPERTY,
            &mut query as *mut StoragePropertyQuery as *mut _,
            std::mem::size_of::<StoragePropertyQuery>() as u32,
            output.as_mut_ptr() as *mut _,
            output.len() as u32,
            &mut returned,
            std::ptr::null_mut(),
        )
    } != 0;
    if ok && returned >= 32 {
        bus = u32::from_le_bytes([output[28], output[29], output[30], output[31]]);
        removable = output[10] != 0;
    }

    let mut seek_query = StoragePropertyQuery {
        property_id: STORAGE_DEVICE_SEEK_PENALTY_PROPERTY,
        query_type: 0,
        additional: [0],
    };
    let mut seek_output = [0u8; 32];
    let mut seek_returned: u32 = 0;
    let seek_ok = unsafe {
        DeviceIoControl(
            handle,
            IOCTL_STORAGE_QUERY_PROPERTY,
            &mut seek_query as *mut StoragePropertyQuery as *mut _,
            std::mem::size_of::<StoragePropertyQuery>() as u32,
            seek_output.as_mut_ptr() as *mut _,
            seek_output.len() as u32,
            &mut seek_returned,
            std::ptr::null_mut(),
        )
    } != 0;

    unsafe {
        CloseHandle(handle);
    }

    if !ok {
        // 非管理员运行或卷不允许属性查询时返回 None，界面显示「介质未知」，不做任何猜测
        return None;
    }
    let seek_penalty = if seek_ok && seek_returned >= 9 {
        Some(seek_output[8] != 0)
    } else {
        None
    };
    Some((bus, seek_penalty, removable))
}

fn bus_label(bus: u32) -> &'static str {
    match bus {
        1 | 2 => "scsi",
        3 | 11 => "sata",
        7 => "usb",
        10 => "sas",
        13 => "mmc",
        14 | 15 => "virtual",
        17 => "nvme",
        _ => "unknown",
    }
}

fn media_label(bus: &str, seek_penalty: Option<bool>, removable: bool, drive_type: u32) -> &'static str {
    match drive_type {
        DRIVE_REMOTE => "network",
        DRIVE_CDROM => "optical",
        DRIVE_REMOVABLE => "removable",
        _ => {
            if bus == "usb" || removable {
                "removable"
            } else if bus == "nvme" || seek_penalty == Some(false) {
                "ssd"
            } else if seek_penalty == Some(true) {
                "hdd"
            } else {
                "unknown"
            }
        }
    }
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
        let (bus_type, media_type) = if drive_type == DRIVE_REMOTE {
            ("network".to_string(), "network".to_string())
        } else {
            match query_device(letter) {
                Some((bus, seek_penalty, removable_device)) => {
                    let bus_type = bus_label(bus);
                    (
                        bus_type.to_string(),
                        media_label(bus_type, seek_penalty, removable_device, drive_type).to_string(),
                    )
                }
                None => (
                    "unknown".to_string(),
                    media_label("unknown", None, false, drive_type).to_string(),
                ),
            }
        };
        volumes.push(VolumeInfo {
            id: format!("{letter}:"),
            name,
            mount,
            kind: kind_label(drive_type).to_string(),
            bus_type,
            media_type,
            file_system,
            total_bytes: total,
            free_bytes: free_to_caller,
            used_bytes: used,
            ready,
            connected: ready,
            removable: drive_type == DRIVE_REMOVABLE,
        });
    }

    volumes
}

#[tauri::command]
pub async fn list_volumes() -> Vec<VolumeInfo> {
    // 卷枚举包含设备属性 IOCTL 与网络 / 光驱查询，可能阻塞较长时间，
    // 必须放到阻塞线程池，避免卡住窗口主线程导致「未响应」。
    tauri::async_runtime::spawn_blocking(collect_volumes)
        .await
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn volumes_report_bus_and_media_types() {
        let volumes = collect_volumes();
        assert!(!volumes.is_empty(), "至少应枚举到一个可用卷");
        for volume in &volumes {
            assert!(!volume.bus_type.is_empty(), "{} 缺少总线类型", volume.id);
            assert!(!volume.media_type.is_empty(), "{} 缺少介质类型", volume.id);
            assert!(
                volume.used_bytes <= volume.total_bytes,
                "{} 已用容量不应超过总容量",
                volume.id
            );
        }
    }
}
