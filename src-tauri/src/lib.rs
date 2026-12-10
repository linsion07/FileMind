mod disks;
mod fs_browse;
mod scan;

use scan::ScanRegistry;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(ScanRegistry::default())
        .invoke_handler(tauri::generate_handler![
            disks::list_volumes,
            fs_browse::list_directory,
            scan::start_scan,
            scan::set_scan_paused,
            scan::cancel_scan
        ])
        .run(tauri::generate_context!())
        .expect("error while running FileMind");
}
