use crate::config::{chrome_profile_dir, detect_chrome_executable, AutoLoginConfig, WebStep};
use crate::{totp, vault};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::path::Path;
use std::process::Command;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;

/// Minimal localhost HTTP/1.1 helper for Chrome DevTools Protocol JSON endpoints.
/// Reads exact `Content-Length` bytes so Chrome's HTTP/1.1 keep-alive never stalls waiting for EOF.
async fn cdp_http_request(port: u16, method: &str, path: &str) -> Result<String, String> {
    let addr = format!("127.0.0.1:{port}");
    let mut stream = tokio::time::timeout(Duration::from_secs(2), TcpStream::connect(&addr))
        .await
        .map_err(|_| "Timeout koneksi ke Chrome CDP".to_string())?
        .map_err(|e| format!("Gagal koneksi ke Chrome CDP ({addr}): {e}"))?;

    let extra_header = if method == "PUT" || method == "POST" {
        "Content-Length: 0\r\n"
    } else {
        ""
    };
    let req = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n{extra_header}Connection: close\r\n\r\n"
    );
    stream
        .write_all(req.as_bytes())
        .await
        .map_err(|e| format!("Gagal mengirim request CDP: {e}"))?;

    let mut buf = Vec::with_capacity(4096);
    let mut tmp = [0u8; 2048];
    let mut header_end: Option<usize> = None;
    let mut expected_len: Option<usize> = None;

    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if Instant::now() >= deadline {
            break;
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        let n = match tokio::time::timeout(remaining, stream.read(&mut tmp)).await {
            Ok(Ok(0)) => break,
            Ok(Ok(n)) => n,
            Ok(Err(e)) => return Err(format!("Gagal membaca respons CDP: {e}")),
            Err(_) => break,
        };
        buf.extend_from_slice(&tmp[..n]);

        if header_end.is_none() {
            if let Some(pos) = find_header_end(&buf) {
                header_end = Some(pos);
                let headers_str = String::from_utf8_lossy(&buf[..pos]);
                expected_len = parse_content_length(&headers_str);
            }
        }

        if let (Some(hend), Some(clen)) = (header_end, expected_len) {
            if buf.len() >= hend + 4 + clen {
                break;
            }
        }
    }

    let raw = String::from_utf8_lossy(&buf).to_string();
    extract_http_body(&raw)
}

fn find_header_end(bytes: &[u8]) -> Option<usize> {
    bytes.windows(4).position(|w| w == b"\r\n\r\n")
}

fn parse_content_length(headers: &str) -> Option<usize> {
    for line in headers.lines() {
        if let Some((name, val)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-length") {
                if let Ok(n) = val.trim().parse::<usize>() {
                    return Some(n);
                }
            }
        }
    }
    None
}

pub fn extract_http_body(raw_http: &str) -> Result<String, String> {
    let (headers, body) = raw_http
        .split_once("\r\n\r\n")
        .ok_or_else(|| "Respons HTTP CDP tidak valid".to_string())?;
    let status_line = headers.lines().next().unwrap_or("");
    let code_ok = status_line
        .split_whitespace()
        .nth(1)
        .map(|code| code == "200")
        .unwrap_or(false);
    if !code_ok {
        return Err(format!("CDP HTTP status error: {status_line}"));
    }
    Ok(body.trim().to_string())
}

async fn is_cdp_ready(port: u16) -> bool {
    cdp_http_request(port, "GET", "/json/version").await.is_ok()
}

pub async fn ensure_chrome_cdp(chrome_path: &str, port: u16) -> Result<(), String> {
    if is_cdp_ready(port).await {
        return Ok(());
    }

    let resolved = if !chrome_path.trim().is_empty() && Path::new(chrome_path.trim()).exists() {
        chrome_path.trim().to_string()
    } else {
        detect_chrome_executable()
    };

    if resolved.is_empty() || !Path::new(&resolved).exists() {
        return Err(
            "Google Chrome / Edge tidak ditemukan. Atur path browser di Pengaturan Umum."
                .to_string(),
        );
    }

    let profile_dir = chrome_profile_dir();
    std::fs::create_dir_all(&profile_dir)
        .map_err(|e| format!("Gagal membuat folder profil Chrome PadWheel: {e}"))?;

    Command::new(&resolved)
        .args([
            format!("--remote-debugging-port={port}"),
            format!("--user-data-dir={}", profile_dir.to_string_lossy()),
            "--no-first-run".to_string(),
            "--no-default-browser-check".to_string(),
            "--new-window".to_string(),
            "about:blank".to_string(),
        ])
        .spawn()
        .map_err(|e| format!("Gagal menjalankan Chrome ({resolved}): {e}"))?;

    let deadline = Instant::now() + Duration::from_secs(10);
    while Instant::now() < deadline {
        if is_cdp_ready(port).await {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }

    Err(format!(
        "Chrome berjalan tetapi port debug CDP 127.0.0.1:{port} tidak merespons."
    ))
}

async fn open_cdp_tab(port: u16, initial_url: &str, reuse_blank: bool) -> Result<String, String> {
    if reuse_blank {
        if let Ok(list_json) = cdp_http_request(port, "GET", "/json/list").await {
            if let Ok(tabs) = serde_json::from_str::<Vec<Value>>(&list_json) {
                for tab in &tabs {
                    let is_page = tab.get("type").and_then(|v| v.as_str()) == Some("page");
                    let url = tab.get("url").and_then(|v| v.as_str()).unwrap_or("");
                    if is_page && (url == "about:blank" || url == "chrome://newtab/") {
                        if let Some(ws) = tab.get("webSocketDebuggerUrl").and_then(|v| v.as_str()) {
                            return Ok(ws.to_string());
                        }
                    }
                }
            }
        }
    }

    let target = if initial_url.trim().is_empty() {
        "about:blank".to_string()
    } else {
        urlencoding::encode(initial_url.trim()).to_string()
    };
    let path = format!("/json/new?{target}");
    let body = match cdp_http_request(port, "PUT", &path).await {
        Ok(b) => b,
        Err(_) => cdp_http_request(port, "GET", &path).await?,
    };
    let val: Value =
        serde_json::from_str(&body).map_err(|e| format!("JSON tab CDP tidak valid: {e}"))?;
    val.get("webSocketDebuggerUrl")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| "Tab CDP tidak memiliki webSocketDebuggerUrl".to_string())
}

const SMART_DOM_HELPER_JS: &str = r#"
const norm = (s) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
const isVisible = (el) => {
  if (!el) return false;
  const st = window.getComputedStyle(el);
  if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') === 0) return false;
  const r = el.getBoundingClientRect();
  return r.width > 1 && r.height > 1;
};
const setInputValue = (el, val) => {
  el.scrollIntoView({ block: 'center', behavior: 'instant' });
  el.focus();
  if (el.isContentEditable) {
    el.textContent = val;
  } else {
    const proto = el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, val);
    else el.value = val;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Unidentified' }));
};
const fillOtpInput = (el, code) => {
  if (!el) return false;
  const digits = String(code || '').trim();
  const maxLen = el.maxLength;
  if (maxLen === 1 && digits.length > 1) {
    const root = el.closest('form') || el.parentElement?.parentElement || document;
    const boxes = Array.from(root.querySelectorAll('input')).filter(
      (i) => isVisible(i) && !i.disabled && i.maxLength === 1 && !['checkbox','radio','hidden','submit','button'].includes((i.type || '').toLowerCase())
    );
    if (boxes.length >= digits.length) {
      for (let idx = 0; idx < digits.length; idx++) {
        setInputValue(boxes[idx], digits[idx]);
      }
      return true;
    }
  }
  setInputValue(el, digits);
  return true;
};
const labelTextFor = (el) => {
  const parts = [];
  if (el.id) {
    const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (lbl) parts.push(lbl.textContent || '');
  }
  const wrap = el.closest('label');
  if (wrap) parts.push(wrap.textContent || '');
  parts.push(el.getAttribute('aria-label') || '');
  parts.push(el.getAttribute('placeholder') || '');
  parts.push(el.getAttribute('title') || '');
  parts.push(el.getAttribute('name') || '');
  parts.push(el.id || '');
  return parts.map(norm).filter(Boolean);
};
const resolveTarget = (raw, mode) => {
  const q = (raw || '').trim();
  if (!q) return null;
  try {
    const list = Array.from(document.querySelectorAll(q));
    if (list.length > 0) {
      return list.find(isVisible) || list[0];
    }
  } catch (_) {}

  const needle = norm(q);
  if (mode === 'input') {
    const inputs = Array.from(document.querySelectorAll('input, textarea, select, [contenteditable="true"]'))
      .filter((el) => isVisible(el) && !el.disabled && !['hidden','submit','button','image','reset'].includes((el.type || '').toLowerCase()));
    let partial = null;
    for (const el of inputs) {
      const labels = labelTextFor(el);
      if (labels.some((t) => t === needle)) return el;
      if (!partial && labels.some((t) => t.includes(needle))) partial = el;
    }
    if (partial) return partial;
  }

  if (mode === 'click' || mode === 'any') {
    const clickables = Array.from(document.querySelectorAll('button, a, [role="button"], input[type="submit"], input[type="button"], label, [onclick]'))
      .filter((el) => isVisible(el) && !el.disabled);
    let partial = null;
    for (const el of clickables) {
      const texts = [
        norm(el.innerText || el.textContent || ''),
        norm(el.value || ''),
        norm(el.getAttribute('aria-label') || ''),
        norm(el.getAttribute('title') || ''),
      ].filter(Boolean);
      if (texts.some((t) => t === needle)) return el;
      if (!partial && texts.some((t) => t.includes(needle))) partial = el;
    }
    if (partial) return partial;
  }

  if (mode === 'any') {
    const all = Array.from(document.querySelectorAll('input, textarea, button, a, h1, h2, h3, span, div, p, label'))
      .filter(isVisible);
    for (const el of all) {
      const t = norm(el.innerText || el.textContent || el.getAttribute('placeholder') || '');
      if (t === needle || (t.length <= 160 && t.includes(needle))) return el;
    }
  }
  return null;
};
const detectLoginFields = (ov, opts = {}) => {
  const expectOtpOnly = Boolean(opts && opts.expectOtpOnly);
  const inputs = Array.from(document.querySelectorAll('input')).filter(
    (el) => isVisible(el) && !el.disabled && !el.readOnly
  );
  const metaOf = (el) => labelTextFor(el).join(' ');
  const isTextLike = (el) => {
    const t = (el.type || 'text').toLowerCase();
    return ['text', 'email', 'tel', 'number', ''].includes(t);
  };
  const pageHint = norm(
    (window.location.pathname || '') + ' ' +
    (document.title || '') + ' ' +
    Array.from(document.querySelectorAll('h1, h2, h3, h4, label, .card-title, .title'))
      .slice(0, 12)
      .map((el) => el.innerText || el.textContent || '')
      .join(' ')
  );
  const isOtpPage = /(2fa|otp|totp|mfa|authenticator|one.?time|verifikasi|two.?factor|kode.?keamanan|google2fa)/.test(pageHint);

  let passwordEl = ov.password ? resolveTarget(ov.password, 'input') : null;
  if (!passwordEl) {
    passwordEl = inputs.find((el) => (el.type || '').toLowerCase() === 'password') || null;
  }

  const otpKeywordRe = /(otp|totp|2fa|mfa|google2fa|authenticator|one.?time|onetime|kode|code|token|verif|6.?digit|000000)/;

  let otpEl = ov.totp ? resolveTarget(ov.totp, 'input') : null;
  if (!otpEl) {
    otpEl = inputs.find((el) => (el.getAttribute('autocomplete') || '').toLowerCase() === 'one-time-code') || null;
  }
  if (!otpEl) {
    otpEl = inputs.find((el) => {
      const t = (el.type || 'text').toLowerCase();
      const allowPw = (expectOtpOnly || isOtpPage) && t === 'password' && inputs.filter((i) => (i.type || '').toLowerCase() === 'password').length === 1;
      if ((el === passwordEl && !allowPw) || (!isTextLike(el) && !allowPw)) return false;
      return otpKeywordRe.test(metaOf(el));
    }) || null;
  }
  if (!otpEl) {
    const oneChar = inputs.filter((el) => el !== passwordEl && isTextLike(el) && el.maxLength === 1);
    if (oneChar.length >= 4 && oneChar.length <= 8) {
      otpEl = oneChar[0];
    }
  }
  if (!otpEl) {
    otpEl = inputs.find((el) => {
      if (el === passwordEl || !isTextLike(el)) return false;
      const ml = el.maxLength;
      const im = (el.inputMode || el.getAttribute('inputmode') || '').toLowerCase();
      return ml === 6 || ml === 8 || im === 'numeric' || im === 'tel';
    }) || null;
  }
  if (!otpEl && (expectOtpOnly || isOtpPage)) {
    // Dedicated 2FA/OTP page fallback: only trigger when NOT still sitting on a password login page
    const nonSearchInputs = inputs.filter((el) => {
      const t = (el.type || 'text').toLowerCase();
      if (t === 'search' || t === 'checkbox' || t === 'radio' || t === 'hidden' || t === 'submit' || t === 'button') return false;
      if (/\b(search|cari|captcha)\b/.test(metaOf(el))) return false;
      return isTextLike(el) || (isOtpPage && t === 'password');
    });
    if ((!passwordEl || isOtpPage) && nonSearchInputs.length === 1) {
      otpEl = nonSearchInputs[0];
    } else if (isOtpPage && !passwordEl && nonSearchInputs.length > 0) {
      otpEl = nonSearchInputs[0];
    }
  }
  if (otpEl === passwordEl && isOtpPage) {
    passwordEl = null;
  }

  let usernameEl = ov.username ? resolveTarget(ov.username, 'input') : null;
  if (!usernameEl) {
    const candidates = inputs.filter((el) => {
      if (el === passwordEl || el === otpEl || !isTextLike(el)) return false;
      const t = (el.type || 'text').toLowerCase();
      if (t === 'search') return false;
      const m = metaOf(el);
      if (/(search|cari|captcha|otp|totp|2fa|mfa)/.test(m)) return false;
      return true;
    });
    usernameEl =
      candidates.find((el) => (el.getAttribute('autocomplete') || '').toLowerCase() === 'username') ||
      candidates.find((el) => (el.type || '').toLowerCase() === 'email') ||
      candidates.find((el) => /(user|username|email|nip|nik|login|akun|account|pegawai|nomor)/.test(metaOf(el))) ||
      (passwordEl ? candidates.find((el) => !el.closest('header, nav') && el.closest('form') === passwordEl.closest('form')) : null) ||
      (passwordEl ? candidates[0] : null) ||
      null;
  }

  let submitEl = ov.submit ? resolveTarget(ov.submit, 'click') : null;
  if (!submitEl) {
    const anchor = otpEl || passwordEl || usernameEl;
    const form = anchor ? anchor.closest('form') : null;
    const scope = form || document;
    const btns = Array.from(scope.querySelectorAll('button, input[type="submit"], input[type="button"], [role="button"], a'))
      .filter((el) => isVisible(el) && !el.disabled);
    submitEl =
      btns.find((el) => (el.type || '').toLowerCase() === 'submit') ||
      btns.find((el) => /(masuk|login|log in|sign in|signin|verif|submit|lanjut|next|continue|kirim|konfirm|confirm|proses|autentikasi)/.test(norm(el.innerText || el.textContent || el.value || el.getAttribute('aria-label') || ''))) ||
      (form ? btns.find((el) => el.tagName === 'BUTTON' && (el.type || '').toLowerCase() !== 'button') : null) ||
      null;
  }

  return { usernameEl, passwordEl, otpEl, submitEl };
};
"#;

pub fn build_fill_js(selector: &str, value: &str) -> String {
    let sel_json = serde_json::to_string(selector).unwrap_or_else(|_| "\"\"".to_string());
    let val_json = serde_json::to_string(value).unwrap_or_else(|_| "\"\"".to_string());
    format!(
        r#"(() => {{
{SMART_DOM_HELPER_JS}
  const el = resolveTarget({sel_json}, 'input');
  if (!el) return {{ ok: false, error: 'Kolom input tidak ditemukan: ' + {sel_json} }};
  setInputValue(el, {val_json});
  return {{ ok: true }};
}})()"#
    )
}

pub fn build_fill_otp_js(selector: &str, code: &str) -> String {
    let sel_json = serde_json::to_string(selector).unwrap_or_else(|_| "\"\"".to_string());
    let code_json = serde_json::to_string(code).unwrap_or_else(|_| "\"\"".to_string());
    format!(
        r#"(() => {{
{SMART_DOM_HELPER_JS}
  let el = {sel_json}.trim() ? resolveTarget({sel_json}, 'input') : null;
  if (!el) {{
    el = detectLoginFields({{}}).otpEl;
  }}
  if (!el) return {{ ok: false, error: 'Kolom OTP tidak ditemukan: ' + ({sel_json} || 'auto-detect') }};
  fillOtpInput(el, {code_json});
  return {{ ok: true }};
}})()"#
    )
}

pub fn build_click_js(selector: &str) -> String {
    let sel_json = serde_json::to_string(selector).unwrap_or_else(|_| "\"\"".to_string());
    format!(
        r#"(() => {{
{SMART_DOM_HELPER_JS}
  const el = resolveTarget({sel_json}, 'click');
  if (!el) return {{ ok: false, error: 'Tombol/elemen tidak ditemukan: ' + {sel_json} }};
  el.scrollIntoView({{ block: 'center', behavior: 'instant' }});
  el.focus();
  el.click();
  return {{ ok: true }};
}})()"#
    )
}

pub fn build_selector_exists_js(selector: &str) -> String {
    let sel_json = serde_json::to_string(selector).unwrap_or_else(|_| "\"\"".to_string());
    format!(
        r#"(() => {{
{SMART_DOM_HELPER_JS}
  const el = resolveTarget({sel_json}, 'any');
  return Boolean(el && isVisible(el));
}})()"#
    )
}

pub fn validate_web_flow(start_url: &str, steps: &[WebStep]) -> Result<(), String> {
    if start_url.trim().is_empty() && !steps.iter().any(|s| matches!(s, WebStep::Goto { .. })) {
        return Err("Web Flow membutuhkan URL awal atau minimal satu langkah 'Buka URL'.".to_string());
    }
    for (idx, step) in steps.iter().enumerate() {
        let num = idx + 1;
        match step {
            WebStep::Goto { url } if url.trim().is_empty() => {
                return Err(format!("Langkah #{num} (Buka URL): URL masih kosong"));
            }
            WebStep::WaitSelector { selector, .. }
            | WebStep::Fill { selector, .. }
            | WebStep::FillSecret { selector, .. }
            | WebStep::Click { selector }
                if selector.trim().is_empty() =>
            {
                return Err(format!("Langkah #{num}: Target / selector masih kosong"));
            }
            WebStep::FillSecret { credential_key, .. } if credential_key.trim().is_empty() => {
                return Err(format!(
                    "Langkah #{num} (Isi Password/Rahasia): Nilai rahasia belum diisi"
                ));
            }
            WebStep::FillTotp { secret_key, .. } if secret_key.trim().is_empty() => {
                return Err(format!(
                    "Langkah #{num} (Isi OTP): Secret Key OTP belum diisi"
                ));
            }
            WebStep::PressKey { key } if key.trim().is_empty() => {
                return Err(format!("Langkah #{num} (Tekan Tombol): Nama tombol kosong"));
            }
            WebStep::EvalJs { script } if script.trim().is_empty() => {
                return Err(format!("Langkah #{num} (Jalankan JS): Script masih kosong"));
            }
            _ => {}
        }
    }
    Ok(())
}

struct CdpSession {
    ws: tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    next_id: u64,
}

impl CdpSession {
    async fn connect(ws_url: &str) -> Result<Self, String> {
        let (ws, _) = tokio_tungstenite::connect_async(ws_url)
            .await
            .map_err(|e| format!("Gagal membuka WebSocket CDP: {e}"))?;
        Ok(Self { ws, next_id: 1 })
    }

    async fn send_cmd(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        let payload = json!({
            "id": id,
            "method": method,
            "params": params
        });
        self.ws
            .send(Message::Text(payload.to_string()))
            .await
            .map_err(|e| format!("Gagal mengirim perintah CDP {method}: {e}"))?;

        let deadline = Instant::now() + Duration::from_secs(15);
        while Instant::now() < deadline {
            let next = tokio::time::timeout(Duration::from_secs(15), self.ws.next())
                .await
                .map_err(|_| format!("Timeout menunggu balasan CDP {method}"))?;
            match next {
                Some(Ok(Message::Text(txt))) => {
                    if let Ok(val) = serde_json::from_str::<Value>(&txt) {
                        if val.get("id").and_then(|v| v.as_u64()) == Some(id) {
                            if let Some(err) = val.get("error") {
                                return Err(format!("CDP error ({method}): {err}"));
                            }
                            return Ok(val.get("result").cloned().unwrap_or(Value::Null));
                        }
                    }
                }
                Some(Ok(Message::Close(_))) | None => {
                    return Err("Koneksi tab Chrome terputus".to_string());
                }
                Some(Err(e)) => return Err(format!("Error WebSocket CDP: {e}")),
                _ => {}
            }
        }
        Err(format!("Timeout perintah CDP {method}"))
    }

    async fn eval_value(&mut self, expr: &str) -> Result<Value, String> {
        let res = self
            .send_cmd(
                "Runtime.evaluate",
                json!({
                    "expression": expr,
                    "returnByValue": true,
                    "awaitPromise": true
                }),
            )
            .await?;
        if let Some(exc) = res.get("exceptionDetails") {
            return Err(format!("JS exception di halaman: {exc}"));
        }
        Ok(res
            .get("result")
            .and_then(|r| r.get("value"))
            .cloned()
            .unwrap_or(Value::Null))
    }

    async fn wait_page_ready(&mut self, timeout_ms: u64) {
        let deadline = Instant::now() + Duration::from_millis(timeout_ms);
        while Instant::now() < deadline {
            if let Ok(val) = self.eval_value("document.readyState").await {
                if matches!(val.as_str(), Some("interactive") | Some("complete")) {
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(180)).await;
        }
    }
}

async fn generate_fresh_totp_from_vault(secret_key: &str) -> Result<String, String> {
    let raw_secret = vault::get_secret(secret_key)?;
    let preview = totp::generate_totp_now(&raw_secret)?;
    // If code is about to expire in <= 2s, wait for the fresh 30s window so submission never fails
    if preview.remaining_secs <= 2 {
        tokio::time::sleep(Duration::from_millis((preview.remaining_secs + 1) * 1000)).await;
        return Ok(totp::generate_totp_now(&raw_secret)?.code);
    }
    Ok(preview.code)
}

async fn run_smart_auto_login<F>(
    cdp: &mut CdpSession,
    cfg: &AutoLoginConfig,
    on_progress: &F,
) -> Result<(), String>
where
    F: Fn(String),
{
    let has_user = !cfg.username.trim().is_empty();
    let has_pass = !cfg.password_key.trim().is_empty();
    let has_totp = !cfg.totp_secret_key.trim().is_empty();
    if !cfg.enabled || (!has_user && !has_pass && !has_totp) {
        return Ok(());
    }

    let overrides_json = json!({
        "username": cfg.username_selector.trim(),
        "password": cfg.password_selector.trim(),
        "totp": cfg.totp_selector.trim(),
        "submit": cfg.submit_selector.trim(),
    })
    .to_string();

    let probe_js = format!(
        r#"(() => {{
{SMART_DOM_HELPER_JS}
  const f = detectLoginFields({overrides_json});
  return {{
    hasUsername: Boolean(f.usernameEl),
    hasPassword: Boolean(f.passwordEl),
    hasOtp: Boolean(f.otpEl),
    hasSubmit: Boolean(f.submitEl)
  }};
}})()"#
    );

    // Wait up to 6s for SPA login inputs to render; if none appear, assume already logged in!
    let mut detected = json!({ "hasUsername": false, "hasPassword": false, "hasOtp": false });
    let settle_deadline = Instant::now() + Duration::from_secs(6);
    while Instant::now() < settle_deadline {
        if let Ok(val) = cdp.eval_value(&probe_js).await {
            let any = val.get("hasUsername").and_then(|v| v.as_bool()).unwrap_or(false)
                || val.get("hasPassword").and_then(|v| v.as_bool()).unwrap_or(false)
                || val.get("hasOtp").and_then(|v| v.as_bool()).unwrap_or(false);
            if any {
                detected = val;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }

    let found_user = detected.get("hasUsername").and_then(|v| v.as_bool()).unwrap_or(false);
    let found_pass = detected.get("hasPassword").and_then(|v| v.as_bool()).unwrap_or(false);
    let found_otp = detected.get("hasOtp").and_then(|v| v.as_bool()).unwrap_or(false);

    if !found_user && !found_pass && !found_otp {
        on_progress("Sesi tampak sudah login, melanjutkan...".to_string());
        return Ok(());
    }

    let mut otp_filled = false;
    let mut filled_any_first_pass = false;

    // Step 1: Username
    if has_user && found_user {
        on_progress("Mengisi username...".to_string());
        let user_json = serde_json::to_string(cfg.username.trim()).unwrap_or_else(|_| "\"\"".into());
        let js = format!(
            r#"(() => {{
{SMART_DOM_HELPER_JS}
  const f = detectLoginFields({overrides_json});
  if (!f.usernameEl) return false;
  setInputValue(f.usernameEl, {user_json});
  return true;
}})()"#
        );
        if matches!(cdp.eval_value(&js).await, Ok(Value::Bool(true))) {
            filled_any_first_pass = true;
        }
    }

    // Handle 3-step login (Username -> Next -> Password)
    if filled_any_first_pass && has_pass && !found_pass && cfg.auto_submit {
        on_progress("Lanjut ke kolom password...".to_string());
        let submit_js = format!(
            r#"(() => {{
{SMART_DOM_HELPER_JS}
  const f = detectLoginFields({overrides_json});
  if (f.submitEl) {{ f.submitEl.click(); return true; }}
  return false;
}})()"#
        );
        let clicked = matches!(cdp.eval_value(&submit_js).await, Ok(Value::Bool(true)));
        if !clicked {
            let _ = dispatch_cdp_enter(cdp).await;
        }
        let pass_deadline = Instant::now() + Duration::from_secs(8);
        while Instant::now() < pass_deadline {
            tokio::time::sleep(Duration::from_millis(250)).await;
            if let Ok(val) = cdp.eval_value(&probe_js).await {
                if val.get("hasPassword").and_then(|v| v.as_bool()).unwrap_or(false) {
                    break;
                }
            }
        }
    }

    // Step 2: Password
    if has_pass {
        let pass_secret = vault::get_secret(&cfg.password_key)?;
        let pass_json = serde_json::to_string(&pass_secret).unwrap_or_else(|_| "\"\"".into());
        let js = format!(
            r#"(() => {{
{SMART_DOM_HELPER_JS}
  const f = detectLoginFields({overrides_json});
  if (!f.passwordEl) return false;
  setInputValue(f.passwordEl, {pass_json});
  return true;
}})()"#
        );
        if matches!(cdp.eval_value(&js).await, Ok(Value::Bool(true))) {
            on_progress("Mengisi password...".to_string());
            filled_any_first_pass = true;
        }
    }

    // Step 3a: OTP on the SAME page (1-page login)
    if has_totp && found_otp {
        on_progress("Menghasilkan & mengisi kode OTP...".to_string());
        let code = generate_fresh_totp_from_vault(&cfg.totp_secret_key).await?;
        let code_json = serde_json::to_string(&code).unwrap_or_else(|_| "\"\"".into());
        let js = format!(
            r#"(() => {{
{SMART_DOM_HELPER_JS}
  const f = detectLoginFields({overrides_json});
  if (!f.otpEl) return false;
  return fillOtpInput(f.otpEl, {code_json});
}})()"#
        );
        if matches!(cdp.eval_value(&js).await, Ok(Value::Bool(true))) {
            otp_filled = true;
            filled_any_first_pass = true;
        }
    }

    // Submit Pass 1
    if filled_any_first_pass && cfg.auto_submit {
        on_progress("Mengklik tombol Login...".to_string());
        let submit_js = format!(
            r#"(() => {{
{SMART_DOM_HELPER_JS}
  const f = detectLoginFields({overrides_json});
  if (f.submitEl) {{
    f.submitEl.scrollIntoView({{ block: 'center', behavior: 'instant' }});
    f.submitEl.click();
    return true;
  }}
  return false;
}})()"#
        );
        let clicked = matches!(cdp.eval_value(&submit_js).await, Ok(Value::Bool(true)));
        if !clicked {
            let _ = dispatch_cdp_enter(cdp).await;
        }
        tokio::time::sleep(Duration::from_millis(650)).await;
        cdp.wait_page_ready(10_000).await;
    }

    // Step 3b: 2-step / 3-step OTP page (after first Login submit)
    if has_totp && !otp_filled {
        on_progress("Menunggu halaman OTP...".to_string());
        let probe_otp_js = format!(
            r#"(() => {{
{SMART_DOM_HELPER_JS}
  const f = detectLoginFields({overrides_json}, {{ expectOtpOnly: true }});
  return Boolean(f.otpEl);
}})()"#
        );
        let otp_deadline = Instant::now() + Duration::from_secs(15);
        let mut otp_ready = false;
        while Instant::now() < otp_deadline {
            if let Ok(Value::Bool(true)) = cdp.eval_value(&probe_otp_js).await {
                otp_ready = true;
                break;
            }
            tokio::time::sleep(Duration::from_millis(280)).await;
        }

        if otp_ready {
            on_progress("Mengisi kode OTP 6-digit...".to_string());
            let code = generate_fresh_totp_from_vault(&cfg.totp_secret_key).await?;
            let code_json = serde_json::to_string(&code).unwrap_or_else(|_| "\"\"".into());
            let fill_otp_js = format!(
                r#"(() => {{
{SMART_DOM_HELPER_JS}
  const f = detectLoginFields({overrides_json}, {{ expectOtpOnly: true }});
  if (!f.otpEl) return false;
  return fillOtpInput(f.otpEl, {code_json});
}})()"#
            );
            if matches!(cdp.eval_value(&fill_otp_js).await, Ok(Value::Bool(true))) && cfg.auto_submit {
                tokio::time::sleep(Duration::from_millis(220)).await;
                let submit_otp_js = format!(
                    r#"(() => {{
{SMART_DOM_HELPER_JS}
  const f = detectLoginFields({overrides_json}, {{ expectOtpOnly: true }});
  if (f.submitEl) {{
    f.submitEl.scrollIntoView({{ block: 'center', behavior: 'instant' }});
    f.submitEl.click();
    return true;
  }}
  return false;
}})()"#
                );
                let clicked = matches!(cdp.eval_value(&submit_otp_js).await, Ok(Value::Bool(true)));
                if !clicked {
                    let _ = dispatch_cdp_enter(cdp).await;
                }
                tokio::time::sleep(Duration::from_millis(600)).await;
                cdp.wait_page_ready(10_000).await;
            }
        }
    }

    Ok(())
}

async fn dispatch_cdp_enter(cdp: &mut CdpSession) -> Result<(), String> {
    let (key_name, code, vk) = map_cdp_key("Enter");
    cdp.send_cmd(
        "Input.dispatchKeyEvent",
        json!({
            "type": "keyDown",
            "key": key_name,
            "code": code,
            "windowsVirtualKeyCode": vk,
            "nativeVirtualKeyCode": vk
        }),
    )
    .await?;
    cdp.send_cmd(
        "Input.dispatchKeyEvent",
        json!({
            "type": "keyUp",
            "key": key_name,
            "code": code,
            "windowsVirtualKeyCode": vk,
            "nativeVirtualKeyCode": vk
        }),
    )
    .await?;
    Ok(())
}

pub async fn run_web_flow<F>(
    chrome_path: &str,
    port: u16,
    start_url: &str,
    reuse_window: bool,
    steps: &[WebStep],
    on_progress: F,
) -> Result<(), String>
where
    F: Fn(String),
{
    run_web_flow_with_login(chrome_path, port, start_url, reuse_window, None, steps, on_progress)
        .await
}

pub async fn run_web_flow_with_login<F>(
    chrome_path: &str,
    port: u16,
    start_url: &str,
    reuse_window: bool,
    auto_login: Option<&AutoLoginConfig>,
    steps: &[WebStep],
    on_progress: F,
) -> Result<(), String>
where
    F: Fn(String),
{
    validate_web_flow(start_url, steps)?;
    on_progress("Menyiapkan Chrome PadWheel...".to_string());
    ensure_chrome_cdp(chrome_path, port).await?;

    let ws_url = open_cdp_tab(port, "", reuse_window).await?;
    let mut cdp = CdpSession::connect(&ws_url).await?;
    let _ = cdp.send_cmd("Page.enable", json!({})).await;
    let _ = cdp.send_cmd("Runtime.enable", json!({})).await;
    let _ = cdp.send_cmd("Page.bringToFront", json!({})).await;

    if !start_url.trim().is_empty() {
        on_progress(format!("Membuka {}...", start_url.trim()));
        cdp.send_cmd("Page.navigate", json!({ "url": start_url.trim() }))
            .await?;
        tokio::time::sleep(Duration::from_millis(450)).await;
        cdp.wait_page_ready(12000).await;
    }

    if let Some(login_cfg) = auto_login {
        run_smart_auto_login(&mut cdp, login_cfg, &on_progress).await?;
    }

    let total = steps.len();
    for (idx, step) in steps.iter().enumerate() {
        let n = idx + 1;
        match step {
            WebStep::Goto { url } => {
                on_progress(format!("Langkah {n}/{total}: Membuka {url}"));
                cdp.send_cmd("Page.navigate", json!({ "url": url.trim() }))
                    .await?;
                tokio::time::sleep(Duration::from_millis(400)).await;
                cdp.wait_page_ready(12000).await;
            }
            WebStep::WaitMs { ms } => {
                on_progress(format!("Langkah {n}/{total}: Menunggu {ms} ms"));
                tokio::time::sleep(Duration::from_millis((*ms).min(60_000))).await;
            }
            WebStep::WaitSelector {
                selector,
                timeout_ms,
            } => {
                on_progress(format!("Langkah {n}/{total}: Menunggu elemen tampil..."));
                let expr = build_selector_exists_js(selector);
                let deadline = Instant::now() + Duration::from_millis((*timeout_ms).clamp(500, 60_000));
                let mut found = false;
                while Instant::now() < deadline {
                    if let Ok(Value::Bool(true)) = cdp.eval_value(&expr).await {
                        found = true;
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(200)).await;
                }
                if !found {
                    return Err(format!(
                        "Langkah {n}/{total}: Timeout menunggu selector '{selector}'"
                    ));
                }
            }
            WebStep::Fill { selector, value } => {
                on_progress(format!("Langkah {n}/{total}: Mengisi kolom teks..."));
                let val = cdp.eval_value(&build_fill_js(selector, value)).await?;
                if val.get("ok") != Some(&Value::Bool(true)) {
                    let msg = val
                        .get("error")
                        .and_then(|e| e.as_str())
                        .unwrap_or("Gagal mengisi input");
                    return Err(format!("Langkah {n}/{total}: {msg}"));
                }
            }
            WebStep::FillSecret {
                selector,
                credential_key,
            } => {
                on_progress(format!(
                    "Langkah {n}/{total}: Mengisi kolom rahasia..."
                ));
                let secret = vault::get_secret(credential_key)?;
                let val = cdp.eval_value(&build_fill_js(selector, &secret)).await?;
                if val.get("ok") != Some(&Value::Bool(true)) {
                    let msg = val
                        .get("error")
                        .and_then(|e| e.as_str())
                        .unwrap_or("Gagal mengisi input rahasia");
                    return Err(format!("Langkah {n}/{total}: {msg}"));
                }
            }
            WebStep::FillTotp {
                selector,
                secret_key,
            } => {
                on_progress(format!(
                    "Langkah {n}/{total}: Mengisi kode OTP 6-digit..."
                ));
                let code = generate_fresh_totp_from_vault(secret_key).await?;
                let val = cdp.eval_value(&build_fill_otp_js(selector, &code)).await?;
                if val.get("ok") != Some(&Value::Bool(true)) {
                    let msg = val
                        .get("error")
                        .and_then(|e| e.as_str())
                        .unwrap_or("Gagal mengisi kode OTP");
                    return Err(format!("Langkah {n}/{total}: {msg}"));
                }
            }
            WebStep::Click { selector } => {
                on_progress(format!("Langkah {n}/{total}: Mengklik elemen..."));
                let val = cdp.eval_value(&build_click_js(selector)).await?;
                if val.get("ok") != Some(&Value::Bool(true)) {
                    let msg = val
                        .get("error")
                        .and_then(|e| e.as_str())
                        .unwrap_or("Gagal klik elemen");
                    return Err(format!("Langkah {n}/{total}: {msg}"));
                }
            }
            WebStep::PressKey { key } => {
                on_progress(format!("Langkah {n}/{total}: Menekan tombol {key}..."));
                let (key_name, code, vk) = map_cdp_key(key);
                cdp.send_cmd(
                    "Input.dispatchKeyEvent",
                    json!({
                        "type": "keyDown",
                        "key": key_name,
                        "code": code,
                        "windowsVirtualKeyCode": vk,
                        "nativeVirtualKeyCode": vk
                    }),
                )
                .await?;
                cdp.send_cmd(
                    "Input.dispatchKeyEvent",
                    json!({
                        "type": "keyUp",
                        "key": key_name,
                        "code": code,
                        "windowsVirtualKeyCode": vk,
                        "nativeVirtualKeyCode": vk
                    }),
                )
                .await?;
            }
            WebStep::Scroll { delta_y } => {
                on_progress(format!("Langkah {n}/{total}: Menggulir halaman..."));
                let expr = format!("window.scrollBy({{ top: {delta_y}, behavior: 'smooth' }}); true");
                let _ = cdp.eval_value(&expr).await?;
            }
            WebStep::EvalJs { script } => {
                on_progress(format!("Langkah {n}/{total}: Menjalankan script kustom..."));
                let _ = cdp.eval_value(script).await?;
            }
        }
    }

    let _ = cdp.ws.close(None).await;
    Ok(())
}

fn map_cdp_key(key: &str) -> (&str, &str, u16) {
    match key.trim().to_ascii_lowercase().as_str() {
        "enter" | "return" => ("Enter", "Enter", 13),
        "tab" => ("Tab", "Tab", 9),
        "escape" | "esc" => ("Escape", "Escape", 27),
        "space" => (" ", "Space", 32),
        "arrowdown" | "down" => ("ArrowDown", "ArrowDown", 40),
        "arrowup" | "up" => ("ArrowUp", "ArrowUp", 38),
        "arrowleft" | "left" => ("ArrowLeft", "ArrowLeft", 37),
        "arrowright" | "right" => ("ArrowRight", "ArrowRight", 39),
        _ => (key.trim(), key.trim(), 0),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn http_body_extraction_works() {
        let raw = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{\"Browser\":\"Chrome\"}";
        assert_eq!(extract_http_body(raw).unwrap(), "{\"Browser\":\"Chrome\"}");

        let err = "HTTP/1.1 404 Not Found\r\n\r\nmissing";
        assert!(extract_http_body(err).is_err());
    }

    #[test]
    fn fill_js_safely_escapes_quotes_and_newlines() {
        let js = build_fill_js("input[name=\"user\"]", "hello \"world\"\nline2");
        assert!(js.contains("input[name=\\\"user\\\"]"));
        assert!(js.contains("hello \\\"world\\\"\\nline2"));
    }

    #[test]
    fn web_flow_validation_catches_empty_fields() {
        assert!(validate_web_flow("", &[]).is_err());
        assert!(validate_web_flow(
            "https://example.com",
            &[WebStep::FillSecret {
                selector: "#pw".to_string(),
                credential_key: "".to_string(),
            }]
        )
        .is_err());
        assert!(validate_web_flow(
            "https://example.com",
            &[WebStep::Click {
                selector: "button.login".to_string(),
            }]
        )
        .is_ok());
        assert!(validate_web_flow(
            "https://example.com",
            &[WebStep::FillTotp {
                selector: "".to_string(),
                secret_key: "".to_string(),
            }]
        )
        .is_err());
        assert!(validate_web_flow(
            "https://example.com",
            &[WebStep::FillTotp {
                selector: "".to_string(),
                secret_key: "pw_totp_key".to_string(),
            }]
        )
        .is_ok());
        let otp_js = build_fill_otp_js("Kode OTP", "123456");
        assert!(otp_js.contains("fillOtpInput"));
        assert!(otp_js.contains("123456"));
    }
}
