# PadWheel

**Gamepad PC Controller & Radial Wheel Launcher for Windows.**

PadWheel lets you control your Windows desktop, launch apps, folders, websites, macros, and system commands straight from a gamepad (or keyboard hotkey) through a lightweight frosted Radial Wheel overlay — built to stay tiny, fast, and easy on RAM.

---

## What It's For

Switching between work apps, media controls, browser tabs, shortcuts, and power actions usually means juggling a mouse, taskbar, and Alt+Tab. PadWheel turns a controller (or a single hotkey) into a quick desktop launcher and control surface that sits quietly in the Windows system tray until you need it.

- **Instant tray-first workflow:** The Control Center opens on demand and destroys its window when closed to the tray; only the overlay stays warm for instant opening.
- **Built for daily PC tasks:** Great for desktop shortcuts, media playback, quick window switching, multi-step macros, couch/controller navigation, and repetitive web logins.

---

## Key Features

### Radial Wheel Launcher
- Multi-category radial wheel with customizable slot counts (`Auto`, `4`, `6`, `8`), custom accent colors, and optional confirmation prompts (handy for games or sensitive actions).
- **Group Sub-Menus & Active Windows Ring:** Full 360° orbital sub-menus for grouped items and open windows (with live window thumbnails and full gamepad/mouse support).
- **Drag & Drop Quick Add:** Drop any file, folder, app, or shortcut from Desktop or Explorer straight into the Control Center — with a prompt to save it permanently as a preset or use it quickly.
- **Right-Click Context Popup:** Right-click a wheel slot to jump directly to editing that category in the Control Center.

### Gamepad PC Controller
- Full XInput controller mapping (`A/B/X/Y`, D-Pad, bumpers, triggers, thumbsticks, Start/Back) for desktop mouse movement, scrolling, clicks, media keys, and shortcuts.
- **Custom Two-Button Combos:** Bind combinations like `RB + X` or `LT + RT` to extra commands when single buttons are already taken.
- **Built-in System Actions:** `Sleep PC`, `Restart PC`, `Shutdown PC`, Volume Dial, and Console Virtual Keyboard.

### Automation & Macros
- **Visual Macro Builder:** Chain keyboard shortcuts (including modifier-only hotkeys), clicks, text input, delays, and app launches.
- **WebFlow & Auto-Login (CDP + Vault):** Automate repetitive browser sign-in steps using a local Chrome profile, **TOTP** (2FA code generation), and secrets encrypted in **Windows Credential Manager** (never stored in plain text inside `config.json`).

### Safety, Themes & Languages
- **Config Protection:** Automatic rolling backup (`config.bak.json`), corrupt-file preservation (`config.corrupt.bak.json`), and graceful fallback for unknown theme values so user presets are not silently wiped.
- **Clean Themes:** `Graphite` (dark matte) and `Light` (clean matte grey) overlay & Control Center themes.
- **Bilingual UI:** English and Indonesian (`EN` / `ID`).

---

## Tech Stack

- **Desktop Shell & Backend:** [Tauri v2](https://v2.tauri.app/) (Rust, Tokio, Windows API via `windows-rs`, `keyring`, `tokio-tungstenite`)
- **Frontend:** React 19, TypeScript, Vite, Lucide Icons
- **Tests:** Vitest + Testing Library (frontend), Cargo unit tests (Rust)
- **Installer:** NSIS (Windows `currentUser`)

---

## Project Structure

```text
PadWheel/
├── src/
│   ├── overlay/          # RadialWheel, VolumeDial, ConsoleKeyboard, OverlayApp
│   ├── settings/         # Control Center UI (Dashboard, WheelEditor, Controls, Macros, WebFlow)
│   ├── shared/           # Types, i18n (EN/ID), geometry helpers, Tauri IPC wrappers, styles
│   └── test/             # Vitest component & geometry tests
├── src-tauri/
│   ├── src/              # Rust backend (gamepad, win_input, actions, config, vault, totp, web_runner)
│   ├── tests/            # Ignored live smoke tests (CDP & hotkey hook)
│   ├── capabilities/     # Tauri v2 permissions
│   ├── icons/            # App & NSIS installer icons
│   └── tauri.conf.json   # Tauri app & bundle config
├── index.html            # Control Center entry
├── overlay.html          # Transparent overlay entry
└── package.json
```

---

## Local Development

### Prerequisites
- Windows 10/11
- [Node.js](https://nodejs.org/) (LTS)
- [Rust](https://www.rust-lang.org/) toolchain + Visual Studio Build Tools (C++ desktop workload)
- WebView2 Runtime (pre-installed on modern Windows)

### Setup & Run
```powershell
npm install
npx tauri dev
```

### Verify
```powershell
npm run typecheck
npm run build
npm test
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

### Build Installer (NSIS)
```powershell
npx tauri build --bundles nsis
```

> **Note:** On Windows, user configuration is stored at `%APPDATA%\PadWheel\config.json` (with automatic backup at `config.bak.json`). Passwords and TOTP secrets used by WebFlow are stored in Windows Credential Manager rather than the JSON config file.

---

## License

This project is licensed under the [MIT License](LICENSE).

---

## Version

Current version: **`v1.3.2`** — Built by [@4rika](https://github.com/4rika).
