export type GamepadButton =
  | "a"
  | "b"
  | "x"
  | "y"
  | "lb"
  | "rb"
  | "lt"
  | "rt"
  | "start"
  | "back"
  | "l3"
  | "r3"
  | "dpadUp"
  | "dpadDown"
  | "dpadLeft"
  | "dpadRight";

export type WheelTriggerMode = "toggle" | "holdRelease";
export type DpadWheelMode = "eightWay" | "cycleLeftRight";
export type WheelStickMode = "left" | "right" | "both";
export type AppLanguage = "id" | "en";
export type HotkeySystemMode = "hotkey" | "macro" | "system";
export type MacroMouseButton = "left" | "right" | "middle" | "doubleLeft";
export type MacroRepeatMode = "once" | "whileHolding" | "toggle";
export type MacroStep =
  | { kind: "key"; keys: string }
  | { kind: "mouseClick"; button: MacroMouseButton; x?: number | null; y?: number | null }
  | { kind: "text"; value: string }
  | { kind: "delay"; ms: number }
  | { kind: "system"; command: SystemCommand }
  | { kind: "preset"; presetId: string };
export type OverlayTheme = "graphite" | "light";
export type UiTheme = "light" | "dark";
export type BuiltinPresetGroup = "apps" | "web" | "shortcuts" | "system" | "group";
export type PresetGroup = string;
export interface LibraryGroup {
  id: string;
  label: string;
}

export const BUILTIN_PRESET_GROUPS: BuiltinPresetGroup[] = [
  "apps",
  "web",
  "shortcuts",
  "system",
  "group",
];

export function isBuiltinPresetGroup(group: string): group is BuiltinPresetGroup {
  return (BUILTIN_PRESET_GROUPS as string[]).includes(group);
}

export function getResolvedLibraryGroups(
  presetGroups?: LibraryGroup[] | null,
  customGroups?: string[],
  presets?: ActionPreset[]
): LibraryGroup[] {
  if (presetGroups && presetGroups.length > 0) {
    return presetGroups;
  }
  const result: LibraryGroup[] = BUILTIN_PRESET_GROUPS.map((id) => ({ id, label: "" }));
  const seen = new Set(result.map((g) => g.id.toLowerCase()));
  for (const raw of customGroups ?? []) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push({ id: trimmed, label: trimmed });
    }
  }
  for (const p of presets ?? []) {
    const trimmed = p.group?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push({ id: trimmed, label: trimmed });
    }
  }
  return result;
}
export type KeyboardLayer = "lower" | "upper" | "symbols";

export type RuntimeMode =
  | "desktop"
  | "wheelOpen"
  | "keyboardOpen"
  | "volumeDialOpen"
  | "gamePausedManual"
  | "gamePausedAuto";

export type SystemCommand =
  | "volumeUp"
  | "volumeDown"
  | "volumeMute"
  | "mediaPlayPause"
  | "mediaNext"
  | "mediaPrev"
  | "switchWindow"
  | "taskView"
  | "browserBack"
  | "closeWindow"
  | "showDesktop"
  | "arrowUp"
  | "arrowDown"
  | "arrowLeft"
  | "arrowRight"
  | "openOsk"
  | "lockPc"
  | "sleepPc"
  | "restartPc"
  | "shutdownPc";

export type InternalCommand =
  | "openSettings"
  | "toggleGameMode"
  | "openKeyboard"
  | "openVolumeDial"
  | "openActiveWindows";

export type WebStep =
  | { kind: "goto"; url: string }
  | { kind: "waitMs"; ms: number }
  | { kind: "waitSelector"; selector: string; timeoutMs: number }
  | { kind: "fill"; selector: string; value: string }
  | { kind: "fillSecret"; selector: string; credentialKey: string }
  | { kind: "fillTotp"; selector: string; secretKey: string }
  | { kind: "click"; selector: string }
  | { kind: "pressKey"; key: string }
  | { kind: "scroll"; deltaY: number }
  | { kind: "evalJs"; script: string };

export interface AutoLoginConfig {
  enabled: boolean;
  username: string;
  passwordKey: string;
  totpSecretKey: string;
  autoSubmit: boolean;
  usernameSelector: string;
  passwordSelector: string;
  totpSelector: string;
  submitSelector: string;
}

export interface RoutineStep {
  presetId: string;
  delayMs: number;
}

export type ActionConfig =
  | { type: "openUrl"; url: string; useDedicatedChrome: boolean }
  | { type: "openFolder"; path: string }
  | {
      type: "runAppScript";
      path: string;
      args: string;
      workingDir: string;
      hideConsole: boolean;
    }
  | {
      type: "hotkeySystem";
      mode: HotkeySystemMode;
      keys: string;
      systemCommand: SystemCommand | null;
      macroSteps?: MacroStep[];
      macroDelayMs?: number;
      macroRepeatMode?: MacroRepeatMode;
    }
  | {
      type: "routine";
      steps: RoutineStep[];
    }
  | {
      type: "group";
      items: string[];
      confirmBeforeRun?: boolean;
    }
  | {
      type: "webFlow";
      startUrl: string;
      reuseWindow: boolean;
      autoLogin?: AutoLoginConfig | null;
      steps: WebStep[];
    }
  | { type: "internal"; command: InternalCommand };

export interface ActionPreset {
  id: string;
  label: string;
  subtitle: string;
  icon: string;
  customIconDataUrl?: string | null;
  group: PresetGroup;
  action: ActionConfig;
}

export interface WheelSlot {
  id: string;
  label: string;
  subtitle: string;
  icon: string;
  customIconDataUrl?: string | null;
  presetId?: string | null;
  action: ActionConfig;
}

export interface WheelCategory {
  id: string;
  name: string;
  accentColor: string;
  confirmBeforeRun?: boolean;
  slotCount?: 4 | 6 | 8 | null;
  slots: Array<WheelSlot | null>;
}

export type BindingTarget =
  | { kind: "none" }
  | { kind: "mouseLeft" }
  | { kind: "mouseRight" }
  | { kind: "mouseMiddle" }
  | { kind: "precisionSlow" }
  | { kind: "speedBoost" }
  | { kind: "virtualKeyboard" }
  | { kind: "volumeDial" }
  | { kind: "hotkey"; keys: string; holdKey?: boolean }
  | { kind: "system"; command: SystemCommand }
  | { kind: "action"; action: ActionConfig };

export interface ButtonMapping {
  button: GamepadButton;
  target: BindingTarget;
}

export interface ButtonCombo {
  id: string;
  modifier: GamepadButton;
  button: GamepadButton;
  target: BindingTarget;
}

export interface ButtonBindings {
  gameModeToggleChord: GamepadButton[];
  precisionModifier: GamepadButton | null;
  boostModifier: GamepadButton | null;
  mappings: ButtonMapping[];
  combos?: ButtonCombo[];
}

export interface MouseSettings {
  cursorSpeed: number;
  accelerationCurve: number;
  deadzone: number;
  scrollSpeed: number;
  invertScrollY: boolean;
  precisionMultiplier: number;
  boostMultiplier: number;
}

export interface WheelSettings {
  triggerButton: GamepadButton;
  triggerMode: WheelTriggerMode;
  dpadMode: DpadWheelMode;
  stickMode: WheelStickMode;
  categories: WheelCategory[];
}

export interface GeneralSettings {
  startWithWindows: boolean;
  startMinimized: boolean;
  autoPauseFullscreen: boolean;
  enableRumble: boolean;
  enableSound: boolean;
  soundVolume: number;
  overlayTheme: OverlayTheme;
  uiTheme?: UiTheme;
  wheelOpacity: number;
  wheelScale?: number;
  language: AppLanguage;
  globalWheelHotkey: string;
  chromePath: string;
  chromeDebugPort: number;
  fullscreenWhitelist: string[];
}

export interface VaultKeyMeta {
  key: string;
  label: string;
  usernameHint: string;
}

export interface AppConfig {
  version: number;
  general: GeneralSettings;
  mouse: MouseSettings;
  wheel: WheelSettings;
  bindings: ButtonBindings;
  presets: ActionPreset[];
  presetGroups?: LibraryGroup[] | null;
  customPresetGroups?: string[];
  vaultEntries: VaultKeyMeta[];
}

export interface GamepadSnapshot {
  connected: boolean;
  controllerIndex: number | null;
  leftX: number;
  leftY: number;
  rightX: number;
  rightY: number;
  lt: number;
  rt: number;
  buttons: GamepadButton[];
}

export interface WheelOverlayState {
  open: boolean;
  categoryIndex: number;
  selectedSlot: number | null;
  activeGroupSlot?: number | null;
  selectedSubSlot?: number | null;
  pendingConfirm?: number | null;
  pendingConfirmSub?: number | null;
  stickAngleDeg: number | null;
  anchorX?: number | null;
  anchorY?: number | null;
}

export interface KeyboardOverlayState {
  open: boolean;
  row: number;
  col: number;
  layer: KeyboardLayer;
  capsLock: boolean;
}

export interface VolumeOverlayState {
  open: boolean;
  volume: number;
  muted: boolean;
}

export interface ActiveWindowInfo {
  hwnd: number;
  title: string;
  processName: string;
  exePath: string;
  iconDataUrl?: string | null;
  thumbnailDataUrl?: string | null;
  isMinimized: boolean;
}

export interface ActiveWindowsOverlayState {
  open: boolean;
  windows: ActiveWindowInfo[];
}

export interface EyedropperState {
  active: boolean;
  x: number;
  y: number;
  hex: string;
}

export interface RuntimeStatus {
  mode: RuntimeMode;
  connected: boolean;
  controllerIndex: number | null;
  wheel: WheelOverlayState;
  keyboard: KeyboardOverlayState;
  volume: VolumeOverlayState;
}

export interface HudToastPayload {
  id: string;
  title: string;
  message: string;
  kind: "info" | "success" | "warning" | "error";
}

export interface InstalledApp {
  name: string;
  path: string;
  source: string;
}

export const BUTTON_LABELS: Record<GamepadButton, string> = {
  a: "A",
  b: "B",
  x: "X",
  y: "Y",
  lb: "LB",
  rb: "RB",
  lt: "LT",
  rt: "RT",
  start: "Menu / Start",
  back: "View / Back",
  l3: "L3 (Stick Kiri)",
  r3: "R3 (Stick Kanan)",
  dpadUp: "D-Pad Atas",
  dpadDown: "D-Pad Bawah",
  dpadLeft: "D-Pad Kiri",
  dpadRight: "D-Pad Kanan",
};

export const SYSTEM_COMMAND_LABELS: Record<SystemCommand, string> = {
  volumeUp: "Naikkan Volume",
  volumeDown: "Turunkan Volume",
  volumeMute: "Mute / Unmute",
  mediaPlayPause: "Play / Pause",
  mediaNext: "Media Berikutnya",
  mediaPrev: "Media Sebelumnya",
  switchWindow: "Pindah Jendela (Alt+Tab)",
  taskView: "Task View (Win+Tab)",
  browserBack: "Kembali (Alt+Left)",
  closeWindow: "Tutup Jendela (Alt+F4)",
  showDesktop: "Desktop (Win+D)",
  arrowUp: "Panah Atas (Up)",
  arrowDown: "Panah Bawah (Down)",
  arrowLeft: "Panah Kiri (Left)",
  arrowRight: "Panah Kanan (Right)",
  openOsk: "Windows OSK",
  lockPc: "Kunci PC",
  sleepPc: "Sleep PC",
  restartPc: "Restart PC",
  shutdownPc: "Shutdown PC",
};

export const DEFAULT_MOUSE_SETTINGS: MouseSettings = {
  cursorSpeed: 14,
  accelerationCurve: 2.0,
  deadzone: 0.18,
  scrollSpeed: 14,
  invertScrollY: false,
  precisionMultiplier: 0.3,
  boostMultiplier: 2.0,
};

export const DEFAULT_BUTTON_MAPPINGS: ButtonMapping[] = [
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
];

export const DIRECTION_LABELS = [
  "Atas (N)",
  "Kanan Atas (NE)",
  "Kanan (E)",
  "Kanan Bawah (SE)",
  "Bawah (S)",
  "Kiri Bawah (SW)",
  "Kiri (W)",
  "Kiri Atas (NW)",
];

export const PRESET_GROUP_LABELS: Record<BuiltinPresetGroup, string> = {
  apps: "Aplikasi",
  web: "Web & URL",
  shortcuts: "Pintasan",
  system: "Sistem",
  group: "Grup",
};

export function summarizeBindingTarget(
  target: BindingTarget,
  presets?: ActionPreset[]
): string {
  switch (target.kind) {
    case "mouseLeft":
      return "Klik Kiri";
    case "mouseRight":
      return "Klik Kanan";
    case "mouseMiddle":
      return "Klik Tengah";
    case "precisionSlow":
      return "Presisi Lambat";
    case "speedBoost":
      return "Kursor Cepat";
    case "virtualKeyboard":
      return "Keyboard D-Pad";
    case "volumeDial":
      return "Atur Volume (Dial)";
    case "hotkey":
      return target.keys
        ? target.holdKey
          ? `${target.keys} (Hold)`
          : target.keys
        : "Hotkey";
    case "system":
      return SYSTEM_COMMAND_LABELS[target.command];
    case "action": {
      if (presets) {
        const match = presets.find(
          (p) => JSON.stringify(p.action) === JSON.stringify(target.action)
        );
        if (match) return match.label;
      }
      if (target.action.type === "openUrl") return "Buka URL";
      if (target.action.type === "openFolder") return "Buka Folder";
      if (target.action.type === "routine") return "Rangkaian Preset";
      if (target.action.type === "group") return "Grup Menu";
      if (target.action.type === "webFlow") return "Web Flow";
      if (target.action.type === "runAppScript") return "Aplikasi PC";
      return "Aksi Preset";
    }
    case "none":
      return "Nonaktif";
  }
}
