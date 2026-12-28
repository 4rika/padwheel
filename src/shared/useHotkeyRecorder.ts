import { useCallback, useEffect, useRef, useState } from "react";
import { api, isTauriRuntime } from "./tauriApi";

const CODE_TO_TOKEN: Record<string, string> = {
  Space: "Space",
  Tab: "Tab",
  Enter: "Enter",
  NumpadEnter: "Enter",
  Escape: "Esc",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  PrintScreen: "PrintScreen",
  Minus: "-",
  Equal: "=",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Semicolon: ";",
  BracketLeft: "[",
  BracketRight: "]",
  AudioVolumeUp: "VolumeUp",
  AudioVolumeDown: "VolumeDown",
  AudioVolumeMute: "VolumeMute",
  MediaPlayPause: "MediaPlayPause",
  MediaTrackNext: "MediaNext",
  MediaTrackPrevious: "MediaPrev",
  MediaStop: "MediaStop",
};

const KEY_TO_TOKEN: Record<string, string> = {
  " ": "Space",
  Tab: "Tab",
  Enter: "Enter",
  Escape: "Esc",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  PrintScreen: "PrintScreen",
  AudioVolumeUp: "VolumeUp",
  AudioVolumeDown: "VolumeDown",
  AudioVolumeMute: "VolumeMute",
  MediaPlayPause: "MediaPlayPause",
  MediaTrackNext: "MediaNext",
  MediaTrackPrevious: "MediaPrev",
  MediaStop: "MediaStop",
};

const MODIFIER_KEYS = new Set([
  "Control",
  "Shift",
  "Alt",
  "Meta",
  "OS",
  "AltGraph",
]);

const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "ShiftLeft",
  "ShiftRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
  "OSLeft",
  "OSRight",
]);

export function domEventToKeyToken(
  e: Pick<KeyboardEvent, "code" | "key">
): string | null {
  if (MODIFIER_KEYS.has(e.key) || MODIFIER_CODES.has(e.code)) {
    return null;
  }

  if (e.code) {
    if (e.code in CODE_TO_TOKEN) {
      return CODE_TO_TOKEN[e.code];
    }
    const keyMatch = /^Key([A-Z])$/.exec(e.code);
    if (keyMatch) {
      return keyMatch[1];
    }
    const digitMatch = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
    if (digitMatch) {
      return digitMatch[1];
    }
    const fnMatch = /^F([1-9]|1[0-2])$/.exec(e.code);
    if (fnMatch) {
      return `F${fnMatch[1]}`;
    }
  }

  if (e.key in KEY_TO_TOKEN) {
    return KEY_TO_TOKEN[e.key];
  }
  if (/^F([1-9]|1[0-2])$/i.test(e.key)) {
    return e.key.toUpperCase();
  }
  if (/^[a-zA-Z0-9]$/.test(e.key)) {
    return e.key.toUpperCase();
  }
  if ([";", "=", ",", "-", ".", "/", "[", "]"].includes(e.key)) {
    return e.key;
  }
  return null;
}

export function formatDomModifierPreview(
  e: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "shiftKey" | "metaKey">
): string {
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Win");
  return parts.length > 0 ? `${parts.join(" + ")} + ...` : "";
}

export function formatDomHotkey(
  e: Pick<KeyboardEvent, "code" | "key" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">
): string | null {
  const token = domEventToKeyToken(e);
  if (!token) return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Win");
  parts.push(token);
  return parts.join("+");
}

export interface HotkeyRecorderHandle {
  recording: boolean;
  preview: string;
  error: string;
  start: () => void;
  stop: () => void;
  toggle: () => void;
}

/**
 * Triple-layer hotkey recorder:
 * 1) Capture-phase DOM keydown/keyup (0ms latency, blocks Ctrl+A / Ctrl+W / Tab leaks in WebView2)
 * 2) Native Win32 WH_KEYBOARD_LL on dedicated OS thread (intercepts Win+..., Alt+Tab, Alt+F4)
 * 3) Native Win32 GetAsyncKeyState edge-transition fallback (works even if hooks are filtered)
 */
export function useHotkeyRecorder(
  onCapture: (combo: string) => void,
  options?: { allowMouse?: boolean }
): HotkeyRecorderHandle {
  const allowMouse = Boolean(options?.allowMouse);
  const [recording, setRecording] = useState(false);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");

  const onCaptureRef = useRef(onCapture);
  onCaptureRef.current = onCapture;

  const sessionRef = useRef(0);
  const activeSessionRef = useRef<number | null>(null);

  const stop = useCallback(() => {
    activeSessionRef.current = null;
    setRecording(false);
    setPreview("");
    void api.cancelRecordHotkey();
  }, []);

  const commitCapture = useCallback((sid: number, combo: string) => {
    if (activeSessionRef.current !== sid) return;
    activeSessionRef.current = null;
    setRecording(false);
    setPreview("");
    setError("");
    void api.cancelRecordHotkey();
    onCaptureRef.current(combo);
  }, []);

  // Listen for live modifier previews from Rust backend (e.g., Win+... or unfocused window)
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void api
      .onHotkeyPreview((text) => {
        if (activeSessionRef.current !== null) {
          setPreview(text);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
      activeSessionRef.current = null;
      void api.cancelRecordHotkey();
    };
  }, []);

  // Capture-phase DOM listener ALWAYS active while recording (even in Tauri WebView2!)
  // so Ctrl+A / Ctrl+W / F5 / Tab / Space / Enter are swallowed and recorded at 0ms.
  useEffect(() => {
    if (!recording) return;

    let peakMods = 0;

    const readDomModBits = (
      e: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "shiftKey" | "metaKey">
    ): number =>
      (e.ctrlKey ? 1 : 0) |
      (e.altKey ? 2 : 0) |
      (e.shiftKey ? 4 : 0) |
      (e.metaKey ? 8 : 0);

    const formatModBits = (bits: number): string | null => {
      const parts: string[] = [];
      if (bits & 1) parts.push("Ctrl");
      if (bits & 2) parts.push("Alt");
      if (bits & 4) parts.push("Shift");
      if (bits & 8) parts.push("Win");
      return parts.length > 0 ? parts.join("+") : null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const sid = activeSessionRef.current;
      if (sid === null) return;

      const token = domEventToKeyToken(e);
      if (!token) {
        const bits = readDomModBits(e);
        if (bits !== 0) {
          peakMods |= bits;
        }
        setPreview(formatDomModifierPreview(e));
        return;
      }
      if (e.repeat) return;

      peakMods = 0;
      const combo = formatDomHotkey(e);
      if (combo) {
        commitCapture(sid, combo);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const sid = activeSessionRef.current;
      if (sid === null) return;
      e.preventDefault();
      e.stopPropagation();
      const remaining = readDomModBits(e);
      // In Tauri runtime, native Win32 WH_KEYBOARD_LL commits modifier-only chords accurately
      // (including swallowed Alt/Win). In browser/test mode, commit via DOM when all modifiers lift.
      if (!isTauriRuntime() && remaining === 0 && peakMods !== 0) {
        const modCombo = formatModBits(peakMods);
        peakMods = 0;
        if (modCombo) {
          commitCapture(sid, modCombo);
          return;
        }
      }
      setPreview(formatDomModifierPreview(e));
    };

    const onMouseDown = (e: MouseEvent) => {
      if (!allowMouse) return;
      const mouseToken =
        e.button === 1
          ? "MouseMiddle"
          : e.button === 3
            ? "Mouse4"
            : e.button === 4
              ? "Mouse5"
              : null;
      if (!mouseToken) return;
      e.preventDefault();
      e.stopPropagation();

      const sid = activeSessionRef.current;
      if (sid === null) return;
      const parts: string[] = [];
      if (e.ctrlKey) parts.push("Ctrl");
      if (e.altKey) parts.push("Alt");
      if (e.shiftKey) parts.push("Shift");
      if (e.metaKey) parts.push("Win");
      parts.push(mouseToken);
      commitCapture(sid, parts.join("+"));
    };

    const onAuxClick = (e: MouseEvent) => {
      if (!allowMouse) return;
      if (e.button === 1 || e.button === 3 || e.button === 4) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    if (allowMouse) {
      window.addEventListener("mousedown", onMouseDown, true);
      window.addEventListener("auxclick", onAuxClick, true);
    }
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      if (allowMouse) {
        window.removeEventListener("mousedown", onMouseDown, true);
        window.removeEventListener("auxclick", onAuxClick, true);
      }
    };
  }, [recording, allowMouse, commitCapture]);

  const start = useCallback(() => {
    // Blur focused button so pressing Space or Enter records the key instead of clicking "Batal"
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const sid = ++sessionRef.current;
    activeSessionRef.current = sid;
    setError("");
    setPreview("");
    setRecording(true);

    if (!isTauriRuntime()) return;

    void api
      .recordHotkey(allowMouse)
      .then((captured) => {
        if (activeSessionRef.current !== sid) return;
        if (captured) {
          commitCapture(sid, captured);
        } else {
          activeSessionRef.current = null;
          setRecording(false);
          setPreview("");
        }
      })
      .catch((err) => {
        if (activeSessionRef.current !== sid) return;
        // Keep DOM capture working even if native hook reports an error
        setError(String(err));
      });
  }, [allowMouse, commitCapture]);

  const toggle = useCallback(() => {
    if (activeSessionRef.current !== null) {
      stop();
    } else {
      start();
    }
  }, [start, stop]);

  return { recording, preview, error, start, stop, toggle };
}
