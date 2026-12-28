import React from "react";
import { Volume1, Volume2, VolumeX } from "lucide-react";
import { tr } from "../shared/i18n";
import type { AppLanguage, OverlayTheme, VolumeOverlayState } from "../shared/types";
import { polarToCartesian } from "../shared/wheelGeometry";

interface VolumeDialProps {
  state: VolumeOverlayState;
  theme: OverlayTheme;
  language?: AppLanguage;
  onSetVolume: (percent: number) => void;
  onToggleMute: () => void;
  onClose: () => void;
}

const TICK_COUNT = 36;
const START_DEG = 225; // bottom-left
const SWEEP_DEG = 270; // clockwise to bottom-right (135 deg)

export const VolumeDial: React.FC<VolumeDialProps> = ({
  state,
  theme,
  language = "id",
  onSetVolume,
  onToggleMute,
  onClose,
}) => {
  const isLight = theme === "light";
  const size = 340;
  const cx = size / 2;
  const cy = size / 2;
  const outerR = 142;
  const innerR = 114;

  const activeTicks = state.muted
    ? 0
    : Math.round((Math.max(0, Math.min(100, state.volume)) / 100) * TICK_COUNT);

  const SpeakerIcon = state.muted || state.volume === 0 ? VolumeX : state.volume < 45 ? Volume1 : Volume2;

  return (
    <div
      className={`volume-dial-stage ${state.open ? "open" : ""}`}
      role="dialog"
      aria-label="Pengatur Volume Melingkar"
      onWheel={(e) => {
        if (!state.open) return;
        e.preventDefault();
        const step = e.deltaY < 0 ? 4 : -4;
        onSetVolume(Math.max(0, Math.min(100, state.volume + step)));
      }}
    >
      <div className={`volume-dial-shell ${theme}`}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          {/* Outer subtle ring */}
          <circle
            cx={cx}
            cy={cy}
            r={outerR + 12}
            fill="none"
            stroke={isLight ? "rgba(24, 27, 26, 0.14)" : "rgba(255, 255, 255, 0.14)"}
            strokeWidth={1.25}
          />

          {/* 36 Radial Segmented Volume Ticks */}
          {Array.from({ length: TICK_COUNT }, (_, idx) => {
            const frac = idx / (TICK_COUNT - 1);
            const deg = (START_DEG + frac * SWEEP_DEG) % 360;
            const p1 = polarToCartesian(cx, cy, innerR, deg);
            const p2 = polarToCartesian(cx, cy, outerR, deg);
            const isLit = idx < activeTicks;

            const stroke = isLit
              ? isLight
                ? "#3d6354"
                : "#f2f4f6"
              : isLight
                ? "rgba(24, 27, 26, 0.15)"
                : "rgba(255, 255, 255, 0.16)";

            return (
              <line
                key={idx}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={stroke}
                strokeWidth={isLit ? 6.2 : 4.5}
                strokeLinecap="round"
                style={{ cursor: "pointer" }}
                onClick={() => onSetVolume(Math.round(((idx + 1) / TICK_COUNT) * 100))}
              />
            );
          })}

          {/* Min / Max labels at arc ends */}
          <text
            x={cx - 72}
            y={cy + 106}
            textAnchor="middle"
            fill={isLight ? "#565e5b" : "#9aa3ac"}
            fontSize="11"
            fontWeight="700"
          >
            0%
          </text>
          <text
            x={cx + 72}
            y={cy + 106}
            textAnchor="middle"
            fill={isLight ? "#565e5b" : "#9aa3ac"}
            fontSize="11"
            fontWeight="700"
          >
            100%
          </text>
        </svg>

        {/* Center Machined Readout Hub */}
        <button
          type="button"
          className={`volume-center-hub ${theme}`}
          title="Klik untuk Mute / Unmute"
          onClick={onToggleMute}
        >
          <SpeakerIcon size={26} />
          <span className="volume-pct">
            {state.muted ? tr(language, "ovVolMute") : `${state.volume}%`}
          </span>
          <span className="volume-sub">{tr(language, "ovVolTitle")}</span>
        </button>
      </div>

      <div className={`wheel-footer-hint ${theme}`} style={{ bottom: -46 }}>
        <strong>{tr(language, "ovVolStickHint")}</strong> {tr(language, "ovVolAdjust")} &nbsp;·&nbsp;{" "}
        <strong>Y / R3</strong> {tr(language, "ovVolMute")} &nbsp;·&nbsp;{" "}
        <button
          type="button"
          style={{
            border: "none",
            background: "transparent",
            color: "inherit",
            padding: 0,
            fontWeight: 700,
            cursor: "pointer",
          }}
          onClick={onClose}
        >
          A / B
        </button>{" "}
        {tr(language, "ovHintClose")}
      </div>
    </div>
  );
};
