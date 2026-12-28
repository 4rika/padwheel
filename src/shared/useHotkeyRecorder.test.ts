import { describe, expect, it } from "vitest";
import {
  domEventToKeyToken,
  formatDomHotkey,
  formatDomModifierPreview,
} from "./useHotkeyRecorder";

describe("useHotkeyRecorder DOM key formatting", () => {
  it("formats Ctrl+A and Ctrl+Q using physical code cleanly", () => {
    expect(
      formatDomHotkey({
        code: "KeyA",
        key: "a",
        ctrlKey: true,
        altKey: false,
        shiftKey: false,
        metaKey: false,
      })
    ).toBe("Ctrl+A");

    expect(
      formatDomHotkey({
        code: "KeyQ",
        key: "q",
        ctrlKey: true,
        altKey: false,
        shiftKey: false,
        metaKey: false,
      })
    ).toBe("Ctrl+Q");
  });

  it("maps Shift+Digit1 to Digit1 ('1') instead of '!' so Rust parser accepts it", () => {
    expect(
      formatDomHotkey({
        code: "Digit1",
        key: "!",
        ctrlKey: true,
        altKey: false,
        shiftKey: true,
        metaKey: false,
      })
    ).toBe("Ctrl+Shift+1");
  });

  it("handles Alt+F4, Esc, Space, arrows, and numpad keys", () => {
    expect(
      formatDomHotkey({
        code: "F4",
        key: "F4",
        ctrlKey: false,
        altKey: true,
        shiftKey: false,
        metaKey: false,
      })
    ).toBe("Alt+F4");

    expect(domEventToKeyToken({ code: "Escape", key: "Escape" })).toBe("Esc");
    expect(domEventToKeyToken({ code: "Space", key: " " })).toBe("Space");
    expect(domEventToKeyToken({ code: "ArrowLeft", key: "ArrowLeft" })).toBe("Left");
    expect(domEventToKeyToken({ code: "Numpad5", key: "5" })).toBe("5");
  });

  it("ignores standalone modifiers and generates live modifier previews", () => {
    expect(domEventToKeyToken({ code: "ControlLeft", key: "Control" })).toBeNull();
    expect(
      formatDomModifierPreview({
        ctrlKey: true,
        altKey: false,
        shiftKey: true,
        metaKey: false,
      })
    ).toBe("Ctrl + Shift + ...");
    expect(
      formatDomModifierPreview({
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        metaKey: false,
      })
    ).toBe("");
  });
});
