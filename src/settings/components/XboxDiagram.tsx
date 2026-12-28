import React from "react";
import { summarizeBindingTargetLocalized } from "../../shared/i18n";
import type {
  AppConfig,
  GamepadButton,
  GamepadSnapshot,
} from "../../shared/types";

interface XboxDiagramProps {
  config: AppConfig;
  telemetry?: GamepadSnapshot;
  selectedButton?: GamepadButton | null;
  interactive?: boolean;
  onSelectButton?: (btn: GamepadButton) => void;
}

export const XboxDiagram: React.FC<XboxDiagramProps> = ({
  config,
  telemetry,
  selectedButton = null,
  interactive = false,
  onSelectButton,
}) => {
  const pressed = new Set<GamepadButton>(telemetry?.buttons ?? []);
  const isPressed = (b: GamepadButton) => pressed.has(b);
  const isActive = (b: GamepadButton) => isPressed(b) || selectedButton === b;

  const leftX = telemetry?.leftX ?? 0;
  const leftY = telemetry?.leftY ?? 0;
  const rightX = telemetry?.rightX ?? 0;
  const rightY = telemetry?.rightY ?? 0;
  const lt = telemetry?.lt ?? 0;
  const rt = telemetry?.rt ?? 0;

  const lang = config.general.language;
  const labelFor = (btn: GamepadButton): string => {
    if (btn === config.wheel.triggerButton) return "Radial Wheel";
    const found = config.bindings.mappings.find((m) => m.button === btn);
    return found ? summarizeBindingTargetLocalized(found.target, lang, config.presets) : "-";
  };

  const renderCallout = (
    btn: GamepadButton,
    code: string,
    side: "left" | "right",
    anchor: [number, number],
    points: string,
    labelX: number,
    labelY: number,
    editable = true
  ) => {
    const active = isActive(btn);
    const desc = labelFor(btn);
    const stroke = active ? "var(--accent)" : "var(--text-secondary)";
    const textMain = active ? "var(--text-primary)" : "var(--text-primary)";
    const textSub = active ? "var(--accent)" : "var(--text-secondary)";

    return (
      <g
        key={btn}
        className={interactive && editable ? "callout-chip" : undefined}
        style={{ cursor: interactive && editable ? "pointer" : "default" }}
        onClick={() => interactive && editable && onSelectButton?.(btn)}
      >
        {/* Subtle halo stroke so hairline callout remains crisp across both light and dark modes */}
        <polyline
          points={points}
          fill="none"
          stroke="var(--bg-surface)"
          strokeOpacity="0.85"
          strokeWidth={active ? 3.6 : 2.8}
          strokeLinejoin="round"
        />
        <polyline
          points={points}
          fill="none"
          stroke={stroke}
          strokeWidth={active ? 1.7 : 1.1}
          strokeLinejoin="round"
        />
        <circle
          cx={anchor[0]}
          cy={anchor[1]}
          r={active ? 3.5 : 2.6}
          fill={active ? "var(--accent)" : "var(--bg-surface)"}
          stroke={stroke}
          strokeWidth={1.35}
        />
        <text
          x={labelX}
          y={labelY - 2}
          textAnchor={side === "left" ? "end" : "start"}
          fill={textMain}
          fontSize="11.5"
          fontWeight="700"
        >
          {code}
        </text>
        <text
          x={labelX}
          y={labelY + 11.5}
          textAnchor={side === "left" ? "end" : "start"}
          fill={textSub}
          fontSize="10.5"
          fontWeight="500"
        >
          {desc}
        </text>
      </g>
    );
  };

  return (
    <svg
      viewBox="0 0 760 356"
      width="100%"
      style={{ maxWidth: 740, display: "block", margin: "0 auto" }}
      aria-label="Diagram Xbox Controller"
    >
      <defs>
        <linearGradient id="xboxShell" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f6f7f6" />
          <stop offset="55%" stopColor="#e4e7e6" />
          <stop offset="100%" stopColor="#cfd4d2" />
        </linearGradient>
        <linearGradient id="xboxThumb" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3e4347" />
          <stop offset="100%" stopColor="#232629" />
        </linearGradient>
        <filter id="xboxSoftShadow" x="-15%" y="-15%" width="130%" height="140%">
          <feDropShadow dx="0" dy="10" stdDeviation="10" floodColor="#181c1a" floodOpacity="0.14" />
        </filter>
      </defs>

      {/* LT / RT Triggers (with live analog bar fill & clickable) */}
      <g
        style={{ cursor: interactive ? "pointer" : "default" }}
        onClick={() => interactive && onSelectButton?.("lt")}
      >
        <rect
          x="252"
          y="34"
          width="66"
          height="16"
          rx="7"
          fill={selectedButton === "lt" ? "#c9dbd3" : "#d5dad8"}
          stroke={selectedButton === "lt" ? "#3d6354" : "#aeb6b3"}
        />
        <rect x="252" y="34" width={Math.round(66 * lt)} height="16" rx="7" fill="#3d6354" />
      </g>

      <g
        style={{ cursor: interactive ? "pointer" : "default" }}
        onClick={() => interactive && onSelectButton?.("rt")}
      >
        <rect
          x="442"
          y="34"
          width="66"
          height="16"
          rx="7"
          fill={selectedButton === "rt" ? "#c9dbd3" : "#d5dad8"}
          stroke={selectedButton === "rt" ? "#3d6354" : "#aeb6b3"}
        />
        <rect x="442" y="34" width={Math.round(66 * rt)} height="16" rx="7" fill="#3d6354" />
      </g>

      {/* LB / RB Bumpers */}
      <path
        d="M 244 76 C 248 60 282 56 322 62 L 320 78 L 244 82 Z"
        fill={isActive("lb") ? "#3d6354" : "#d8dddb"}
        stroke="#9fa7a4"
        style={{ cursor: interactive ? "pointer" : "default" }}
        onClick={() => interactive && onSelectButton?.("lb")}
      />
      <path
        d="M 516 76 C 512 60 478 56 438 62 L 440 78 L 516 82 Z"
        fill={isActive("rb") ? "#3d6354" : "#d8dddb"}
        stroke="#9fa7a4"
        style={{ cursor: interactive ? "pointer" : "default" }}
        onClick={() => interactive && onSelectButton?.("rb")}
      />

      {/* Sculpted Xbox Controller Body */}
      <path
        d="M 262 76
           C 308 70 452 70 498 76
           C 536 82 558 118 566 178
           C 574 244 552 292 520 292
           C 492 292 472 252 444 232
           C 424 220 336 220 316 232
           C 288 252 268 292 240 292
           C 208 292 186 244 194 178
           C 202 118 224 82 262 76 Z"
        fill="url(#xboxShell)"
        stroke="#b5bdb9"
        strokeWidth="1.5"
        filter="url(#xboxSoftShadow)"
      />

      {/* Xbox Center Guide Emblem */}
      <circle cx="380" cy="108" r="15" fill="#e8ebea" stroke="#b6bebc" strokeWidth="1.4" />
      <path
        d="M 372 100 Q 380 108 388 100 M 372 116 Q 380 108 388 116"
        fill="none"
        stroke="#66706d"
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* View (Back) & Menu (Start) */}
      <circle
        cx="346"
        cy="142"
        r="10"
        fill={isActive("back") ? "#3d6354" : "#d9dedc"}
        stroke="#9da5a2"
        style={{ cursor: interactive ? "pointer" : "default" }}
        onClick={() => interactive && onSelectButton?.("back")}
      />
      <rect
        x="341"
        y="139"
        width="10"
        height="6"
        rx="1.5"
        fill="none"
        stroke={isActive("back") ? "#ffffff" : "#4a514e"}
        strokeWidth="1.3"
      />

      <g
        style={{ cursor: interactive ? "pointer" : "default" }}
        onClick={() => interactive && onSelectButton?.("start")}
      >
        <circle
          cx="414"
          cy="142"
          r="10"
          fill={isActive("start") ? "#3d6354" : "#d9dedc"}
          stroke="#9da5a2"
        />
        <line x1="409" y1="139" x2="419" y2="139" stroke={isActive("start") ? "#fff" : "#4a514e"} strokeWidth="1.4" />
        <line x1="409" y1="142" x2="419" y2="142" stroke={isActive("start") ? "#fff" : "#4a514e"} strokeWidth="1.4" />
        <line x1="409" y1="145" x2="419" y2="145" stroke={isActive("start") ? "#fff" : "#4a514e"} strokeWidth="1.4" />
      </g>

      {/* Left Analog Stick (Xbox Top-Left Position) */}
      <circle cx="264" cy="138" r="28" fill="#cfd5d3" stroke="#b0b8b5" strokeWidth="1.3" />
      <g
        transform={`translate(${(leftX * 13).toFixed(1)}, ${(-leftY * 13).toFixed(1)})`}
        style={{ cursor: interactive ? "pointer" : "default" }}
        onClick={() => interactive && onSelectButton?.("l3")}
      >
        <circle
          cx="264"
          cy="138"
          r="19"
          fill={isActive("l3") ? "#3d6354" : "url(#xboxThumb)"}
          stroke="#1c1f21"
          strokeWidth="1.4"
        />
        <circle cx="264" cy="138" r="12" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />
      </g>

      {/* D-Pad (Xbox Lower-Left Position) */}
      <g transform="translate(306, 208)">
        <circle cx="0" cy="0" r="27" fill="#d2d7d5" stroke="#b4bcba" strokeWidth="1.1" />
        <rect
          x="-8"
          y="-23"
          width="16"
          height="17"
          rx="3"
          fill={isActive("dpadUp") ? "#3d6354" : "#2f3337"}
          style={{ cursor: interactive ? "pointer" : "default" }}
          onClick={() => interactive && onSelectButton?.("dpadUp")}
        />
        <rect
          x="-8"
          y="6"
          width="16"
          height="17"
          rx="3"
          fill={isActive("dpadDown") ? "#3d6354" : "#2f3337"}
          style={{ cursor: interactive ? "pointer" : "default" }}
          onClick={() => interactive && onSelectButton?.("dpadDown")}
        />
        <rect
          x="-23"
          y="-8"
          width="17"
          height="16"
          rx="3"
          fill={isActive("dpadLeft") ? "#3d6354" : "#2f3337"}
          style={{ cursor: interactive ? "pointer" : "default" }}
          onClick={() => interactive && onSelectButton?.("dpadLeft")}
        />
        <rect
          x="6"
          y="-8"
          width="17"
          height="16"
          rx="3"
          fill={isActive("dpadRight") ? "#3d6354" : "#2f3337"}
          style={{ cursor: interactive ? "pointer" : "default" }}
          onClick={() => interactive && onSelectButton?.("dpadRight")}
        />
        <circle cx="0" cy="0" r="7" fill="#262a2d" />
      </g>

      {/* Right Analog Stick (Xbox Lower-Right Position) */}
      <circle cx="454" cy="208" r="25" fill="#cfd5d3" stroke="#b0b8b5" strokeWidth="1.3" />
      <g
        transform={`translate(${(rightX * 12).toFixed(1)}, ${(-rightY * 12).toFixed(1)})`}
        style={{ cursor: interactive ? "pointer" : "default" }}
        onClick={() => interactive && onSelectButton?.("r3")}
      >
        <circle
          cx="454"
          cy="208"
          r="17"
          fill={isActive("r3") ? "#3d6354" : "url(#xboxThumb)"}
          stroke="#1c1f21"
          strokeWidth="1.4"
        />
        <circle cx="454" cy="208" r="10.5" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />
      </g>

      {/* ABXY Buttons (Xbox Upper-Right Position) */}
      <g transform="translate(496, 138)">
        {(
          [
            { btn: "y" as GamepadButton, label: "Y", x: 0, y: -24 },
            { btn: "b" as GamepadButton, label: "B", x: 24, y: 0 },
            { btn: "a" as GamepadButton, label: "A", x: 0, y: 24 },
            { btn: "x" as GamepadButton, label: "X", x: -24, y: 0 },
          ] as const
        ).map(({ btn, label, x, y }) => {
          const active = isActive(btn);
          return (
            <g
              key={btn}
              style={{ cursor: interactive ? "pointer" : "default" }}
              onClick={() => interactive && onSelectButton?.(btn)}
            >
              <circle
                cx={x}
                cy={y}
                r="13.5"
                fill={active ? "#3d6354" : "#2c3034"}
                stroke={active ? "#254035" : "#1c1f22"}
                strokeWidth="1.2"
              />
              <text
                x={x}
                y={y + 4.5}
                textAnchor="middle"
                fill="#f4f6f5"
                fontSize="12"
                fontWeight="700"
              >
                {label}
              </text>
            </g>
          );
        })}
      </g>

      {/* Architectural Callout Leader Lines & Anchor Pins (Rendered ABOVE controller shell) */}
      {/* Left Column (8 buttons — LT is now fully editable!) */}
      {renderCallout("lt", "LT", "left", [256, 42], "256,42 190,42 174,30 140,30", 132, 30, true)}
      {renderCallout("lb", "LB", "left", [252, 70], "252,70 140,70", 132, 70)}
      {renderCallout("l3", lang === "en" ? "L3 · Left Stick" : "L3 · Stick Kiri", "left", [246, 132], "246,132 192,132 174,114 140,114", 132, 114)}
      {renderCallout("dpadUp", "D-Pad ↑", "left", [306, 187], "306,187 224,187 194,158 140,158", 132, 158)}
      {renderCallout("dpadLeft", "D-Pad ←", "left", [286, 208], "286,208 140,208", 132, 208)}
      {renderCallout("dpadDown", "D-Pad ↓", "left", [306, 229], "306,229 224,229 194,250 140,250", 132, 250)}
      {renderCallout("dpadRight", "D-Pad →", "left", [326, 208], "326,208 326,292 140,292", 132, 292)}
      {renderCallout("back", "View / Back", "left", [346, 152], "346,152 346,334 140,334", 132, 334)}

      {/* Right Column (8 buttons — ALL buttons including Menu/Start are freely editable!) */}
      {renderCallout("rt", "RT", "right", [504, 42], "504,42 570,42 586,30 620,30", 628, 30, true)}
      {renderCallout("rb", "RB", "right", [508, 70], "508,70 620,70", 628, 70)}
      {renderCallout("y", "Y", "right", [508, 110], "508,110 620,110", 628, 110)}
      {renderCallout("b", "B", "right", [533, 138], "533,138 584,138 596,150 620,150", 628, 150)}
      {renderCallout("a", "A", "right", [508, 168], "508,168 564,192 620,192", 628, 192)}
      {renderCallout("x", "X", "right", [468, 151], "468,151 468,200 546,236 620,236", 628, 236)}
      {renderCallout("r3", lang === "en" ? "R3 · Right Stick" : "R3 · Stick Kanan", "right", [466, 218], "466,218 522,282 620,282", 628, 282)}
      {renderCallout("start", "Menu / Start", "right", [414, 152], "414,152 414,334 620,334", 628, 334, true)}
    </svg>
  );
};
