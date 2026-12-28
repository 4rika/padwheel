use crate::actions::{self, HudToastPayload, InternalDispatch};
use crate::apps::{self, InstalledApp};
use crate::audio::{self, VolumeOverlayState};
use crate::config::{
    self, ActionConfig, ActionPreset, AppConfig, AppLanguage, BindingTarget, GamepadButton,
    HotkeySystemMode, InternalCommand, MacroRepeatMode, MacroStep, VaultKeyMeta,
};
use crate::gamepad::{self, EngineEvent, RuntimeStatus, SharedEngineState, WheelOverlayState};
use crate::icons;
use crate::keyboard::{self, KeyboardOutput, KeyboardOverlayState};
use crate::vault;
use crate::win_input;
use std::collections::HashMap;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{
    menu::{Menu, MenuItem},
    window::Color,
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
use tauri_plugin_global_shortcut::GlobalShortcutExt;

#[derive(Default)]
pub struct OverlayWindowCache {
    pub visible: bool,
    pub interactive: bool,
    pub last_rect: Option<win_input::MonitorRect>,
}

pub struct AppState {
    pub config: Arc<Mutex<AppConfig>>,
    pub engine: Arc<SharedEngineState>,
    pub registered_hotkey: Mutex<Option<String>>,
    pub record_cancel: Mutex<Option<Arc<AtomicBool>>>,
    pub wheel_kbd_stop: Mutex<Option<Arc<AtomicBool>>>,
    pub overlay_cache: Mutex<OverlayWindowCache>,
    pub active_toggle_macros: Mutex<HashMap<String, Arc<AtomicBool>>>,
    pub active_held_macros: Mutex<HashMap<GamepadButton, Arc<AtomicBool>>>,
    pub settings_drag_meta: Mutex<(usize, String)>,
    pub settings_dirty: AtomicBool,
    pub active_windows_open: AtomicBool,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsFileDragPayload {
    pub active: bool,
    pub x: f64,
    pub y: f64,
    pub count: usize,
    pub first_name: String,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsFileDropPayload {
    pub paths: Vec<String>,
    pub x: f64,
    pub y: f64,
}

pub fn emit_toast(app: &AppHandle, title: &str, message: &str, kind: &str) {
    let payload = HudToastPayload {
        id: format!(
            "{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        ),
        title: title.to_string(),
        message: message.to_string(),
        kind: kind.to_string(),
    };
    show_overlay_for_toast(app);
    let _ = app.emit("hud:toast", payload);
}

pub fn ensure_overlay_no_activate(win: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    if let Ok(hwnd) = win.hwnd() {
        win_input::set_window_no_activate(hwnd.0 as isize);
    }
}

/// Synchronizes the transparent overlay HWND on the main UI thread using cached geometry and
/// state deltas so WebView2's DirectComposition swapchain is NEVER resized, hidden, or flickered
/// during slice navigation, volume ticks, or rapid Hold-to-Release opens.
pub fn sync_overlay_surface(
    app: &AppHandle,
    wants_visible: bool,
    wants_interactive: bool,
    check_monitor: bool,
    raise_topmost: bool,
) {
    let st = app.state::<AppState>();
    let target_rect = if wants_visible && check_monitor {
        Some(win_input::get_cursor_monitor_rect())
    } else {
        None
    };

    let (need_reposition, need_show, need_hide, need_cursor_update, need_raise) = {
        let mut cache = st.overlay_cache.lock().unwrap();
        let need_reposition = match (target_rect, cache.last_rect) {
            (Some(r), Some(prev)) => r != prev,
            (Some(_), None) => true,
            _ => false,
        };
        if need_reposition {
            cache.last_rect = target_rect;
        }
        let need_show = wants_visible && !cache.visible;
        let need_hide = !wants_visible && cache.visible;
        let need_cursor_update = (wants_interactive != cache.interactive) || need_show;
        let need_raise = wants_visible && !need_show && raise_topmost;
        cache.visible = wants_visible;
        cache.interactive = wants_interactive;
        (
            need_reposition,
            need_show,
            need_hide,
            need_cursor_update,
            need_raise,
        )
    };

    if !need_reposition && !need_show && !need_hide && !need_cursor_update && !need_raise {
        return;
    }

    let app_handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(win) = app_handle.get_webview_window("overlay") else {
            return;
        };
        ensure_overlay_no_activate(&win);

        if need_reposition {
            if let Some(rect) = target_rect {
                let _ = win.set_position(PhysicalPosition::new(rect.x, rect.y));
                let _ = win.set_size(PhysicalSize::new(
                    rect.width as u32,
                    (rect.height - 1).max(480) as u32,
                ));
            }
        }

        if need_show {
            // Set WS_EX_NOACTIVATE before win.show() so Tauri/wry marks ICoreWebView2Controller
            // visible=TRUE without activating or stealing focus from foreground apps.
            ensure_overlay_no_activate(&win);
            let _ = win.show();
            let _ = win.set_always_on_top(true);
            let _ = win.set_ignore_cursor_events(!wants_interactive);
            #[cfg(target_os = "windows")]
            if let Ok(hwnd) = win.hwnd() {
                win_input::apply_overlay_styles(hwnd.0 as isize, !wants_interactive, true);
            }
        } else if need_hide {
            let _ = win.set_ignore_cursor_events(true);
            let _ = win.hide();
        } else if need_cursor_update || need_raise {
            // Toggle click-through & Z-order directly via Win32 without touching tao's cached
            // window flags (which otherwise clobber WS_EX_NOACTIVATE/WS_EX_TOOLWINDOW/WS_VISIBLE).
            #[cfg(target_os = "windows")]
            if let Ok(hwnd) = win.hwnd() {
                win_input::apply_overlay_styles(hwnd.0 as isize, !wants_interactive, need_raise);
            }
            #[cfg(not(target_os = "windows"))]
            {
                if need_cursor_update {
                    let _ = win.set_ignore_cursor_events(!wants_interactive);
                }
                if need_raise {
                    let _ = win.set_always_on_top(true);
                }
            }
        }
    });
}

fn any_interactive_overlay_open(app: &AppHandle) -> bool {
    let st = app.state::<AppState>();
    if st.active_windows_open.load(Ordering::Relaxed) {
        return true;
    }
    let m = st.engine.machine.lock().unwrap();
    m.wheel_state().open || m.keyboard_state().open || m.volume_state().open
}

pub fn warm_overlay_window(app: &AppHandle) {
    sync_overlay_surface(app, true, false, true, false);
}

pub fn hide_overlay_for_game(app: &AppHandle) {
    sync_overlay_surface(app, false, false, false, false);
}

pub fn sync_overlay_window(app: &AppHandle, wheel_state: &WheelOverlayState) {
    let st = app.state::<AppState>();
    let was_interactive = st.overlay_cache.lock().unwrap().interactive;
    win_input::set_wheel_open_key_active(wheel_state.open);
    if wheel_state.open {
        let opening_edge = !was_interactive;
        sync_overlay_surface(app, true, true, opening_edge, opening_edge);
    } else {
        let still_open = any_interactive_overlay_open(app);
        sync_overlay_surface(app, true, still_open, false, false);
    }
    let _ = app.emit("wheel:state", wheel_state.clone());
}

pub fn sync_keyboard_window(app: &AppHandle, kb_state: &KeyboardOverlayState) {
    let was_interactive = app.state::<AppState>().overlay_cache.lock().unwrap().interactive;
    if kb_state.open {
        let opening_edge = !was_interactive;
        sync_overlay_surface(app, true, true, opening_edge, opening_edge);
    } else {
        let still_open = any_interactive_overlay_open(app);
        sync_overlay_surface(app, true, still_open, false, false);
    }
    let _ = app.emit("keyboard:state", kb_state.clone());
}

pub fn sync_volume_window(app: &AppHandle, vol_state: &VolumeOverlayState) {
    let was_interactive = app.state::<AppState>().overlay_cache.lock().unwrap().interactive;
    if vol_state.open {
        let opening_edge = !was_interactive;
        sync_overlay_surface(app, true, true, opening_edge, opening_edge);
    } else {
        let still_open = any_interactive_overlay_open(app);
        sync_overlay_surface(app, true, still_open, false, false);
    }
    let _ = app.emit("volume:state", *vol_state);
}

pub fn show_overlay_for_toast(app: &AppHandle) {
    let still_open = any_interactive_overlay_open(app);
    let was_visible = app.state::<AppState>().overlay_cache.lock().unwrap().visible;
    sync_overlay_surface(app, true, still_open, !was_visible, !was_visible);
}

pub const TRAY_ID: &str = "padwheel-tray";

pub fn build_tray_menu(app: &AppHandle, lang: AppLanguage) -> tauri::Result<Menu<tauri::Wry>> {
    let (lbl_open, lbl_wheel, lbl_kb, lbl_mode, lbl_quit) = match lang {
        AppLanguage::En => (
            "Open Control Center",
            "Open Radial Wheel",
            "Open Virtual Keyboard",
            "Toggle Desktop / Game Mode",
            "Quit PadWheel",
        ),
        AppLanguage::Id => (
            "Buka Control Center",
            "Buka Radial Wheel",
            "Buka Keyboard Virtual",
            "Toggle Mode Desktop / Game",
            "Keluar PadWheel",
        ),
    };
    let item_open = MenuItem::with_id(app, "open_settings", lbl_open, true, None::<&str>)?;
    let item_wheel = MenuItem::with_id(app, "open_wheel", lbl_wheel, true, None::<&str>)?;
    let item_kb = MenuItem::with_id(app, "open_keyboard", lbl_kb, true, None::<&str>)?;
    let item_mode = MenuItem::with_id(app, "toggle_mode", lbl_mode, true, None::<&str>)?;
    let item_quit = MenuItem::with_id(app, "quit", lbl_quit, true, None::<&str>)?;
    Menu::with_items(app, &[&item_open, &item_wheel, &item_kb, &item_mode, &item_quit])
}

pub fn sync_tray_language(app: &AppHandle, lang: AppLanguage) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_tray_menu(app, lang) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

pub fn show_settings_window_at_target(
    app: &AppHandle,
    tab: Option<&str>,
    category_index: Option<usize>,
    slot_index: Option<usize>,
    sub_slot_index: Option<usize>,
) {
    let app_handle = app.clone();
    let tab_owned = tab.map(|t| t.to_string());
    let is_dark = app
        .state::<AppState>()
        .config
        .lock()
        .unwrap()
        .general
        .ui_theme
        == crate::config::UiTheme::Dark;
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_handle.get_webview_window("settings") {
            if let Some(ref t) = tab_owned {
                let _ = app_handle.emit(
                    "settings:navigate",
                    serde_json::json!({
                        "tab": t,
                        "categoryIndex": category_index,
                        "slotIndex": slot_index,
                        "subSlotIndex": sub_slot_index,
                    }),
                );
            }
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
            return;
        }
        let bg_color = if is_dark {
            Color(20, 23, 26, 255)
        } else {
            Color(232, 234, 233, 255)
        };
        let mut params = Vec::new();
        if let Some(ref t) = tab_owned {
            params.push(format!("tab={t}"));
        }
        if let Some(cat) = category_index {
            params.push(format!("cat={cat}"));
        }
        if let Some(slot) = slot_index {
            params.push(format!("slot={slot}"));
        }
        if let Some(sub) = sub_slot_index {
            params.push(format!("sub={sub}"));
        }
        let url = if params.is_empty() {
            "index.html".to_string()
        } else {
            format!("index.html?{}", params.join("&"))
        };
        let builder = WebviewWindowBuilder::new(
            &app_handle,
            "settings",
            WebviewUrl::App(url.into()),
        )
        .title("PadWheel — Control Center")
        .inner_size(1100.0, 736.0)
        .min_inner_size(940.0, 620.0)
        .center()
        .resizable(true)
        .decorations(true)
        .background_color(bg_color)
        .visible(true)
        .focused(true);

        match builder.build() {
            Ok(win) => {
                if let Some(icon) = app_handle.default_window_icon() {
                    let _ = win.set_icon(icon.clone());
                }
                let _ = win.show();
                let _ = win.set_focus();
            }
            Err(e) => {
                eprintln!("[PadWheel] Failed to open settings window: {e}");
            }
        }
    });
}

pub fn show_settings_window_at(app: &AppHandle, tab: Option<&str>, category_index: Option<usize>) {
    show_settings_window_at_target(app, tab, category_index, None, None);
}

pub fn show_settings_window(app: &AppHandle) {
    show_settings_window_at(app, None, None);
}

pub fn handle_settings_drag_drop(app: &AppHandle, event: &tauri::DragDropEvent) {
    let st = app.state::<AppState>();
    let scale = app
        .get_webview_window("settings")
        .and_then(|w| w.scale_factor().ok())
        .unwrap_or(1.0)
        .max(0.5);

    match event {
        tauri::DragDropEvent::Enter { paths, position } => {
            let first_name = paths
                .first()
                .and_then(|p| p.file_name())
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_string();
            let count = paths.len();
            *st.settings_drag_meta.lock().unwrap() = (count, first_name.clone());
            let _ = app.emit(
                "settings:file-drag",
                SettingsFileDragPayload {
                    active: true,
                    x: position.x / scale,
                    y: position.y / scale,
                    count,
                    first_name,
                },
            );
        }
        tauri::DragDropEvent::Over { position } => {
            let (count, first_name) = st.settings_drag_meta.lock().unwrap().clone();
            let _ = app.emit(
                "settings:file-drag",
                SettingsFileDragPayload {
                    active: true,
                    x: position.x / scale,
                    y: position.y / scale,
                    count: count.max(1),
                    first_name,
                },
            );
        }
        tauri::DragDropEvent::Leave => {
            *st.settings_drag_meta.lock().unwrap() = (0, String::new());
            let _ = app.emit(
                "settings:file-drag",
                SettingsFileDragPayload {
                    active: false,
                    x: 0.0,
                    y: 0.0,
                    count: 0,
                    first_name: String::new(),
                },
            );
        }
        tauri::DragDropEvent::Drop { paths, position } => {
            *st.settings_drag_meta.lock().unwrap() = (0, String::new());
            let _ = app.emit(
                "settings:file-drag",
                SettingsFileDragPayload {
                    active: false,
                    x: 0.0,
                    y: 0.0,
                    count: 0,
                    first_name: String::new(),
                },
            );
            let path_strings: Vec<String> = paths
                .iter()
                .map(|p| p.to_string_lossy().to_string())
                .filter(|s| !s.trim().is_empty())
                .collect();
            if path_strings.is_empty() {
                return;
            }
            let _ = app.emit(
                "settings:file-drop",
                SettingsFileDropPayload {
                    paths: path_strings,
                    x: position.x / scale,
                    y: position.y / scale,
                },
            );
        }
        _ => {}
    }
}

fn build_preset_from_dropped_path(raw_path: &str, idx_seed: usize) -> ActionPreset {
    let trimmed = raw_path.trim().trim_matches('"').to_string();
    let p = std::path::Path::new(&trimmed);
    let is_dir = p.is_dir();
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let raw_name = p
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Shortcut")
        .to_string();
    let stem = p
        .file_stem()
        .and_then(|n| n.to_str())
        .unwrap_or(&raw_name)
        .to_string();

    let (label, subtitle, icon, custom_icon, action) = if is_dir {
        (
            raw_name,
            trimmed.clone(),
            "FolderOpen".to_string(),
            None,
            ActionConfig::OpenFolder {
                path: trimmed.clone(),
            },
        )
    } else if matches!(
        ext.as_str(),
        "exe" | "lnk" | "url" | "bat" | "cmd" | "ps1" | "py" | "pyw"
    ) {
        let extracted = icons::extract_app_icon_data_url(&trimmed);
        (
            stem,
            trimmed.clone(),
            "AppWindow".to_string(),
            extracted,
            ActionConfig::RunAppScript {
                path: trimmed.clone(),
                args: String::new(),
                working_dir: String::new(),
                hide_console: true,
            },
        )
    } else {
        let extracted = icons::extract_app_icon_data_url(&trimmed);
        (
            raw_name,
            trimmed.clone(),
            "FileText".to_string(),
            extracted,
            ActionConfig::RunAppScript {
                path: trimmed.clone(),
                args: String::new(),
                working_dir: String::new(),
                hide_console: true,
            },
        )
    };

    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    ActionPreset {
        id: format!("preset-drop-{now_ms}-{idx_seed}"),
        label,
        subtitle,
        icon,
        custom_icon_data_url: custom_icon,
        group: "apps".to_string(),
        action,
    }
}

#[tauri::command]
pub async fn inspect_dropped_paths(paths: Vec<String>) -> Result<Vec<ActionPreset>, String> {
    if paths.is_empty() {
        return Ok(Vec::new());
    }
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .iter()
            .take(12)
            .enumerate()
            .filter(|(_, p)| !p.trim().is_empty())
            .map(|(i, p)| build_preset_from_dropped_path(p, i))
            .collect()
    })
    .await
    .map_err(|e| format!("Failed to inspect dropped files: {e}"))
}

pub fn register_global_wheel_hotkey(app: &AppHandle, state: &AppState, hotkey: &str) {
    // Clean up any legacy RegisterHotKey shortcut so our zero-leak WH_KEYBOARD_LL hook
    // owns the shortcut exclusively (swallowing BOTH key-down AND key-up so YouTube/apps
    // never receive leaked Space/Enter/Esc/Tab key-up events!).
    let mut reg_guard = state.registered_hotkey.lock().unwrap();
    if let Some(prev) = reg_guard.take() {
        let _ = app.global_shortcut().unregister(prev.as_str());
    }

    let app_for_keys = app.clone();
    win_input::ensure_global_keyboard_hook(move |action| {
        let st = app_for_keys.state::<AppState>();
        let cfg = st.config.lock().unwrap().clone();
        let evs = match action {
            win_input::WheelKeyAction::ToggleWheel => {
                let cursor_anchor = win_input::get_cursor_monitor_fraction();
                st.engine
                    .machine
                    .lock()
                    .unwrap()
                    .toggle_wheel_at(&cfg, Some(cursor_anchor))
            }
            win_input::WheelKeyAction::NextCategory => {
                st.engine.machine.lock().unwrap().cycle_wheel_category(1, &cfg)
            }
            win_input::WheelKeyAction::PrevCategory => {
                st.engine.machine.lock().unwrap().cycle_wheel_category(-1, &cfg)
            }
            win_input::WheelKeyAction::StepNext => {
                st.engine.machine.lock().unwrap().step_wheel_selection(1, &cfg)
            }
            win_input::WheelKeyAction::StepPrev => {
                st.engine.machine.lock().unwrap().step_wheel_selection(-1, &cfg)
            }
            win_input::WheelKeyAction::Confirm => {
                st.engine.machine.lock().unwrap().activate_or_confirm_wheel(&cfg)
            }
            win_input::WheelKeyAction::CloseWheel => {
                let mut m = st.engine.machine.lock().unwrap();
                if m.pending_confirm.is_none() && m.active_group_slot.is_some() {
                    m.exit_group_slot()
                } else {
                    m.close_wheel()
                }
            }
        };
        if !evs.is_empty() {
            let idx = st.engine.latest_snapshot.lock().unwrap().controller_index;
            dispatch_engine_events(&app_for_keys, evs, idx);
        }
    });

    win_input::set_global_wheel_hotkey(hotkey);
    let trimmed = hotkey.trim();
    if !trimmed.is_empty() {
        *reg_guard = Some(trimmed.to_string());
    }
}

fn spawn_repeat_macro_loop(
    app: AppHandle,
    label: String,
    steps: Vec<MacroStep>,
    keys: String,
    delay_ms: u64,
    cfg: AppConfig,
    cancel: Arc<AtomicBool>,
    toggle_key: Option<String>,
) {
    let lang = cfg.general.language;
    tauri::async_runtime::spawn(async move {
        // Brief yield so overlay hides and focus returns to target app
        if actions::cancellable_sleep(60, Some(&cancel)).await {
            return;
        }
        let app_for_toast = app.clone();
        let toast_cb = move |title: &str, msg: &str, kind: &str| {
            emit_toast(&app_for_toast, title, msg, kind);
        };
        let loop_gap = delay_ms.max(25);
        while !cancel.load(Ordering::Relaxed) && !win_input::is_escape_pressed() {
            if let Err(err) = actions::execute_macro_pass(
                &steps,
                &keys,
                delay_ms,
                &cfg,
                &toast_cb,
                Some(&cancel),
                0,
            )
            .await
            {
                emit_toast(
                    &app,
                    if label.is_empty() { "Macro" } else { &label },
                    &err,
                    "error",
                );
                break;
            }
            if actions::cancellable_sleep(loop_gap, Some(&cancel)).await {
                break;
            }
        }
        if let Some(tkey) = toggle_key {
            let st = app.state::<AppState>();
            let was_active = st
                .active_toggle_macros
                .lock()
                .map(|mut map| {
                    if let Some(curr) = map.get(&tkey) {
                        if Arc::ptr_eq(curr, &cancel) {
                            map.remove(&tkey);
                            return true;
                        }
                    }
                    false
                })
                .unwrap_or(false);
            if was_active {
                let msg = match lang {
                    AppLanguage::En => "Macro stopped",
                    AppLanguage::Id => "Macro dihentikan",
                };
                emit_toast(
                    &app,
                    if label.is_empty() { "Macro" } else { &label },
                    msg,
                    "info",
                );
            }
        }
    });
}

pub fn spawn_action_execution(
    app: AppHandle,
    label: String,
    action: ActionConfig,
    cfg: AppConfig,
) {
    if let ActionConfig::HotkeySystem {
        mode: HotkeySystemMode::Macro,
        keys,
        macro_steps,
        macro_delay_ms,
        macro_repeat_mode: MacroRepeatMode::Toggle,
        ..
    } = &action
    {
        let toggle_key = format!(
            "{}|{}",
            label,
            serde_json::to_string(&action).unwrap_or_default()
        );
        let st = app.state::<AppState>();
        let stopped_existing = {
            let mut map = st.active_toggle_macros.lock().unwrap();
            if let Some(prev_flag) = map.remove(&toggle_key) {
                prev_flag.store(true, Ordering::Relaxed);
                true
            } else {
                false
            }
        };
        if stopped_existing {
            let msg = match cfg.general.language {
                AppLanguage::En => "Macro stopped",
                AppLanguage::Id => "Macro dihentikan",
            };
            emit_toast(
                &app,
                if label.is_empty() { "Macro" } else { &label },
                msg,
                "info",
            );
            return;
        }
        let cancel = Arc::new(AtomicBool::new(false));
        st.active_toggle_macros
            .lock()
            .unwrap()
            .insert(toggle_key.clone(), cancel.clone());
        let start_msg = match cfg.general.language {
            AppLanguage::En => "Macro active — trigger again or press Esc to stop",
            AppLanguage::Id => "Macro aktif — tekan lagi atau Esc untuk berhenti",
        };
        emit_toast(
            &app,
            if label.is_empty() { "Macro" } else { &label },
            start_msg,
            "info",
        );
        spawn_repeat_macro_loop(
            app.clone(),
            label,
            macro_steps.clone(),
            keys.clone(),
            *macro_delay_ms,
            cfg.clone(),
            cancel,
            Some(toggle_key),
        );
        return;
    }

    tauri::async_runtime::spawn(async move {
        let app_for_toast = app.clone();
        match actions::execute_action(&action, &cfg, move |title, msg, kind| {
            emit_toast(&app_for_toast, title, msg, kind);
        })
        .await
        {
            Ok(InternalDispatch::None) => {
                if !label.is_empty() {
                    let msg = match cfg.general.language {
                        AppLanguage::En => "Action executed",
                        AppLanguage::Id => "Aksi berhasil dijalankan",
                    };
                    emit_toast(&app, &label, msg, "success");
                }
            }
            Ok(InternalDispatch::Command(InternalCommand::OpenSettings)) => {
                show_settings_window(&app);
            }
            Ok(InternalDispatch::Command(InternalCommand::ToggleGameMode)) => {
                let st = app.state::<AppState>();
                let evs = st.engine.machine.lock().unwrap().toggle_manual_game_mode(&cfg);
                let idx = st.engine.latest_snapshot.lock().unwrap().controller_index;
                dispatch_engine_events(&app, evs, idx);
            }
            Ok(InternalDispatch::Command(InternalCommand::OpenKeyboard)) => {
                let st = app.state::<AppState>();
                let evs = st.engine.machine.lock().unwrap().open_keyboard(&cfg);
                let idx = st.engine.latest_snapshot.lock().unwrap().controller_index;
                dispatch_engine_events(&app, evs, idx);
            }
            Ok(InternalDispatch::Command(InternalCommand::OpenVolumeDial)) => {
                let (vol, muted) = audio::get_master_volume().unwrap_or((50, false));
                let st = app.state::<AppState>();
                let evs = st
                    .engine
                    .machine
                    .lock()
                    .unwrap()
                    .open_volume_dial(&cfg, vol, muted);
                let idx = st.engine.latest_snapshot.lock().unwrap().controller_index;
                dispatch_engine_events(&app, evs, idx);
            }
            Ok(InternalDispatch::Command(InternalCommand::OpenActiveWindows)) => {
                trigger_open_active_windows(app.clone());
            }
            Err(err) => {
                emit_toast(
                    &app,
                    if label.is_empty() { "Error Aksi" } else { &label },
                    &err,
                    "error",
                );
            }
        }
    });
}

pub fn dispatch_engine_events(
    app: &AppHandle,
    events: Vec<EngineEvent>,
    controller_index: Option<u32>,
) {
    let st = app.state::<AppState>();
    let cfg = st.config.lock().unwrap().clone();

    for ev in events {
        match ev {
            EngineEvent::WheelChanged(wheel_state) => {
                sync_overlay_window(app, &wheel_state);
                let _ = app.emit("runtime:status", st.engine.status());
            }
            EngineEvent::KeyboardChanged(kb_state) => {
                sync_keyboard_window(app, &kb_state);
                let _ = app.emit("runtime:status", st.engine.status());
            }
            EngineEvent::VolumeChanged(vol_state) => {
                sync_volume_window(app, &vol_state);
                let _ = app.emit("runtime:status", st.engine.status());
            }
            EngineEvent::SetVolumePercent(pct) => {
                let _ = audio::set_master_volume(pct);
            }
            EngineEvent::ToggleVolumeMute => {
                if let Ok((pct, muted)) = audio::toggle_master_mute() {
                    let vs = st
                        .engine
                        .machine
                        .lock()
                        .unwrap()
                        .sync_external_volume(pct, muted);
                    sync_volume_window(app, &vs);
                }
            }
            EngineEvent::OpenVolumeDialRequested => {
                let (vol, muted) = audio::get_master_volume().unwrap_or((50, false));
                let evs = st
                    .engine
                    .machine
                    .lock()
                    .unwrap()
                    .open_volume_dial(&cfg, vol, muted);
                dispatch_engine_events(app, evs, controller_index);
            }
            EngineEvent::KeyboardType(out) => match out {
                KeyboardOutput::Text(txt) => win_input::send_unicode_text(&txt),
                KeyboardOutput::Hotkey(keys) => {
                    let _ = win_input::send_hotkey(&keys);
                }
                KeyboardOutput::Close => {
                    let evs = st.engine.machine.lock().unwrap().close_keyboard();
                    dispatch_engine_events(app, evs, controller_index);
                }
            },
            EngineEvent::ExecuteWheelSlot {
                category_index,
                slot_index,
                sub_slot_index,
            } => {
                if let Some(cat) = cfg.wheel.categories.get(category_index) {
                    if let Some(slot) = cat.resolve_visual_slot(slot_index) {
                        if let Some(sub_idx) = sub_slot_index {
                            match &slot.action {
                                ActionConfig::Group { items, .. } => {
                                    let resolved: Vec<_> = items
                                        .iter()
                                        .filter_map(|pid| cfg.presets.iter().find(|p| &p.id == pid))
                                        .collect();
                                    if let Some(preset) = resolved.get(sub_idx) {
                                        spawn_action_execution(
                                            app.clone(),
                                            preset.label.clone(),
                                            preset.action.clone(),
                                            cfg.clone(),
                                        );
                                    }
                                }
                                ActionConfig::Internal {
                                    command: InternalCommand::OpenActiveWindows,
                                } => {
                                    let maybe_hwnd = st
                                        .engine
                                        .machine
                                        .lock()
                                        .unwrap()
                                        .active_windows_hwnds
                                        .get(sub_idx)
                                        .copied();
                                    if let Some(hwnd) = maybe_hwnd {
                                        tauri::async_runtime::spawn(async move {
                                            tokio::time::sleep(std::time::Duration::from_millis(32))
                                                .await;
                                            let _ = crate::windows_list::focus_window(hwnd);
                                        });
                                    }
                                }
                                _ => {}
                            }
                        } else {
                            spawn_action_execution(
                                app.clone(),
                                slot.label.clone(),
                                slot.action.clone(),
                                cfg.clone(),
                            );
                        }
                    }
                }
            }
            EngineEvent::ModeChanged { mode, reason } => {
                let kind = match mode {
                    gamepad::RuntimeMode::Desktop => "success",
                    gamepad::RuntimeMode::GamePausedManual | gamepad::RuntimeMode::GamePausedAuto => {
                        "warning"
                    }
                    gamepad::RuntimeMode::WheelOpen
                    | gamepad::RuntimeMode::KeyboardOpen
                    | gamepad::RuntimeMode::VolumeDialOpen => "info",
                };
                if mode == gamepad::RuntimeMode::GamePausedAuto {
                    hide_overlay_for_game(app);
                } else {
                    emit_toast(app, "PadWheel", &reason, kind);
                }
                let _ = app.emit("runtime:status", st.engine.status());
            }
            EngineEvent::RunBindingAction(target) => match target {
                BindingTarget::Hotkey { keys, .. } => {
                    let _ = win_input::send_hotkey(&keys);
                }
                BindingTarget::System { command } => {
                    let _ = win_input::run_system_command(command);
                }
                BindingTarget::Action { action } => {
                    spawn_action_execution(app.clone(), String::new(), action, cfg.clone());
                }
                _ => {}
            },
            EngineEvent::SendKeysDown(keys) => {
                win_input::send_keys_down(&keys);
            }
            EngineEvent::SendKeysTap(keys) => {
                win_input::send_chord_keys(&keys);
            }
            EngineEvent::SendKeysUp(keys) => {
                win_input::send_keys_up(&keys);
            }
            EngineEvent::StartHeldMacro { button, action } => {
                if let ActionConfig::HotkeySystem {
                    keys,
                    macro_steps,
                    macro_delay_ms,
                    ..
                } = action
                {
                    let cancel = Arc::new(AtomicBool::new(false));
                    {
                        let mut map = st.active_held_macros.lock().unwrap();
                        if let Some(prev) = map.insert(button, cancel.clone()) {
                            prev.store(true, Ordering::Relaxed);
                        }
                    }
                    spawn_repeat_macro_loop(
                        app.clone(),
                        String::new(),
                        macro_steps,
                        keys,
                        macro_delay_ms,
                        cfg.clone(),
                        cancel,
                        None,
                    );
                }
            }
            EngineEvent::StopHeldMacro(button) => {
                if let Some(flag) = st.active_held_macros.lock().unwrap().remove(&button) {
                    flag.store(true, Ordering::Relaxed);
                }
            }
            EngineEvent::StopAllHeldMacros => {
                let mut map = st.active_held_macros.lock().unwrap();
                for (_, flag) in map.drain() {
                    flag.store(true, Ordering::Relaxed);
                }
            }
            EngineEvent::Rumble {
                left,
                right,
                duration_ms,
            } => {
                if cfg.general.enable_rumble {
                    if let Some(idx) = controller_index {
                        gamepad::pulse_rumble(idx, left, right, duration_ms);
                    }
                }
            }
        }
    }
}

#[tauri::command]
pub fn get_config(state: State<'_, AppState>) -> AppConfig {
    state.config.lock().unwrap().clone()
}

#[tauri::command]
pub fn save_config(
    app: AppHandle,
    state: State<'_, AppState>,
    mut new_config: AppConfig,
) -> Result<AppConfig, String> {
    new_config.normalize();

    let prev_autostart = state.config.lock().unwrap().general.start_with_windows;
    let prev_hotkey = state.config.lock().unwrap().general.global_wheel_hotkey.clone();
    let prev_lang = state.config.lock().unwrap().general.language;

    config::save_config(&new_config)?;
    {
        let mut guard = state.config.lock().unwrap();
        *guard = new_config.clone();
    }

    if new_config.general.start_with_windows != prev_autostart {
        let _ = win_input::set_autostart_registry(new_config.general.start_with_windows);
    }
    if new_config.general.global_wheel_hotkey != prev_hotkey {
        register_global_wheel_hotkey(&app, &state, &new_config.general.global_wheel_hotkey);
    }
    if new_config.general.language != prev_lang {
        sync_tray_language(&app, new_config.general.language);
    }

    let _ = app.emit("config:updated", new_config.clone());
    Ok(new_config)
}

#[tauri::command]
pub fn reset_config(app: AppHandle, state: State<'_, AppState>) -> Result<AppConfig, String> {
    let mut cfg = config::default_config();
    cfg.normalize();
    let prev_autostart = state.config.lock().unwrap().general.start_with_windows;
    config::save_config(&cfg)?;
    {
        let mut guard = state.config.lock().unwrap();
        *guard = cfg.clone();
    }
    if cfg.general.start_with_windows != prev_autostart {
        let _ = win_input::set_autostart_registry(cfg.general.start_with_windows);
    }
    register_global_wheel_hotkey(&app, &state, &cfg.general.global_wheel_hotkey);
    sync_tray_language(&app, cfg.general.language);
    let _ = app.emit("config:updated", cfg.clone());
    Ok(cfg)
}

#[tauri::command]
pub fn export_config_json(state: State<'_, AppState>) -> Result<String, String> {
    let cfg = state.config.lock().unwrap().clone();
    serde_json::to_string_pretty(&cfg).map_err(|e| format!("Gagal export JSON: {e}"))
}

#[tauri::command]
pub fn import_config_json(
    app: AppHandle,
    state: State<'_, AppState>,
    raw_json: String,
) -> Result<AppConfig, String> {
    let mut parsed: AppConfig =
        serde_json::from_str(&raw_json).map_err(|e| format!("Format JSON tidak valid: {e}"))?;
    parsed.normalize();
    config::save_config(&parsed)?;
    {
        let mut guard = state.config.lock().unwrap();
        *guard = parsed.clone();
    }
    register_global_wheel_hotkey(&app, &state, &parsed.general.global_wheel_hotkey);
    sync_tray_language(&app, parsed.general.language);
    let _ = app.emit("config:updated", parsed.clone());
    Ok(parsed)
}

#[tauri::command]
pub fn get_runtime_status(state: State<'_, AppState>) -> RuntimeStatus {
    state.engine.status()
}

#[tauri::command]
pub fn open_wheel(app: AppHandle, state: State<'_, AppState>) {
    let cfg = state.config.lock().unwrap().clone();
    let evs = state.engine.machine.lock().unwrap().open_wheel(&cfg);
    let idx = state.engine.latest_snapshot.lock().unwrap().controller_index;
    dispatch_engine_events(&app, evs, idx);
}

#[tauri::command]
pub fn close_wheel(app: AppHandle, state: State<'_, AppState>) {
    let evs = state.engine.machine.lock().unwrap().close_wheel();
    let idx = state.engine.latest_snapshot.lock().unwrap().controller_index;
    dispatch_engine_events(&app, evs, idx);
}

#[tauri::command]
pub fn open_wheel_editor(
    app: AppHandle,
    state: State<'_, AppState>,
    category_index: usize,
    slot_index: Option<usize>,
    sub_slot_index: Option<usize>,
) {
    let evs = state.engine.machine.lock().unwrap().close_wheel();
    let idx = state.engine.latest_snapshot.lock().unwrap().controller_index;
    dispatch_engine_events(&app, evs, idx);

    // Spawn off the WebView2 IPC callback thread so WebviewWindowBuilder::build()
    // never deadlocks CreateCoreWebView2Controller on Windows (black frozen window).
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(60)).await;
        show_settings_window_at_target(
            &app_handle,
            Some("wheel"),
            Some(category_index),
            slot_index,
            sub_slot_index,
        );
    });
}

#[tauri::command]
pub fn select_wheel_slot(
    app: AppHandle,
    state: State<'_, AppState>,
    category_index: usize,
    slot_index: Option<usize>,
    emit_back: Option<bool>,
    active_group_slot: Option<i32>,
    selected_sub_slot: Option<i32>,
) {
    let mut m = state.engine.machine.lock().unwrap();
    if m.pending_confirm.is_some() {
        return;
    }
    let cat_count = state.config.lock().unwrap().wheel.categories.len().max(1);
    let next_cat = category_index % cat_count;
    if next_cat != m.category_index {
        m.active_group_slot = None;
        m.selected_sub_slot = None;
    }
    m.category_index = next_cat;
    m.selected_slot = slot_index;
    if let Some(group) = active_group_slot {
        m.active_group_slot = if group < 0 { None } else { Some(group as usize) };
    }
    if let Some(sub) = selected_sub_slot {
        m.selected_sub_slot = if sub < 0 { None } else { Some(sub as usize) };
    }
    m.stick_engaged_in_wheel = false;
    let ws = m.wheel_state();
    drop(m);
    if emit_back.unwrap_or(true) {
        let _ = app.emit("wheel:state", ws);
    }
}

#[tauri::command]
pub fn execute_wheel_slot(
    app: AppHandle,
    state: State<'_, AppState>,
    category_index: usize,
    slot_index: usize,
    sub_slot_index: Option<usize>,
) {
    let cfg = state.config.lock().unwrap().clone();
    let evs = state
        .engine
        .machine
        .lock()
        .unwrap()
        .request_or_execute_slot(&cfg, category_index, slot_index, sub_slot_index);
    let idx = state.engine.latest_snapshot.lock().unwrap().controller_index;
    dispatch_engine_events(&app, evs, idx);
}

#[tauri::command]
pub fn test_action(
    app: AppHandle,
    state: State<'_, AppState>,
    label: String,
    action: ActionConfig,
) {
    let cfg = state.config.lock().unwrap().clone();
    spawn_action_execution(app, label, action, cfg);
}

#[tauri::command]
pub fn toggle_game_mode(app: AppHandle, state: State<'_, AppState>) {
    let cfg = state.config.lock().unwrap().clone();
    let evs = state
        .engine
        .machine
        .lock()
        .unwrap()
        .toggle_manual_game_mode(&cfg);
    let idx = state.engine.latest_snapshot.lock().unwrap().controller_index;
    dispatch_engine_events(&app, evs, idx);
}

#[tauri::command]
pub fn test_rumble(state: State<'_, AppState>) -> Result<(), String> {
    let idx = state.engine.latest_snapshot.lock().unwrap().controller_index;
    match idx {
        Some(i) => {
            gamepad::pulse_rumble(i, 28000, 34000, 180);
            Ok(())
        }
        None => Err("Belum ada controller XInput yang terhubung".to_string()),
    }
}

#[tauri::command]
pub fn set_settings_dirty(state: State<'_, AppState>, dirty: bool) {
    state.settings_dirty.store(dirty, Ordering::Relaxed);
}

#[tauri::command]
pub fn force_close_settings(app: AppHandle, state: State<'_, AppState>) {
    state.settings_dirty.store(false, Ordering::Relaxed);
    state.engine.telemetry_enabled.store(false, Ordering::Relaxed);
    if let Some(win) = app.get_webview_window("settings") {
        let _ = win.close();
    }
}

#[tauri::command]
pub fn set_telemetry_enabled(state: State<'_, AppState>, enabled: bool) {
    state.engine.telemetry_enabled.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
pub fn hide_overlay_if_idle(app: AppHandle, state: State<'_, AppState>) {
    let m = state.engine.machine.lock().unwrap();
    let busy = m.wheel_state().open || m.keyboard_state().open || m.volume_state().open;
    let in_game_auto = m.mode == gamepad::RuntimeMode::GamePausedAuto;
    drop(m);
    if !busy {
        if in_game_auto {
            hide_overlay_for_game(&app);
        } else {
            // Keep transparent overlay warm and click-through in Desktop mode to prevent
            // WebView2 compositor suspension, blank opens, and black-frame flicker.
            sync_overlay_surface(&app, true, false, false, false);
        }
    }
}

pub fn trigger_open_active_windows(app: AppHandle) {
    let st = app.state::<AppState>();
    let evs = st.engine.machine.lock().unwrap().close_wheel();
    let idx = st.engine.latest_snapshot.lock().unwrap().controller_index;
    dispatch_engine_events(&app, evs, idx);

    st.active_windows_open.store(true, Ordering::Relaxed);
    sync_overlay_surface(&app, true, true, true, true);

    tauri::async_runtime::spawn(async move {
        let windows = tokio::task::spawn_blocking(|| crate::windows_list::list_active_windows(0, true))
            .await
            .unwrap_or_default();
        let st = app.state::<AppState>();
        if !st.active_windows_open.load(Ordering::Relaxed) {
            return;
        }
        if windows.is_empty() {
            st.active_windows_open.store(false, Ordering::Relaxed);
            sync_overlay_surface(&app, true, any_interactive_overlay_open(&app), false, false);
            emit_toast(&app, "Active Windows", "No open windows found", "info");
            return;
        }
        let _ = app.emit(
            "active-windows:state",
            crate::windows_list::ActiveWindowsOverlayState {
                open: true,
                windows,
            },
        );
    });
}

#[tauri::command]
pub async fn get_active_windows(app: AppHandle) -> Vec<crate::windows_list::ActiveWindowInfo> {
    let list = tokio::task::spawn_blocking(|| crate::windows_list::list_active_windows(0, true))
        .await
        .unwrap_or_default();
    let st = app.state::<AppState>();
    st.engine.machine.lock().unwrap().active_windows_hwnds =
        list.iter().map(|w| w.hwnd).collect();
    list
}

#[tauri::command]
pub fn open_active_windows(app: AppHandle) {
    trigger_open_active_windows(app);
}

#[tauri::command]
pub fn close_active_windows(app: AppHandle, state: State<'_, AppState>) {
    state.active_windows_open.store(false, Ordering::Relaxed);
    let _ = app.emit(
        "active-windows:state",
        crate::windows_list::ActiveWindowsOverlayState {
            open: false,
            windows: Vec::new(),
        },
    );
    let still_open = any_interactive_overlay_open(&app);
    sync_overlay_surface(&app, true, still_open, false, false);
}

#[tauri::command]
pub fn focus_active_window(app: AppHandle, state: State<'_, AppState>, hwnd: isize) {
    state.active_windows_open.store(false, Ordering::Relaxed);
    let _ = app.emit(
        "active-windows:state",
        crate::windows_list::ActiveWindowsOverlayState {
            open: false,
            windows: Vec::new(),
        },
    );
    let evs = state.engine.machine.lock().unwrap().close_wheel();
    let idx = state.engine.latest_snapshot.lock().unwrap().controller_index;
    dispatch_engine_events(&app, evs, idx);
    let still_open = any_interactive_overlay_open(&app);
    sync_overlay_surface(&app, true, still_open, false, false);

    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(32)).await;
        let _ = crate::windows_list::focus_window(hwnd);
    });
}

#[tauri::command]
pub fn open_volume_dial(app: AppHandle, state: State<'_, AppState>) {
    let cfg = state.config.lock().unwrap().clone();
    let (vol, muted) = audio::get_master_volume().unwrap_or((50, false));
    let evs = state
        .engine
        .machine
        .lock()
        .unwrap()
        .open_volume_dial(&cfg, vol, muted);
    let idx = state.engine.latest_snapshot.lock().unwrap().controller_index;
    dispatch_engine_events(&app, evs, idx);
}

#[tauri::command]
pub fn close_volume_dial(app: AppHandle, state: State<'_, AppState>) {
    let evs = state.engine.machine.lock().unwrap().close_volume_dial();
    let idx = state.engine.latest_snapshot.lock().unwrap().controller_index;
    dispatch_engine_events(&app, evs, idx);
}

#[tauri::command]
pub fn set_volume_percent(
    app: AppHandle,
    state: State<'_, AppState>,
    percent: u8,
) -> Result<VolumeOverlayState, String> {
    let (pct, muted) = audio::set_master_volume(percent)?;
    let vs = state
        .engine
        .machine
        .lock()
        .unwrap()
        .sync_external_volume(pct, muted);
    let _ = app.emit("volume:state", vs);
    Ok(vs)
}

#[tauri::command]
pub fn toggle_volume_mute(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<VolumeOverlayState, String> {
    let (pct, muted) = audio::toggle_master_mute()?;
    let vs = state
        .engine
        .machine
        .lock()
        .unwrap()
        .sync_external_volume(pct, muted);
    let _ = app.emit("volume:state", vs);
    Ok(vs)
}

#[tauri::command]
pub fn open_keyboard(app: AppHandle, state: State<'_, AppState>) {
    let cfg = state.config.lock().unwrap().clone();
    let evs = state.engine.machine.lock().unwrap().open_keyboard(&cfg);
    let idx = state.engine.latest_snapshot.lock().unwrap().controller_index;
    dispatch_engine_events(&app, evs, idx);
}

#[tauri::command]
pub fn close_keyboard(app: AppHandle, state: State<'_, AppState>) {
    let evs = state.engine.machine.lock().unwrap().close_keyboard();
    let idx = state.engine.latest_snapshot.lock().unwrap().controller_index;
    dispatch_engine_events(&app, evs, idx);
}

#[tauri::command]
pub fn keyboard_press_cell(
    app: AppHandle,
    state: State<'_, AppState>,
    row: usize,
    col: usize,
) {
    let out = {
        let mut m = state.engine.machine.lock().unwrap();
        m.keyboard.row = row.min(4);
        m.keyboard.col = col.min(keyboard::row_len(m.keyboard.row) - 1);
        let st = m.keyboard_state();
        let _ = app.emit("keyboard:state", st);
        m.keyboard.activate_selected()
    };
    let idx = state.engine.latest_snapshot.lock().unwrap().controller_index;
    dispatch_engine_events(&app, vec![EngineEvent::KeyboardType(out)], idx);
}

#[tauri::command]
pub fn keyboard_special_action(app: AppHandle, state: State<'_, AppState>, action: String) {
    let idx = state.engine.latest_snapshot.lock().unwrap().controller_index;
    match action.as_str() {
        "shift" => {
            let st = {
                let mut m = state.engine.machine.lock().unwrap();
                m.keyboard.toggle_shift();
                m.keyboard_state()
            };
            let _ = app.emit("keyboard:state", st);
        }
        "symbols" => {
            let st = {
                let mut m = state.engine.machine.lock().unwrap();
                m.keyboard.toggle_symbols();
                m.keyboard_state()
            };
            let _ = app.emit("keyboard:state", st);
        }
        "backspace" => {
            dispatch_engine_events(
                &app,
                vec![EngineEvent::KeyboardType(KeyboardOutput::Hotkey(
                    "Backspace".to_string(),
                ))],
                idx,
            );
        }
        "space" => {
            dispatch_engine_events(
                &app,
                vec![EngineEvent::KeyboardType(KeyboardOutput::Text(
                    " ".to_string(),
                ))],
                idx,
            );
        }
        "left" => {
            dispatch_engine_events(
                &app,
                vec![EngineEvent::KeyboardType(KeyboardOutput::Hotkey(
                    "Left".to_string(),
                ))],
                idx,
            );
        }
        "right" => {
            dispatch_engine_events(
                &app,
                vec![EngineEvent::KeyboardType(KeyboardOutput::Hotkey(
                    "Right".to_string(),
                ))],
                idx,
            );
        }
        "enter" => {
            let mut evs = vec![EngineEvent::KeyboardType(KeyboardOutput::Hotkey(
                "Enter".to_string(),
            ))];
            evs.extend(state.engine.machine.lock().unwrap().close_keyboard());
            dispatch_engine_events(&app, evs, idx);
        }
        _ => {}
    }
}

#[tauri::command]
pub async fn extract_app_icon(path: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || icons::extract_app_icon_data_url(&path))
        .await
        .ok()
        .flatten()
}

#[tauri::command]
pub async fn extract_app_icons(paths: Vec<String>) -> HashMap<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut out = HashMap::new();
        for p in paths {
            if let Some(uri) = icons::extract_app_icon_data_url(&p) {
                out.insert(p, uri);
            }
        }
        out
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
pub async fn fetch_icon_from_url(url: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || icons::fetch_icon_data_url_from_url(&url))
        .await
        .map_err(|e| format!("Gagal mengunduh ikon: {e}"))?
}

#[tauri::command]
pub async fn fetch_website_favicon(url: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || icons::fetch_website_favicon_data_url(&url))
        .await
        .map_err(|e| format!("Gagal mengambil logo web: {e}"))?
}

#[tauri::command]
pub async fn search_online_icons(query: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || icons::search_iconify_icons(&query))
        .await
        .map_err(|e| format!("Gagal mencari ikon online: {e}"))?
}

#[tauri::command]
pub fn detect_chrome_path() -> String {
    config::detect_chrome_executable()
}

#[tauri::command]
pub fn list_installed_apps() -> Vec<InstalledApp> {
    apps::list_installed_apps()
}

#[tauri::command]
pub async fn browse_executable_file() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(apps::pick_executable_file_dialog)
        .await
        .map_err(|e| format!("Gagal menjalankan dialog file: {e}"))?
}

#[tauri::command]
pub async fn browse_folder() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(apps::pick_folder_dialog)
        .await
        .map_err(|e| format!("Gagal menjalankan dialog pilih folder: {e}"))?
}

#[tauri::command]
pub async fn save_json_file(
    default_name: String,
    title: String,
    content: String,
) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        apps::save_json_file_dialog(&default_name, &title)
    })
    .await
    .map_err(|e| format!("Gagal menjalankan dialog simpan file: {e}"))??;
    if let Some(path) = picked {
        std::fs::write(&path, content.as_bytes())
            .map_err(|e| format!("Gagal menyimpan file: {e}"))?;
        Ok(Some(path))
    } else {
        Ok(None)
    }
}

#[tauri::command]
pub async fn open_json_file(title: String) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || apps::open_json_file_dialog(&title))
        .await
        .map_err(|e| format!("Gagal menjalankan dialog buka file: {e}"))??;
    if let Some(path) = picked {
        let raw = std::fs::read_to_string(&path)
            .map_err(|e| format!("Gagal membaca file: {e}"))?;
        Ok(Some(raw))
    } else {
        Ok(None)
    }
}

#[tauri::command]
pub async fn pick_screen_color(app: AppHandle) -> Result<Option<String>, String> {
    // Keep the transparent click-through overlay visible & topmost on the cursor's monitor
    // so our hollow crosshair reticle + live #HEX badge tracks the mouse cleanly!
    sync_overlay_surface(&app, true, false, true, true);
    let app_for_preview = app.clone();
    let (tx, rx) = tokio::sync::oneshot::channel();
    std::thread::Builder::new()
        .name("padwheel-eyedropper".to_string())
        .spawn(move || {
            let picked = win_input::pick_screen_color(move |st| {
                if st.active {
                    sync_overlay_surface(&app_for_preview, true, false, true, false);
                    let _ = app_for_preview.emit("eyedropper:preview", st.hex.clone());
                }
                let _ = app_for_preview.emit("eyedropper:state", st);
            });
            let _ = tx.send(picked);
        })
        .map_err(|e| format!("Gagal memulai eyedropper: {e}"))?;
    rx.await
        .map_err(|e| format!("Eyedropper terputus: {e}"))
}

#[tauri::command]
pub async fn pick_screen_point(app: AppHandle) -> Result<Option<(i32, i32)>, String> {
    // Temporarily hide Settings window so the user can see and click behind PadWheel
    let was_visible = app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    if was_visible {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.hide();
        }
    }
    sync_overlay_surface(&app, true, false, true, true);
    let app_for_preview = app.clone();
    let (tx, rx) = tokio::sync::oneshot::channel();
    std::thread::Builder::new()
        .name("padwheel-point-picker".to_string())
        .spawn(move || {
            let picked = win_input::pick_screen_point(move |st| {
                if st.active {
                    sync_overlay_surface(&app_for_preview, true, false, true, false);
                }
                let _ = app_for_preview.emit("eyedropper:state", st);
            });
            let _ = tx.send(picked);
        })
        .map_err(|e| format!("Gagal memulai pemilih posisi: {e}"))?;
    let result = rx
        .await
        .map_err(|e| format!("Pemilih posisi terputus: {e}"))?;
    if was_visible {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }
    Ok(result)
}

#[tauri::command]
pub async fn record_hotkey(
    app: AppHandle,
    state: State<'_, AppState>,
    allow_mouse: Option<bool>,
) -> Result<Option<String>, String> {
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut guard = state.record_cancel.lock().unwrap();
        if let Some(prev) = guard.take() {
            prev.store(true, Ordering::SeqCst);
        }
        *guard = Some(cancel.clone());
    }
    let cancel_for_thread = cancel.clone();
    let app_for_preview = app.clone();
    let enable_mouse = allow_mouse.unwrap_or(false);
    let (tx, rx) = tokio::sync::oneshot::channel();

    // Run on a dedicated clean OS thread (never a COM-reused Tokio blocking pool thread)
    std::thread::Builder::new()
        .name("padwheel-hotkey-recorder".to_string())
        .spawn(move || {
            let res = win_input::capture_next_hotkey(
                cancel_for_thread,
                20000,
                enable_mouse,
                move |preview| {
                    let _ = app_for_preview.emit("hotkey:preview", preview);
                },
            );
            let _ = tx.send(res);
        })
        .map_err(|e| format!("Gagal memulai thread perekam tombol: {e}"))?;

    let res = rx
        .await
        .map_err(|e| format!("Thread perekam tombol terhenti: {e}"))?;

    let _ = app.emit("hotkey:preview", "");
    if let Ok(mut guard) = state.record_cancel.lock() {
        if guard.as_ref().map(|a| Arc::ptr_eq(a, &cancel)).unwrap_or(false) {
            *guard = None;
        }
    }
    res
}

#[tauri::command]
pub fn cancel_record_hotkey(state: State<'_, AppState>) {
    if let Ok(mut guard) = state.record_cancel.lock() {
        if let Some(prev) = guard.take() {
            prev.store(true, Ordering::SeqCst);
        }
    }
}

#[tauri::command]
pub fn vault_set_secret(
    app: AppHandle,
    state: State<'_, AppState>,
    key: String,
    label: String,
    username_hint: String,
    secret: String,
) -> Result<Vec<VaultKeyMeta>, String> {
    let trimmed_key = key.trim().to_string();
    vault::set_secret(&trimmed_key, &secret)?;

    let mut cfg = state.config.lock().unwrap().clone();
    if let Some(existing) = cfg.vault_entries.iter_mut().find(|v| v.key == trimmed_key) {
        existing.label = label;
        existing.username_hint = username_hint;
    } else {
        cfg.vault_entries.push(VaultKeyMeta {
            key: trimmed_key,
            label,
            username_hint,
        });
    }
    config::save_config(&cfg)?;
    let list = cfg.vault_entries.clone();
    *state.config.lock().unwrap() = cfg.clone();
    let _ = app.emit("config:updated", cfg);
    Ok(list)
}

#[tauri::command]
pub fn vault_delete_secret(
    app: AppHandle,
    state: State<'_, AppState>,
    key: String,
) -> Result<Vec<VaultKeyMeta>, String> {
    vault::delete_secret(&key)?;
    let mut cfg = state.config.lock().unwrap().clone();
    cfg.vault_entries.retain(|v| v.key != key);
    config::save_config(&cfg)?;
    let list = cfg.vault_entries.clone();
    *state.config.lock().unwrap() = cfg.clone();
    let _ = app.emit("config:updated", cfg);
    Ok(list)
}

#[tauri::command]
pub fn vault_store_inline_secret(key: String, secret: String) -> Result<(), String> {
    vault::set_secret(&key, &secret)
}

#[tauri::command]
pub fn vault_has_secret(key: String) -> bool {
    if key.trim().is_empty() {
        return false;
    }
    vault::get_secret(&key).is_ok()
}

#[tauri::command]
pub fn vault_remove_inline_secret(key: String) -> Result<(), String> {
    vault::delete_secret(&key)
}

#[tauri::command]
pub fn preview_totp_code(
    raw_secret: String,
    vault_key: Option<String>,
) -> Result<crate::totp::TotpPreview, String> {
    if !raw_secret.trim().is_empty() {
        return crate::totp::generate_totp_now(&raw_secret);
    }
    if let Some(key) = vault_key {
        if !key.trim().is_empty() {
            let stored = vault::get_secret(&key)?;
            return crate::totp::generate_totp_now(&stored);
        }
    }
    Err("Secret Key OTP masih kosong".to_string())
}
