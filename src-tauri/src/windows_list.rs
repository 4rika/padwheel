use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveWindowInfo {
    pub hwnd: isize,
    pub title: String,
    pub process_name: String,
    pub exe_path: String,
    pub icon_data_url: Option<String>,
    pub thumbnail_data_url: Option<String>,
    pub is_minimized: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveWindowsOverlayState {
    pub open: bool,
    pub windows: Vec<ActiveWindowInfo>,
}

#[cfg(target_os = "windows")]
mod imp {
    use super::*;
    use crate::icons;
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
    use std::ffi::c_void;
    use std::path::Path;
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GdiFlush,
        GetDC, GetDIBits, GetWindowDC, PatBlt, ReleaseDC, SelectObject, SetStretchBltMode,
        StretchBlt, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, BLACKNESS, DIB_RGB_COLORS, HALFTONE,
        SRCCOPY,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindow, GetWindowLongW, GetWindowRect, GetWindowTextLengthW,
        GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, SetForegroundWindow,
        ShowWindow, GWL_EXSTYLE, GW_OWNER, SW_RESTORE, SW_SHOW, WS_EX_APPWINDOW, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW,
    };

    const DWMWA_CLOAKED: u32 = 14;
    const PW_RENDERFULLCONTENT: u32 = 0x0000_0002;
    const MAX_THUMB_W: i32 = 288;
    const MAX_THUMB_H: i32 = 162;

    #[link(name = "user32")]
    extern "system" {
        fn PrintWindow(hwnd: *mut c_void, hdc_blt: *mut c_void, n_flags: u32) -> i32;
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmGetWindowAttribute(
            hwnd: *mut c_void,
            dw_attribute: u32,
            pv_attribute: *mut c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    fn is_window_cloaked(hwnd: HWND) -> bool {
        let mut cloaked: u32 = 0;
        let hr = unsafe {
            DwmGetWindowAttribute(
                hwnd.0,
                DWMWA_CLOAKED,
                (&mut cloaked as *mut u32).cast::<c_void>(),
                std::mem::size_of::<u32>() as u32,
            )
        };
        hr == 0 && cloaked != 0
    }

    fn get_window_title(hwnd: HWND) -> String {
        let len = unsafe { GetWindowTextLengthW(hwnd) };
        if len <= 0 {
            return String::new();
        }
        let mut buf = vec![0u16; (len + 1) as usize];
        let copied = unsafe { GetWindowTextW(hwnd, &mut buf) };
        if copied <= 0 {
            return String::new();
        }
        String::from_utf16_lossy(&buf[..copied as usize]).trim().to_string()
    }

    fn get_process_exe_path(pid: u32) -> Option<String> {
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
        let mut buf = vec![0u16; 1024];
        let mut size = buf.len() as u32;
        let ok = unsafe {
            QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut size)
        };
        unsafe {
            let _ = windows::Win32::Foundation::CloseHandle(handle);
        }
        if ok.is_err() || size == 0 {
            return None;
        }
        Some(String::from_utf16_lossy(&buf[..size as usize]))
    }

    fn is_noise_window(title: &str, proc_name: &str) -> bool {
        let tl = title.to_ascii_lowercase();
        let pl = proc_name.to_ascii_lowercase();
        matches!(
            tl.as_str(),
            "program manager"
                | "windows input experience"
                | "microsoft text input application"
                | "settings"
                | "windows shell experience host"
                | "padwheel overlay"
        ) || (pl == "textinputhost.exe")
            || (pl == "applicationframehost.exe" && tl.is_empty())
    }

    fn capture_thumbnail_png_data_url(hwnd: HWND) -> Option<String> {
        unsafe {
            if IsIconic(hwnd).as_bool() {
                return None;
            }
            let mut rect = RECT::default();
            if GetWindowRect(hwnd, &mut rect).is_err() {
                return None;
            }
            let src_w = rect.right - rect.left;
            let src_h = rect.bottom - rect.top;
            if src_w < 80 || src_h < 60 {
                return None;
            }

            let scale_w = MAX_THUMB_W as f64 / src_w as f64;
            let scale_h = MAX_THUMB_H as f64 / src_h as f64;
            let scale = scale_w.min(scale_h).min(1.0);
            let dst_w = ((src_w as f64 * scale).round() as i32).max(64);
            let dst_h = ((src_h as f64 * scale).round() as i32).max(36);

            let screen_dc = GetDC(None);
            if screen_dc.0.is_null() {
                return None;
            }
            let src_dc = CreateCompatibleDC(screen_dc);
            let src_bmp = CreateCompatibleBitmap(screen_dc, src_w, src_h);
            let dst_dc = CreateCompatibleDC(screen_dc);
            let dst_bmp = CreateCompatibleBitmap(screen_dc, dst_w, dst_h);

            if src_dc.0.is_null()
                || src_bmp.0.is_null()
                || dst_dc.0.is_null()
                || dst_bmp.0.is_null()
            {
                if !dst_bmp.0.is_null() {
                    let _ = DeleteObject(dst_bmp);
                }
                if !dst_dc.0.is_null() {
                    let _ = DeleteDC(dst_dc);
                }
                if !src_bmp.0.is_null() {
                    let _ = DeleteObject(src_bmp);
                }
                if !src_dc.0.is_null() {
                    let _ = DeleteDC(src_dc);
                }
                let _ = ReleaseDC(None, screen_dc);
                return None;
            }

            let old_src = SelectObject(src_dc, src_bmp);
            let _ = SetStretchBltMode(dst_dc, HALFTONE);

            let mut bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: dst_w,
                    biHeight: -dst_h, // top-down
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut bgra = vec![0u8; (dst_w * dst_h * 4) as usize];

            // Helper: scale current src_dc into dst_dc, deselect dst_bmp before GetDIBits
            // (Win32 requires the bitmap not be selected into a DC during GetDIBits),
            // and verify the frame is not completely blank/black across the ENTIRE image.
            let mut try_read_frame = || -> bool {
                let _ = GdiFlush();
                let old_dst = SelectObject(dst_dc, dst_bmp);
                let stretched = StretchBlt(
                    dst_dc, 0, 0, dst_w, dst_h, src_dc, 0, 0, src_w, src_h, SRCCOPY,
                )
                .as_bool();
                let _ = SelectObject(dst_dc, old_dst);
                if !stretched {
                    return false;
                }
                let lines = GetDIBits(
                    dst_dc,
                    dst_bmp,
                    0,
                    dst_h as u32,
                    Some(bgra.as_mut_ptr() as *mut _),
                    &mut bmi,
                    DIB_RGB_COLORS,
                );
                if lines <= 0 {
                    return false;
                }
                bgra.chunks_exact(4)
                    .any(|px| px[0] > 4 || px[1] > 4 || px[2] > 4)
            };

            let mut got_pixels = false;

            // Attempt 1: PW_RENDERFULLCONTENT (best for Chrome, Edge, Electron, WebView2, UWP)
            let _ = PatBlt(src_dc, 0, 0, src_w, src_h, BLACKNESS);
            if PrintWindow(hwnd.0, src_dc.0, PW_RENDERFULLCONTENT) != 0 && try_read_frame() {
                got_pixels = true;
            }

            // Attempt 2: Standard PrintWindow (classic Win32 / GDI apps that blank under full content)
            if !got_pixels {
                let _ = PatBlt(src_dc, 0, 0, src_w, src_h, BLACKNESS);
                if PrintWindow(hwnd.0, src_dc.0, 0) != 0 && try_read_frame() {
                    got_pixels = true;
                }
            }

            // Attempt 3: BitBlt from GetWindowDC (full window area fallback)
            if !got_pixels {
                let _ = PatBlt(src_dc, 0, 0, src_w, src_h, BLACKNESS);
                let win_dc = GetWindowDC(hwnd);
                if !win_dc.0.is_null() {
                    let ok = BitBlt(src_dc, 0, 0, src_w, src_h, win_dc, 0, 0, SRCCOPY).is_ok();
                    let _ = ReleaseDC(hwnd, win_dc);
                    if ok && try_read_frame() {
                        got_pixels = true;
                    }
                }
            }

            // Attempt 4: BitBlt from GetDC (client area fallback)
            if !got_pixels {
                let _ = PatBlt(src_dc, 0, 0, src_w, src_h, BLACKNESS);
                let client_dc = GetDC(hwnd);
                if !client_dc.0.is_null() {
                    let ok = BitBlt(src_dc, 0, 0, src_w, src_h, client_dc, 0, 0, SRCCOPY).is_ok();
                    let _ = ReleaseDC(hwnd, client_dc);
                    if ok && try_read_frame() {
                        got_pixels = true;
                    }
                }
            }

            let mut out_data_url = None;
            if got_pixels {
                let mut rgba = vec![0u8; (dst_w * dst_h * 4) as usize];
                for i in 0..(dst_w * dst_h) as usize {
                    let off = i * 4;
                    rgba[off] = bgra[off + 2];
                    rgba[off + 1] = bgra[off + 1];
                    rgba[off + 2] = bgra[off];
                    rgba[off + 3] = 255;
                }
                let mut png_bytes = Vec::with_capacity(16 * 1024);
                let encoded_ok = {
                    let mut encoder =
                        png::Encoder::new(&mut png_bytes, dst_w as u32, dst_h as u32);
                    encoder.set_color(png::ColorType::Rgba);
                    encoder.set_depth(png::BitDepth::Eight);
                    encoder.set_compression(png::Compression::Fast);
                    encoder
                        .write_header()
                        .and_then(|mut writer| writer.write_image_data(&rgba))
                        .is_ok()
                };
                if encoded_ok {
                    out_data_url = Some(format!(
                        "data:image/png;base64,{}",
                        BASE64.encode(png_bytes)
                    ));
                }
            }

            let _ = SelectObject(src_dc, old_src);
            let _ = DeleteObject(dst_bmp);
            let _ = DeleteDC(dst_dc);
            let _ = DeleteObject(src_bmp);
            let _ = DeleteDC(src_dc);
            let _ = ReleaseDC(None, screen_dc);
            out_data_url
        }
    }

    struct EnumState {
        self_pid: u32,
        max_items: usize,
        with_thumbnails: bool,
        results: Vec<ActiveWindowInfo>,
    }

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let state = &mut *(lparam.0 as *mut EnumState);
        if state.results.len() >= state.max_items {
            return BOOL(0);
        }
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }
        let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if (ex_style & WS_EX_NOACTIVATE.0) != 0 {
            return BOOL(1);
        }
        let is_app_win = (ex_style & WS_EX_APPWINDOW.0) != 0;
        let is_tool_win = (ex_style & WS_EX_TOOLWINDOW.0) != 0;
        if is_tool_win && !is_app_win {
            return BOOL(1);
        }
        let has_owner = GetWindow(hwnd, GW_OWNER).map(|w| !w.0.is_null()).unwrap_or(false);
        if has_owner && !is_app_win {
            return BOOL(1);
        }
        if is_window_cloaked(hwnd) {
            return BOOL(1);
        }

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 || pid == state.self_pid {
            return BOOL(1);
        }

        let title = get_window_title(hwnd);
        if title.is_empty() {
            return BOOL(1);
        }

        let is_minimized = IsIconic(hwnd).as_bool();
        if !is_minimized {
            let mut rect = RECT::default();
            if GetWindowRect(hwnd, &mut rect).is_err() {
                return BOOL(1);
            }
            if (rect.right - rect.left) < 120 || (rect.bottom - rect.top) < 80 {
                return BOOL(1);
            }
        }

        let exe_path = get_process_exe_path(pid).unwrap_or_default();
        let process_name = Path::new(&exe_path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();

        if is_noise_window(&title, &process_name) {
            return BOOL(1);
        }

        let icon_data_url = if !exe_path.is_empty() {
            icons::extract_app_icon_data_url(&exe_path)
        } else {
            None
        };
        let thumbnail_data_url = if state.with_thumbnails && !is_minimized {
            capture_thumbnail_png_data_url(hwnd)
        } else {
            None
        };

        state.results.push(ActiveWindowInfo {
            hwnd: hwnd.0 as isize,
            title,
            process_name,
            exe_path,
            icon_data_url,
            thumbnail_data_url,
            is_minimized,
        });

        BOOL(1)
    }

    pub fn list_active_windows(max_items: usize, with_thumbnails: bool) -> Vec<ActiveWindowInfo> {
        let mut state = EnumState {
            self_pid: std::process::id(),
            max_items: if max_items == 0 { usize::MAX } else { max_items },
            with_thumbnails,
            results: Vec::with_capacity(if max_items == 0 { 16 } else { max_items.min(32) }),
        };
        unsafe {
            let _ = EnumWindows(Some(enum_proc), LPARAM((&mut state as *mut EnumState) as isize));
        }
        state.results
    }

    pub fn focus_window(raw_hwnd: isize) -> Result<(), String> {
        let hwnd = HWND(raw_hwnd as *mut c_void);
        if hwnd.0.is_null() {
            return Err("Invalid window handle".to_string());
        }
        unsafe {
            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            } else {
                let _ = ShowWindow(hwnd, SW_SHOW);
            }
            let _ = SetForegroundWindow(hwnd);
        }
        Ok(())
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::*;
    pub fn list_active_windows(_max_items: usize, _with_thumbnails: bool) -> Vec<ActiveWindowInfo> {
        Vec::new()
    }
    pub fn focus_window(_raw_hwnd: isize) -> Result<(), String> {
        Err("Only supported on Windows".to_string())
    }
}

pub use imp::{focus_window, list_active_windows};
