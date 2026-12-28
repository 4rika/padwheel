use crate::config::SystemCommand;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
#[cfg(target_os = "windows")]
use std::process::Command;

#[cfg(target_os = "windows")]
use windows::{
    core::{PCWSTR, PWSTR},
    Win32::Foundation::{
        GetLastError, ERROR_ALREADY_EXISTS, HINSTANCE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM,
    },
    Win32::Graphics::Gdi::{
        GetDC, GetMonitorInfoW, GetPixel, MonitorFromPoint, MonitorFromWindow, ReleaseDC,
        MONITORINFO, MONITOR_DEFAULTTONEAREST,
    },
    Win32::System::LibraryLoader::GetModuleHandleW,
    Win32::System::Power::SetSuspendState,
    Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        KEY_SET_VALUE, REG_SZ,
    },
    Win32::System::Threading::{
        CreateEventW, CreateMutexW, OpenEventW, SetEvent, WaitForSingleObject,
        EVENT_MODIFY_STATE, INFINITE,
    },
    Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT,
        KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MOUSEEVENTF_HWHEEL,
        MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP,
        MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_WHEEL,
        MOUSEINPUT, VIRTUAL_KEY,
    },
    Win32::UI::Shell::ShellExecuteW,
    Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, CreateWindowExW, DispatchMessageW, FindWindowW, GetClassNameW,
        GetCursorPos, GetForegroundWindow, GetWindowLongPtrW, GetWindowLongW, GetWindowRect,
        GetWindowThreadProcessId, IsWindowVisible, MsgWaitForMultipleObjects, PeekMessageW,
        SetCursorPos, SetForegroundWindow, SetWindowLongPtrW, SetWindowLongW, SetWindowPos, SetWindowsHookExW,
        ShowWindow, TranslateMessage, UnhookWindowsHookEx, GWLP_HWNDPARENT, GWL_EXSTYLE, GWL_STYLE,
        HWND_TOPMOST, KBDLLHOOKSTRUCT, MSG, MSLLHOOKSTRUCT, PM_NOREMOVE, PM_REMOVE, QS_ALLINPUT,
        SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER,
        SW_RESTORE, SW_SHOW, SW_SHOWNORMAL, WH_KEYBOARD_LL, WH_MOUSE_LL, WINDOW_EX_STYLE, WINDOW_STYLE,
        WM_KEYDOWN, WM_KEYUP, WM_LBUTTONDOWN, WM_MBUTTONDOWN, WM_MBUTTONUP, WM_MOUSEWHEEL,
        WM_RBUTTONDOWN, WM_SYSKEYDOWN, WM_SYSKEYUP, WM_XBUTTONDOWN, WM_XBUTTONUP, WS_CAPTION,
        WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT, WS_POPUP,
        WS_THICKFRAME,
    },
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MouseBtn {
    Left,
    Right,
    Middle,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MonitorRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// Maps human-readable key token to Windows Virtual-Key code + extended flag.
pub fn parse_key_token(token: &str) -> Result<(u16, bool), String> {
    let norm = token.trim().to_ascii_lowercase();
    if norm.is_empty() {
        return Err("Token tombol kosong".to_string());
    }
    let res = match norm.as_str() {
        "ctrl" | "control" | "lctrl" => (0xA2, false),
        "rctrl" => (0xA3, true),
        "shift" | "lshift" => (0xA0, false),
        "rshift" => (0xA1, false),
        "alt" | "lalt" => (0xA4, false),
        "ralt" => (0xA5, true),
        "win" | "meta" | "super" | "lwin" => (0x5B, true),
        "rwin" => (0x5C, true),
        "enter" | "return" => (0x0D, false),
        "esc" | "escape" => (0x1B, false),
        "tab" => (0x09, false),
        "space" | "spacebar" => (0x20, false),
        "backspace" | "bksp" => (0x08, false),
        "delete" | "del" => (0x2E, true),
        "insert" | "ins" => (0x2D, true),
        "home" => (0x24, true),
        "end" => (0x23, true),
        "pageup" | "pgup" => (0x21, true),
        "pagedown" | "pgdn" => (0x22, true),
        "up" | "arrowup" => (0x26, true),
        "down" | "arrowdown" => (0x28, true),
        "left" | "arrowleft" => (0x25, true),
        "right" | "arrowright" => (0x27, true),
        "printscreen" | "prtsc" => (0x2C, true),
        "volumemute" | "mute" => (0xAD, true),
        "volumedown" => (0xAE, true),
        "volumeup" => (0xAF, true),
        "medianext" => (0xB0, true),
        "mediaprev" | "mediaprevious" => (0xB1, true),
        "mediastop" => (0xB2, true),
        "mediaplaypause" | "playpause" => (0xB3, true),
        "mousemiddle" | "middleclick" | "mbutton" => (0x04, false),
        "mouse4" | "xbutton1" | "mouseback" | "m4" => (0x05, false),
        "mouse5" | "xbutton2" | "mouseforward" | "m5" => (0x06, false),
        "minus" | "-" => (0xBD, false),
        "equal" | "plus" | "=" => (0xBB, false),
        "comma" | "," => (0xBC, false),
        "period" | "." => (0xBE, false),
        "slash" | "/" => (0xBF, false),
        "semicolon" | ";" => (0xBA, false),
        "[" => (0xDB, false),
        "]" => (0xDD, false),
        "f1" => (0x70, false),
        "f2" => (0x71, false),
        "f3" => (0x72, false),
        "f4" => (0x73, false),
        "f5" => (0x74, false),
        "f6" => (0x75, false),
        "f7" => (0x76, false),
        "f8" => (0x77, false),
        "f9" => (0x78, false),
        "f10" => (0x79, false),
        "f11" => (0x7A, false),
        "f12" => (0x7B, false),
        s if s.len() == 1 => {
            let ch = s.chars().next().unwrap();
            if ch.is_ascii_alphabetic() {
                (ch.to_ascii_uppercase() as u16, false)
            } else if ch.is_ascii_digit() {
                (ch as u16, false)
            } else {
                return Err(format!("Tombol tidak dikenali: '{token}'"));
            }
        }
        _ => return Err(format!("Tombol tidak dikenali: '{token}'")),
    };
    Ok(res)
}

/// Parses a hotkey chord like "Ctrl+Shift+T" into a list of (vk, extended).
pub fn parse_hotkey_chord(chord: &str) -> Result<Vec<(u16, bool)>, String> {
    let parts: Vec<&str> = chord
        .split('+')
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if parts.is_empty() {
        return Err("Hotkey kosong".to_string());
    }
    let mut keys = Vec::with_capacity(parts.len());
    for p in parts {
        keys.push(parse_key_token(p)?);
    }
    Ok(keys)
}

/// Parses a macro string separated by commas or semicolons: "Win+R, notepad, Enter" or "Ctrl+C; Ctrl+V".
pub fn parse_macro_chords(macro_str: &str) -> Result<Vec<Vec<(u16, bool)>>, String> {
    let chunks: Vec<&str> = macro_str
        .split(|c| c == ',' || c == ';')
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if chunks.is_empty() {
        return Err("Macro kosong".to_string());
    }
    let mut seq = Vec::with_capacity(chunks.len());
    for chunk in chunks {
        seq.push(parse_hotkey_chord(chunk)?);
    }
    Ok(seq)
}

#[cfg(target_os = "windows")]
pub fn move_mouse_relative(dx: i32, dy: i32) {
    if dx == 0 && dy == 0 {
        return;
    }
    let input = INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx,
                dy,
                mouseData: 0,
                dwFlags: MOUSEEVENTF_MOVE,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    unsafe {
        let _ = SendInput(&[input], std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn move_mouse_relative(_dx: i32, _dy: i32) {}

#[cfg(target_os = "windows")]
pub fn mouse_button(btn: MouseBtn, pressed: bool) {
    let flag = match (btn, pressed) {
        (MouseBtn::Left, true) => MOUSEEVENTF_LEFTDOWN,
        (MouseBtn::Left, false) => MOUSEEVENTF_LEFTUP,
        (MouseBtn::Right, true) => MOUSEEVENTF_RIGHTDOWN,
        (MouseBtn::Right, false) => MOUSEEVENTF_RIGHTUP,
        (MouseBtn::Middle, true) => MOUSEEVENTF_MIDDLEDOWN,
        (MouseBtn::Middle, false) => MOUSEEVENTF_MIDDLEUP,
    };
    let input = INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx: 0,
                dy: 0,
                mouseData: 0,
                dwFlags: flag,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    unsafe {
        let _ = SendInput(&[input], std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn mouse_button(_btn: MouseBtn, _pressed: bool) {}

#[cfg(target_os = "windows")]
pub fn set_cursor_pos(x: i32, y: i32) {
    unsafe {
        let _ = SetCursorPos(x, y);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn set_cursor_pos(_x: i32, _y: i32) {}

/// Performs a single click or double-click at optional screen coordinates `(x, y)` or current cursor position.
pub fn send_mouse_click_at(button: crate::config::MacroMouseButton, x: Option<i32>, y: Option<i32>) {
    if let (Some(px), Some(py)) = (x, y) {
        set_cursor_pos(px, py);
        std::thread::sleep(std::time::Duration::from_millis(18));
    }
    send_mouse_click(button);
}

/// Performs a single click or double-click at the current cursor position.
pub fn send_mouse_click(button: crate::config::MacroMouseButton) {
    use crate::config::MacroMouseButton;
    match button {
        MacroMouseButton::Left => {
            mouse_button(MouseBtn::Left, true);
            std::thread::sleep(std::time::Duration::from_millis(12));
            mouse_button(MouseBtn::Left, false);
        }
        MacroMouseButton::Right => {
            mouse_button(MouseBtn::Right, true);
            std::thread::sleep(std::time::Duration::from_millis(12));
            mouse_button(MouseBtn::Right, false);
        }
        MacroMouseButton::Middle => {
            mouse_button(MouseBtn::Middle, true);
            std::thread::sleep(std::time::Duration::from_millis(12));
            mouse_button(MouseBtn::Middle, false);
        }
        MacroMouseButton::DoubleLeft => {
            mouse_button(MouseBtn::Left, true);
            std::thread::sleep(std::time::Duration::from_millis(10));
            mouse_button(MouseBtn::Left, false);
            std::thread::sleep(std::time::Duration::from_millis(45));
            mouse_button(MouseBtn::Left, true);
            std::thread::sleep(std::time::Duration::from_millis(10));
            mouse_button(MouseBtn::Left, false);
        }
    }
}

/// Checks if physical Escape key is currently held down (used as emergency stop for repeat macros).
#[cfg(target_os = "windows")]
pub fn is_escape_pressed() -> bool {
    unsafe { (GetAsyncKeyState(0x1B) as u16 & 0x8000) != 0 }
}

#[cfg(not(target_os = "windows"))]
pub fn is_escape_pressed() -> bool {
    false
}

#[cfg(target_os = "windows")]
pub fn scroll_mouse(delta_x: i32, delta_y: i32) {
    let mut inputs = Vec::with_capacity(2);
    if delta_y != 0 {
        inputs.push(INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dx: 0,
                    dy: 0,
                    mouseData: delta_y as u32,
                    dwFlags: MOUSEEVENTF_WHEEL,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        });
    }
    if delta_x != 0 {
        inputs.push(INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dx: 0,
                    dy: 0,
                    mouseData: delta_x as u32,
                    dwFlags: MOUSEEVENTF_HWHEEL,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        });
    }
    if !inputs.is_empty() {
        unsafe {
            let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn scroll_mouse(_delta_x: i32, _delta_y: i32) {}

#[cfg(target_os = "windows")]
fn key_input(vk: u16, extended: bool, key_up: bool) -> INPUT {
    let mut flags = Default::default();
    if extended {
        flags |= KEYEVENTF_EXTENDEDKEY;
    }
    if key_up {
        flags |= KEYEVENTF_KEYUP;
    }
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(vk),
                wScan: 0,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

#[cfg(target_os = "windows")]
pub fn send_key_raw(vk: u16, extended: bool, key_up: bool) {
    let inp = key_input(vk, extended, key_up);
    unsafe {
        let _ = SendInput(&[inp], std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(target_os = "windows")]
pub fn send_chord_keys(keys: &[(u16, bool)]) {
    if keys.is_empty() {
        return;
    }
    let mut inputs = Vec::with_capacity(keys.len() * 2);
    for &(vk, ext) in keys {
        inputs.push(key_input(vk, ext, false));
    }
    for &(vk, ext) in keys.iter().rev() {
        inputs.push(key_input(vk, ext, true));
    }
    unsafe {
        let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn send_chord_keys(_keys: &[(u16, bool)]) {}

#[cfg(target_os = "windows")]
pub fn send_keys_down(keys: &[(u16, bool)]) {
    if keys.is_empty() {
        return;
    }
    let inputs: Vec<INPUT> = keys.iter().map(|&(vk, ext)| key_input(vk, ext, false)).collect();
    unsafe {
        let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn send_keys_down(_keys: &[(u16, bool)]) {}

#[cfg(target_os = "windows")]
pub fn send_keys_up(keys: &[(u16, bool)]) {
    if keys.is_empty() {
        return;
    }
    let inputs: Vec<INPUT> = keys
        .iter()
        .rev()
        .map(|&(vk, ext)| key_input(vk, ext, true))
        .collect();
    unsafe {
        let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn send_keys_up(_keys: &[(u16, bool)]) {}

pub fn is_modifier_vk(vk: u16) -> bool {
    matches!(vk, 0xA0..=0xA5 | 0x10..=0x12 | 0x5B | 0x5C)
}

/// Splits a parsed chord for physical Hold-Key behavior:
/// - Modifier + key (e.g., `Alt+Tab`) -> holds `[Alt]` down while tapping `[Tab]` once.
/// - Single key or modifier-only (e.g., `Space`, `Shift`) -> holds the key(s) continuously down.
pub fn split_hold_chord(keys: &[(u16, bool)]) -> (Vec<(u16, bool)>, Vec<(u16, bool)>) {
    let mut mods = Vec::new();
    let mut non_mods = Vec::new();
    for &k in keys {
        if is_modifier_vk(k.0) {
            mods.push(k);
        } else {
            non_mods.push(k);
        }
    }
    if !mods.is_empty() && !non_mods.is_empty() {
        (mods, non_mods)
    } else {
        (keys.to_vec(), Vec::new())
    }
}

pub fn send_hotkey(chord: &str) -> Result<(), String> {
    let keys = parse_hotkey_chord(chord)?;
    send_chord_keys(&keys);
    Ok(())
}

pub fn send_macro(macro_str: &str) -> Result<(), String> {
    let seq = parse_macro_chords(macro_str)?;
    for (idx, chord) in seq.iter().enumerate() {
        send_chord_keys(chord);
        if idx + 1 < seq.len() {
            std::thread::sleep(std::time::Duration::from_millis(65));
        }
    }
    Ok(())
}

/// Sends arbitrary Unicode text directly into the currently focused Windows control without changing keyboard layout.
#[cfg(target_os = "windows")]
pub fn send_unicode_text(text: &str) {
    if text.is_empty() {
        return;
    }
    let mut inputs = Vec::with_capacity(text.len() * 2);
    for code_unit in text.encode_utf16() {
        inputs.push(INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VIRTUAL_KEY(0),
                    wScan: code_unit,
                    dwFlags: KEYEVENTF_UNICODE,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        });
        inputs.push(INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VIRTUAL_KEY(0),
                    wScan: code_unit,
                    dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        });
    }
    unsafe {
        let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn send_unicode_text(_text: &str) {}

/// Lazily creates a 0x0 unshown owner HWND so the overlay window is owned (`GW_OWNER != NULL`).
/// Standard Win32 rule: owned windows without `WS_EX_APPWINDOW` are ignored by Windows Explorer,
/// Alt+Tab, AND third-party docks/explorers (RustyFile, Seelen UI, Nexus, etc.).
#[cfg(target_os = "windows")]
fn ensure_hidden_owner_hwnd() -> isize {
    use std::sync::atomic::{AtomicIsize, Ordering};
    static OWNER_HWND: AtomicIsize = AtomicIsize::new(0);

    let existing = OWNER_HWND.load(Ordering::Acquire);
    if existing != 0 {
        return existing;
    }
    unsafe {
        let class_wide: Vec<u16> = "STATIC\0".encode_utf16().collect();
        let hinst: HINSTANCE = GetModuleHandleW(None).unwrap_or_default().into();
        if let Ok(owner) = CreateWindowExW(
            WINDOW_EX_STYLE(WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0),
            PCWSTR(class_wide.as_ptr()),
            PCWSTR::null(),
            WINDOW_STYLE(WS_POPUP.0),
            0,
            0,
            0,
            0,
            None,
            None,
            hinst,
            None,
        ) {
            let raw = owner.0 as isize;
            if raw != 0 {
                OWNER_HWND.store(raw, Ordering::Release);
                return raw;
            }
        }
    }
    0
}

/// Marks an overlay window with `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW`, clears `WS_EX_APPWINDOW`,
/// and attaches a hidden Win32 owner window so showing or clicking it never steals focus and
/// never appears in Alt+Tab, Windows Taskbar, or third-party docks/explorers.
#[cfg(target_os = "windows")]
pub fn set_window_no_activate(raw_hwnd: isize) {
    if raw_hwnd == 0 {
        return;
    }
    unsafe {
        let hwnd = HWND(raw_hwnd as *mut core::ffi::c_void);
        let owner = ensure_hidden_owner_hwnd();
        if owner != 0 && GetWindowLongPtrW(hwnd, GWLP_HWNDPARENT) == 0 {
            let _ = SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, owner);
        }
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        let desired = (ex | WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) & !WS_EX_APPWINDOW.0;
        if desired != ex {
            let _ = SetWindowLongW(hwnd, GWL_EXSTYLE, desired as i32);
            let _ = SetWindowPos(
                hwnd,
                HWND::default(),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn set_window_no_activate(_raw_hwnd: isize) {}

/// Atomically enforces `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW`, clears `WS_EX_APPWINDOW`, and toggles
/// `WS_EX_TRANSPARENT` (click-through) directly on the overlay HWND without letting `tao` overwrite
/// extended styles or reset visibility, optionally raising to `HWND_TOPMOST` without activating.
#[cfg(target_os = "windows")]
pub fn apply_overlay_styles(raw_hwnd: isize, click_through: bool, raise_topmost: bool) {
    if raw_hwnd == 0 {
        return;
    }
    unsafe {
        let hwnd = HWND(raw_hwnd as *mut core::ffi::c_void);
        let owner = ensure_hidden_owner_hwnd();
        if owner != 0 && GetWindowLongPtrW(hwnd, GWLP_HWNDPARENT) == 0 {
            let _ = SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, owner);
        }
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        let mut desired = (ex | WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) & !WS_EX_APPWINDOW.0;
        if click_through {
            desired |= WS_EX_TRANSPARENT.0;
        } else {
            desired &= !WS_EX_TRANSPARENT.0;
        }
        let style_changed = desired != ex;
        if style_changed {
            let _ = SetWindowLongW(hwnd, GWL_EXSTYLE, desired as i32);
        }
        if raise_topmost {
            let mut flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER;
            if style_changed {
                flags |= SWP_FRAMECHANGED;
            }
            let _ = SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, flags);
        } else if style_changed {
            let _ = SetWindowPos(
                hwnd,
                HWND::default(),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn apply_overlay_styles(_raw_hwnd: isize, _click_through: bool, _raise_topmost: bool) {}

pub fn run_system_command(cmd: SystemCommand) -> Result<(), String> {
    match cmd {
        SystemCommand::VolumeUp => send_hotkey("VolumeUp"),
        SystemCommand::VolumeDown => send_hotkey("VolumeDown"),
        SystemCommand::VolumeMute => send_hotkey("VolumeMute"),
        SystemCommand::MediaPlayPause => send_hotkey("MediaPlayPause"),
        SystemCommand::MediaNext => send_hotkey("MediaNext"),
        SystemCommand::MediaPrev => send_hotkey("MediaPrev"),
        SystemCommand::SwitchWindow => send_hotkey("Alt+Tab"),
        SystemCommand::BrowserBack => send_hotkey("Alt+Left"),
        SystemCommand::CloseWindow => send_hotkey("Alt+F4"),
        SystemCommand::ShowDesktop => send_hotkey("Win+D"),
        SystemCommand::TaskView => send_hotkey("Win+Tab"),
        SystemCommand::ArrowUp => send_hotkey("Up"),
        SystemCommand::ArrowDown => send_hotkey("Down"),
        SystemCommand::ArrowLeft => send_hotkey("Left"),
        SystemCommand::ArrowRight => send_hotkey("Right"),
        SystemCommand::LockPc => {
            #[cfg(target_os = "windows")]
            {
                Command::new("rundll32.exe")
                    .args(["user32.dll,LockWorkStation"])
                    .spawn()
                    .map_err(|e| format!("Gagal mengunci PC: {e}"))?;
            }
            Ok(())
        }
        SystemCommand::SleepPc => {
            #[cfg(target_os = "windows")]
            unsafe {
                let _ = SetSuspendState(false, false, false);
            }
            Ok(())
        }
        SystemCommand::RestartPc => {
            #[cfg(target_os = "windows")]
            {
                Command::new("shutdown")
                    .args(["/r", "/t", "0"])
                    .creation_flags(0x08000000)
                    .spawn()
                    .map_err(|e| format!("Gagal restart PC: {e}"))?;
            }
            Ok(())
        }
        SystemCommand::ShutdownPc => {
            #[cfg(target_os = "windows")]
            {
                Command::new("shutdown")
                    .args(["/s", "/t", "0"])
                    .creation_flags(0x08000000)
                    .spawn()
                    .map_err(|e| format!("Gagal shutdown PC: {e}"))?;
            }
            Ok(())
        }
        SystemCommand::OpenOsk => {
            #[cfg(target_os = "windows")]
            {
                let _ = Command::new("cmd").args(["/C", "start", "", "osk"]).spawn();
            }
            Ok(())
        }
    }
}

#[cfg(target_os = "windows")]
pub fn get_cursor_monitor_rect() -> MonitorRect {
    unsafe {
        let mut pt = POINT::default();
        let _ = GetCursorPos(&mut pt);
        let hmon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(hmon, &mut info).as_bool() {
            let r = info.rcMonitor;
            return MonitorRect {
                x: r.left,
                y: r.top,
                width: (r.right - r.left).max(640),
                height: (r.bottom - r.top).max(480),
            };
        }
    }
    MonitorRect {
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_cursor_monitor_rect() -> MonitorRect {
    MonitorRect {
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
    }
}

/// Returns the mouse cursor's normalized `(0.0..=1.0, 0.0..=1.0)` position within its active monitor
/// so the Radial Wheel overlay can anchor pixel-accurately at the cursor regardless of DPI scaling.
#[cfg(target_os = "windows")]
pub fn get_cursor_monitor_fraction() -> (f32, f32) {
    unsafe {
        let mut pt = POINT::default();
        let _ = GetCursorPos(&mut pt);
        let hmon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(hmon, &mut info).as_bool() {
            let r = info.rcMonitor;
            let w = (r.right - r.left).max(1) as f32;
            let h = (r.bottom - r.top).max(1) as f32;
            let fx = ((pt.x - r.left) as f32 / w).clamp(0.0, 1.0);
            let fy = ((pt.y - r.top) as f32 / h).clamp(0.0, 1.0);
            return (fx, fy);
        }
    }
    (0.5, 0.5)
}

#[cfg(not(target_os = "windows"))]
pub fn get_cursor_monitor_fraction() -> (f32, f32) {
    (0.5, 0.5)
}

/// Detects whether the current foreground window is a true borderless/exclusive fullscreen app
/// (e.g. a PC game), ignoring PadWheel itself, Windows shell, and normal maximized desktop apps.
#[cfg(target_os = "windows")]
pub fn is_foreground_fullscreen() -> bool {
    unsafe {
        let hwnd: HWND = GetForegroundWindow();
        if hwnd.0.is_null() || !IsWindowVisible(hwnd).as_bool() {
            return false;
        }

        // Never treat PadWheel's own windows (settings or overlay) as a fullscreen game
        let mut fg_pid: u32 = 0;
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut fg_pid));
        if fg_pid == std::process::id() {
            return false;
        }

        let mut cls_buf = [0u16; 128];
        let len = GetClassNameW(hwnd, &mut cls_buf) as usize;
        let class_name = String::from_utf16_lossy(&cls_buf[..len]);
        // Ignore Windows desktop, taskbar, browsers, and WebView2/Tauri windows
        if matches!(
            class_name.as_str(),
            "Progman"
                | "WorkerW"
                | "Shell_TrayWnd"
                | "Shell_SecondaryTrayWnd"
                | "Windows.UI.Core.CoreWindow"
                | "Chrome_WidgetWin_1"
                | "ApplicationFrameWindow"
                | "WRY"
                | "Window Class"
        ) {
            return false;
        }

        // Normal maximized desktop windows keep a caption/thickframe; true fullscreen games are borderless
        let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        if (style & WS_CAPTION.0) != 0 || (style & WS_THICKFRAME.0) != 0 {
            return false;
        }

        let mut win_rect = RECT::default();
        if GetWindowRect(hwnd, &mut win_rect).is_err() {
            return false;
        }
        let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(hmon, &mut info).as_bool() {
            return false;
        }
        let mr = info.rcMonitor;
        win_rect.left <= mr.left
            && win_rect.top <= mr.top
            && win_rect.right >= mr.right
            && win_rect.bottom >= mr.bottom
    }
}

#[cfg(not(target_os = "windows"))]
pub fn is_foreground_fullscreen() -> bool {
    false
}

#[cfg(target_os = "windows")]
fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Launches an executable via Windows `ShellExecuteW` with the `"runas"` verb so apps that
/// require Administrator privileges (OS error 740) trigger the standard Windows UAC prompt.
#[cfg(target_os = "windows")]
pub fn shell_execute_elevated(
    target: &str,
    args: &str,
    working_dir: Option<&str>,
) -> Result<(), String> {
    let verb_w = to_wide_null("runas");
    let file_w = to_wide_null(target);
    let args_trimmed = args.trim();
    let args_w = if args_trimmed.is_empty() {
        None
    } else {
        Some(to_wide_null(args_trimmed))
    };
    let dir_w = working_dir
        .map(str::trim)
        .filter(|d| !d.is_empty())
        .map(to_wide_null);

    let params_ptr = args_w
        .as_ref()
        .map(|v| PCWSTR(v.as_ptr()))
        .unwrap_or(PCWSTR::null());
    let dir_ptr = dir_w
        .as_ref()
        .map(|v| PCWSTR(v.as_ptr()))
        .unwrap_or(PCWSTR::null());

    let code = unsafe {
        ShellExecuteW(
            HWND::default(),
            PCWSTR(verb_w.as_ptr()),
            PCWSTR(file_w.as_ptr()),
            params_ptr,
            dir_ptr,
            SW_SHOWNORMAL,
        )
        .0 as isize
    };

    if code > 32 {
        Ok(())
    } else if code == 5 {
        Err("Permintaan Administrator (UAC) dibatalkan".to_string())
    } else {
        Err(format!("Gagal menjalankan '{target}' sebagai Administrator (kode {code})"))
    }
}

#[cfg(not(target_os = "windows"))]
pub fn shell_execute_elevated(
    target: &str,
    _args: &str,
    _working_dir: Option<&str>,
) -> Result<(), String> {
    Err(format!("Elevated launch tidak didukung untuk '{target}'"))
}

const AUTOSTART_TASK_NAME: &str = "PadWheelAutoStart";

fn xml_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

/// Builds a per-user Windows Task Scheduler XML that launches PadWheel immediately
/// at logon (bypassing Windows' ~10s Registry Run startup delay), works on battery,
/// never expires after 72h, and runs at Above Normal priority (Priority=4).
pub fn build_autostart_task_xml(user_id: &str, exe_path: &str, work_dir: &str) -> String {
    let user_xml = xml_escape(user_id);
    let exe_xml = xml_escape(exe_path);
    let dir_xml = xml_escape(work_dir);
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Launch PadWheel immediately on Windows logon</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>{user_xml}</UserId>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>{user_xml}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>false</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>4</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{exe_xml}</Command>
      <Arguments>--minimized</Arguments>
      <WorkingDirectory>{dir_xml}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"#
    )
}

#[cfg(target_os = "windows")]
fn set_run_registry_entry(exe_path: Option<&str>) -> Result<(), String> {
    let subkey = to_wide_null(r"Software\Microsoft\Windows\CurrentVersion\Run");
    let value_name = to_wide_null("PadWheel");
    unsafe {
        let mut hkey = HKEY::default();
        let status = RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            0,
            KEY_SET_VALUE,
            &mut hkey,
        );
        if status.is_err() {
            return Err(format!("Gagal membuka registry Run: {:?}", status));
        }
        let result = if let Some(exe) = exe_path {
            let quoted = format!("\"{exe}\" --minimized");
            let data_u16 = to_wide_null(&quoted);
            let data_bytes: &[u8] = std::slice::from_raw_parts(
                data_u16.as_ptr() as *const u8,
                data_u16.len() * 2,
            );
            RegSetValueExW(
                hkey,
                PCWSTR(value_name.as_ptr()),
                0,
                REG_SZ,
                Some(data_bytes),
            )
            .ok()
            .map_err(|e| format!("Gagal menulis registry Auto-Start: {e}"))
        } else {
            let _ = RegDeleteValueW(hkey, PCWSTR(value_name.as_ptr()));
            Ok(())
        };
        let _ = RegCloseKey(hkey);
        let _ = PWSTR::null();
        let _ = LPARAM(0);
        result
    }
}

#[cfg(target_os = "windows")]
fn register_autostart_scheduled_task(exe: &std::path::Path) -> Result<(), String> {
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let username = std::env::var("USERNAME").map_err(|_| "USERNAME tidak ditemukan".to_string())?;
    let user_id = match std::env::var("USERDOMAIN") {
        Ok(dom) if !dom.trim().is_empty() => format!("{}\\{}", dom.trim(), username.trim()),
        _ => username.trim().to_string(),
    };
    let exe_str = exe.to_string_lossy().to_string();
    let work_dir = exe
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();

    let xml = build_autostart_task_xml(&user_id, &exe_str, &work_dir);
    let mut utf16_bytes = Vec::with_capacity(2 + xml.len() * 2);
    utf16_bytes.extend_from_slice(&[0xFF, 0xFE]); // UTF-16LE BOM
    for unit in xml.encode_utf16() {
        utf16_bytes.extend_from_slice(&unit.to_le_bytes());
    }

    let tmp_path = std::env::temp_dir().join(format!(
        "padwheel_autostart_{}.xml",
        std::process::id()
    ));
    std::fs::write(&tmp_path, &utf16_bytes)
        .map_err(|e| format!("Gagal menulis XML Task Scheduler: {e}"))?;

    let status = Command::new("schtasks.exe")
        .args([
            "/Create",
            "/TN",
            AUTOSTART_TASK_NAME,
            "/XML",
            &tmp_path.to_string_lossy(),
            "/F",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let _ = std::fs::remove_file(&tmp_path);

    let output = status.map_err(|e| format!("Gagal menjalankan schtasks: {e}"))?;
    if output.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(format!("schtasks gagal: {}", stderr.trim()))
    }
}

#[cfg(target_os = "windows")]
fn delete_autostart_scheduled_task() {
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let _ = Command::new("schtasks.exe")
        .args(["/Delete", "/TN", AUTOSTART_TASK_NAME, "/F"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
}

/// Configures instant Windows logon auto-start via Task Scheduler (bypasses ~10s Run delay),
/// falling back cleanly to HKCU\Software\Microsoft\Windows\CurrentVersion\Run if Task Scheduler
/// is restricted. Always cleans up duplicates so PadWheel never double-launches.
#[cfg(target_os = "windows")]
pub fn set_autostart_registry(enabled: bool) -> Result<(), String> {
    if enabled {
        let exe = std::env::current_exe()
            .map_err(|e| format!("Gagal membaca path executable: {e}"))?;
        if register_autostart_scheduled_task(&exe).is_ok() {
            // Remove legacy Run key so PadWheel does not launch twice
            let _ = set_run_registry_entry(None);
            Ok(())
        } else {
            let exe_str = exe.to_string_lossy().to_string();
            set_run_registry_entry(Some(&exe_str))
        }
    } else {
        delete_autostart_scheduled_task();
        set_run_registry_entry(None)
    }
}

#[cfg(not(target_os = "windows"))]
pub fn set_autostart_registry(_enabled: bool) -> Result<(), String> {
    Ok(())
}

const SINGLE_INSTANCE_WAKE_EVENT: &str = "Local\\PadWheel_ShowSettings_Event_v1";

/// Ensures only one PadWheel instance runs per user session.
/// If another instance is already active and this launch is NOT `--minimized`,
/// signals the running instance to lazily recreate/focus Control Center (even if destroyed to save RAM).
#[cfg(target_os = "windows")]
pub fn acquire_single_instance(is_minimized_launch: bool) -> bool {
    let mutex_name = to_wide_null("Local\\PadWheel_SingleInstance_v1");
    unsafe {
        let handle = CreateMutexW(None, false, PCWSTR(mutex_name.as_ptr()));
        let already_exists = GetLastError() == ERROR_ALREADY_EXISTS;
        if handle.is_ok() && !already_exists {
            // Keep mutex handle open for the process lifetime.
            return true;
        }
        if !is_minimized_launch {
            let ev_name = to_wide_null(SINGLE_INSTANCE_WAKE_EVENT);
            if let Ok(ev) = OpenEventW(EVENT_MODIFY_STATE, false, PCWSTR(ev_name.as_ptr())) {
                let _ = SetEvent(ev);
            } else {
                let title = to_wide_null("PadWheel — Control Center");
                if let Ok(hwnd) = FindWindowW(PCWSTR::null(), PCWSTR(title.as_ptr())) {
                    if !hwnd.0.is_null() {
                        let _ = ShowWindow(hwnd, SW_SHOW);
                        let _ = ShowWindow(hwnd, SW_RESTORE);
                        let _ = SetForegroundWindow(hwnd);
                    }
                }
            }
        }
        false
    }
}

#[cfg(not(target_os = "windows"))]
pub fn acquire_single_instance(_is_minimized_launch: bool) -> bool {
    true
}

/// Spawns a zero-CPU kernel wait thread that wakes Control Center when a second instance launches.
#[cfg(target_os = "windows")]
pub fn spawn_single_instance_wake_listener<F>(on_wake: F)
where
    F: Fn() + Send + 'static,
{
    std::thread::spawn(move || {
        let ev_name = to_wide_null(SINGLE_INSTANCE_WAKE_EVENT);
        unsafe {
            let Ok(ev) = CreateEventW(None, false, false, PCWSTR(ev_name.as_ptr())) else {
                return;
            };
            loop {
                let wait = WaitForSingleObject(ev, INFINITE);
                if wait.0 == 0 {
                    on_wake();
                } else {
                    break;
                }
            }
        }
    });
}

#[cfg(not(target_os = "windows"))]
pub fn spawn_single_instance_wake_listener<F>(_on_wake: F)
where
    F: Fn() + Send + 'static,
{
}

/// Maps a Windows Virtual-Key code back to a canonical token accepted by `parse_hotkey_chord`.
pub fn vk_to_token(vk: u16) -> Option<String> {
    let s = match vk {
        0x04 => "MouseMiddle",
        0x05 => "Mouse4",
        0x06 => "Mouse5",
        0x08 => "Backspace",
        0x09 => "Tab",
        0x0D => "Enter",
        0x1B => "Esc",
        0x20 => "Space",
        0x21 => "PageUp",
        0x22 => "PageDown",
        0x23 => "End",
        0x24 => "Home",
        0x25 => "Left",
        0x26 => "Up",
        0x27 => "Right",
        0x28 => "Down",
        0x2C => "PrintScreen",
        0x2D => "Insert",
        0x2E => "Delete",
        0x70 => "F1",
        0x71 => "F2",
        0x72 => "F3",
        0x73 => "F4",
        0x74 => "F5",
        0x75 => "F6",
        0x76 => "F7",
        0x77 => "F8",
        0x78 => "F9",
        0x79 => "F10",
        0x7A => "F11",
        0x7B => "F12",
        0xAD => "VolumeMute",
        0xAE => "VolumeDown",
        0xAF => "VolumeUp",
        0xB0 => "MediaNext",
        0xB1 => "MediaPrev",
        0xB2 => "MediaStop",
        0xB3 => "MediaPlayPause",
        0xBA => ";",
        0xBB => "=",
        0xBC => ",",
        0xBD => "-",
        0xBE => ".",
        0xBF => "/",
        0xDB => "[",
        0xDD => "]",
        0x30..=0x39 => return Some(((vk as u8) as char).to_string()),
        0x41..=0x5A => return Some(((vk as u8) as char).to_string()),
        0x60..=0x69 => return Some((((vk - 0x60) as u8 + b'0') as char).to_string()),
        _ => return None,
    };
    Some(s.to_string())
}

pub fn format_recorded_hotkey(ctrl: bool, alt: bool, shift: bool, win: bool, key: &str) -> String {
    let mut parts: Vec<&str> = Vec::with_capacity(5);
    if ctrl {
        parts.push("Ctrl");
    }
    if alt {
        parts.push("Alt");
    }
    if shift {
        parts.push("Shift");
    }
    if win {
        parts.push("Win");
    }
    parts.push(key);
    parts.join("+")
}

pub fn format_modifier_only_hotkey(ctrl: bool, alt: bool, shift: bool, win: bool) -> Option<String> {
    let mut parts: Vec<&str> = Vec::with_capacity(4);
    if ctrl {
        parts.push("Ctrl");
    }
    if alt {
        parts.push("Alt");
    }
    if shift {
        parts.push("Shift");
    }
    if win {
        parts.push("Win");
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("+"))
    }
}

#[cfg(target_os = "windows")]
mod ll_recorder {
    use super::*;
    use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    const MOD_CTRL: u8 = 1;
    const MOD_ALT: u8 = 2;
    const MOD_SHIFT: u8 = 4;
    const MOD_WIN: u8 = 8;

    static NEXT_SESSION_ID: AtomicU64 = AtomicU64::new(1);
    static ACTIVE_SESSION: AtomicU64 = AtomicU64::new(0);
    static ALLOW_MOUSE: AtomicBool = AtomicBool::new(false);
    static MOD_FLAGS: AtomicU8 = AtomicU8::new(0);
    static RESULT_LOCK: Mutex<Option<(u64, String)>> = Mutex::new(None);

    pub fn is_recording() -> bool {
        ACTIVE_SESSION.load(Ordering::Acquire) != 0
    }

    fn modifier_bit(vk: u16) -> Option<u8> {
        match vk {
            0xA2 | 0xA3 | 0x11 => Some(MOD_CTRL),
            0xA4 | 0xA5 | 0x12 => Some(MOD_ALT),
            0xA0 | 0xA1 | 0x10 => Some(MOD_SHIFT),
            0x5B | 0x5C => Some(MOD_WIN),
            _ => None,
        }
    }

    #[inline]
    fn is_vk_down_async(vk: i32) -> bool {
        unsafe { (GetAsyncKeyState(vk) as u16 & 0x8000) != 0 }
    }

    fn read_async_mod_flags() -> u8 {
        let mut f = 0u8;
        if is_vk_down_async(0xA2) || is_vk_down_async(0xA3) || is_vk_down_async(0x11) {
            f |= MOD_CTRL;
        }
        if is_vk_down_async(0xA4) || is_vk_down_async(0xA5) || is_vk_down_async(0x12) {
            f |= MOD_ALT;
        }
        if is_vk_down_async(0xA0) || is_vk_down_async(0xA1) || is_vk_down_async(0x10) {
            f |= MOD_SHIFT;
        }
        if is_vk_down_async(0x5B) || is_vk_down_async(0x5C) {
            f |= MOD_WIN;
        }
        f
    }

    fn format_modifier_preview(flags: u8) -> String {
        let mut parts: Vec<&str> = Vec::with_capacity(4);
        if (flags & MOD_CTRL) != 0 {
            parts.push("Ctrl");
        }
        if (flags & MOD_ALT) != 0 {
            parts.push("Alt");
        }
        if (flags & MOD_SHIFT) != 0 {
            parts.push("Shift");
        }
        if (flags & MOD_WIN) != 0 {
            parts.push("Win");
        }
        if parts.is_empty() {
            String::new()
        } else {
            format!("{} + ...", parts.join(" + "))
        }
    }

    unsafe extern "system" fn ll_keyboard_proc(
        code: i32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        let active_sid = ACTIVE_SESSION.load(Ordering::Acquire);
        if code < 0 || active_sid == 0 {
            return CallNextHookEx(None, code, wparam, lparam);
        }

        let kb = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
        let vk = kb.vkCode as u16;
        let msg = wparam.0 as u32;
        let is_down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
        let is_up = msg == WM_KEYUP || msg == WM_SYSKEYUP;

        if let Some(bit) = modifier_bit(vk) {
            if is_down {
                MOD_FLAGS.fetch_or(bit, Ordering::SeqCst);
            } else if is_up {
                MOD_FLAGS.fetch_and(!bit, Ordering::SeqCst);
            }
            // Swallow Win and Alt while recording so Start Menu / window menu / Alt+F4 never fire
            if bit == MOD_WIN || bit == MOD_ALT {
                return LRESULT(1);
            }
            return CallNextHookEx(None, code, wparam, lparam);
        }

        if is_down {
            if let Some(key_token) = vk_to_token(vk) {
                let flags = MOD_FLAGS.load(Ordering::SeqCst) | read_async_mod_flags();
                let combo = format_recorded_hotkey(
                    (flags & MOD_CTRL) != 0,
                    (flags & MOD_ALT) != 0,
                    (flags & MOD_SHIFT) != 0,
                    (flags & MOD_WIN) != 0,
                    &key_token,
                );
                if let Ok(mut guard) = RESULT_LOCK.lock() {
                    *guard = Some((active_sid, combo));
                }
                let _ = ACTIVE_SESSION.compare_exchange(
                    active_sid,
                    0,
                    Ordering::SeqCst,
                    Ordering::Relaxed,
                );
                // Swallow BOTH the recorded key-down and its upcoming key-up so apps never see it
                wheel_kbd::mark_swallowed_vk(vk);
                return LRESULT(1);
            }
        }

        // Let unrelated key-ups pass through so previously held keys never get stuck
        CallNextHookEx(None, code, wparam, lparam)
    }

    unsafe extern "system" fn ll_mouse_record_proc(
        code: i32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        let active_sid = ACTIVE_SESSION.load(Ordering::Acquire);
        if code < 0 || active_sid == 0 || !ALLOW_MOUSE.load(Ordering::Acquire) {
            return CallNextHookEx(None, code, wparam, lparam);
        }
        let ms = &*(lparam.0 as *const MSLLHOOKSTRUCT);
        if (ms.flags & 0x01) != 0 {
            return CallNextHookEx(None, code, wparam, lparam);
        }
        let msg = wparam.0 as u32;
        let vk_opt: Option<u16> = match msg {
            WM_MBUTTONDOWN => Some(0x04),
            WM_XBUTTONDOWN => match (ms.mouseData >> 16) as u16 {
                1 => Some(0x05),
                2 => Some(0x06),
                _ => None,
            },
            _ => None,
        };
        if let Some(vk) = vk_opt {
            if let Some(token) = vk_to_token(vk) {
                let flags = MOD_FLAGS.load(Ordering::SeqCst) | read_async_mod_flags();
                let combo = format_recorded_hotkey(
                    (flags & MOD_CTRL) != 0,
                    (flags & MOD_ALT) != 0,
                    (flags & MOD_SHIFT) != 0,
                    (flags & MOD_WIN) != 0,
                    &token,
                );
                if let Ok(mut guard) = RESULT_LOCK.lock() {
                    *guard = Some((active_sid, combo));
                }
                let _ = ACTIVE_SESSION.compare_exchange(
                    active_sid,
                    0,
                    Ordering::SeqCst,
                    Ordering::Relaxed,
                );
                wheel_kbd::mark_swallowed_vk(vk);
                return LRESULT(1);
            }
        }
        CallNextHookEx(None, code, wparam, lparam)
    }

    pub fn capture_hotkey<F>(
        cancel: Arc<AtomicBool>,
        timeout_ms: u64,
        allow_mouse: bool,
        on_preview: F,
    ) -> Result<Option<String>, String>
    where
        F: Fn(String),
    {
        let sid = NEXT_SESSION_ID.fetch_add(1, Ordering::SeqCst);
        let init_mods = read_async_mod_flags();
        MOD_FLAGS.store(init_mods, Ordering::SeqCst);
        ALLOW_MOUSE.store(allow_mouse, Ordering::SeqCst);
        if let Ok(mut guard) = RESULT_LOCK.lock() {
            *guard = None;
        }
        ACTIVE_SESSION.store(sid, Ordering::SeqCst);

        // Ensure a Win32 message queue exists on this dedicated thread before installing hooks
        let mut msg = MSG::default();
        unsafe {
            let _ = PeekMessageW(&mut msg, None, 0, 0, PM_NOREMOVE);
        }

        // Install WH_KEYBOARD_LL (and optional WH_MOUSE_LL for Middle/Side mouse buttons).
        let hook_opt = unsafe { GetModuleHandleW(None) }
            .ok()
            .and_then(|hmod| {
                unsafe {
                    SetWindowsHookExW(
                        WH_KEYBOARD_LL,
                        Some(ll_keyboard_proc),
                        HINSTANCE::from(hmod),
                        0,
                    )
                }
                .ok()
            });
        let mouse_hook_opt = if allow_mouse {
            unsafe { GetModuleHandleW(None) }.ok().and_then(|hmod| {
                unsafe {
                    SetWindowsHookExW(
                        WH_MOUSE_LL,
                        Some(ll_mouse_record_proc),
                        HINSTANCE::from(hmod),
                        0,
                    )
                }
                .ok()
            })
        } else {
            None
        };

        // Snapshot already-held keys/mouse buttons so we only trigger on fresh press edges
        let mut prev_down = [false; 256];
        let start_vk = if allow_mouse { 0x04u16 } else { 0x08u16 };
        for vk in start_vk..=0xDFu16 {
            if modifier_bit(vk).is_none() && vk_to_token(vk).is_some() {
                prev_down[vk as usize] = is_vk_down_async(vk as i32);
            }
        }

        let deadline = Instant::now() + Duration::from_millis(timeout_ms.clamp(2000, 30000));
        let mut last_mods: u8 = 0;
        let mut initial_mods: u8 = init_mods;
        let mut peak_mods: u8 = 0;
        let mut saw_fresh_mod = false;

        while ACTIVE_SESSION.load(Ordering::Acquire) == sid
            && !cancel.load(Ordering::Acquire)
            && Instant::now() < deadline
        {
            // Alertably wait up to 12ms for any Win32 hook message so WH_KEYBOARD_LL fires instantly
            unsafe {
                let _ = MsgWaitForMultipleObjects(None, false, 12, QS_ALLINPUT);
                while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                    let _ = TranslateMessage(&msg);
                    let _ = DispatchMessageW(&msg);
                }
            }

            if ACTIVE_SESSION.load(Ordering::Acquire) != sid || cancel.load(Ordering::Acquire) {
                break;
            }

            // Combine hook-tracked modifiers with hardware async state for accurate live preview
            let curr_mods = MOD_FLAGS.load(Ordering::SeqCst) | read_async_mod_flags();
            initial_mods &= curr_mods;
            let fresh_mods = curr_mods & !initial_mods;
            if fresh_mods != 0 {
                peak_mods |= fresh_mods;
                saw_fresh_mod = true;
            } else if saw_fresh_mod && curr_mods == 0 && peak_mods != 0 {
                if let Some(combo) = format_modifier_only_hotkey(
                    (peak_mods & MOD_CTRL) != 0,
                    (peak_mods & MOD_ALT) != 0,
                    (peak_mods & MOD_SHIFT) != 0,
                    (peak_mods & MOD_WIN) != 0,
                ) {
                    if let Ok(mut guard) = RESULT_LOCK.lock() {
                        *guard = Some((sid, combo));
                    }
                    let _ = ACTIVE_SESSION.compare_exchange(
                        sid,
                        0,
                        Ordering::SeqCst,
                        Ordering::Relaxed,
                    );
                    break;
                }
            }
            if curr_mods != last_mods {
                last_mods = curr_mods;
                on_preview(format_modifier_preview(curr_mods));
            }

            // Hardware edge-transition fallback (immune to WH_KEYBOARD_LL filtering/anti-cheat)
            for vk in start_vk..=0xDFu16 {
                if modifier_bit(vk).is_some() {
                    continue;
                }
                let Some(token) = vk_to_token(vk) else {
                    continue;
                };
                let down = is_vk_down_async(vk as i32);
                if down && !prev_down[vk as usize] {
                    let flags = MOD_FLAGS.load(Ordering::SeqCst) | read_async_mod_flags();
                    let combo = format_recorded_hotkey(
                        (flags & MOD_CTRL) != 0,
                        (flags & MOD_ALT) != 0,
                        (flags & MOD_SHIFT) != 0,
                        (flags & MOD_WIN) != 0,
                        &token,
                    );
                    if let Ok(mut guard) = RESULT_LOCK.lock() {
                        *guard = Some((sid, combo));
                    }
                    let _ = ACTIVE_SESSION.compare_exchange(
                        sid,
                        0,
                        Ordering::SeqCst,
                        Ordering::Relaxed,
                    );
                    break;
                }
                prev_down[vk as usize] = down;
            }
        }

        let _ = ACTIVE_SESSION.compare_exchange(sid, 0, Ordering::SeqCst, Ordering::Relaxed);
        ALLOW_MOUSE.store(false, Ordering::SeqCst);
        if let Some(hook) = hook_opt {
            unsafe {
                let _ = UnhookWindowsHookEx(hook);
            }
        }
        if let Some(mhook) = mouse_hook_opt {
            unsafe {
                let _ = UnhookWindowsHookEx(mhook);
            }
        }

        let captured = RESULT_LOCK.lock().ok().and_then(|mut g| {
            if g.as_ref().map(|(s, _)| *s == sid).unwrap_or(false) {
                g.take().map(|(_, combo)| combo)
            } else {
                None
            }
        });
        Ok(captured)
    }
}

#[cfg(target_os = "windows")]
pub fn capture_next_hotkey<F>(
    cancel: std::sync::Arc<std::sync::atomic::AtomicBool>,
    timeout_ms: u64,
    allow_mouse: bool,
    on_preview: F,
) -> Result<Option<String>, String>
where
    F: Fn(String),
{
    ll_recorder::capture_hotkey(cancel, timeout_ms, allow_mouse, on_preview)
}

#[cfg(not(target_os = "windows"))]
pub fn capture_next_hotkey<F>(
    _cancel: std::sync::Arc<std::sync::atomic::AtomicBool>,
    _timeout_ms: u64,
    _allow_mouse: bool,
    _on_preview: F,
) -> Result<Option<String>, String>
where
    F: Fn(String),
{
    Ok(None)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WheelKeyAction {
    ToggleWheel,
    NextCategory,
    PrevCategory,
    StepNext,
    StepPrev,
    Confirm,
    CloseWheel,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GlobalHotkeySpec {
    pub vk: u16,
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub win: bool,
}

pub fn parse_global_hotkey_spec(raw: &str) -> Option<GlobalHotkeySpec> {
    let chord = parse_hotkey_chord(raw).ok()?;
    let mut ctrl = false;
    let mut alt = false;
    let mut shift = false;
    let mut win = false;
    let mut target_vk: Option<u16> = None;

    for (vk, _ext) in chord {
        match vk {
            0xA2 | 0xA3 | 0x11 => ctrl = true,
            0xA4 | 0xA5 | 0x12 => alt = true,
            0xA0 | 0xA1 | 0x10 => shift = true,
            0x5B | 0x5C => win = true,
            other => target_vk = Some(other),
        }
    }

    let vk = target_vk?;
    if vk >= 256 {
        return None;
    }
    Some(GlobalHotkeySpec {
        vk,
        ctrl,
        alt,
        shift,
        win,
    })
}

#[cfg(target_os = "windows")]
mod wheel_kbd {
    use super::*;
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::{mpsc, Mutex, OnceLock};

    const SPEC_FLAG_CTRL: u32 = 1 << 16;
    const SPEC_FLAG_ALT: u32 = 1 << 17;
    const SPEC_FLAG_SHIFT: u32 = 1 << 18;
    const SPEC_FLAG_WIN: u32 = 1 << 19;
    const SPEC_FLAG_ENABLED: u32 = 1 << 20;

    static WHEEL_OPEN: AtomicBool = AtomicBool::new(false);
    static GLOBAL_SPEC: AtomicU32 = AtomicU32::new(0);
    static SUPPRESS_MOD_MENU: AtomicBool = AtomicBool::new(false);
    static ACTION_TX: Mutex<Option<mpsc::Sender<WheelKeyAction>>> = Mutex::new(None);
    static STARTED: OnceLock<()> = OnceLock::new();

    static SWALLOWED_DOWN: [AtomicBool; 256] = [const { AtomicBool::new(false) }; 256];

    pub fn mark_swallowed_vk(vk: u16) {
        if (vk as usize) < 256 {
            SWALLOWED_DOWN[vk as usize].store(true, Ordering::Release);
        }
    }

    pub fn set_wheel_open(open: bool) {
        WHEEL_OPEN.store(open, Ordering::Release);
    }

    pub fn set_global_hotkey(raw: &str) {
        let packed = match parse_global_hotkey_spec(raw) {
            Some(spec) => {
                let mut v = (spec.vk as u32) | SPEC_FLAG_ENABLED;
                if spec.ctrl {
                    v |= SPEC_FLAG_CTRL;
                }
                if spec.alt {
                    v |= SPEC_FLAG_ALT;
                }
                if spec.shift {
                    v |= SPEC_FLAG_SHIFT;
                }
                if spec.win {
                    v |= SPEC_FLAG_WIN;
                }
                v
            }
            None => 0,
        };
        GLOBAL_SPEC.store(packed, Ordering::Release);
    }

    #[inline]
    fn is_down(vk: i32) -> bool {
        unsafe { (GetAsyncKeyState(vk) as u16 & 0x8000) != 0 }
    }

    #[inline]
    fn emit_action(act: WheelKeyAction) {
        if let Ok(guard) = ACTION_TX.try_lock() {
            if let Some(tx) = guard.as_ref() {
                let _ = tx.send(act);
            }
        }
    }

    fn send_vk_noname_mask() {
        // Inject a harmless unassigned key (VK_NONAME = 0xFC) so releasing Alt/Win after
        // a swallowed global shortcut (e.g. Ctrl+Alt+Space or Alt+Space) never focuses
        // the browser menu bar or pops the Windows Start Menu.
        let inputs = [
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VIRTUAL_KEY(0xFC),
                        ..Default::default()
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VIRTUAL_KEY(0xFC),
                        dwFlags: KEYEVENTF_KEYUP,
                        ..Default::default()
                    },
                },
            },
        ];
        unsafe {
            let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
        }
    }

    unsafe extern "system" fn wheel_ll_proc(
        code: i32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if code < 0 {
            return CallNextHookEx(None, code, wparam, lparam);
        }
        let kb = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
        // Ignore synthetic/injected keystrokes (LLKHF_INJECTED = 0x10)
        if (kb.flags.0 & 0x10) != 0 {
            return CallNextHookEx(None, code, wparam, lparam);
        }

        // Yield cleanly while the hotkey recorder is actively capturing a new shortcut
        if ll_recorder::is_recording() {
            return CallNextHookEx(None, code, wparam, lparam);
        }

        let vk = kb.vkCode as usize;
        if vk >= 256 {
            return CallNextHookEx(None, code, wparam, lparam);
        }
        let msg = wparam.0 as u32;
        let is_down_ev = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
        let is_up_ev = msg == WM_KEYUP || msg == WM_SYSKEYUP;

        // 1. Always swallow the matching KEY_UP for any key we swallowed on KEY_DOWN — even
        // if the wheel just closed or modifiers were released first (stops Space UP from pausing YouTube!).
        if is_up_ev {
            if SWALLOWED_DOWN[vk].swap(false, Ordering::AcqRel) {
                return LRESULT(1);
            }
            // If Alt or Win is released right after our swallowed global hotkey, mask the bare
            // modifier tap so Chrome's menu bar / Windows Start Menu never activates.
            let is_alt_or_win = matches!(vk, 0xA4 | 0xA5 | 0x12 | 0x5B | 0x5C);
            if is_alt_or_win && SUPPRESS_MOD_MENU.swap(false, Ordering::AcqRel) {
                send_vk_noname_mask();
            }
            return CallNextHookEx(None, code, wparam, lparam);
        }

        if !is_down_ev {
            return CallNextHookEx(None, code, wparam, lparam);
        }

        let alt = is_down(0xA4) || is_down(0xA5) || is_down(0x12);
        let ctrl = is_down(0xA2) || is_down(0xA3) || is_down(0x11);
        let win = is_down(0x5B) || is_down(0x5C);
        let shift = is_down(0xA0) || is_down(0xA1) || is_down(0x10);

        // 2. Global Wheel Hotkey (e.g. Ctrl+Alt+Space) — swallows DOWN, key-repeats, AND UP!
        let packed = GLOBAL_SPEC.load(Ordering::Acquire);
        if (packed & SPEC_FLAG_ENABLED) != 0 {
            let target_vk = (packed & 0xFFFF) as usize;
            if vk == target_vk {
                let req_ctrl = (packed & SPEC_FLAG_CTRL) != 0;
                let req_alt = (packed & SPEC_FLAG_ALT) != 0;
                let req_shift = (packed & SPEC_FLAG_SHIFT) != 0;
                let req_win = (packed & SPEC_FLAG_WIN) != 0;

                // Swallow auto-repeats even if modifiers were released while key is still held
                if SWALLOWED_DOWN[vk].load(Ordering::Acquire) {
                    return LRESULT(1);
                }
                if ctrl == req_ctrl && alt == req_alt && shift == req_shift && win == req_win {
                    SWALLOWED_DOWN[vk].store(true, Ordering::Release);
                    if req_alt || req_win {
                        SUPPRESS_MOD_MENU.store(true, Ordering::Release);
                    }
                    emit_action(WheelKeyAction::ToggleWheel);
                    return LRESULT(1);
                }
            }
        }

        // 3. Wheel-Open Navigation Keys — swallows BOTH DOWN and UP without stealing focus!
        if WHEEL_OPEN.load(Ordering::Acquire) && !alt && !ctrl && !win {
            match vk {
                0x09 => {
                    // Tab / Shift+Tab -> Cycle Categories
                    SWALLOWED_DOWN[vk].store(true, Ordering::Release);
                    emit_action(if shift {
                        WheelKeyAction::PrevCategory
                    } else {
                        WheelKeyAction::NextCategory
                    });
                    return LRESULT(1);
                }
                0x1B => {
                    // Esc -> Exit Group or Close Wheel
                    SWALLOWED_DOWN[vk].store(true, Ordering::Release);
                    emit_action(WheelKeyAction::CloseWheel);
                    return LRESULT(1);
                }
                0x0D | 0x20 if !shift => {
                    // Enter / bare Space -> Confirm or Run active slot (never leaks Space to YouTube!)
                    let already = SWALLOWED_DOWN[vk].swap(true, Ordering::AcqRel);
                    if !already {
                        emit_action(WheelKeyAction::Confirm);
                    }
                    return LRESULT(1);
                }
                0x27 | 0x28 if !shift => {
                    // ArrowRight / ArrowDown -> Next slot
                    SWALLOWED_DOWN[vk].store(true, Ordering::Release);
                    emit_action(WheelKeyAction::StepNext);
                    return LRESULT(1);
                }
                0x25 | 0x26 if !shift => {
                    // ArrowLeft / ArrowUp -> Previous slot
                    SWALLOWED_DOWN[vk].store(true, Ordering::Release);
                    emit_action(WheelKeyAction::StepPrev);
                    return LRESULT(1);
                }
                _ => {}
            }
        }

        CallNextHookEx(None, code, wparam, lparam)
    }

    unsafe extern "system" fn wheel_mouse_ll_proc(
        code: i32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if code < 0 {
            return CallNextHookEx(None, code, wparam, lparam);
        }
        let ms = &*(lparam.0 as *const MSLLHOOKSTRUCT);
        // Ignore synthetic/injected mouse events (LLMHF_INJECTED = 0x01)
        if (ms.flags & 0x01) != 0 {
            return CallNextHookEx(None, code, wparam, lparam);
        }
        if ll_recorder::is_recording() {
            return CallNextHookEx(None, code, wparam, lparam);
        }

        let msg = wparam.0 as u32;

        // 1. Scroll Mouse Wheel while Radial Wheel is open -> switch categories (never leaks scroll!)
        if msg == WM_MOUSEWHEEL && WHEEL_OPEN.load(Ordering::Acquire) {
            let delta = (ms.mouseData >> 16) as i16;
            if delta < 0 {
                emit_action(WheelKeyAction::NextCategory);
            } else if delta > 0 {
                emit_action(WheelKeyAction::PrevCategory);
            }
            return LRESULT(1);
        }

        // 2. Global Mouse Button Trigger (MouseMiddle = 0x04, Mouse4 = 0x05, Mouse5 = 0x06)
        let (vk_opt, is_down_ev, is_up_ev): (Option<usize>, bool, bool) = match msg {
            WM_MBUTTONDOWN => (Some(0x04), true, false),
            WM_MBUTTONUP => (Some(0x04), false, true),
            WM_XBUTTONDOWN => match (ms.mouseData >> 16) as u16 {
                1 => (Some(0x05), true, false),
                2 => (Some(0x06), true, false),
                _ => (None, false, false),
            },
            WM_XBUTTONUP => match (ms.mouseData >> 16) as u16 {
                1 => (Some(0x05), false, true),
                2 => (Some(0x06), false, true),
                _ => (None, false, false),
            },
            _ => (None, false, false),
        };

        if let Some(vk) = vk_opt {
            if is_up_ev {
                if SWALLOWED_DOWN[vk].swap(false, Ordering::AcqRel) {
                    return LRESULT(1);
                }
                return CallNextHookEx(None, code, wparam, lparam);
            }
            if is_down_ev {
                let packed = GLOBAL_SPEC.load(Ordering::Acquire);
                if (packed & SPEC_FLAG_ENABLED) != 0 && (packed & 0xFFFF) as usize == vk {
                    let alt = is_down(0xA4) || is_down(0xA5) || is_down(0x12);
                    let ctrl = is_down(0xA2) || is_down(0xA3) || is_down(0x11);
                    let win = is_down(0x5B) || is_down(0x5C);
                    let shift = is_down(0xA0) || is_down(0xA1) || is_down(0x10);

                    let req_ctrl = (packed & SPEC_FLAG_CTRL) != 0;
                    let req_alt = (packed & SPEC_FLAG_ALT) != 0;
                    let req_shift = (packed & SPEC_FLAG_SHIFT) != 0;
                    let req_win = (packed & SPEC_FLAG_WIN) != 0;

                    if ctrl == req_ctrl && alt == req_alt && shift == req_shift && win == req_win {
                        SWALLOWED_DOWN[vk].store(true, Ordering::Release);
                        if req_alt || req_win {
                            SUPPRESS_MOD_MENU.store(true, Ordering::Release);
                        }
                        emit_action(WheelKeyAction::ToggleWheel);
                        return LRESULT(1);
                    }
                }
            }
        }

        CallNextHookEx(None, code, wparam, lparam)
    }

    pub fn ensure_started<F>(on_action: F)
    where
        F: Fn(WheelKeyAction) + Send + 'static,
    {
        STARTED.get_or_init(|| {
            std::thread::spawn(move || {
                let (tx, rx) = mpsc::channel::<WheelKeyAction>();
                if let Ok(mut guard) = ACTION_TX.lock() {
                    *guard = Some(tx);
                }

                let mut msg = MSG::default();
                unsafe {
                    let _ = PeekMessageW(&mut msg, None, 0, 0, PM_NOREMOVE);
                }

                let _hook_opt = unsafe { GetModuleHandleW(None) }
                    .ok()
                    .and_then(|hmod| {
                        unsafe {
                            SetWindowsHookExW(
                                WH_KEYBOARD_LL,
                                Some(wheel_ll_proc),
                                HINSTANCE::from(hmod),
                                0,
                            )
                        }
                        .ok()
                    });
                let _mouse_hook_opt = unsafe { GetModuleHandleW(None) }
                    .ok()
                    .and_then(|hmod| {
                        unsafe {
                            SetWindowsHookExW(
                                WH_MOUSE_LL,
                                Some(wheel_mouse_ll_proc),
                                HINSTANCE::from(hmod),
                                0,
                            )
                        }
                        .ok()
                    });

                loop {
                    unsafe {
                        let _ = MsgWaitForMultipleObjects(None, false, 15, QS_ALLINPUT);
                        while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                            let _ = TranslateMessage(&msg);
                            let _ = DispatchMessageW(&msg);
                        }
                    }
                    while let Ok(act) = rx.try_recv() {
                        on_action(act);
                    }
                }
            });
        });
    }
}

#[cfg(target_os = "windows")]
pub fn ensure_global_keyboard_hook<F>(on_action: F)
where
    F: Fn(WheelKeyAction) + Send + 'static,
{
    wheel_kbd::ensure_started(on_action);
}

#[cfg(not(target_os = "windows"))]
pub fn ensure_global_keyboard_hook<F>(_on_action: F)
where
    F: Fn(WheelKeyAction) + Send + 'static,
{
}

#[cfg(target_os = "windows")]
pub fn set_global_wheel_hotkey(hotkey: &str) {
    wheel_kbd::set_global_hotkey(hotkey);
}

#[cfg(not(target_os = "windows"))]
pub fn set_global_wheel_hotkey(_hotkey: &str) {}

#[cfg(target_os = "windows")]
pub fn set_wheel_open_key_active(open: bool) {
    wheel_kbd::set_wheel_open(open);
}

#[cfg(not(target_os = "windows"))]
pub fn set_wheel_open_key_active(_open: bool) {}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EyedropperState {
    pub active: bool,
    pub x: i32,
    pub y: i32,
    pub hex: String,
}

/// Native Win32 screen eyedropper: samples the pixel under the cursor in real time using
/// `GetDC(None)` + `GetPixel`, swallows the confirming Left-Click (or canceling Right-Click)
/// via a temporary `WH_MOUSE_LL` hook so background links/buttons are never accidentally clicked,
/// and emits live monitor-relative cursor coordinates + `#rrggbb` for the floating reticle badge.
#[cfg(target_os = "windows")]
pub fn pick_screen_color<F>(on_state: F) -> Option<String>
where
    F: Fn(EyedropperState),
{
    use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
    use std::time::{Duration, Instant};

    // 0 = running, 1 = picked (left click), 2 = cancelled (right click)
    static PICK_RESULT: AtomicU8 = AtomicU8::new(0);
    static PICK_ACTIVE: AtomicBool = AtomicBool::new(false);

    unsafe extern "system" fn mouse_pick_proc(
        code: i32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if code >= 0 && PICK_ACTIVE.load(Ordering::Acquire) {
            let msg = wparam.0 as u32;
            if msg == WM_LBUTTONDOWN {
                PICK_RESULT.store(1, Ordering::Release);
                PICK_ACTIVE.store(false, Ordering::Release);
                return LRESULT(1); // Swallow click so background apps/links don't trigger!
            }
            if msg == WM_RBUTTONDOWN {
                PICK_RESULT.store(2, Ordering::Release);
                PICK_ACTIVE.store(false, Ordering::Release);
                return LRESULT(1); // Swallow right-click so no context menu pops up!
            }
        }
        CallNextHookEx(None, code, wparam, lparam)
    }

    let is_down = |vk: i32| -> bool { unsafe { (GetAsyncKeyState(vk) as u16 & 0x8000) != 0 } };

    // Wait for the button click that launched the eyedropper to be released first
    let release_deadline = Instant::now() + Duration::from_millis(1200);
    while is_down(0x01) && Instant::now() < release_deadline {
        std::thread::sleep(Duration::from_millis(12));
    }

    let mut msg = MSG::default();
    unsafe {
        let _ = PeekMessageW(&mut msg, None, 0, 0, PM_NOREMOVE);
    }

    PICK_RESULT.store(0, Ordering::SeqCst);
    PICK_ACTIVE.store(true, Ordering::SeqCst);

    let hook_opt = unsafe { GetModuleHandleW(None) }
        .ok()
        .and_then(|hmod| {
            unsafe {
                SetWindowsHookExW(
                    WH_MOUSE_LL,
                    Some(mouse_pick_proc),
                    HINSTANCE::from(hmod),
                    0,
                )
            }
            .ok()
        });

    let deadline = Instant::now() + Duration::from_secs(25);
    let mut last_hex = String::new();
    let mut last_x = i32::MIN;
    let mut last_y = i32::MIN;
    let mut picked: Option<String> = None;

    while Instant::now() < deadline {
        unsafe {
            let _ = MsgWaitForMultipleObjects(None, false, 14, QS_ALLINPUT);
            while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                let _ = TranslateMessage(&msg);
                let _ = DispatchMessageW(&msg);
            }
        }

        if is_down(0x1B) {
            break;
        }

        let mut pt = POINT::default();
        if unsafe { GetCursorPos(&mut pt) }.is_ok() {
            let mon = get_cursor_monitor_rect();
            let rel_x = pt.x - mon.x;
            let rel_y = pt.y - mon.y;
            let hdc = unsafe { GetDC(None) };
            if !hdc.is_invalid() {
                let raw = unsafe { GetPixel(hdc, pt.x, pt.y) };
                unsafe {
                    let _ = ReleaseDC(None, hdc);
                }
                if raw.0 != 0xFFFF_FFFF {
                    let r = (raw.0 & 0xFF) as u8;
                    let g = ((raw.0 >> 8) & 0xFF) as u8;
                    let b = ((raw.0 >> 16) & 0xFF) as u8;
                    let hex = format!("#{:02x}{:02x}{:02x}", r, g, b);
                    if hex != last_hex || rel_x != last_x || rel_y != last_y {
                        last_hex = hex.clone();
                        last_x = rel_x;
                        last_y = rel_y;
                        on_state(EyedropperState {
                            active: true,
                            x: rel_x,
                            y: rel_y,
                            hex,
                        });
                    }
                }
            }
        }

        let res = PICK_RESULT.load(Ordering::Acquire);
        if res == 1 {
            if !last_hex.is_empty() {
                picked = Some(last_hex.clone());
            }
            break;
        } else if res == 2 {
            break;
        }
    }

    PICK_ACTIVE.store(false, Ordering::SeqCst);
    if let Some(hook) = hook_opt {
        unsafe {
            let _ = UnhookWindowsHookEx(hook);
        }
    }

    on_state(EyedropperState {
        active: false,
        x: 0,
        y: 0,
        hex: String::new(),
    });
    picked
}

#[cfg(not(target_os = "windows"))]
pub fn pick_screen_color<F>(_on_state: F) -> Option<String>
where
    F: Fn(EyedropperState),
{
    None
}

/// Lets the user click anywhere on screen to capture `(x, y)` screen coordinates.
/// Uses the same low-level mouse hook so the click does not trigger background windows.
#[cfg(target_os = "windows")]
pub fn pick_screen_point<F>(on_state: F) -> Option<(i32, i32)>
where
    F: Fn(EyedropperState),
{
    use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
    use std::time::{Duration, Instant};

    static PT_RESULT: AtomicU8 = AtomicU8::new(0);
    static PT_ACTIVE: AtomicBool = AtomicBool::new(false);

    unsafe extern "system" fn point_pick_proc(
        code: i32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if code >= 0 && PT_ACTIVE.load(Ordering::Acquire) {
            let msg = wparam.0 as u32;
            if msg == WM_LBUTTONDOWN {
                PT_RESULT.store(1, Ordering::Release);
                PT_ACTIVE.store(false, Ordering::Release);
                return LRESULT(1);
            }
            if msg == WM_RBUTTONDOWN {
                PT_RESULT.store(2, Ordering::Release);
                PT_ACTIVE.store(false, Ordering::Release);
                return LRESULT(1);
            }
        }
        CallNextHookEx(None, code, wparam, lparam)
    }

    let is_down = |vk: i32| -> bool { unsafe { (GetAsyncKeyState(vk) as u16 & 0x8000) != 0 } };

    let release_deadline = Instant::now() + Duration::from_millis(1200);
    while is_down(0x01) && Instant::now() < release_deadline {
        std::thread::sleep(Duration::from_millis(12));
    }

    let mut msg = MSG::default();
    unsafe {
        let _ = PeekMessageW(&mut msg, None, 0, 0, PM_NOREMOVE);
    }

    PT_RESULT.store(0, Ordering::SeqCst);
    PT_ACTIVE.store(true, Ordering::SeqCst);

    let hook_opt = unsafe { GetModuleHandleW(None) }
        .ok()
        .and_then(|hmod| {
            unsafe {
                SetWindowsHookExW(
                    WH_MOUSE_LL,
                    Some(point_pick_proc),
                    HINSTANCE::from(hmod),
                    0,
                )
            }
            .ok()
        });

    let deadline = Instant::now() + Duration::from_secs(25);
    let mut last_pt: Option<(i32, i32)> = None;
    let mut picked: Option<(i32, i32)> = None;

    while Instant::now() < deadline {
        unsafe {
            let _ = MsgWaitForMultipleObjects(None, false, 14, QS_ALLINPUT);
            while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                let _ = TranslateMessage(&msg);
                let _ = DispatchMessageW(&msg);
            }
        }

        if is_down(0x1B) {
            break;
        }

        let mut pt = POINT::default();
        if unsafe { GetCursorPos(&mut pt) }.is_ok() {
            let mon = get_cursor_monitor_rect();
            let rel_x = pt.x - mon.x;
            let rel_y = pt.y - mon.y;
            if last_pt != Some((pt.x, pt.y)) {
                last_pt = Some((pt.x, pt.y));
                on_state(EyedropperState {
                    active: true,
                    x: rel_x,
                    y: rel_y,
                    hex: format!("{}, {}", pt.x, pt.y),
                });
            }
        }

        let res = PT_RESULT.load(Ordering::Acquire);
        if res == 1 {
            picked = last_pt;
            break;
        } else if res == 2 {
            break;
        }
    }

    PT_ACTIVE.store(false, Ordering::SeqCst);
    if let Some(hook) = hook_opt {
        unsafe {
            let _ = UnhookWindowsHookEx(hook);
        }
    }

    on_state(EyedropperState {
        active: false,
        x: 0,
        y: 0,
        hex: String::new(),
    });
    picked
}

#[cfg(not(target_os = "windows"))]
pub fn pick_screen_point<F>(_on_state: F) -> Option<(i32, i32)>
where
    F: Fn(EyedropperState),
{
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_valid_hotkeys() {
        let chord = parse_hotkey_chord("Ctrl+Shift+T").expect("valid");
        assert_eq!(chord, vec![(0xA2, false), (0xA0, false), (b'T' as u16, false)]);

        let win_snip = parse_hotkey_chord("Win+Shift+S").expect("valid");
        assert_eq!(
            win_snip,
            vec![(0x5B, true), (0xA0, false), (b'S' as u16, false)]
        );

        let vol = parse_hotkey_chord("VolumeUp").expect("valid");
        assert_eq!(vol, vec![(0xAF, true)]);
    }

    #[test]
    fn parse_invalid_hotkey_returns_err() {
        assert!(parse_hotkey_chord("").is_err());
        assert!(parse_hotkey_chord("Ctrl+NotARealKey").is_err());
    }

    #[test]
    fn parse_macro_sequence() {
        let macro_seq = parse_macro_chords("Ctrl+C; Alt+Tab; Ctrl+V").expect("valid");
        assert_eq!(macro_seq.len(), 3);
        assert_eq!(macro_seq[0].len(), 2);
        assert_eq!(macro_seq[2].len(), 2);
    }

    #[test]
    fn recorded_hotkey_tokens_roundtrip_with_parser() {
        let token = vk_to_token(0x09).expect("Tab");
        let combo = format_recorded_hotkey(false, true, false, false, &token);
        assert_eq!(combo, "Alt+Tab");
        assert!(parse_hotkey_chord(&combo).is_ok());

        let win_d = format_recorded_hotkey(false, false, false, true, &vk_to_token(b'D' as u16).unwrap());
        assert_eq!(win_d, "Win+D");
        assert!(parse_hotkey_chord(&win_d).is_ok());

        let num5 = vk_to_token(0x65).expect("Numpad 5");
        assert_eq!(num5, "5");
        assert!(parse_hotkey_chord(&format_recorded_hotkey(true, false, false, false, &num5)).is_ok());
    }

    #[test]
    fn parse_global_hotkey_spec_handles_ctrl_alt_space_and_modifiers() {
        let sp = parse_global_hotkey_spec("Ctrl+Alt+Space").expect("valid");
        assert_eq!(
            sp,
            GlobalHotkeySpec {
                vk: 0x20,
                ctrl: true,
                alt: true,
                shift: false,
                win: false,
            }
        );

        let alt_q = parse_global_hotkey_spec("Alt+Q").expect("valid");
        assert_eq!(
            alt_q,
            GlobalHotkeySpec {
                vk: b'Q' as u16,
                ctrl: false,
                alt: true,
                shift: false,
                win: false,
            }
        );

        assert!(parse_global_hotkey_spec("").is_none());
        assert!(parse_global_hotkey_spec("Ctrl+Alt").is_none());

        let m_mid = parse_global_hotkey_spec("MouseMiddle").expect("mouse middle");
        assert_eq!(
            m_mid,
            GlobalHotkeySpec {
                vk: 0x04,
                ctrl: false,
                alt: false,
                shift: false,
                win: false,
            }
        );

        let m4 = parse_global_hotkey_spec("Ctrl+Mouse4").expect("ctrl+mouse4");
        assert_eq!(
            m4,
            GlobalHotkeySpec {
                vk: 0x05,
                ctrl: true,
                alt: false,
                shift: false,
                win: false,
            }
        );

        let m5 = parse_global_hotkey_spec("Mouse5").expect("mouse5");
        assert_eq!(m5.vk, 0x06);
    }

    #[test]
    fn builds_valid_instant_logon_task_xml() {
        let xml = build_autostart_task_xml(
            "PC\\Ari&Co",
            "C:\\Users\\Ari\\PadWheel\\padwheel.exe",
            "C:\\Users\\Ari\\PadWheel",
        );
        assert!(xml.contains("<LogonTrigger>"));
        assert!(xml.contains("<UserId>PC\\Ari&amp;Co</UserId>"));
        assert!(xml.contains("<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>"));
        assert!(xml.contains("<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>"));
        assert!(xml.contains("<Priority>4</Priority>"));
        assert!(xml.contains("<Arguments>--minimized</Arguments>"));
    }
}
