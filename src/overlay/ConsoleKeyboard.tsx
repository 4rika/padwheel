import React from "react";
import { tr } from "../shared/i18n";
import type { AppLanguage, KeyboardLayer, KeyboardOverlayState, OverlayTheme } from "../shared/types";

const QUICK_CHIPS = [".com", "@gmail.com", "https://", "Paste", "Pilih Semua"];

function formatKeyLabel(raw: string, language: AppLanguage): string {
  if (language === "en") {
    if (raw === "Pilih Semua") return "Select All";
    if (raw === "Spasi") return "Space";
  }
  return raw;
}

const ROWS: Record<KeyboardLayer, string[][]> = {
  lower: [
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
    ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
    ["a", "s", "d", "f", "g", "h", "j", "k", "l", ";"],
    ["z", "x", "c", "v", "b", "n", "m", ",", ".", "/"],
  ],
  upper: [
    ["!", "@", "#", "$", "%", "^", "&", "*", "(", ")"],
    ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    ["A", "S", "D", "F", "G", "H", "J", "K", "L", ":"],
    ["Z", "X", "C", "V", "B", "N", "M", "<", ">", "?"],
  ],
  symbols: [
    ["~", "`", "|", "\\", "[", "]", "{", "}", "-", "="],
    ["!", "@", "#", "$", "%", "^", "&", "*", "_", "+"],
    ["(", ")", "\"", "'", ":", ";", ",", ".", "?", "/"],
    ["@", "www.", ".co.id", ".go.id", ".com", ".org", "Spasi", "Tab", "Esc", "Enter"],
  ],
};

interface ConsoleKeyboardProps {
  state: KeyboardOverlayState;
  theme: OverlayTheme;
  language?: AppLanguage;
  onPressCell: (row: number, col: number) => void;
  onSpecialAction: (
    action: "shift" | "symbols" | "backspace" | "space" | "left" | "right" | "enter"
  ) => void;
  onClose: () => void;
}

export const ConsoleKeyboard: React.FC<ConsoleKeyboardProps> = ({
  state,
  theme,
  language = "id",
  onPressCell,
  onSpecialAction,
  onClose,
}) => {
  const layerRows = ROWS[state.layer];
  const layerLabel =
    state.layer === "lower"
      ? tr(language, "ovKbLower")
      : state.layer === "upper"
        ? tr(language, "ovKbUpper")
        : tr(language, "ovKbSymbols");

  return (
    <div
      className={`console-kb-dock ${theme} ${state.open ? "open" : ""}`}
      role="dialog"
      aria-label="Console Virtual Keyboard"
    >
      <div className="kb-header">
        <span>PadWheel Keyboard · {layerLabel}</span>
        <span>{tr(language, "ovKbLiveHint")}</span>
      </div>

      {/* Row 0: Quick Chips */}
      <div className="kb-chips-row">
        {QUICK_CHIPS.map((chip, colIdx) => {
          const active = state.row === 0 && state.col === colIdx;
          return (
            <button
              key={chip}
              type="button"
              className={`kb-key chip ${active ? "active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPressCell(0, colIdx)}
            >
              {formatKeyLabel(chip, language)}
            </button>
          );
        })}
      </div>

      {/* Rows 1..4: Main Console Keyboard Grid */}
      {layerRows.map((rowKeys, rIdx) => {
        const rowNum = rIdx + 1;
        return (
          <div key={rowNum} className="kb-keys-row">
            {rowKeys.map((label, cIdx) => {
              const active = state.row === rowNum && state.col === cIdx;
              return (
                <button
                  key={`${rowNum}-${cIdx}`}
                  type="button"
                  className={`kb-key ${active ? "active" : ""}`}
                  style={{ fontSize: label.length > 2 ? "0.78rem" : undefined }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onPressCell(rowNum, cIdx)}
                >
                  {formatKeyLabel(label, language)}
                </button>
              );
            })}
          </div>
        );
      })}

      {/* Xbox / Console Control Legend Bar (also clickable) */}
      <div className="kb-legend">
        <button
          type="button"
          className="kb-legend-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPressCell(state.row, state.col)}
        >
          <span className="kb-badge">A</span> {tr(language, "ovKbType")}
        </button>
        <button
          type="button"
          className="kb-legend-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSpecialAction("backspace")}
        >
          <span className="kb-badge">X</span> {tr(language, "ovKbDelete")}
        </button>
        <button
          type="button"
          className="kb-legend-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSpecialAction("space")}
        >
          <span className="kb-badge">Y</span> {tr(language, "ovKbSpace")}
        </button>
        <button
          type="button"
          className="kb-legend-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSpecialAction("shift")}
        >
          <span className="kb-badge">LT</span> {state.layer === "upper" ? "abc" : "ABC"}
        </button>
        <button
          type="button"
          className="kb-legend-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSpecialAction("symbols")}
        >
          <span className="kb-badge">RT</span> {tr(language, "ovKbSym")}
        </button>
        <button
          type="button"
          className="kb-legend-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSpecialAction("left")}
        >
          <span className="kb-badge">LB</span> ◄
        </button>
        <button
          type="button"
          className="kb-legend-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSpecialAction("right")}
        >
          <span className="kb-badge">RB</span> ►
        </button>
        <button
          type="button"
          className="kb-legend-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSpecialAction("enter")}
        >
          <span className="kb-badge">Start</span> Enter
        </button>
        <button
          type="button"
          className="kb-legend-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClose}
        >
          <span className="kb-badge">B</span> {tr(language, "ovKbClose")}
        </button>
      </div>
    </div>
  );
};
