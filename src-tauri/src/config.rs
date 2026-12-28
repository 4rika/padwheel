use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

pub const CONFIG_VERSION: u32 = 1;
pub const SLOTS_PER_WHEEL: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GamepadButton {
    A,
    B,
    X,
    Y,
    Lb,
    Rb,
    Lt,
    Rt,
    Start,
    Back,
    L3,
    R3,
    DpadUp,
    DpadDown,
    DpadLeft,
    DpadRight,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WheelTriggerMode {
    Toggle,
    HoldRelease,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DpadWheelMode {
    EightWay,
    CycleLeftRight,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WheelStickMode {
    Left,
    Right,
    Both,
}

impl Default for WheelStickMode {
    fn default() -> Self {
        WheelStickMode::Both
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AppLanguage {
    Id,
    En,
}

impl Default for AppLanguage {
    fn default() -> Self {
        AppLanguage::Id
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SystemCommand {
    VolumeUp,
    VolumeDown,
    VolumeMute,
    MediaPlayPause,
    MediaNext,
    MediaPrev,
    SwitchWindow,
    TaskView,
    BrowserBack,
    CloseWindow,
    ShowDesktop,
    ArrowUp,
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    OpenOsk,
    LockPc,
    SleepPc,
    RestartPc,
    ShutdownPc,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum InternalCommand {
    #[serde(alias = "openQuickEdit")]
    OpenSettings,
    ToggleGameMode,
    OpenKeyboard,
    OpenVolumeDial,
    OpenActiveWindows,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OverlayTheme {
    Graphite,
    Light,
}

impl Default for OverlayTheme {
    fn default() -> Self {
        OverlayTheme::Graphite
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum UiTheme {
    #[default]
    Light,
    Dark,
}

pub const BUILTIN_PRESET_GROUPS: [&str; 5] = ["apps", "web", "shortcuts", "system", "group"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryGroup {
    pub id: String,
    #[serde(default)]
    pub label: String,
}

fn default_preset_group() -> String {
    "shortcuts".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionPreset {
    pub id: String,
    pub label: String,
    pub subtitle: String,
    pub icon: String,
    #[serde(default)]
    pub custom_icon_data_url: Option<String>,
    #[serde(default = "default_preset_group")]
    pub group: String,
    pub action: ActionConfig,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HotkeySystemMode {
    Hotkey,
    Macro,
    System,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MacroMouseButton {
    Left,
    Right,
    Middle,
    DoubleLeft,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum MacroRepeatMode {
    #[default]
    Once,
    WhileHolding,
    Toggle,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum MacroStep {
    Key {
        keys: String,
    },
    MouseClick {
        button: MacroMouseButton,
        #[serde(default)]
        x: Option<i32>,
        #[serde(default)]
        y: Option<i32>,
    },
    Text {
        value: String,
    },
    Delay {
        ms: u64,
    },
    System {
        command: SystemCommand,
    },
    Preset {
        #[serde(rename = "presetId")]
        preset_id: String,
    },
}

fn default_macro_delay_ms() -> u64 {
    50
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum WebStep {
    Goto {
        url: String,
    },
    WaitMs {
        ms: u64,
    },
    WaitSelector {
        selector: String,
        #[serde(rename = "timeoutMs", default = "default_selector_timeout")]
        timeout_ms: u64,
    },
    Fill {
        selector: String,
        value: String,
    },
    FillSecret {
        selector: String,
        #[serde(rename = "credentialKey")]
        credential_key: String,
    },
    FillTotp {
        selector: String,
        #[serde(rename = "secretKey")]
        secret_key: String,
    },
    Click {
        selector: String,
    },
    PressKey {
        key: String,
    },
    Scroll {
        #[serde(rename = "deltaY")]
        delta_y: i32,
    },
    EvalJs {
        script: String,
    },
}

fn default_selector_timeout() -> u64 {
    12000
}

fn default_routine_delay() -> u64 {
    400
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineStep {
    pub preset_id: String,
    #[serde(default = "default_routine_delay")]
    pub delay_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoLoginConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub password_key: String,
    #[serde(default)]
    pub totp_secret_key: String,
    #[serde(default = "default_true")]
    pub auto_submit: bool,
    #[serde(default)]
    pub username_selector: String,
    #[serde(default)]
    pub password_selector: String,
    #[serde(default)]
    pub totp_selector: String,
    #[serde(default)]
    pub submit_selector: String,
}

impl Default for AutoLoginConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            username: String::new(),
            password_key: String::new(),
            totp_secret_key: String::new(),
            auto_submit: true,
            username_selector: String::new(),
            password_selector: String::new(),
            totp_selector: String::new(),
            submit_selector: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ActionConfig {
    OpenUrl {
        url: String,
        #[serde(rename = "useDedicatedChrome", default)]
        use_dedicated_chrome: bool,
    },
    OpenFolder {
        path: String,
    },
    RunAppScript {
        path: String,
        #[serde(default)]
        args: String,
        #[serde(rename = "workingDir", default)]
        working_dir: String,
        #[serde(rename = "hideConsole", default)]
        hide_console: bool,
    },
    HotkeySystem {
        mode: HotkeySystemMode,
        #[serde(default)]
        keys: String,
        #[serde(rename = "systemCommand", default)]
        system_command: Option<SystemCommand>,
        #[serde(rename = "macroSteps", default)]
        macro_steps: Vec<MacroStep>,
        #[serde(rename = "macroDelayMs", default = "default_macro_delay_ms")]
        macro_delay_ms: u64,
        #[serde(rename = "macroRepeatMode", default)]
        macro_repeat_mode: MacroRepeatMode,
    },
    Routine {
        #[serde(default)]
        steps: Vec<RoutineStep>,
    },
    Group {
        #[serde(default)]
        items: Vec<String>,
        #[serde(rename = "confirmBeforeRun", default)]
        confirm_before_run: bool,
    },
    WebFlow {
        #[serde(rename = "startUrl", default)]
        start_url: String,
        #[serde(rename = "reuseWindow", default = "default_true")]
        reuse_window: bool,
        #[serde(rename = "autoLogin", default)]
        auto_login: Option<AutoLoginConfig>,
        #[serde(default)]
        steps: Vec<WebStep>,
    },
    Internal {
        command: InternalCommand,
    },
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WheelSlot {
    pub id: String,
    pub label: String,
    pub subtitle: String,
    pub icon: String,
    #[serde(default)]
    pub custom_icon_data_url: Option<String>,
    #[serde(default)]
    pub preset_id: Option<String>,
    pub action: ActionConfig,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WheelCategory {
    pub id: String,
    pub name: String,
    pub accent_color: String,
    #[serde(default)]
    pub confirm_before_run: bool,
    /// Optional fixed wheel slice count (`Some(4 | 6 | 8)`) or `None` for Auto-Fit to filled slots.
    #[serde(default)]
    pub slot_count: Option<usize>,
    pub slots: Vec<Option<WheelSlot>>,
}

impl WheelCategory {
    /// Returns the number of visible slices on the live overlay (`Auto` compacts to filled slots, min 2).
    pub fn effective_slice_count(&self) -> usize {
        match self.slot_count {
            Some(4) => 4,
            Some(6) => 6,
            Some(8) => 8,
            _ => self.slots.iter().flatten().count().clamp(2, SLOTS_PER_WHEEL),
        }
    }

    /// Resolves a visual slice index (`0..effective_slice_count()`) to its backing `WheelSlot`.
    pub fn resolve_visual_slot(&self, visual_index: usize) -> Option<&WheelSlot> {
        match self.slot_count {
            Some(n @ (4 | 6 | 8)) => {
                if visual_index < n {
                    self.slots.get(visual_index).and_then(|s| s.as_ref())
                } else {
                    None
                }
            }
            _ => self.slots.iter().flatten().nth(visual_index),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum BindingTarget {
    None,
    MouseLeft,
    MouseRight,
    MouseMiddle,
    PrecisionSlow,
    SpeedBoost,
    VirtualKeyboard,
    VolumeDial,
    Hotkey {
        keys: String,
        #[serde(rename = "holdKey", default)]
        hold_key: bool,
    },
    System { command: SystemCommand },
    Action { action: ActionConfig },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ButtonMapping {
    pub button: GamepadButton,
    pub target: BindingTarget,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ButtonCombo {
    pub id: String,
    pub modifier: GamepadButton,
    pub button: GamepadButton,
    pub target: BindingTarget,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ButtonBindings {
    pub game_mode_toggle_chord: Vec<GamepadButton>,
    pub precision_modifier: Option<GamepadButton>,
    pub boost_modifier: Option<GamepadButton>,
    pub mappings: Vec<ButtonMapping>,
    #[serde(default)]
    pub combos: Vec<ButtonCombo>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MouseSettings {
    pub cursor_speed: f32,
    pub acceleration_curve: f32,
    pub deadzone: f32,
    pub scroll_speed: f32,
    pub invert_scroll_y: bool,
    pub precision_multiplier: f32,
    pub boost_multiplier: f32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WheelSettings {
    pub trigger_button: GamepadButton,
    pub trigger_mode: WheelTriggerMode,
    pub dpad_mode: DpadWheelMode,
    #[serde(default)]
    pub stick_mode: WheelStickMode,
    pub categories: Vec<WheelCategory>,
}

fn default_wheel_opacity() -> f32 {
    0.80
}

fn default_wheel_scale() -> f32 {
    1.0
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneralSettings {
    pub start_with_windows: bool,
    pub start_minimized: bool,
    pub auto_pause_fullscreen: bool,
    pub enable_rumble: bool,
    pub enable_sound: bool,
    pub sound_volume: f32,
    #[serde(default)]
    pub overlay_theme: OverlayTheme,
    #[serde(default)]
    pub ui_theme: UiTheme,
    #[serde(default = "default_wheel_opacity")]
    pub wheel_opacity: f32,
    #[serde(default = "default_wheel_scale")]
    pub wheel_scale: f32,
    #[serde(default)]
    pub language: AppLanguage,
    pub global_wheel_hotkey: String,
    pub chrome_path: String,
    pub chrome_debug_port: u16,
    #[serde(default)]
    pub fullscreen_whitelist: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultKeyMeta {
    pub key: String,
    pub label: String,
    #[serde(default)]
    pub username_hint: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub version: u32,
    pub general: GeneralSettings,
    pub mouse: MouseSettings,
    pub wheel: WheelSettings,
    pub bindings: ButtonBindings,
    #[serde(default)]
    pub presets: Vec<ActionPreset>,
    #[serde(default)]
    pub preset_groups: Option<Vec<LibraryGroup>>,
    #[serde(default)]
    pub custom_preset_groups: Vec<String>,
    #[serde(default)]
    pub vault_entries: Vec<VaultKeyMeta>,
}

pub fn app_data_dir() -> PathBuf {
    let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("PadWheel")
}

pub fn config_file_path() -> PathBuf {
    app_data_dir().join("config.json")
}

pub fn chrome_profile_dir() -> PathBuf {
    app_data_dir().join("chrome-profile")
}

pub fn detect_chrome_executable() -> String {
    let candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    ];
    for c in candidates {
        if PathBuf::from(c).exists() {
            return c.to_string();
        }
    }
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let user_chrome = PathBuf::from(&local_app_data)
            .join("Google")
            .join("Chrome")
            .join("Application")
            .join("chrome.exe");
        if user_chrome.exists() {
            return user_chrome.to_string_lossy().to_string();
        }
    }
    String::new()
}

fn slot(
    id: &str,
    label: &str,
    subtitle: &str,
    icon: &str,
    action: ActionConfig,
) -> Option<WheelSlot> {
    Some(WheelSlot {
        id: id.to_string(),
        label: label.to_string(),
        subtitle: subtitle.to_string(),
        icon: icon.to_string(),
        custom_icon_data_url: None,
        preset_id: Some(format!("preset-{id}")),
        action,
    })
}

fn hk(mode: HotkeySystemMode, keys: &str, system_command: Option<SystemCommand>) -> ActionConfig {
    ActionConfig::HotkeySystem {
        mode,
        keys: keys.to_string(),
        system_command,
        macro_steps: Vec::new(),
        macro_delay_ms: default_macro_delay_ms(),
        macro_repeat_mode: MacroRepeatMode::Once,
    }
}

fn normalize_action(action: &mut ActionConfig) {
    match action {
        ActionConfig::Group { .. } => {}
        ActionConfig::HotkeySystem {
            macro_steps,
            macro_delay_ms,
            ..
        } => {
            *macro_delay_ms = (*macro_delay_ms).clamp(0, 5_000);
            for step in macro_steps {
                if let MacroStep::Delay { ms } = step {
                    *ms = (*ms).clamp(0, 30_000);
                }
            }
        }
        _ => {}
    }
}

pub fn build_default_presets(categories: &[WheelCategory]) -> Vec<ActionPreset> {
    let mut presets = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for cat in categories {
        for s in cat.slots.iter().flatten() {
            let pid = s.preset_id.clone().unwrap_or_else(|| format!("preset-{}", s.id));
            if !seen.insert(pid.clone()) {
                continue;
            }
            let group = match &s.action {
                ActionConfig::OpenUrl { .. } | ActionConfig::WebFlow { .. } => "web".to_string(),
                ActionConfig::RunAppScript { .. } | ActionConfig::OpenFolder { .. } => {
                    "apps".to_string()
                }
                ActionConfig::HotkeySystem {
                    mode: HotkeySystemMode::System,
                    ..
                }
                | ActionConfig::Internal { .. } => "system".to_string(),
                ActionConfig::HotkeySystem { .. } | ActionConfig::Routine { .. } => {
                    "shortcuts".to_string()
                }
                ActionConfig::Group { .. } => "group".to_string(),
            };
            presets.push(ActionPreset {
                id: pid,
                label: s.label.clone(),
                subtitle: s.subtitle.clone(),
                icon: s.icon.clone(),
                custom_icon_data_url: s.custom_icon_data_url.clone(),
                group,
                action: s.action.clone(),
            });
        }
    }
    presets
}

pub fn default_config() -> AppConfig {
    let cat_work = WheelCategory {
        id: "cat-work".to_string(),
        name: "Kerja & Web".to_string(),
        accent_color: "#466859".to_string(),
        confirm_before_run: false,
        slot_count: None,
        slots: vec![
            slot(
                "slot-yt",
                "YouTube",
                "Buka YouTube di browser",
                "Youtube",
                ActionConfig::OpenUrl {
                    url: "https://www.youtube.com".to_string(),
                    use_dedicated_chrome: false,
                },
            ),
            slot(
                "slot-github",
                "GitHub",
                "Buka GitHub di browser",
                "Globe",
                ActionConfig::OpenUrl {
                    url: "https://github.com".to_string(),
                    use_dedicated_chrome: false,
                },
            ),
            slot(
                "slot-gmail",
                "Gmail",
                "Buka kotak masuk Gmail",
                "Mail",
                ActionConfig::OpenUrl {
                    url: "https://mail.google.com".to_string(),
                    use_dedicated_chrome: false,
                },
            ),
            slot(
                "slot-gdrive",
                "Google Drive",
                "Buka Drive dokumen kerja",
                "HardDrive",
                ActionConfig::OpenUrl {
                    url: "https://drive.google.com".to_string(),
                    use_dedicated_chrome: false,
                },
            ),
            slot(
                "slot-snip",
                "Screenshot",
                "Win + Shift + S",
                "Camera",
                hk(HotkeySystemMode::Hotkey, "Win+Shift+S", None),
            ),
            slot(
                "slot-newtab",
                "Tab Baru",
                "Ctrl + T",
                "PlusSquare",
                hk(HotkeySystemMode::Hotkey, "Ctrl+T", None),
            ),
            slot(
                "slot-back",
                "Kembali",
                "Alt + Left",
                "ArrowLeft",
                hk(HotkeySystemMode::Hotkey, "Alt+Left", None),
            ),
            slot(
                "slot-closetab",
                "Tutup Tab",
                "Ctrl + W",
                "XSquare",
                hk(HotkeySystemMode::Hotkey, "Ctrl+W", None),
            ),
        ],
    };

    let cat_media = WheelCategory {
        id: "cat-media".to_string(),
        name: "Hiburan & Media".to_string(),
        accent_color: "#8c6d46".to_string(),
        confirm_before_run: false,
        slot_count: None,
        slots: vec![
            slot(
                "slot-m-yt",
                "YouTube",
                "Buka YouTube",
                "Youtube",
                ActionConfig::OpenUrl {
                    url: "https://www.youtube.com".to_string(),
                    use_dedicated_chrome: false,
                },
            ),
            slot(
                "slot-m-play",
                "Play / Pause",
                "Kontrol media aktif",
                "Play",
                hk(HotkeySystemMode::System, "", Some(SystemCommand::MediaPlayPause)),
            ),
            slot(
                "slot-m-next",
                "Lagu Berikutnya",
                "Media Next",
                "SkipForward",
                hk(HotkeySystemMode::System, "", Some(SystemCommand::MediaNext)),
            ),
            slot(
                "slot-m-prev",
                "Sebelumnya",
                "Media Previous",
                "SkipBack",
                hk(HotkeySystemMode::System, "", Some(SystemCommand::MediaPrev)),
            ),
            slot(
                "slot-m-volup",
                "Volume +",
                "Naikkan volume PC",
                "Volume2",
                hk(HotkeySystemMode::System, "", Some(SystemCommand::VolumeUp)),
            ),
            slot(
                "slot-m-voldown",
                "Volume -",
                "Turunkan volume PC",
                "Volume1",
                hk(HotkeySystemMode::System, "", Some(SystemCommand::VolumeDown)),
            ),
            slot(
                "slot-m-mute",
                "Mute Audio",
                "Bisukan / aktifkan suara",
                "VolumeX",
                hk(HotkeySystemMode::System, "", Some(SystemCommand::VolumeMute)),
            ),
            slot(
                "slot-m-full",
                "Fullscreen",
                "Tekan F (video penuh)",
                "Maximize",
                hk(HotkeySystemMode::Hotkey, "F", None),
            ),
        ],
    };

    let cat_system = WheelCategory {
        id: "cat-system".to_string(),
        name: "Sistem & PC".to_string(),
        accent_color: "#525c6b".to_string(),
        confirm_before_run: false,
        slot_count: None,
        slots: vec![
            slot(
                "slot-s-desktop",
                "Desktop",
                "Tampilkan Desktop (Win+D)",
                "Monitor",
                hk(HotkeySystemMode::System, "", Some(SystemCommand::ShowDesktop)),
            ),
            slot(
                "slot-s-taskview",
                "Task View",
                "Pindah jendela (Win+Tab)",
                "LayoutGrid",
                hk(HotkeySystemMode::System, "", Some(SystemCommand::TaskView)),
            ),
            slot(
                "slot-s-explorer",
                "File Explorer",
                "Buka folder Windows (Win+E)",
                "FolderOpen",
                hk(HotkeySystemMode::Hotkey, "Win+E", None),
            ),
            slot(
                "slot-s-osk",
                "Keyboard",
                "Keyboard Virtual D-Pad (Konsol)",
                "Keyboard",
                ActionConfig::Internal {
                    command: InternalCommand::OpenKeyboard,
                },
            ),
            slot(
                "slot-s-taskmgr",
                "Task Manager",
                "Ctrl + Shift + Esc",
                "Activity",
                hk(HotkeySystemMode::Hotkey, "Ctrl+Shift+Esc", None),
            ),
            slot(
                "slot-s-lock",
                "Kunci PC",
                "Lock Windows",
                "Lock",
                hk(HotkeySystemMode::System, "", Some(SystemCommand::LockPc)),
            ),
            slot(
                "slot-s-gamemode",
                "Mode Game",
                "Pause kontrol PC untuk main game",
                "Gamepad2",
                ActionConfig::Internal {
                    command: InternalCommand::ToggleGameMode,
                },
            ),
            slot(
                "slot-s-settings",
                "Control Center",
                "Buka pengaturan PadWheel",
                "Settings",
                ActionConfig::Internal {
                    command: InternalCommand::OpenSettings,
                },
            ),
        ],
    };

    let categories = vec![cat_work, cat_media, cat_system];
    let presets = build_default_presets(&categories);

    AppConfig {
        version: CONFIG_VERSION,
        general: GeneralSettings {
            start_with_windows: false,
            start_minimized: false,
            auto_pause_fullscreen: false,
            enable_rumble: true,
            enable_sound: true,
            sound_volume: 0.55,
            overlay_theme: OverlayTheme::Light,
            ui_theme: UiTheme::Light,
            wheel_opacity: default_wheel_opacity(),
            wheel_scale: default_wheel_scale(),
            language: AppLanguage::Id,
            global_wheel_hotkey: "Ctrl+Alt+Space".to_string(),
            chrome_path: detect_chrome_executable(),
            chrome_debug_port: 9333,
            fullscreen_whitelist: vec![],
        },
        mouse: MouseSettings {
            cursor_speed: 14.0,
            acceleration_curve: 2.0,
            deadzone: 0.18,
            scroll_speed: 14.0,
            invert_scroll_y: false,
            precision_multiplier: 0.30,
            boost_multiplier: 2.0,
        },
        wheel: WheelSettings {
            trigger_button: GamepadButton::Start,
            trigger_mode: WheelTriggerMode::HoldRelease,
            dpad_mode: DpadWheelMode::EightWay,
            stick_mode: WheelStickMode::Both,
            categories,
        },
        bindings: ButtonBindings {
            game_mode_toggle_chord: vec![GamepadButton::Back, GamepadButton::Start],
            precision_modifier: Some(GamepadButton::Lt),
            boost_modifier: Some(GamepadButton::Rt),
            mappings: vec![
                ButtonMapping {
                    button: GamepadButton::A,
                    target: BindingTarget::MouseLeft,
                },
                ButtonMapping {
                    button: GamepadButton::B,
                    target: BindingTarget::MouseRight,
                },
                ButtonMapping {
                    button: GamepadButton::X,
                    target: BindingTarget::System {
                        command: SystemCommand::BrowserBack,
                    },
                },
                ButtonMapping {
                    button: GamepadButton::Y,
                    target: BindingTarget::MouseMiddle,
                },
                ButtonMapping {
                    button: GamepadButton::Lb,
                    target: BindingTarget::System {
                        command: SystemCommand::SwitchWindow,
                    },
                },
                ButtonMapping {
                    button: GamepadButton::Rb,
                    target: BindingTarget::System {
                        command: SystemCommand::TaskView,
                    },
                },
                ButtonMapping {
                    button: GamepadButton::Lt,
                    target: BindingTarget::PrecisionSlow,
                },
                ButtonMapping {
                    button: GamepadButton::Rt,
                    target: BindingTarget::SpeedBoost,
                },
                ButtonMapping {
                    button: GamepadButton::Back,
                    target: BindingTarget::System {
                        command: SystemCommand::CloseWindow,
                    },
                },
                ButtonMapping {
                    button: GamepadButton::L3,
                    target: BindingTarget::VirtualKeyboard,
                },
                ButtonMapping {
                    button: GamepadButton::R3,
                    target: BindingTarget::VolumeDial,
                },
                ButtonMapping {
                    button: GamepadButton::Start,
                    target: BindingTarget::None,
                },
                ButtonMapping {
                    button: GamepadButton::DpadUp,
                    target: BindingTarget::System {
                        command: SystemCommand::ArrowUp,
                    },
                },
                ButtonMapping {
                    button: GamepadButton::DpadDown,
                    target: BindingTarget::System {
                        command: SystemCommand::ArrowDown,
                    },
                },
                ButtonMapping {
                    button: GamepadButton::DpadLeft,
                    target: BindingTarget::System {
                        command: SystemCommand::ArrowLeft,
                    },
                },
                ButtonMapping {
                    button: GamepadButton::DpadRight,
                    target: BindingTarget::System {
                        command: SystemCommand::ArrowRight,
                    },
                },
            ],
            combos: Vec::new(),
        },
        presets,
        preset_groups: None,
        custom_preset_groups: vec![],
        vault_entries: vec![],
    }
}

impl AppConfig {
    pub fn normalize(&mut self) {
        self.version = CONFIG_VERSION;
        self.mouse.cursor_speed = self.mouse.cursor_speed.clamp(3.0, 45.0);
        self.mouse.acceleration_curve = self.mouse.acceleration_curve.clamp(1.0, 3.5);
        self.mouse.deadzone = self.mouse.deadzone.clamp(0.05, 0.45);
        self.mouse.scroll_speed = self.mouse.scroll_speed.clamp(2.0, 40.0);
        self.mouse.precision_multiplier = self.mouse.precision_multiplier.clamp(0.1, 0.9);
        self.mouse.boost_multiplier = self.mouse.boost_multiplier.clamp(1.1, 4.0);
        self.general.sound_volume = self.general.sound_volume.clamp(0.0, 1.0);
        self.general.wheel_opacity = self.general.wheel_opacity.clamp(0.25, 0.95);
        self.general.wheel_scale = self.general.wheel_scale.clamp(0.65, 1.15);
        if self.general.chrome_debug_port < 1024 {
            self.general.chrome_debug_port = 9333;
        }
        if self.general.chrome_path.trim().is_empty() {
            self.general.chrome_path = detect_chrome_executable();
        }
        if self.wheel.categories.is_empty() {
            self.wheel.categories = default_config().wheel.categories;
        }
        for cat in &mut self.wheel.categories {
            if !matches!(cat.slot_count, None | Some(4) | Some(6) | Some(8)) {
                cat.slot_count = None;
            }
            if cat.slots.len() > SLOTS_PER_WHEEL {
                cat.slots.truncate(SLOTS_PER_WHEEL);
            }
            while cat.slots.len() < SLOTS_PER_WHEEL {
                cat.slots.push(None);
            }
            for s in cat.slots.iter_mut().flatten() {
                normalize_action(&mut s.action);
            }
        }
        // Deduplicate & sanitize explicit library groups if present
        if let Some(ref mut groups) = self.preset_groups {
            let mut seen_ids = std::collections::HashSet::new();
            groups.retain_mut(|g| {
                g.id = g.id.trim().to_string();
                g.label = g.label.trim().to_string();
                if g.id.is_empty() {
                    return false;
                }
                seen_ids.insert(g.id.to_ascii_lowercase())
            });
            if groups.is_empty() {
                self.preset_groups = None;
            }
        }
        // Deduplicate & sanitize legacy custom library groups
        let mut seen_groups = std::collections::HashSet::new();
        for b in BUILTIN_PRESET_GROUPS {
            seen_groups.insert(b.to_string());
        }
        self.custom_preset_groups.retain_mut(|g| {
            let trimmed = g.trim().to_string();
            if trimmed.is_empty() {
                return false;
            }
            let key = trimmed.to_ascii_lowercase();
            if !seen_groups.insert(key) {
                return false;
            }
            *g = trimmed;
            true
        });
        for p in &mut self.presets {
            normalize_action(&mut p.action);
            if p.group.trim().is_empty() {
                p.group = "shortcuts".to_string();
            }
            if matches!(p.action, ActionConfig::Group { .. }) && p.group == "shortcuts" {
                p.group = "group".to_string();
            }
        }
        for m in &mut self.bindings.mappings {
            if let BindingTarget::Action { action } = &mut m.target {
                normalize_action(action);
            }
        }
        self.bindings.combos.retain_mut(|c| {
            c.id = c.id.trim().to_string();
            if let BindingTarget::Action { action } = &mut c.target {
                normalize_action(action);
            }
            c.modifier != c.button
        });
        if self.presets.is_empty() {
            self.presets = build_default_presets(&self.wheel.categories);
        }
        // Ensure built-in "Atur Volume" rotary dial preset is always available in Preset Library
        if !self.presets.iter().any(|p| {
            matches!(
                p.action,
                ActionConfig::Internal {
                    command: InternalCommand::OpenVolumeDial
                }
            )
        }) {
            self.presets.insert(
                0,
                ActionPreset {
                    id: "preset-volume-dial".to_string(),
                    label: "Atur Volume".to_string(),
                    subtitle: "Popup volume 0-100% (Analog Kiri / Kanan)".to_string(),
                    icon: "Volume2".to_string(),
                    custom_icon_data_url: None,
                    group: "system".to_string(),
                    action: ActionConfig::Internal {
                        command: InternalCommand::OpenVolumeDial,
                    },
                },
            );
        }
        // Remove legacy "preset-quick-edit" entries (replaced by right-click Edit/Cancel on Radial Wheel)
        self.presets.retain(|p| p.id != "preset-quick-edit");
        for cat in &mut self.wheel.categories {
            for slot_opt in &mut cat.slots {
                if slot_opt
                    .as_ref()
                    .and_then(|s| s.preset_id.as_deref())
                    == Some("preset-quick-edit")
                {
                    *slot_opt = None;
                }
            }
        }
        // Ensure built-in "Active Windows" switcher preset is always available in Preset Library
        if !self.presets.iter().any(|p| {
            matches!(
                p.action,
                ActionConfig::Internal {
                    command: InternalCommand::OpenActiveWindows
                }
            )
        }) {
            self.presets.push(ActionPreset {
                id: "preset-active-windows".to_string(),
                label: "Active Windows".to_string(),
                subtitle: "Switch open windows with thumbnail preview".to_string(),
                icon: "LayoutGrid".to_string(),
                custom_icon_data_url: None,
                group: "system".to_string(),
                action: ActionConfig::Internal {
                    command: InternalCommand::OpenActiveWindows,
                },
            });
        }
        // Ensure built-in power presets (Sleep, Restart, Shutdown) are always available in Preset Library
        let power_defaults = [
            (
                "preset-sleep-pc",
                "Sleep PC",
                "Put PC to sleep",
                "Moon",
                SystemCommand::SleepPc,
            ),
            (
                "preset-restart-pc",
                "Restart PC",
                "Restart Windows",
                "RefreshCw",
                SystemCommand::RestartPc,
            ),
            (
                "preset-shutdown-pc",
                "Shutdown PC",
                "Shut down Windows",
                "Power",
                SystemCommand::ShutdownPc,
            ),
        ];
        for (id, label, subtitle, icon, cmd) in power_defaults {
            let exists = self.presets.iter().any(|p| {
                matches!(
                    &p.action,
                    ActionConfig::HotkeySystem {
                        mode: HotkeySystemMode::System,
                        system_command: Some(existing_cmd),
                        ..
                    } if *existing_cmd == cmd
                )
            });
            if !exists {
                self.presets.push(ActionPreset {
                    id: id.to_string(),
                    label: label.to_string(),
                    subtitle: subtitle.to_string(),
                    icon: icon.to_string(),
                    custom_icon_data_url: None,
                    group: "system".to_string(),
                    action: ActionConfig::HotkeySystem {
                        mode: HotkeySystemMode::System,
                        keys: String::new(),
                        system_command: Some(cmd),
                        macro_steps: Vec::new(),
                        macro_delay_ms: 50,
                        macro_repeat_mode: MacroRepeatMode::Once,
                    },
                });
            }
        }
        // Ensure LT, RT, and Start always exist in mappings (migrates older configs cleanly
        // so moving Radial Wheel to another button immediately makes Start freely remappable)
        if !self.bindings.mappings.iter().any(|m| m.button == GamepadButton::Lt) {
            self.bindings.mappings.push(ButtonMapping {
                button: GamepadButton::Lt,
                target: BindingTarget::PrecisionSlow,
            });
        }
        if !self.bindings.mappings.iter().any(|m| m.button == GamepadButton::Rt) {
            self.bindings.mappings.push(ButtonMapping {
                button: GamepadButton::Rt,
                target: BindingTarget::SpeedBoost,
            });
        }
        if !self.bindings.mappings.iter().any(|m| m.button == GamepadButton::Start) {
            self.bindings.mappings.push(ButtonMapping {
                button: GamepadButton::Start,
                target: BindingTarget::None,
            });
        }
        // Migrate common legacy hotkey button bindings into first-class SystemCommand entries
        // (skipping any hotkey explicitly marked as hold_key = true so Hold Alt+Tab stays customizable!)
        for m in &mut self.bindings.mappings {
            if let BindingTarget::Hotkey { keys, hold_key } = &m.target {
                if *hold_key {
                    continue;
                }
                let norm = keys.trim().to_ascii_lowercase().replace(' ', "");
                let migrated = match norm.as_str() {
                    "alt+tab" => Some(SystemCommand::SwitchWindow),
                    "alt+left" => Some(SystemCommand::BrowserBack),
                    "alt+f4" => Some(SystemCommand::CloseWindow),
                    "win+tab" => Some(SystemCommand::TaskView),
                    "win+d" => Some(SystemCommand::ShowDesktop),
                    "up" => Some(SystemCommand::ArrowUp),
                    "down" => Some(SystemCommand::ArrowDown),
                    "left" => Some(SystemCommand::ArrowLeft),
                    "right" => Some(SystemCommand::ArrowRight),
                    _ => None,
                };
                if let Some(cmd) = migrated {
                    m.target = BindingTarget::System { command: cmd };
                }
            }
        }
    }
}

pub fn load_config() -> AppConfig {
    let path = config_file_path();
    let dir = app_data_dir();
    match fs::read_to_string(&path) {
        Ok(raw) => match serde_json::from_str::<AppConfig>(&raw) {
            Ok(mut cfg) => {
                cfg.normalize();
                cfg
            }
            Err(_) => {
                // Always preserve the unreadable config before attempting recovery or fallback
                let _ = fs::create_dir_all(&dir);
                let _ = fs::write(dir.join("config.corrupt.bak.json"), &raw);

                // Attempt graceful recovery for unknown theme enum values (e.g. switching from dev to release)
                if let Ok(mut val) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(gen) = val.get_mut("general").and_then(|v| v.as_object_mut()) {
                        if let Some(t) = gen.get("overlayTheme").and_then(|v| v.as_str()) {
                            if !matches!(t, "graphite" | "light") {
                                gen.insert(
                                    "overlayTheme".to_string(),
                                    serde_json::Value::String("graphite".to_string()),
                                );
                            }
                        }
                        if let Some(t) = gen.get("uiTheme").and_then(|v| v.as_str()) {
                            if !matches!(t, "light" | "dark") {
                                gen.insert(
                                    "uiTheme".to_string(),
                                    serde_json::Value::String("light".to_string()),
                                );
                            }
                        }
                    }
                    if let Ok(mut recovered) = serde_json::from_value::<AppConfig>(val) {
                        recovered.normalize();
                        let _ = save_config(&recovered);
                        return recovered;
                    }
                }

                // Never silently overwrite user's presets/categories with defaults — return defaults in memory
                // only, leaving config.corrupt.bak.json safely intact on disk.
                let mut cfg = default_config();
                cfg.normalize();
                cfg
            }
        },
        Err(_) => {
            let mut cfg = default_config();
            cfg.normalize();
            let _ = save_config(&cfg);
            cfg
        }
    }
}

pub fn save_config(cfg: &AppConfig) -> Result<(), String> {
    let mut normalized = cfg.clone();
    normalized.normalize();
    let dir = app_data_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Gagal membuat folder config: {e}"))?;
    let path = config_file_path();
    if path.exists() {
        let _ = fs::copy(&path, dir.join("config.bak.json"));
    }
    let tmp = dir.join("config.json.tmp");
    let json = serde_json::to_string_pretty(&normalized)
        .map_err(|e| format!("Gagal serialisasi config: {e}"))?;
    fs::write(&tmp, json).map_err(|e| format!("Gagal menulis file sementara config: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("Gagal menyimpan config.json: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_config_has_three_categories_with_eight_slots_each() {
        let cfg = default_config();
        assert_eq!(cfg.wheel.categories.len(), 3);
        for cat in &cfg.wheel.categories {
            assert_eq!(cat.slots.len(), SLOTS_PER_WHEEL);
        }
        assert_eq!(cfg.wheel.trigger_button, GamepadButton::Start);
        assert_eq!(cfg.wheel.trigger_mode, WheelTriggerMode::HoldRelease);
        assert_eq!(cfg.general.overlay_theme, OverlayTheme::Light);
        assert_eq!(cfg.general.ui_theme, UiTheme::Light);
        assert_eq!(cfg.general.wheel_scale, 1.0);
        assert_eq!(cfg.mouse.cursor_speed, 14.0);
    }

    #[test]
    fn config_json_roundtrip_and_normalization() {
        let mut cfg = default_config();
        cfg.mouse.cursor_speed = 999.0;
        cfg.mouse.deadzone = 0.01;
        cfg.general.wheel_scale = 2.5;
        cfg.wheel.categories[0].slots.truncate(3);

        let serialized = serde_json::to_string(&cfg).expect("serialize");
        let mut decoded: AppConfig = serde_json::from_str(&serialized).expect("deserialize");
        decoded.normalize();

        assert_eq!(decoded.mouse.cursor_speed, 45.0);
        assert_eq!(decoded.mouse.deadzone, 0.05);
        assert_eq!(decoded.general.wheel_scale, 1.15);
        assert_eq!(decoded.wheel.categories[0].slots.len(), SLOTS_PER_WHEEL);
        assert!(decoded.wheel.categories[0].slots[7].is_none());
    }

    #[test]
    fn macro_steps_roundtrip_and_legacy_compat() {
        let legacy_json = r#"{"type":"hotkeySystem","mode":"macro","keys":"Ctrl+C; Ctrl+V","systemCommand":null}"#;
        let legacy: ActionConfig = serde_json::from_str(legacy_json).expect("legacy macro parse");
        match legacy {
            ActionConfig::HotkeySystem {
                mode,
                keys,
                macro_steps,
                macro_delay_ms,
                macro_repeat_mode,
                ..
            } => {
                assert_eq!(mode, HotkeySystemMode::Macro);
                assert_eq!(keys, "Ctrl+C; Ctrl+V");
                assert!(macro_steps.is_empty());
                assert_eq!(macro_delay_ms, 50);
                assert_eq!(macro_repeat_mode, MacroRepeatMode::Once);
            }
            _ => panic!("expected HotkeySystem"),
        }

        let mut modern = ActionConfig::HotkeySystem {
            mode: HotkeySystemMode::Macro,
            keys: String::new(),
            system_command: None,
            macro_steps: vec![
                MacroStep::MouseClick {
                    button: MacroMouseButton::Left,
                    x: Some(640),
                    y: Some(320),
                },
                MacroStep::Key {
                    keys: "Tab".to_string(),
                },
                MacroStep::Text {
                    value: "👍".to_string(),
                },
                MacroStep::Delay { ms: 99_999 },
                MacroStep::System {
                    command: SystemCommand::VolumeUp,
                },
            ],
            macro_delay_ms: 9_999,
            macro_repeat_mode: MacroRepeatMode::Toggle,
        };
        normalize_action(&mut modern);
        let serialized = serde_json::to_string(&modern).expect("serialize macro");
        let parsed: ActionConfig = serde_json::from_str(&serialized).expect("deserialize macro");
        match parsed {
            ActionConfig::HotkeySystem {
                macro_steps,
                macro_delay_ms,
                macro_repeat_mode,
                ..
            } => {
                assert_eq!(macro_steps.len(), 5);
                assert_eq!(macro_delay_ms, 5_000);
                assert_eq!(macro_steps[3], MacroStep::Delay { ms: 30_000 });
                assert_eq!(macro_repeat_mode, MacroRepeatMode::Toggle);
            }
            _ => panic!("expected HotkeySystem"),
        }
    }
}
