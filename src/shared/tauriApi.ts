import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ActionConfig,
  ActionPreset,
  ActiveWindowInfo,
  ActiveWindowsOverlayState,
  AppConfig,
  EyedropperState,
  GamepadSnapshot,
  HudToastPayload,
  InstalledApp,
  KeyboardOverlayState,
  RuntimeStatus,
  VaultKeyMeta,
  VolumeOverlayState,
  WheelOverlayState,
} from "./types";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

let browserMockConfig: AppConfig = {
  version: 1,
  general: {
    startWithWindows: false,
    startMinimized: false,
    autoPauseFullscreen: false,
    enableRumble: true,
    enableSound: true,
    soundVolume: 0.55,
    overlayTheme: "light",
    uiTheme: "light",
    wheelOpacity: 0.8,
    wheelScale: 1.0,
    language: "id",
    globalWheelHotkey: "Ctrl+Alt+Space",
    chromePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    chromeDebugPort: 9333,
    fullscreenWhitelist: [],
  },
  mouse: {
    cursorSpeed: 14,
    accelerationCurve: 2,
    deadzone: 0.18,
    scrollSpeed: 14,
    invertScrollY: false,
    precisionMultiplier: 0.3,
    boostMultiplier: 2.0,
  },
  wheel: {
    triggerButton: "start",
    triggerMode: "holdRelease",
    dpadMode: "eightWay",
    stickMode: "both",
    categories: [
      {
        id: "cat-work",
        name: "Kerja & Web",
        accentColor: "#466859",
        slots: [
          {
            id: "slot-yt",
            presetId: "preset-slot-yt",
            label: "YouTube",
            subtitle: "Buka YouTube di browser",
            icon: "Youtube",
            action: { type: "openUrl", url: "https://www.youtube.com", useDedicatedChrome: false },
          },
          {
            id: "slot-github",
            presetId: "preset-slot-github",
            label: "GitHub",
            subtitle: "Buka GitHub di browser",
            icon: "Globe",
            action: { type: "openUrl", url: "https://github.com", useDedicatedChrome: false },
          },
          {
            id: "slot-gmail",
            presetId: "preset-slot-gmail",
            label: "Gmail",
            subtitle: "Buka kotak masuk Gmail",
            icon: "Mail",
            action: { type: "openUrl", url: "https://mail.google.com", useDedicatedChrome: false },
          },
          {
            id: "slot-gdrive",
            presetId: "preset-slot-gdrive",
            label: "Google Drive",
            subtitle: "Buka Drive dokumen kerja",
            icon: "HardDrive",
            action: { type: "openUrl", url: "https://drive.google.com", useDedicatedChrome: false },
          },
          {
            id: "slot-snip",
            presetId: "preset-slot-snip",
            label: "Screenshot",
            subtitle: "Win + Shift + S",
            icon: "Camera",
            action: { type: "hotkeySystem", mode: "hotkey", keys: "Win+Shift+S", systemCommand: null },
          },
          {
            id: "slot-newtab",
            presetId: "preset-slot-newtab",
            label: "Tab Baru",
            subtitle: "Ctrl + T",
            icon: "PlusSquare",
            action: { type: "hotkeySystem", mode: "hotkey", keys: "Ctrl+T", systemCommand: null },
          },
          {
            id: "slot-back",
            presetId: "preset-slot-back",
            label: "Kembali",
            subtitle: "Alt + Left",
            icon: "ArrowLeft",
            action: { type: "hotkeySystem", mode: "hotkey", keys: "Alt+Left", systemCommand: null },
          },
          {
            id: "slot-closetab",
            presetId: "preset-slot-closetab",
            label: "Tutup Tab",
            subtitle: "Ctrl + W",
            icon: "XSquare",
            action: { type: "hotkeySystem", mode: "hotkey", keys: "Ctrl+W", systemCommand: null },
          },
        ],
      },
      {
        id: "cat-media",
        name: "Hiburan & Media",
        accentColor: "#8c6d46",
        slots: [
          {
            id: "slot-m-yt",
            presetId: "preset-slot-yt",
            label: "YouTube",
            subtitle: "Buka YouTube",
            icon: "Youtube",
            action: { type: "openUrl", url: "https://www.youtube.com", useDedicatedChrome: false },
          },
          {
            id: "slot-m-play",
            presetId: "preset-slot-m-play",
            label: "Play / Pause",
            subtitle: "Kontrol media aktif",
            icon: "Play",
            action: { type: "hotkeySystem", mode: "system", keys: "", systemCommand: "mediaPlayPause" },
          },
          {
            id: "slot-m-next",
            presetId: "preset-slot-m-next",
            label: "Berikutnya",
            subtitle: "Media Next",
            icon: "SkipForward",
            action: { type: "hotkeySystem", mode: "system", keys: "", systemCommand: "mediaNext" },
          },
          {
            id: "slot-m-prev",
            presetId: "preset-slot-m-prev",
            label: "Sebelumnya",
            subtitle: "Media Previous",
            icon: "SkipBack",
            action: { type: "hotkeySystem", mode: "system", keys: "", systemCommand: "mediaPrev" },
          },
          {
            id: "slot-m-volup",
            presetId: "preset-slot-m-volup",
            label: "Volume +",
            subtitle: "Naikkan volume PC",
            icon: "Volume2",
            action: { type: "hotkeySystem", mode: "system", keys: "", systemCommand: "volumeUp" },
          },
          {
            id: "slot-m-voldown",
            presetId: "preset-slot-m-voldown",
            label: "Volume -",
            subtitle: "Turunkan volume PC",
            icon: "Volume1",
            action: { type: "hotkeySystem", mode: "system", keys: "", systemCommand: "volumeDown" },
          },
          {
            id: "slot-m-mute",
            presetId: "preset-slot-m-mute",
            label: "Mute Audio",
            subtitle: "Bisukan / aktifkan suara",
            icon: "VolumeX",
            action: { type: "hotkeySystem", mode: "system", keys: "", systemCommand: "volumeMute" },
          },
          {
            id: "slot-m-full",
            presetId: "preset-slot-m-full",
            label: "Fullscreen",
            subtitle: "Tekan F",
            icon: "Maximize",
            action: { type: "hotkeySystem", mode: "hotkey", keys: "F", systemCommand: null },
          },
        ],
      },
      {
        id: "cat-system",
        name: "Sistem & PC",
        accentColor: "#525c6b",
        slots: [
          {
            id: "slot-s-desktop",
            presetId: "preset-slot-s-desktop",
            label: "Desktop",
            subtitle: "Tampilkan Desktop (Win+D)",
            icon: "Monitor",
            action: { type: "hotkeySystem", mode: "system", keys: "", systemCommand: "showDesktop" },
          },
          {
            id: "slot-s-taskview",
            presetId: "preset-slot-s-taskview",
            label: "Task View",
            subtitle: "Win + Tab",
            icon: "LayoutGrid",
            action: { type: "hotkeySystem", mode: "system", keys: "", systemCommand: "taskView" },
          },
          {
            id: "slot-s-explorer",
            presetId: "preset-slot-s-explorer",
            label: "File Explorer",
            subtitle: "Win + E",
            icon: "FolderOpen",
            action: { type: "hotkeySystem", mode: "hotkey", keys: "Win+E", systemCommand: null },
          },
          {
            id: "slot-s-osk",
            presetId: "preset-slot-s-osk",
            label: "Keyboard",
            subtitle: "Keyboard Virtual D-Pad",
            icon: "Keyboard",
            action: { type: "internal", command: "openKeyboard" },
          },
          {
            id: "slot-s-taskmgr",
            presetId: "preset-slot-s-taskmgr",
            label: "Task Manager",
            subtitle: "Ctrl + Shift + Esc",
            icon: "Activity",
            action: { type: "hotkeySystem", mode: "hotkey", keys: "Ctrl+Shift+Esc", systemCommand: null },
          },
          {
            id: "slot-s-lock",
            presetId: "preset-slot-s-lock",
            label: "Kunci PC",
            subtitle: "Lock Windows",
            icon: "Lock",
            action: { type: "hotkeySystem", mode: "system", keys: "", systemCommand: "lockPc" },
          },
          {
            id: "slot-s-gamemode",
            presetId: "preset-slot-s-gamemode",
            label: "Mode Game",
            subtitle: "Pause kontrol PC",
            icon: "Gamepad2",
            action: { type: "internal", command: "toggleGameMode" },
          },
          {
            id: "slot-s-settings",
            presetId: "preset-slot-s-settings",
            label: "Control Center",
            subtitle: "Buka pengaturan PadWheel",
            icon: "Settings",
            action: { type: "internal", command: "openSettings" },
          },
        ],
      },
    ],
  },
  bindings: {
    gameModeToggleChord: ["back", "start"],
    precisionModifier: "lt",
    boostModifier: "rt",
    mappings: [
      { button: "a", target: { kind: "mouseLeft" } },
      { button: "b", target: { kind: "mouseRight" } },
      { button: "x", target: { kind: "system", command: "browserBack" } },
      { button: "y", target: { kind: "mouseMiddle" } },
      { button: "lb", target: { kind: "system", command: "switchWindow" } },
      { button: "rb", target: { kind: "system", command: "taskView" } },
      { button: "lt", target: { kind: "precisionSlow" } },
      { button: "rt", target: { kind: "speedBoost" } },
      { button: "back", target: { kind: "system", command: "closeWindow" } },
      { button: "l3", target: { kind: "virtualKeyboard" } },
      { button: "r3", target: { kind: "volumeDial" } },
      { button: "start", target: { kind: "none" } },
      { button: "dpadUp", target: { kind: "system", command: "arrowUp" } },
      { button: "dpadDown", target: { kind: "system", command: "arrowDown" } },
      { button: "dpadLeft", target: { kind: "system", command: "arrowLeft" } },
      { button: "dpadRight", target: { kind: "system", command: "arrowRight" } },
    ],
    combos: [],
  },
  presets: [
    {
      id: "preset-volume-dial",
      label: "Atur Volume",
      subtitle: "Popup volume 0-100% (Analog Kiri / Kanan)",
      icon: "Volume2",
      group: "system",
      action: { type: "internal", command: "openVolumeDial" },
    },
    {
      id: "preset-sleep-pc",
      label: "Sleep PC",
      subtitle: "Put PC to sleep",
      icon: "Moon",
      group: "system",
      action: { type: "hotkeySystem", mode: "system", keys: "", systemCommand: "sleepPc" },
    },
    {
      id: "preset-restart-pc",
      label: "Restart PC",
      subtitle: "Restart Windows",
      icon: "RefreshCw",
      group: "system",
      action: { type: "hotkeySystem", mode: "system", keys: "", systemCommand: "restartPc" },
    },
    {
      id: "preset-shutdown-pc",
      label: "Shutdown PC",
      subtitle: "Shut down Windows",
      icon: "Power",
      group: "system",
      action: { type: "hotkeySystem", mode: "system", keys: "", systemCommand: "shutdownPc" },
    },
    {
      id: "preset-slot-yt",
      label: "YouTube",
      subtitle: "Buka YouTube di browser",
      icon: "Youtube",
      group: "web",
      action: { type: "openUrl", url: "https://www.youtube.com", useDedicatedChrome: false },
    },
    {
      id: "preset-slot-github",
      label: "GitHub",
      subtitle: "Buka GitHub di browser",
      icon: "Globe",
      group: "web",
      action: { type: "openUrl", url: "https://github.com", useDedicatedChrome: false },
    },
    {
      id: "preset-slot-gmail",
      label: "Gmail",
      subtitle: "Buka kotak masuk Gmail",
      icon: "Mail",
      group: "web",
      action: { type: "openUrl", url: "https://mail.google.com", useDedicatedChrome: false },
    },
    {
      id: "preset-slot-gdrive",
      label: "Google Drive",
      subtitle: "Buka Drive kerja",
      icon: "HardDrive",
      group: "web",
      action: { type: "openUrl", url: "https://drive.google.com", useDedicatedChrome: false },
    },
    {
      id: "preset-slot-snip",
      label: "Screenshot",
      subtitle: "Win + Shift + S",
      icon: "Camera",
      group: "shortcuts",
      action: { type: "hotkeySystem", mode: "hotkey", keys: "Win+Shift+S", systemCommand: null },
    },
    {
      id: "preset-slot-s-osk",
      label: "Keyboard D-Pad",
      subtitle: "Keyboard virtual konsol",
      icon: "Keyboard",
      group: "system",
      action: { type: "internal", command: "openKeyboard" },
    },
    {
      id: "preset-slot-m-play",
      label: "Play / Pause",
      subtitle: "Kontrol media",
      icon: "Play",
      group: "system",
      action: { type: "hotkeySystem", mode: "system", keys: "", systemCommand: "mediaPlayPause" },
    },
  ],
  vaultEntries: [],
};

export const api = {
  async getConfig(): Promise<AppConfig> {
    if (!isTauriRuntime()) return structuredClone(browserMockConfig);
    return invoke<AppConfig>("get_config");
  },

  async saveConfig(newConfig: AppConfig): Promise<AppConfig> {
    if (!isTauriRuntime()) {
      browserMockConfig = structuredClone(newConfig);
      return structuredClone(browserMockConfig);
    }
    return invoke<AppConfig>("save_config", { newConfig });
  },

  async resetConfig(): Promise<AppConfig> {
    if (!isTauriRuntime()) return structuredClone(browserMockConfig);
    return invoke<AppConfig>("reset_config");
  },

  async exportConfigJson(): Promise<string> {
    if (!isTauriRuntime()) return JSON.stringify(browserMockConfig, null, 2);
    return invoke<string>("export_config_json");
  },

  async importConfigJson(rawJson: string): Promise<AppConfig> {
    if (!isTauriRuntime()) {
      browserMockConfig = JSON.parse(rawJson) as AppConfig;
      return structuredClone(browserMockConfig);
    }
    return invoke<AppConfig>("import_config_json", { rawJson });
  },

  async getRuntimeStatus(): Promise<RuntimeStatus> {
    if (!isTauriRuntime()) {
      const search = typeof window !== "undefined" ? window.location.search : "";
      const previewKb = search.includes("keyboard=1");
      const previewVol = search.includes("volume=1");
      return {
        mode: previewVol ? "volumeDialOpen" : previewKb ? "keyboardOpen" : "wheelOpen",
        connected: false,
        controllerIndex: null,
        wheel: { open: !previewKb && !previewVol, categoryIndex: 0, selectedSlot: 0, stickAngleDeg: 0 },
        keyboard: { open: previewKb, row: 2, col: 4, layer: "lower", capsLock: false },
        volume: { open: previewVol, volume: 68, muted: false },
      };
    }
    return invoke<RuntimeStatus>("get_runtime_status");
  },

  async openWheel(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("open_wheel");
  },

  async closeWheel(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("close_wheel");
  },

  async openWheelEditor(
    categoryIndex: number,
    slotIndex?: number | null,
    subSlotIndex?: number | null
  ): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("open_wheel_editor", {
      categoryIndex,
      slotIndex: slotIndex ?? null,
      subSlotIndex: subSlotIndex ?? null,
    });
  },

  async selectWheelSlot(
    categoryIndex: number,
    slotIndex: number | null,
    emitBack = true,
    activeGroupSlot?: number | null,
    selectedSubSlot?: number | null
  ): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("select_wheel_slot", {
      categoryIndex,
      slotIndex,
      emitBack,
      activeGroupSlot:
        activeGroupSlot === undefined ? undefined : activeGroupSlot === null ? -1 : activeGroupSlot,
      selectedSubSlot:
        selectedSubSlot === undefined ? undefined : selectedSubSlot === null ? -1 : selectedSubSlot,
    });
  },

  async executeWheelSlot(
    categoryIndex: number,
    slotIndex: number,
    subSlotIndex?: number | null
  ): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("execute_wheel_slot", {
      categoryIndex,
      slotIndex,
      subSlotIndex: subSlotIndex ?? null,
    });
  },

  async openKeyboard(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("open_keyboard");
  },

  async closeKeyboard(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("close_keyboard");
  },

  async keyboardPressCell(row: number, col: number): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("keyboard_press_cell", { row, col });
  },

  async keyboardSpecialAction(
    action: "shift" | "symbols" | "backspace" | "space" | "left" | "right" | "enter"
  ): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("keyboard_special_action", { action });
  },

  async openVolumeDial(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("open_volume_dial");
  },

  async getActiveWindows(): Promise<ActiveWindowInfo[]> {
    if (!isTauriRuntime()) return [];
    return invoke<ActiveWindowInfo[]>("get_active_windows");
  },

  async openActiveWindows(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("open_active_windows");
  },

  async closeActiveWindows(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("close_active_windows");
  },

  async focusActiveWindow(hwnd: number): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("focus_active_window", { hwnd });
  },

  async closeVolumeDial(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("close_volume_dial");
  },

  async setVolumePercent(percent: number): Promise<VolumeOverlayState> {
    if (!isTauriRuntime()) return { open: true, volume: percent, muted: false };
    return invoke<VolumeOverlayState>("set_volume_percent", { percent });
  },

  async toggleVolumeMute(): Promise<VolumeOverlayState> {
    if (!isTauriRuntime()) return { open: true, volume: 68, muted: true };
    return invoke<VolumeOverlayState>("toggle_volume_mute");
  },

  async testAction(label: string, action: ActionConfig): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("test_action", { label, action });
  },

  async toggleGameMode(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("toggle_game_mode");
  },

  async testRumble(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("test_rumble");
  },

  async setTelemetryEnabled(enabled: boolean): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("set_telemetry_enabled", { enabled });
  },

  async setSettingsDirty(dirty: boolean): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("set_settings_dirty", { dirty });
  },

  async forceCloseSettings(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("force_close_settings");
  },

  async hideOverlayIfIdle(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("hide_overlay_if_idle");
  },

  async detectChromePath(): Promise<string> {
    if (!isTauriRuntime()) return browserMockConfig.general.chromePath;
    return invoke<string>("detect_chrome_path");
  },

  async listInstalledApps(): Promise<InstalledApp[]> {
    if (!isTauriRuntime()) {
      return [
        { name: "Google Chrome", path: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", source: "Start Menu" },
        { name: "Microsoft Word", path: "C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Word.lnk", source: "Start Menu" },
        { name: "Microsoft Excel", path: "C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Excel.lnk", source: "Start Menu" },
        { name: "Notepad", path: "notepad.exe", source: "Windows" },
        { name: "Calculator", path: "calc.exe", source: "Windows" },
      ];
    }
    return invoke<InstalledApp[]>("list_installed_apps");
  },

  async browseExecutableFile(): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>("browse_executable_file");
  },

  async browseFolder(): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>("browse_folder");
  },

  async inspectDroppedPaths(paths: string[]): Promise<ActionPreset[]> {
    if (!isTauriRuntime()) return [];
    return invoke<ActionPreset[]>("inspect_dropped_paths", { paths });
  },

  async saveJsonFile(
    defaultName: string,
    title: string,
    content: string
  ): Promise<string | null> {
    if (!isTauriRuntime()) {
      const blob = new Blob([content], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = defaultName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return defaultName;
    }
    return invoke<string | null>("save_json_file", { defaultName, title, content });
  },

  async openJsonFile(title: string): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>("open_json_file", { title });
  },

  async pickScreenColor(): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>("pick_screen_color");
  },

  async pickScreenPoint(): Promise<[number, number] | null> {
    if (!isTauriRuntime()) return null;
    return invoke<[number, number] | null>("pick_screen_point");
  },

  async recordHotkey(allowMouse = false): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>("record_hotkey", { allowMouse });
  },

  async cancelRecordHotkey(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("cancel_record_hotkey");
  },

  async extractAppIcon(path: string): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>("extract_app_icon", { path });
  },

  async extractAppIcons(paths: string[]): Promise<Record<string, string>> {
    if (!isTauriRuntime()) return {};
    return invoke<Record<string, string>>("extract_app_icons", { paths });
  },

  async fetchIconFromUrl(url: string): Promise<string> {
    if (!isTauriRuntime()) return url;
    return invoke<string>("fetch_icon_from_url", { url });
  },

  async fetchWebsiteFavicon(url: string): Promise<string> {
    if (!isTauriRuntime()) return "";
    return invoke<string>("fetch_website_favicon", { url });
  },

  async searchOnlineIcons(query: string): Promise<string[]> {
    if (!isTauriRuntime()) {
      const q = query.trim().toLowerCase();
      if (!q) return [];
      const res = await fetch(
        `https://api.iconify.design/search?query=${encodeURIComponent(q)}&limit=36`
      );
      if (!res.ok) return [];
      const data = (await res.json()) as { icons?: string[] };
      return data.icons ?? [];
    }
    return invoke<string[]>("search_online_icons", { query });
  },

  async vaultSetSecret(
    key: string,
    label: string,
    usernameHint: string,
    secret: string
  ): Promise<VaultKeyMeta[]> {
    if (!isTauriRuntime()) {
      const exists = browserMockConfig.vaultEntries.find((v) => v.key === key);
      if (exists) {
        exists.label = label;
        exists.usernameHint = usernameHint;
      } else {
        browserMockConfig.vaultEntries.push({ key, label, usernameHint });
      }
      return [...browserMockConfig.vaultEntries];
    }
    return invoke<VaultKeyMeta[]>("vault_set_secret", {
      key,
      label,
      usernameHint,
      secret,
    });
  },

  async vaultDeleteSecret(key: string): Promise<VaultKeyMeta[]> {
    if (!isTauriRuntime()) {
      browserMockConfig.vaultEntries = browserMockConfig.vaultEntries.filter((v) => v.key !== key);
      return [...browserMockConfig.vaultEntries];
    }
    return invoke<VaultKeyMeta[]>("vault_delete_secret", { key });
  },

  async vaultStoreInlineSecret(key: string, secret: string): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke<void>("vault_store_inline_secret", { key, secret });
  },

  async vaultHasSecret(key: string): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    return invoke<boolean>("vault_has_secret", { key });
  },

  async vaultRemoveInlineSecret(key: string): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke<void>("vault_remove_inline_secret", { key });
  },

  async previewTotpCode(
    rawSecret: string,
    vaultKey?: string | null
  ): Promise<{ code: string; remainingSecs: number; period: number }> {
    if (!isTauriRuntime()) {
      return { code: "123456", remainingSecs: 25, period: 30 };
    }
    return invoke<{ code: string; remainingSecs: number; period: number }>("preview_totp_code", {
      rawSecret,
      vaultKey: vaultKey ?? null,
    });
  },

  async onWheelState(cb: (state: WheelOverlayState) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<WheelOverlayState>("wheel:state", (ev) => cb(ev.payload));
  },

  async onKeyboardState(cb: (state: KeyboardOverlayState) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<KeyboardOverlayState>("keyboard:state", (ev) => cb(ev.payload));
  },

  async onVolumeState(cb: (state: VolumeOverlayState) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<VolumeOverlayState>("volume:state", (ev) => cb(ev.payload));
  },

  async onActiveWindowsState(
    cb: (state: ActiveWindowsOverlayState) => void
  ): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<ActiveWindowsOverlayState>("active-windows:state", (ev) => cb(ev.payload));
  },

  async onHotkeyPreview(cb: (preview: string) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<string>("hotkey:preview", (ev) => cb(ev.payload));
  },

  async onEyedropperPreview(cb: (hex: string) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<string>("eyedropper:preview", (ev) => cb(ev.payload));
  },

  async onEyedropperState(cb: (state: EyedropperState) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<EyedropperState>("eyedropper:state", (ev) => cb(ev.payload));
  },

  async onHudToast(cb: (toast: HudToastPayload) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<HudToastPayload>("hud:toast", (ev) => cb(ev.payload));
  },

  async onConfigUpdated(cb: (cfg: AppConfig) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<AppConfig>("config:updated", (ev) => cb(ev.payload));
  },

  async onSettingsFileDrag(
    cb: (payload: { active: boolean; x: number; y: number; count: number; firstName: string }) => void
  ): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<{ active: boolean; x: number; y: number; count: number; firstName: string }>(
      "settings:file-drag",
      (ev) => cb(ev.payload)
    );
  },

  async onSettingsFileDrop(
    cb: (payload: { paths: string[]; x: number; y: number }) => void
  ): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<{ paths: string[]; x: number; y: number }>("settings:file-drop", (ev) =>
      cb(ev.payload)
    );
  },

  async onRuntimeStatus(cb: (status: RuntimeStatus) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<RuntimeStatus>("runtime:status", (ev) => cb(ev.payload));
  },

  async onTelemetry(cb: (snap: GamepadSnapshot) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<GamepadSnapshot>("gamepad:telemetry", (ev) => cb(ev.payload));
  },
};
