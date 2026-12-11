//! Alt+Space 全局浮窗：注册系统热键并在需要时显示 / 隐藏一个独立无边框窗口。
//!
//! 约束：
//! - 浮窗只是主界面之外的第二个窗口，复用同一份前端代码（`index.html?window=quick`），
//!   不修改主窗口布局与路由。
//! - 热键线程只做「显示 / 隐藏」与事件通知，不发起任何文件操作。
//! - 浮窗默认隐藏，失焦或按 Esc 立即隐藏；关闭请求被拦截为隐藏，避免窗口被销毁后热键失效。
//! - 热键被其他程序占用时不静默失败：状态通过 `quick_status` 命令暴露给界面。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;

use serde::Serialize;
use tauri::{
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use winapi::shared::minwindef::UINT;
use winapi::um::errhandlingapi::GetLastError;
use winapi::um::winuser::{
    GetMessageW, RegisterHotKey, UnregisterHotKey, MOD_ALT, MOD_NOREPEAT, MSG, VK_SPACE, WM_HOTKEY,
};

const QUICK_LABEL: &str = "quick";
const HOTKEY_ID: i32 = 0xF11E;
const HOTKEY_LABEL: &str = "Alt+Space";
const QUICK_WIDTH: f64 = 760.0;
const QUICK_HEIGHT: f64 = 420.0;

#[derive(Default)]
pub struct QuickState {
    registered: AtomicBool,
    error: Mutex<Option<String>>,
}

impl QuickState {
    fn set_error(&self, message: Option<String>) {
        if let Ok(mut slot) = self.error.lock() {
            *slot = message;
        }
    }

    fn error(&self) -> Option<String> {
        self.error.lock().ok().and_then(|slot| slot.clone())
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct QuickStatus {
    pub hotkey: String,
    pub registered: bool,
    pub error: Option<String>,
}

/// 在 setup 阶段创建隐藏浮窗并注册热键；窗口复用前端资源，首次按下热键即可秒开。
pub(crate) fn setup(app: &AppHandle) {
    create_window(app);
    let handle = app.clone();
    thread::spawn(move || hotkey_loop(handle));
}

fn create_window(app: &AppHandle) {
    if app.get_webview_window(QUICK_LABEL).is_some() {
        return;
    }
    let state = app.state::<QuickState>();
    let builder = WebviewWindowBuilder::new(
        app,
        QUICK_LABEL,
        WebviewUrl::App("index.html?window=quick".into()),
    )
    .title("FileMind 快速搜索")
    .inner_size(QUICK_WIDTH, QUICK_HEIGHT)
    .decorations(false)
    .resizable(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .visible(false)
    .focused(false)
    .center();

    match builder.build() {
        Ok(window) => {
            let handle = window.clone();
            window.on_window_event(move |event| match event {
                // 关闭请求只隐藏窗口：销毁后热键就再也唤不出浮窗
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    let _ = handle.hide();
                }
                WindowEvent::Focused(false) => {
                    let _ = handle.hide();
                }
                _ => {}
            });
        }
        Err(error) => state.set_error(Some(format!("无法创建快速搜索窗口：{error}"))),
    }
}

fn toggle_quick(app: &AppHandle) {
    let Some(window) = app.get_webview_window(QUICK_LABEL) else {
        create_window(app);
        return;
    };
    if window.is_visible().unwrap_or(false) {
        let _ = window.hide();
        return;
    }
    let _ = window.show();
    let _ = window.set_focus();
    // 通知前端清空上一轮输入并聚焦输入框
    let _ = app.emit_to(QUICK_LABEL, "quick://show", ());
}

fn hotkey_loop(app: AppHandle) {
    let state = app.state::<QuickState>();
    let modifiers: UINT = (MOD_ALT | MOD_NOREPEAT) as UINT;
    let ok = unsafe {
        RegisterHotKey(
            std::ptr::null_mut(),
            HOTKEY_ID,
            modifiers,
            VK_SPACE as UINT,
        )
    };
    if ok == 0 {
        let code = unsafe { GetLastError() };
        state.registered.store(false, Ordering::SeqCst);
        state.set_error(Some(format!(
            "注册 {HOTKEY_LABEL} 失败（错误码 {code}），可能已被其他程序占用"
        )));
        return;
    }
    state.registered.store(true, Ordering::SeqCst);
    state.set_error(None);

    let mut msg: MSG = unsafe { std::mem::zeroed() };
    loop {
        let result = unsafe { GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) };
        if result <= 0 {
            break;
        }
        if msg.message == WM_HOTKEY {
            toggle_quick(&app);
        }
    }
    unsafe {
        UnregisterHotKey(std::ptr::null_mut(), HOTKEY_ID);
    }
    state.registered.store(false, Ordering::SeqCst);
}

#[tauri::command]
pub fn quick_hide(app: AppHandle) {
    if let Some(window) = app.get_webview_window(QUICK_LABEL) {
        let _ = window.hide();
    }
}

#[tauri::command]
pub fn quick_status(state: State<'_, QuickState>) -> QuickStatus {
    QuickStatus {
        hotkey: HOTKEY_LABEL.to_string(),
        registered: state.registered.load(Ordering::SeqCst),
        error: state.error(),
    }
}
