pub mod actions;
pub mod apps;
pub mod audio;
pub mod commands;
pub mod config;
pub mod gamepad;
pub mod icons;
pub mod keyboard;
pub mod totp;
pub mod vault;
pub mod web_runner;
pub mod win_input;
pub mod windows_list;

use commands::{
    build_tray_menu, dispatch_engine_events, register_global_wheel_hotkey, show_settings_window,
    warm_overlay_window, AppState, OverlayWindowCache, TRAY_ID,
};
use gamepad::SharedEngineState;
use std::collections::HashMap;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WindowEvent,
};

pub fn run() {
    let is_minimized_arg = std::env::args().any(|a| a == "--minimized");
    if !win_input::acquire_single_instance(is_minimized_arg) {
        return;
    }

    let loaded_config = config::load_config();
    let start_minimized = if cfg!(debug_assertions) {
        is_minimized_arg
    } else {
        loaded_config.general.start_minimized || is_minimized_arg
    };
    let initial_autostart = loaded_config.general.start_with_windows;
    let initial_hotkey = loaded_config.general.global_wheel_hotkey.clone();
    let initial_lang = loaded_config.general.language;

    let config_arc = Arc::new(Mutex::new(loaded_config));
    let engine_arc = SharedEngineState::new();

    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(AppState {
            config: config_arc.clone(),
            engine: engine_arc.clone(),
            registered_hotkey: Mutex::new(None),
            record_cancel: Mutex::new(None),
            wheel_kbd_stop: Mutex::new(None),
            overlay_cache: Mutex::new(OverlayWindowCache::default()),
            active_toggle_macros: Mutex::new(HashMap::new()),
            active_held_macros: Mutex::new(HashMap::new()),
            settings_drag_meta: Mutex::new((0, String::new())),
            settings_dirty: AtomicBool::new(false),
            active_windows_open: AtomicBool::new(false),
        })
        .setup(move |app| {
            // Configure localized System Tray (updates live when language changes)
            let menu = build_tray_menu(app.handle(), initial_lang)?;

            let mut tray_builder = TrayIconBuilder::with_id(TRAY_ID)
                .menu(&menu)
                .tooltip("PadWheel — Gamepad PC Controller & Radial Wheel")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open_settings" => show_settings_window(app),
                    "open_wheel" => {
                        let st = app.state::<AppState>();
                        let cfg = st.config.lock().unwrap().clone();
                        let evs = st.engine.machine.lock().unwrap().open_wheel(&cfg);
                        let idx = st.engine.latest_snapshot.lock().unwrap().controller_index;
                        dispatch_engine_events(app, evs, idx);
                    }
                    "open_keyboard" => {
                        let st = app.state::<AppState>();
                        let cfg = st.config.lock().unwrap().clone();
                        let evs = st.engine.machine.lock().unwrap().open_keyboard(&cfg);
                        let idx = st.engine.latest_snapshot.lock().unwrap().controller_index;
                        dispatch_engine_events(app, evs, idx);
                    }
                    "toggle_mode" => {
                        let st = app.state::<AppState>();
                        let cfg = st.config.lock().unwrap().clone();
                        let evs = st.engine.machine.lock().unwrap().toggle_manual_game_mode(&cfg);
                        let idx = st.engine.latest_snapshot.lock().unwrap().controller_index;
                        dispatch_engine_events(app, evs, idx);
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_settings_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app)?;

            // Lazily create Control Center only when NOT launched minimized (saves ~70-110 MB RAM at boot!)
            if !start_minimized {
                show_settings_window(app.handle());
            }

            // Listen for second-instance launches so clicking the shortcut always opens Control Center
            // even after it was destroyed to save RAM in the System Tray.
            let wake_handle = app.handle().clone();
            win_input::spawn_single_instance_wake_listener(move || {
                show_settings_window(&wake_handle);
            });

            // In release builds, sync Windows instant-logon auto-start in the background
            // whenever enabled so moved/reinstalled binaries stay registered automatically.
            #[cfg(not(debug_assertions))]
            if initial_autostart {
                std::thread::spawn(|| {
                    let _ = win_input::set_autostart_registry(true);
                });
            }
            #[cfg(debug_assertions)]
            let _ = initial_autostart;

            // Warm-initialize the transparent overlay once as click-through & non-activating
            // so WebView2's DirectComposition surface stays alive for 0ms flicker-free opens
            warm_overlay_window(app.handle());

            // Register global keyboard hotkey fallback
            let st = app.state::<AppState>();
            register_global_wheel_hotkey(app.handle(), &st, &initial_hotkey);

            // Launch 120Hz XInput polling engine
            let handle_events = app.handle().clone();
            let handle_telemetry = app.handle().clone();
            gamepad::spawn_polling_loop(
                config_arc.clone(),
                engine_arc.clone(),
                move |events, idx| {
                    dispatch_engine_events(&handle_events, events, idx);
                },
                move |snap| {
                    let _ = handle_telemetry.emit("gamepad:telemetry", snap);
                },
            );

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "overlay" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    // Never allow external docks/taskbars or accidental WM_CLOSE to kill the overlay
                    api.prevent_close();
                }
                return;
            }
            if window.label() == "settings" {
                match event {
                    WindowEvent::DragDrop(drop_ev) => {
                        commands::handle_settings_drag_drop(window.app_handle(), drop_ev);
                    }
                    WindowEvent::CloseRequested { api, .. } => {
                        let st = window.app_handle().state::<AppState>();
                        let is_recording = st
                            .record_cancel
                            .lock()
                            .map(|g| g.is_some())
                            .unwrap_or(false);
                        if is_recording {
                            // Never close while recording Alt+F4!
                            api.prevent_close();
                        } else if st.settings_dirty.load(Ordering::Relaxed) {
                            // Ask before discarding unsaved edits in Control Center
                            api.prevent_close();
                            let _ = window.emit("settings:confirm-close", ());
                        } else {
                            // Destroy Control Center WebView2 on close so its renderer + GPU RAM
                            // is immediately freed while PadWheel stays alive in System Tray
                            // and Radial Wheel overlay stays warm (0ms open).
                            st.engine.telemetry_enabled.store(false, Ordering::Relaxed);
                        }
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_config,
            commands::save_config,
            commands::reset_config,
            commands::export_config_json,
            commands::import_config_json,
            commands::get_runtime_status,
            commands::open_wheel,
            commands::close_wheel,
            commands::open_wheel_editor,
            commands::select_wheel_slot,
            commands::execute_wheel_slot,
            commands::open_keyboard,
            commands::close_keyboard,
            commands::keyboard_press_cell,
            commands::keyboard_special_action,
            commands::open_volume_dial,
            commands::close_volume_dial,
            commands::get_active_windows,
            commands::open_active_windows,
            commands::close_active_windows,
            commands::focus_active_window,
            commands::set_volume_percent,
            commands::toggle_volume_mute,
            commands::test_action,
            commands::toggle_game_mode,
            commands::test_rumble,
            commands::set_telemetry_enabled,
            commands::set_settings_dirty,
            commands::force_close_settings,
            commands::hide_overlay_if_idle,
            commands::detect_chrome_path,
            commands::list_installed_apps,
            commands::browse_executable_file,
            commands::browse_folder,
            commands::inspect_dropped_paths,
            commands::save_json_file,
            commands::open_json_file,
            commands::pick_screen_color,
            commands::pick_screen_point,
            commands::record_hotkey,
            commands::cancel_record_hotkey,
            commands::extract_app_icon,
            commands::extract_app_icons,
            commands::fetch_icon_from_url,
            commands::fetch_website_favicon,
            commands::search_online_icons,
            commands::vault_set_secret,
            commands::vault_delete_secret,
            commands::vault_store_inline_secret,
            commands::vault_has_secret,
            commands::vault_remove_inline_secret,
            commands::preview_totp_code,
        ])
        .build(tauri::generate_context!())
        .expect("Gagal menjalankan PadWheel")
        .run(|_app, event| {
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                // Keep PadWheel running in System Tray when Control Center closes;
                // only exit on explicit app.exit(0) from the Tray Quit action.
                if code.is_none() {
                    api.prevent_exit();
                }
            }
        });
}
