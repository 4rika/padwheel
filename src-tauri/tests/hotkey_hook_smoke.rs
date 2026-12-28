use padwheel_lib::win_input;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::Duration;

/// Live Windows hotkey recorder smoke test #1:
/// Sends Ctrl+Shift+F12 via SendInput and verifies immediate capture.
#[test]
#[ignore]
fn live_win32_wh_keyboard_ll_captures_hotkey() {
    let cancel = Arc::new(AtomicBool::new(false));
    let cancel_bg = cancel.clone();
    let previews = Arc::new(Mutex::new(Vec::<String>::new()));
    let previews_bg = previews.clone();

    let handle = std::thread::spawn(move || {
        win_input::capture_next_hotkey(cancel_bg, 4000, move |p| {
            previews_bg.lock().unwrap().push(p);
        })
    });

    std::thread::sleep(Duration::from_millis(200));
    win_input::send_hotkey("Ctrl+Shift+F12").expect("send hotkey");

    let result = handle.join().expect("join recorder thread");
    cancel.store(true, Ordering::SeqCst);

    let captured = result.expect("hotkey capture must succeed without Win32 error");
    assert_eq!(
        captured.as_deref(),
        Some("Ctrl+Shift+F12"),
        "Expected Ctrl+Shift+F12, got {:?} (previews: {:?})",
        captured,
        previews.lock().unwrap()
    );
}

/// Live Windows hotkey recorder smoke test #2:
/// Simulates a real user holding Ctrl for 220ms (verifying live "Ctrl + ..." preview),
/// then pressing A, and also verifies cancelling session #1 never breaks session #2.
#[test]
#[ignore]
fn live_win32_held_modifier_preview_and_session_restart() {
    // Session 1: start and immediately cancel
    let c1 = Arc::new(AtomicBool::new(false));
    let c1_bg = c1.clone();
    let h1 = std::thread::spawn(move || win_input::capture_next_hotkey(c1_bg, 4000, |_| {}));
    std::thread::sleep(Duration::from_millis(80));
    c1.store(true, Ordering::SeqCst);

    // Session 2: start immediately without waiting for Session 1 to exit
    let c2 = Arc::new(AtomicBool::new(false));
    let c2_bg = c2.clone();
    let previews = Arc::new(Mutex::new(Vec::<String>::new()));
    let previews_bg = previews.clone();
    let h2 = std::thread::spawn(move || {
        win_input::capture_next_hotkey(c2_bg, 4000, move |p| {
            previews_bg.lock().unwrap().push(p);
        })
    });

    std::thread::sleep(Duration::from_millis(220));
    // Hold Ctrl down, wait so preview fires, then tap A
    win_input::send_key_raw(0xA2, false, false);
    std::thread::sleep(Duration::from_millis(160));
    win_input::send_key_raw(0x41, false, false);
    std::thread::sleep(Duration::from_millis(40));
    win_input::send_key_raw(0x41, false, true);
    win_input::send_key_raw(0xA2, false, true);

    let _ = h1.join().expect("join session 1");
    let res2 = h2.join().expect("join session 2");
    c2.store(true, Ordering::SeqCst);

    let captured = res2.expect("session 2 capture must succeed");
    assert_eq!(captured.as_deref(), Some("Ctrl+A"));
    let seen = previews.lock().unwrap().clone();
    assert!(
        seen.iter().any(|p| p.contains("Ctrl")),
        "Expected live Ctrl preview while holding Ctrl, got {:?}",
        seen
    );
}
