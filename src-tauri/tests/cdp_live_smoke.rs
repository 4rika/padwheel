use padwheel_lib::config::{detect_chrome_executable, WebStep};
use padwheel_lib::vault;
use padwheel_lib::web_runner;
use std::process::Command;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// End-to-end live smoke test against real Google Chrome + Windows Credential Manager.
/// Run with: cargo test --test cdp_live_smoke -- --ignored --nocapture
#[tokio::test]
#[ignore]
async fn live_chrome_cdp_web_flow_login_smoke_test() {
    let chrome = detect_chrome_executable();
    assert!(!chrome.is_empty(), "Google Chrome executable not found");

    // 1. Store temporary secret in Windows Credential Manager
    let cred_key = "padwheel_cdp_live_smoke_secret";
    let expected_secret = "RikaPadWheel2026!";
    vault::set_secret(cred_key, expected_secret).expect("store test secret");

    // 2. Start ephemeral local HTTP login form server
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let http_port = listener.local_addr().unwrap().port();
    let captured = Arc::new(Mutex::new(String::new()));
    let captured_srv = captured.clone();

    let server_handle = tokio::spawn(async move {
        loop {
            let Ok((mut sock, _)) = listener.accept().await else {
                break;
            };
            let cap = captured_srv.clone();
            tokio::spawn(async move {
                let mut buf = [0u8; 4096];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]).to_string();
                let first_line = req.lines().next().unwrap_or("");
                if first_line.contains("/submit?") {
                    *cap.lock().unwrap() = first_line.to_string();
                    let body = "<html><body><h1 id='done'>BERHASIL</h1></body></html>";
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    let _ = sock.write_all(resp.as_bytes()).await;
                } else {
                    let html = r#"<!doctype html>
<html><body>
  <form id="loginForm" action="/submit" method="GET">
    <input id="username" name="user" type="text" />
    <input id="password" name="pass" type="password" />
    <button id="loginBtn" type="submit">Masuk</button>
  </form>
</body></html>"#;
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        html.len(),
                        html
                    );
                    let _ = sock.write_all(resp.as_bytes()).await;
                }
            });
        }
    });

    // 3. Launch isolated headless Chrome on dedicated test CDP port 19333
    let cdp_port: u16 = 19333;
    let temp_profile = std::env::temp_dir().join("padwheel_cdp_smoke_profile");
    let _ = std::fs::remove_dir_all(&temp_profile);
    std::fs::create_dir_all(&temp_profile).expect("temp profile");

    let mut chrome_child = Command::new(&chrome)
        .args([
            "--headless=new".to_string(),
            "--disable-gpu".to_string(),
            format!("--remote-debugging-port={cdp_port}"),
            format!("--user-data-dir={}", temp_profile.to_string_lossy()),
            "--no-first-run".to_string(),
            "--no-default-browser-check".to_string(),
            "about:blank".to_string(),
        ])
        .spawn()
        .expect("spawn headless chrome");

    // Wait briefly for CDP to initialize
    tokio::time::sleep(std::time::Duration::from_millis(1200)).await;

    let steps = vec![
        WebStep::WaitSelector {
            selector: "#username".to_string(),
            timeout_ms: 8000,
        },
        WebStep::Fill {
            selector: "#username".to_string(),
            value: "ari_kurniawan".to_string(),
        },
        WebStep::FillSecret {
            selector: "#password".to_string(),
            credential_key: cred_key.to_string(),
        },
        WebStep::Click {
            selector: "#loginBtn".to_string(),
        },
        WebStep::WaitSelector {
            selector: "#done".to_string(),
            timeout_ms: 8000,
        },
    ];

    let progress_log = Arc::new(Mutex::new(Vec::new()));
    let log_cb = progress_log.clone();
    let result = web_runner::run_web_flow(
        &chrome,
        cdp_port,
        &format!("http://127.0.0.1:{http_port}/login"),
        true,
        &steps,
        move |msg| log_cb.lock().unwrap().push(msg),
    )
    .await;

    // 4. Cleanup Chrome, temp profile, server, and Credential Manager entry
    let _ = chrome_child.kill();
    let _ = chrome_child.wait();
    server_handle.abort();
    let _ = vault::delete_secret(cred_key);
    let _ = std::fs::remove_dir_all(&temp_profile);

    assert!(
        result.is_ok(),
        "Web flow failed: {:?} (log: {:?})",
        result,
        progress_log.lock().unwrap()
    );
    let req_line = captured.lock().unwrap().clone();
    assert!(
        req_line.contains("user=ari_kurniawan") && req_line.contains("pass=RikaPadWheel2026"),
        "Server did not receive expected credentials: {req_line}"
    );
}
