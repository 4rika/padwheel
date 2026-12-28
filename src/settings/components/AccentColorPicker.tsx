import React, { useEffect, useRef, useState } from "react";
import { Pipette } from "lucide-react";

interface AccentColorPickerProps {
  value: string;
  pickingColor: boolean;
  noAccentLabel: string;
  customColorLabel: string;
  pickScreenLabel: string;
  pickingHintLabel: string;
  onChange: (hex: string) => void;
  onStartPickScreen: () => void;
}

const PRESET_SWATCHES = ["#3d6354", "#2f628c", "#9e6728", "#6a528a", "#a63d48"];

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (h < 60) [rp, gp, bp] = [c, x, 0];
  else if (h < 120) [rp, gp, bp] = [x, c, 0];
  else if (h < 180) [rp, gp, bp] = [0, c, x];
  else if (h < 240) [rp, gp, bp] = [0, x, c];
  else if (h < 300) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];
  return rgbToHex((rp + m) * 255, (gp + m) * 255, (bp + m) * 255);
}

function normalizeHexColor(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#/, "");
  if (cleaned === "") return "";
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return `#${cleaned.toLowerCase()}`;
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split("")
      .map((ch) => ch + ch)
      .join("");
    return `#${expanded.toLowerCase()}`;
  }
  return null;
}

export const AccentColorPicker: React.FC<AccentColorPickerProps> = ({
  value,
  pickingColor,
  noAccentLabel,
  customColorLabel,
  pickScreenLabel,
  pickingHintLabel,
  onChange,
  onStartPickScreen,
}) => {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [hexDraft, setHexDraft] = useState(value ? value.toUpperCase() : "");
  const [hsv, setHsv] = useState<{ h: number; s: number; v: number }>(() => {
    const rgb = hexToRgb(value || "#3d6354");
    return rgb ? rgbToHsv(rgb.r, rgb.g, rgb.b) : { h: 156, s: 0.38, v: 0.39 };
  });

  const rootRef = useRef<HTMLDivElement | null>(null);
  const svBoxRef = useRef<HTMLDivElement | null>(null);
  const draggingSvRef = useRef(false);
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;

  useEffect(() => {
    setHexDraft(value ? value.toUpperCase() : "");
    const rgb = hexToRgb(value);
    if (rgb && !draggingSvRef.current) {
      const next = rgbToHsv(rgb.r, rgb.g, rgb.b);
      setHsv((prev) => ({
        h: next.s === 0 ? prev.h : next.h,
        s: next.s,
        v: next.v,
      }));
    }
  }, [value]);

  useEffect(() => {
    if (!popoverOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPopoverOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [popoverOpen]);

  const updateFromSvPointer = (clientX: number, clientY: number) => {
    const el = svBoxRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const s = clamp((clientX - rect.left) / rect.width, 0, 1);
    const v = clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
    const next = { h: hsvRef.current.h, s, v };
    hsvRef.current = next;
    setHsv(next);
    const hex = hsvToHex(next.h, next.s, next.v);
    setHexDraft(hex.toUpperCase());
    onChange(hex);
  };

  const handleSvPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    draggingSvRef.current = true;
    updateFromSvPointer(e.clientX, e.clientY);

    const onMove = (ev: PointerEvent) => {
      updateFromSvPointer(ev.clientX, ev.clientY);
    };
    const onUp = () => {
      draggingSvRef.current = false;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const isCustomActive =
    Boolean(value) && !PRESET_SWATCHES.includes(value.toLowerCase());
  const pureHueHex = hsvToHex(hsv.h, 1, 1);

  return (
    <div ref={rootRef} style={{ position: "relative" }}>
      <div className="accent-picker-row">
        <button
          type="button"
          title={noAccentLabel}
          aria-label={noAccentLabel}
          className={`accent-swatch ${!value ? "active" : ""}`}
          onClick={() => {
            setPopoverOpen(false);
            onChange("");
          }}
        >
          Ø
        </button>
        {PRESET_SWATCHES.map((hex) => (
          <button
            key={hex}
            type="button"
            title={hex}
            aria-label={hex}
            className={`accent-swatch ${value.toLowerCase() === hex ? "active" : ""}`}
            style={{ backgroundColor: hex }}
            onClick={() => {
              setPopoverOpen(false);
              onChange(hex);
            }}
          />
        ))}
        <button
          type="button"
          title={customColorLabel}
          aria-label={customColorLabel}
          aria-expanded={popoverOpen}
          className={`accent-swatch accent-custom-trigger ${isCustomActive || popoverOpen ? "active" : ""}`}
          style={{
            background: isCustomActive
              ? value
              : "conic-gradient(from 0deg, #e05252, #e0b852, #52b878, #4b82d6, #9c5bd6, #e05252)",
          }}
          onClick={() => setPopoverOpen((o) => !o)}
        />
      </div>

      {/* Single cohesive HEX input + Native Screen Pipette (zero duplicate pickers) */}
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6 }}>
        <button
          type="button"
          title={customColorLabel}
          aria-label={customColorLabel}
          onClick={() => setPopoverOpen((o) => !o)}
          style={{
            width: 18,
            height: 18,
            borderRadius: 5,
            flexShrink: 0,
            padding: 0,
            cursor: "pointer",
            border: "1px solid var(--border-strong)",
            background: value || "transparent",
          }}
        />
        <input
          type="text"
          aria-label="HEX"
          className="input"
          style={{
            padding: "5px 8px",
            fontSize: "0.78rem",
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
            letterSpacing: "0.03em",
          }}
          maxLength={7}
          value={hexDraft}
          placeholder="#3D6354"
          onChange={(e) => {
            const val = e.target.value.toUpperCase();
            setHexDraft(val);
            const stripped = val.trim().replace(/^#/, "");
            if (stripped === "") {
              onChange("");
            } else if (/^[0-9A-F]{6}$/.test(stripped)) {
              onChange(`#${stripped.toLowerCase()}`);
            }
          }}
          onBlur={() => {
            const parsed = normalizeHexColor(hexDraft);
            if (parsed !== null) {
              onChange(parsed);
              setHexDraft(parsed.toUpperCase());
            } else {
              setHexDraft(value ? value.toUpperCase() : "");
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            }
          }}
        />
        <button
          type="button"
          className={pickingColor ? "btn-danger" : "btn-icon"}
          style={{ width: 28, height: 28, padding: 0, flexShrink: 0 }}
          title={pickingColor ? pickingHintLabel : pickScreenLabel}
          aria-label={pickScreenLabel}
          onClick={() => {
            setPopoverOpen(false);
            onStartPickScreen();
          }}
        >
          <Pipette size={13} />
        </button>
      </div>

      {/* Custom Clean Textured Light-Grey HSV Popover (no broken WebView2 native picker) */}
      {popoverOpen && (
        <div className="color-popover" role="dialog" aria-label={customColorLabel}>
          <div
            ref={svBoxRef}
            className="color-sv-canvas"
            style={{ backgroundColor: pureHueHex }}
            onPointerDown={handleSvPointerDown}
          >
            <div className="color-sv-white" />
            <div className="color-sv-black" />
            <div
              className="color-sv-knob"
              style={{
                left: `${(hsv.s * 100).toFixed(1)}%`,
                top: `${((1 - hsv.v) * 100).toFixed(1)}%`,
                backgroundColor: hsvToHex(hsv.h, hsv.s, hsv.v),
              }}
            />
          </div>
          <input
            type="range"
            aria-label="Hue"
            className="color-hue-slider"
            min={0}
            max={359}
            value={Math.round(hsv.h)}
            onChange={(e) => {
              const nextH = Number(e.target.value);
              const next = { h: nextH, s: hsv.s || 0.7, v: hsv.v || 0.7 };
              setHsv(next);
              const hex = hsvToHex(next.h, next.s, next.v);
              setHexDraft(hex.toUpperCase());
              onChange(hex);
            }}
          />
        </div>
      )}
    </div>
  );
};
