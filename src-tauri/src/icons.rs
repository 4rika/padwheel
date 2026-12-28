use crate::config::app_data_dir;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
use windows::{
    core::PCWSTR,
    Win32::Graphics::Gdi::{
        CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, SelectObject, BITMAP,
        BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    },
    Win32::UI::Shell::{SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON},
    Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, ICONINFO},
};

fn icon_cache_dir() -> PathBuf {
    app_data_dir().join("icon-cache")
}

fn cache_key_for_path(path: &str) -> String {
    let mut h = DefaultHasher::new();
    path.to_ascii_lowercase().hash(&mut h);
    format!("{:016x}.png", h.finish())
}

fn resolve_executable_path(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_matches('"');
    if trimmed.is_empty() || trimmed.contains("://") || trimmed.ends_with(':') {
        return None;
    }
    if Path::new(trimmed).exists() {
        return Some(trimmed.to_string());
    }
    // Check Windows\System32 and Windows folder for bare executables like notepad.exe / calc.exe
    if let Ok(windir) = std::env::var("WINDIR") {
        let sys32 = PathBuf::from(&windir).join("System32").join(trimmed);
        if sys32.exists() {
            return Some(sys32.to_string_lossy().to_string());
        }
        let win = PathBuf::from(&windir).join(trimmed);
        if win.exists() {
            return Some(win.to_string_lossy().to_string());
        }
    }
    None
}

/// Extracts the native Windows icon for any `.exe` or `.lnk` file and returns a `data:image/png;base64,...` URI.
pub fn extract_app_icon_data_url(raw_path: &str) -> Option<String> {
    let resolved = resolve_executable_path(raw_path)?;
    let cache_dir = icon_cache_dir();
    let cache_file = cache_dir.join(cache_key_for_path(&resolved));

    if let Ok(bytes) = fs::read(&cache_file) {
        if !bytes.is_empty() {
            return Some(format!("data:image/png;base64,{}", BASE64.encode(bytes)));
        }
    }

    let png_bytes = extract_native_icon_png(&resolved)?;
    let _ = fs::create_dir_all(&cache_dir);
    let _ = fs::write(&cache_file, &png_bytes);
    Some(format!("data:image/png;base64,{}", BASE64.encode(png_bytes)))
}

#[cfg(target_os = "windows")]
fn extract_native_icon_png(path: &str) -> Option<Vec<u8>> {
    let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
    let mut shfi = SHFILEINFOW::default();

    let ok = unsafe {
        SHGetFileInfoW(
            PCWSTR(wide.as_ptr()),
            windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES(0),
            Some(&mut shfi),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        )
    };
    if ok == 0 || shfi.hIcon.0.is_null() {
        return None;
    }

    let result = unsafe {
        let mut icon_info = ICONINFO::default();
        let got_info = GetIconInfo(shfi.hIcon, &mut icon_info).is_ok();
        let bytes = if got_info {
            let png = read_hicon_to_png(&icon_info);
            if !icon_info.hbmColor.0.is_null() {
                let _ = DeleteObject(icon_info.hbmColor);
            }
            if !icon_info.hbmMask.0.is_null() {
                let _ = DeleteObject(icon_info.hbmMask);
            }
            png
        } else {
            None
        };
        let _ = DestroyIcon(shfi.hIcon);
        bytes
    };

    result
}

#[cfg(target_os = "windows")]
unsafe fn read_hicon_to_png(info: &ICONINFO) -> Option<Vec<u8>> {
    if info.hbmColor.0.is_null() {
        return None;
    }
    let mut bmp = BITMAP::default();
    let obj_size = GetObjectW(
        info.hbmColor,
        std::mem::size_of::<BITMAP>() as i32,
        Some(&mut bmp as *mut _ as *mut _),
    );
    if obj_size == 0 || bmp.bmWidth <= 0 || bmp.bmHeight <= 0 {
        return None;
    }

    let w = bmp.bmWidth as u32;
    let h = bmp.bmHeight as u32;
    let dc = CreateCompatibleDC(None);
    if dc.0.is_null() {
        return None;
    }

    let mut bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: bmp.bmWidth,
            biHeight: -bmp.bmHeight, // top-down
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };

    let mut color_bgra = vec![0u8; (w * h * 4) as usize];
    let old = SelectObject(dc, info.hbmColor);
    let lines = GetDIBits(
        dc,
        info.hbmColor,
        0,
        h,
        Some(color_bgra.as_mut_ptr() as *mut _),
        &mut bmi,
        DIB_RGB_COLORS,
    );
    let _ = SelectObject(dc, old);

    if lines == 0 {
        let _ = DeleteDC(dc);
        return None;
    }

    // Check if color bitmap actually contains non-zero alpha channel
    let has_alpha = color_bgra.chunks_exact(4).any(|px| px[3] != 0);

    // If legacy icon has all-zero alpha bytes, reconstruct alpha from hbmMask
    let mut mask_bgra = Vec::new();
    if !has_alpha && !info.hbmMask.0.is_null() {
        mask_bgra.resize((w * h * 4) as usize, 0);
        let old_m = SelectObject(dc, info.hbmMask);
        let _ = GetDIBits(
            dc,
            info.hbmMask,
            0,
            h,
            Some(mask_bgra.as_mut_ptr() as *mut _),
            &mut bmi,
            DIB_RGB_COLORS,
        );
        let _ = SelectObject(dc, old_m);
    }

    let _ = DeleteDC(dc);

    let mut rgba = vec![0u8; (w * h * 4) as usize];
    for i in 0..(w * h) as usize {
        let off = i * 4;
        rgba[off] = color_bgra[off + 2]; // R
        rgba[off + 1] = color_bgra[off + 1]; // G
        rgba[off + 2] = color_bgra[off]; // B
        rgba[off + 3] = if has_alpha {
            color_bgra[off + 3]
        } else if !mask_bgra.is_empty() {
            // In Win32 icon mask, white (255) = transparent, black (0) = opaque
            if mask_bgra[off] > 127 { 0 } else { 255 }
        } else {
            255
        };
    }

    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, w, h);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(&rgba).ok()?;
    }
    Some(out)
}

#[cfg(not(target_os = "windows"))]
fn extract_native_icon_png(_path: &str) -> Option<Vec<u8>> {
    None
}

pub fn detect_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() >= 8 && bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some("image/png");
    }
    if bytes.len() >= 3 && bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("image/jpeg");
    }
    if bytes.len() >= 6 && (bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a")) {
        return Some("image/gif");
    }
    if bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.len() >= 4 && bytes.starts_with(&[0x00, 0x00, 0x01, 0x00]) {
        return Some("image/x-icon");
    }
    if let Ok(text) = std::str::from_utf8(bytes) {
        let trimmed = text.trim_start_matches('\u{feff}').trim_start();
        if trimmed.starts_with("<svg")
            || (trimmed.starts_with("<?xml") && trimmed.contains("<svg"))
        {
            return Some("image/svg+xml");
        }
    }
    None
}

pub fn extract_domain_from_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let without_scheme = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(trimmed);
    let host_port = without_scheme
        .split(&['/', '?', '#'][..])
        .next()?
        .trim();
    let host = host_port
        .rsplit('@')
        .next()?
        .split(':')
        .next()?
        .trim()
        .to_ascii_lowercase();
    if host.is_empty()
        || !host.contains('.')
        || !host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
    {
        return None;
    }
    Some(host)
}

fn curl_get_bytes(url: &str, max_bytes: usize) -> Result<Vec<u8>, String> {
    let lower = url.to_ascii_lowercase();
    if !lower.starts_with("https://") && !lower.starts_with("http://") {
        return Err("URL harus diawali http:// atau https://".to_string());
    }

    let mut cmd = Command::new(if cfg!(target_os = "windows") {
        "curl.exe"
    } else {
        "curl"
    });
    cmd.args([
        "-fsSL",
        "--max-time",
        "10",
        "--max-filesize",
        &max_bytes.to_string(),
        "-A",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) PadWheel/1.1",
        url,
    ]);
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let out = cmd
        .output()
        .map_err(|e| format!("Gagal mengunduh ikon: {e}"))?;
    if !out.status.success() {
        return Err("Gagal mengambil gambar dari URL tersebut".to_string());
    }
    if out.stdout.is_empty() {
        return Err("Respons gambar kosong".to_string());
    }
    if out.stdout.len() > max_bytes {
        return Err("Ukuran gambar terlalu besar (maks 2 MB)".to_string());
    }
    Ok(out.stdout)
}

/// Fetches an external image/SVG URL cleanly (bypassing WebView CORS) and returns a local data URL.
pub fn fetch_icon_data_url_from_url(raw_url: &str) -> Result<String, String> {
    let url = raw_url.trim();
    let bytes = curl_get_bytes(url, 2 * 1024 * 1024)?;
    let mime = detect_image_mime(&bytes)
        .ok_or_else(|| "Link tidak mengarah ke file gambar/SVG yang valid".to_string())?;
    Ok(format!("data:{};base64,{}", mime, BASE64.encode(bytes)))
}

/// Fetches a website's HD favicon (Google S2 128px -> DuckDuckGo -> /favicon.ico) as a cached data URL.
pub fn fetch_website_favicon_data_url(raw_url: &str) -> Result<String, String> {
    let host = extract_domain_from_url(raw_url)
        .ok_or_else(|| "Masukkan URL website yang valid terlebih dahulu".to_string())?;
    let encoded_host = urlencoding::encode(&host);
    let candidates = [
        format!("https://www.google.com/s2/favicons?domain={encoded_host}&sz=128"),
        format!("https://icons.duckduckgo.com/ip3/{encoded_host}.ico"),
        format!("https://{host}/favicon.ico"),
    ];
    for candidate in &candidates {
        if let Ok(data_url) = fetch_icon_data_url_from_url(candidate) {
            return Ok(data_url);
        }
    }
    Err(format!("Logo website untuk '{host}' tidak ditemukan"))
}

/// Searches Iconify's public catalog (200,000+ free brand & vector icons) and prioritizes brand/color sets.
pub fn search_iconify_icons(query: &str) -> Result<Vec<String>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let encoded = urlencoding::encode(q);
    let url = format!("https://api.iconify.design/search?query={encoded}&limit=48");
    let bytes = curl_get_bytes(&url, 512 * 1024)?;
    let parsed: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|e| format!("Format hasil Iconify tidak valid: {e}"))?;
    let mut list: Vec<String> = parsed
        .get("icons")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();

    let priority = |name: &str| -> u8 {
        if name.starts_with("logos:") || name.starts_with("skill-icons:") || name.starts_with("devicon:") {
            0
        } else if name.starts_with("vscode-icons:") || name.starts_with("flat-color-icons:") {
            1
        } else if name.starts_with("simple-icons:") || name.starts_with("mdi:") || name.starts_with("lucide:") {
            2
        } else {
            3
        }
    };
    list.sort_by_key(|name| priority(name));
    list.truncate(36);
    Ok(list)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_native_windows_icon_as_png_data_url() {
        let icon = extract_app_icon_data_url("notepad.exe")
            .or_else(|| extract_app_icon_data_url("explorer.exe"));
        assert!(icon.is_some(), "Expected a native Windows icon for notepad/explorer");
        let uri = icon.unwrap();
        assert!(uri.starts_with("data:image/png;base64,"));
        assert!(uri.len() > 120);
    }

    #[test]
    fn extracts_domains_and_detects_image_mimes_cleanly() {
        assert_eq!(
            extract_domain_from_url("https://mail.google.com/mail/u/0/#inbox").as_deref(),
            Some("mail.google.com")
        );
        assert_eq!(
            extract_domain_from_url("youtube.com/watch?v=123").as_deref(),
            Some("youtube.com")
        );
        assert!(extract_domain_from_url("not a domain").is_none());

        assert_eq!(
            detect_image_mime(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]),
            Some("image/png")
        );
        assert_eq!(
            detect_image_mime(b"<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>"),
            Some("image/svg+xml")
        );
        assert_eq!(detect_image_mime(b"<html><body>404</body></html>"), None);
    }
}
