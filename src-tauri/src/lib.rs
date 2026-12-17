mod ai;
mod analysis;
mod cleanup;
mod disks;
mod duplicates;
mod fileops;
mod fs_browse;
mod quicklaunch;
mod scan;
mod search_index;

use tauri::Manager;

use ai::AiRegistry;
use quicklaunch::QuickState;
use scan::ScanRegistry;
use search_index::IndexWatchRegistry;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(ScanRegistry::default())
        .manage(AiRegistry::default())
        .manage(IndexWatchRegistry::default())
        .manage(QuickState::default())
        .setup(|app| {
            // 索引已存在时在后台恢复增量监听；读取统计较慢，不能阻塞窗口创建
            let handle = app.handle().clone();
            let registry = app.state::<IndexWatchRegistry>().inner().clone();
            std::thread::spawn(move || search_index::autostart_watch(&handle, &registry));
            cleanup::growth::start(app.handle().clone());
            // 浮窗与 Alt+Space 热键：窗口先隐藏创建，热键线程独立注册
            quicklaunch::setup(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            disks::list_volumes,
            fs_browse::list_directory,
            fileops::open_path,
            fileops::reveal_path,
            fileops::rename_entry,
            fileops::create_folder,
            fileops::copy_entries,
            fileops::move_entries,
            scan::start_scan,
            scan::set_scan_paused,
            scan::cancel_scan,
            analysis::analyze_directory,
            duplicates::duplicates_scan,
            ai::ai_list_models,
            ai::ai_test_connection,
            ai::ai_chat,
            ai::ai_cancel,
            ai::ai_new_request_id,
            ai::ai_save_credential,
            ai::ai_load_credential,
            ai::ai_delete_credential,
            ai::ai_credential_status,
            cleanup::cleanup_scan,
            cleanup::growth::cleanup_cache_growth,
            cleanup::growth::cleanup_refresh_cache_growth,
            cleanup::cleanup_plan,
            cleanup::cleanup_execute,
            cleanup::cleanup_quarantine_usage,
            cleanup::cleanup_batches,
            cleanup::cleanup_restore,
            cleanup::cleanup_purge,
            cleanup::cleanup_trash_paths,
            search_index::index_build,
            search_index::index_cancel,
            search_index::index_stats,
            search_index::search_files,
            search_index::index_watch_start,
            search_index::index_watch_stop,
            search_index::index_watch_status,
            quicklaunch::quick_hide,
            quicklaunch::quick_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running FileMind");
}
