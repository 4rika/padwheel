import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Circle,
  Clock,
  Copy,
  Crosshair,
  Download,
  Keyboard,
  Layers,
  MessageSquareText,
  MousePointerClick,
  Pencil,
  Plus,
  Search,
  Square,
  Trash2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { getPresetGroupLabel, getSystemCommandLabel, tr } from "../../shared/i18n";
import { SlotIcon } from "../../shared/icons";
import { api } from "../../shared/tauriApi";
import { formatDomHotkey } from "../../shared/useHotkeyRecorder";
import {
  getResolvedLibraryGroups,
  SYSTEM_COMMAND_LABELS,
  type ActionPreset,
  type AppLanguage,
  type LibraryGroup,
  type MacroMouseButton,
  type MacroRepeatMode,
  type MacroStep,
  type PresetGroup,
  type SystemCommand,
} from "../../shared/types";

interface MacroBuilderProps {
  steps: MacroStep[];
  delayMs: number;
  repeatMode: MacroRepeatMode;
  language: AppLanguage;
  macroName?: string;
  availablePresets?: ActionPreset[];
  libraryGroups?: LibraryGroup[];
  onChange: (next: {
    steps: MacroStep[];
    delayMs: number;
    repeatMode: MacroRepeatMode;
  }) => void;
  onRecordingChange?: (recording: boolean) => void;
}

type AddTrayKind = "key" | "mouseClick" | "text" | "delay" | "system" | "preset" | null;

const QUICK_KEYS = ["Tab", "Enter", "Space", "Esc", "Backspace", "Ctrl+C", "Ctrl+V", "Alt+Tab"];
const QUICK_EMOJIS = ["👍", "✅", "🙏", "🔥", "❤️"];
const QUICK_DELAYS = [50, 100, 250, 500, 1000];

export function legacyMacroKeysToSteps(raw: string): MacroStep[] {
  return raw
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((keys) => ({ kind: "key" as const, keys }));
}

export function stepsToLegacySummary(steps: MacroStep[]): string {
  return steps
    .map((s) => {
      switch (s.kind) {
        case "key":
          return s.keys;
        case "mouseClick":
          return s.button;
        case "text":
          return s.value;
        case "delay":
          return `${s.ms}ms`;
        case "system":
          return s.command;
        case "preset":
          return s.presetId;
      }
    })
    .join("; ");
}

function mouseButtonLabel(btn: MacroMouseButton, lang: AppLanguage): string {
  switch (btn) {
    case "left":
      return tr(lang, "macroMouseLeft");
    case "right":
      return tr(lang, "macroMouseRight");
    case "middle":
      return tr(lang, "macroMouseMiddle");
    case "doubleLeft":
      return tr(lang, "macroMouseDouble");
  }
}

export const MacroBuilder: React.FC<MacroBuilderProps> = ({
  steps,
  delayMs,
  repeatMode,
  language,
  macroName,
  availablePresets = [],
  libraryGroups,
  onChange,
  onRecordingChange,
}) => {
  const [recording, setRecording] = useState(false);
  const [pickingPoint, setPickingPoint] = useState(false);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [ioStatus, setIoStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [addTray, setAddTray] = useState<AddTrayKind>("key");
  const [keyDraft, setKeyDraft] = useState("");
  const [textDraft, setTextDraft] = useState("");
  const [delayDraft, setDelayDraft] = useState(250);
  const [sysDraft, setSysDraft] = useState<SystemCommand>("volumeUp");
  const [presetSearch, setPresetSearch] = useState("");
  const [presetGroup, setPresetGroup] = useState<PresetGroup | "all">("all");

  const presetMap = useMemo(
    () => new Map(availablePresets.map((p) => [p.id, p])),
    [availablePresets]
  );

  const filteredPresets = useMemo(() => {
    const q = presetSearch.trim().toLowerCase();
    return availablePresets.filter((p) => {
      if (presetGroup !== "all" && p.group !== presetGroup) return false;
      if (!q) return true;
      return p.label.toLowerCase().includes(q) || p.subtitle.toLowerCase().includes(q);
    });
  }, [availablePresets, presetGroup, presetSearch]);

  const latestRef = useRef({ steps, delayMs, repeatMode, onChange });
  latestRef.current = { steps, delayMs, repeatMode, onChange };

  useEffect(() => {
    onRecordingChange?.(recording);
    return () => {
      onRecordingChange?.(false);
    };
  }, [recording, onRecordingChange]);

  useEffect(() => {
    if (!recording) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        setRecording(false);
        return;
      }
      const combo = formatDomHotkey(e);
      if (!combo) {
        if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const cur = latestRef.current;
      cur.onChange({
        steps: [...cur.steps, { kind: "key", keys: combo }],
        delayMs: cur.delayMs,
        repeatMode: cur.repeatMode,
      });
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [recording]);

  const resolvedGroups = useMemo(
    () => getResolvedLibraryGroups(libraryGroups, undefined, availablePresets),
    [libraryGroups, availablePresets]
  );

  const emitSteps = (nextSteps: MacroStep[]) => {
    onChange({ steps: nextSteps, delayMs, repeatMode });
  };

  const updateStep = (idx: number, nextStep: MacroStep) => {
    emitSteps(steps.map((s, i) => (i === idx ? nextStep : s)));
  };

  const appendStep = (step: MacroStep) => {
    emitSteps([...steps, step]);
  };

  const duplicateStep = (idx: number) => {
    const copy = structuredClone(steps[idx]);
    const next = [...steps];
    next.splice(idx + 1, 0, copy);
    emitSteps(next);
  };

  const moveStep = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= steps.length) return;
    const next = [...steps];
    const [picked] = next.splice(idx, 1);
    next.splice(target, 0, picked);
    if (editingIdx === idx) setEditingIdx(target);
    else if (editingIdx === target) setEditingIdx(idx);
    emitSteps(next);
  };

  const removeStep = (idx: number) => {
    if (editingIdx === idx) setEditingIdx(null);
    else if (editingIdx !== null && editingIdx > idx) setEditingIdx(editingIdx - 1);
    emitSteps(steps.filter((_, i) => i !== idx));
  };

  const flashIo = (kind: "ok" | "err", text: string) => {
    setIoStatus({ kind, text });
    window.setTimeout(() => {
      setIoStatus((curr) => (curr?.text === text ? null : curr));
    }, 3000);
  };

  const handleExportMacro = async () => {
    const payload = {
      format: "padwheel-macro-v1",
      name: macroName?.trim() || "PadWheel Macro",
      repeatMode,
      delayMs,
      steps,
    };
    const json = JSON.stringify(payload, null, 2);
    const slug =
      (macroName?.trim() || "macro")
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "") || "macro";
    try {
      const savedPath = await api.saveJsonFile(
        `${slug}.macro.json`,
        tr(language, "macroExportBtn") + " Macro",
        json
      );
      if (savedPath) {
        flashIo("ok", tr(language, "macroExportedMsg"));
      }
    } catch {
      flashIo("err", tr(language, "macroImportError"));
    }
  };

  const applyImportedMacroRaw = (raw: string) => {
    try {
      const parsed = JSON.parse(raw) as {
        steps?: unknown;
        delayMs?: unknown;
        repeatMode?: unknown;
      };
      if (!parsed || !Array.isArray(parsed.steps)) {
        flashIo("err", tr(language, "macroImportError"));
        return;
      }
      const validKinds = new Set(["key", "mouseClick", "text", "delay", "system", "preset"]);
      const cleanedSteps: MacroStep[] = [];
      for (const item of parsed.steps) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        if (typeof rec.kind !== "string" || !validKinds.has(rec.kind)) continue;
        cleanedSteps.push(item as MacroStep);
      }
      if (cleanedSteps.length === 0) {
        flashIo("err", tr(language, "macroImportError"));
        return;
      }
      const nextDelay =
        typeof parsed.delayMs === "number" && Number.isFinite(parsed.delayMs)
          ? Math.max(0, Math.min(5000, Math.round(parsed.delayMs)))
          : delayMs;
      const nextRepeat: MacroRepeatMode =
        parsed.repeatMode === "once" ||
        parsed.repeatMode === "whileHolding" ||
        parsed.repeatMode === "toggle"
          ? parsed.repeatMode
          : repeatMode;
      setEditingIdx(null);
      onChange({ steps: cleanedSteps, delayMs: nextDelay, repeatMode: nextRepeat });
      flashIo("ok", tr(language, "macroImportedMsg"));
    } catch {
      flashIo("err", tr(language, "macroImportError"));
    }
  };

  const handleImportMacroClick = async () => {
    try {
      const raw = await api.openJsonFile(tr(language, "macroImportBtn") + " Macro");
      if (raw !== null) {
        applyImportedMacroRaw(raw);
        return;
      }
    } catch {
      // Fallback to browser file input below
    }
    if (typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window)) {
      importInputRef.current?.click();
    }
  };

  const handleImportMacroFile = async (file: File) => {
    try {
      applyImportedMacroRaw(await file.text());
    } catch {
      flashIo("err", tr(language, "macroImportError"));
    }
  };

  const renderStepChip = (step: MacroStep, idx: number) => {
    let icon: React.ReactNode;
    let label: string;
    switch (step.kind) {
      case "key":
        icon = <Keyboard size={13} />;
        label = step.keys;
        break;
      case "mouseClick":
        icon = step.x != null && step.y != null ? <Crosshair size={13} /> : <MousePointerClick size={13} />;
        label =
          step.x != null && step.y != null
            ? `${mouseButtonLabel(step.button, language)} (${step.x}, ${step.y})`
            : mouseButtonLabel(step.button, language);
        break;
      case "text":
        icon = <MessageSquareText size={13} />;
        label = step.value;
        break;
      case "delay":
        icon = <Clock size={13} />;
        label = `${step.ms} ms`;
        break;
      case "system":
        icon = <Zap size={13} />;
        label = getSystemCommandLabel(step.command, language);
        break;
      case "preset": {
        const p = presetMap.get(step.presetId);
        icon = p ? (
          <SlotIcon name={p.icon} customIconDataUrl={p.customIconDataUrl} size={14} />
        ) : (
          <Layers size={13} />
        );
        label = p?.label ?? step.presetId;
        break;
      }
    }

    const isEditing = editingIdx === idx;
    return (
      <React.Fragment key={idx}>
        {idx > 0 && <span className="macro-arrow" aria-hidden="true">›</span>}
        <div
          className={`macro-chip ${step.kind} ${isEditing ? "editing" : ""}`}
          data-testid={`macro-chip-${idx}`}
          title={tr(language, "macroEditStepHint")}
          onClick={() => setEditingIdx((curr) => (curr === idx ? null : idx))}
        >
          <span className="macro-chip-icon">{icon}</span>
          <span className="macro-chip-label">{label}</span>
          <span className="macro-chip-actions" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className={`macro-chip-btn ${isEditing ? "active" : ""}`}
              title={tr(language, "macroEditStepHint")}
              aria-label={`Edit step ${idx + 1}`}
              onClick={() => setEditingIdx((curr) => (curr === idx ? null : idx))}
            >
              <Pencil size={10} />
            </button>
            {idx > 0 && (
              <button
                type="button"
                className="macro-chip-btn"
                title="←"
                aria-label={`Move step ${idx + 1} left`}
                onClick={() => moveStep(idx, -1)}
              >
                <ArrowLeft size={11} />
              </button>
            )}
            {idx + 1 < steps.length && (
              <button
                type="button"
                className="macro-chip-btn"
                title="→"
                aria-label={`Move step ${idx + 1} right`}
                onClick={() => moveStep(idx, 1)}
              >
                <ArrowRight size={11} />
              </button>
            )}
            <button
              type="button"
              className="macro-chip-btn"
              title="+"
              aria-label={`Duplicate step ${idx + 1}`}
              onClick={() => duplicateStep(idx)}
            >
              <Copy size={11} />
            </button>
            <button
              type="button"
              className="macro-chip-btn danger"
              title="×"
              aria-label={`Remove step ${idx + 1}`}
              onClick={() => removeStep(idx)}
            >
              <X size={11} />
            </button>
          </span>
        </div>
      </React.Fragment>
    );
  };

  return (
    <div className="macro-builder">
      {/* Repeat Mode & Standard Delay */}
      <div className="macro-top-row">
        <div className="segmented">
          {(
            [
              ["once", tr(language, "macroModeOnce")],
              ["whileHolding", tr(language, "macroModeHold")],
              ["toggle", tr(language, "macroModeToggle")],
            ] as Array<[MacroRepeatMode, string]>
          ).map(([mode, lbl]) => (
            <button
              key={mode}
              type="button"
              className={repeatMode === mode ? "active" : ""}
              onClick={() => onChange({ steps, delayMs, repeatMode: mode })}
            >
              {lbl}
            </button>
          ))}
        </div>

        <label className="macro-delay-box">
          <span>{tr(language, "macroStdDelay")}</span>
          <input
            type="number"
            min={0}
            max={5000}
            step={10}
            className="input macro-delay-input"
            value={delayMs}
            onChange={(e) =>
              onChange({
                steps,
                delayMs: Math.max(0, Math.min(5000, Number(e.target.value) || 0)),
                repeatMode,
              })
            }
          />
          <span>ms</span>
        </label>
      </div>

      {repeatMode === "toggle" && (
        <p className="helper-text" style={{ margin: 0 }}>
          {tr(language, "macroToggleHint")}
        </p>
      )}
      {repeatMode === "whileHolding" && (
        <p className="helper-text" style={{ margin: 0 }}>
          {tr(language, "macroHoldHint")}
        </p>
      )}

      {/* Recorder & Timeline Header */}
      <div className="macro-toolbar">
        <button
          type="button"
          className={`macro-record-btn ${recording ? "recording" : ""}`}
          onClick={() => setRecording((r) => !r)}
        >
          {recording ? <Square size={13} /> : <Circle size={13} />}
          <span>{recording ? tr(language, "macroStopRecord") : tr(language, "macroRecordBtn")}</span>
        </button>

        {recording && (
          <span className="helper-text" style={{ margin: 0, color: "var(--danger)", fontWeight: 600 }}>
            {tr(language, "macroRecordingHint")}
          </span>
        )}

        {ioStatus && (
          <span
            className="helper-text"
            style={{
              margin: 0,
              fontWeight: 600,
              color: ioStatus.kind === "err" ? "var(--danger)" : "var(--accent)",
            }}
          >
            {ioStatus.text}
          </span>
        )}

        <div style={{ display: "inline-flex", gap: 6, marginLeft: "auto", flexWrap: "wrap" }}>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void handleImportMacroFile(f);
            }}
          />
          <button
            type="button"
            className="btn-secondary"
            style={{ padding: "5px 10px", fontSize: "0.78rem" }}
            onClick={() => void handleImportMacroClick()}
          >
            <Download size={13} />
            {tr(language, "macroImportBtn")}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={steps.length === 0}
            style={{ padding: "5px 10px", fontSize: "0.78rem" }}
            onClick={() => void handleExportMacro()}
          >
            <Upload size={13} />
            {tr(language, "macroExportBtn")}
          </button>
          {steps.length > 0 && (
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: "5px 10px", fontSize: "0.78rem" }}
              onClick={() => {
                setEditingIdx(null);
                emitSteps([]);
              }}
            >
              <Trash2 size={13} />
              {tr(language, "macroClearBtn")}
            </button>
          )}
        </div>
      </div>

      {/* Visual Step Timeline */}
      <div className="macro-timeline" data-testid="macro-timeline">
        {steps.length === 0 ? (
          <span className="macro-empty">{tr(language, "macroEmptyHint")}</span>
        ) : (
          steps.map((step, idx) => renderStepChip(step, idx))
        )}
      </div>

      {/* Inline Step Editor (click any chip to edit in-place) */}
      {editingIdx !== null && steps[editingIdx] && (() => {
        const idx = editingIdx;
        const step = steps[idx];
        return (
          <div className="macro-edit-bar" data-testid="macro-edit-bar">
            <div className="macro-edit-head">
              <span className="macro-edit-badge">#{idx + 1}</span>
              {step.kind === "key" && (
                <button
                  type="button"
                  className="macro-quick-pill"
                  onClick={() => updateStep(idx, { kind: "text", value: step.keys })}
                >
                  {tr(language, "macroSwitchToText")}
                </button>
              )}
              {step.kind === "text" && (
                <button
                  type="button"
                  className="macro-quick-pill"
                  onClick={() => updateStep(idx, { kind: "key", keys: step.value })}
                >
                  {tr(language, "macroSwitchToKey")}
                </button>
              )}
              <button
                type="button"
                className="btn-secondary"
                style={{ marginLeft: "auto", padding: "4px 10px", fontSize: "0.75rem" }}
                onClick={() => setEditingIdx(null)}
              >
                <Check size={12} />
                {tr(language, "macroEditDone")}
              </button>
            </div>

            {step.kind === "key" && (
              <>
                <input
                  className="input"
                  autoFocus
                  value={step.keys}
                  placeholder="Ctrl+Shift+T / F5 / /"
                  onChange={(e) => updateStep(idx, { kind: "key", keys: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "Escape") {
                      e.preventDefault();
                      setEditingIdx(null);
                    }
                  }}
                />
                <div className="macro-quick-row">
                  {["/", ...QUICK_KEYS].map((k) => (
                    <button
                      key={k}
                      type="button"
                      className="macro-quick-pill"
                      onClick={() => updateStep(idx, { kind: "key", keys: k })}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </>
            )}

            {step.kind === "text" && (
              <>
                <input
                  className="input"
                  autoFocus
                  value={step.value}
                  placeholder={tr(language, "macroTextPlaceholder")}
                  onChange={(e) => updateStep(idx, { kind: "text", value: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "Escape") {
                      e.preventDefault();
                      setEditingIdx(null);
                    }
                  }}
                />
                <div className="macro-quick-row">
                  {QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      className="macro-quick-pill"
                      onClick={() => updateStep(idx, { kind: "text", value: step.value + em })}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </>
            )}

            {step.kind === "delay" && (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <input
                    type="number"
                    min={10}
                    max={30000}
                    step={50}
                    autoFocus
                    className="input"
                    style={{ width: 110 }}
                    value={step.ms}
                    onChange={(e) =>
                      updateStep(idx, {
                        kind: "delay",
                        ms: Math.max(10, Math.min(30000, Number(e.target.value) || 50)),
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === "Escape") {
                        e.preventDefault();
                        setEditingIdx(null);
                      }
                    }}
                  />
                  <span style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>ms</span>
                </div>
                <div className="macro-quick-row">
                  {[100, 250, 500, 1000, 2000, 2500, 3000].map((ms) => (
                    <button
                      key={ms}
                      type="button"
                      className="macro-quick-pill"
                      onClick={() => updateStep(idx, { kind: "delay", ms })}
                    >
                      {ms} ms
                    </button>
                  ))}
                </div>
              </>
            )}

            {step.kind === "mouseClick" && (
              <div className="macro-quick-row">
                {(["left", "right", "middle", "doubleLeft"] as MacroMouseButton[]).map((btn) => (
                  <button
                    key={btn}
                    type="button"
                    className={step.button === btn ? "btn-primary" : "btn-secondary"}
                    style={{ padding: "5px 10px", fontSize: "0.78rem" }}
                    onClick={() => updateStep(idx, { ...step, button: btn })}
                  >
                    <MousePointerClick size={12} />
                    {mouseButtonLabel(btn, language)}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={pickingPoint}
                  style={{ padding: "5px 10px", fontSize: "0.78rem" }}
                  onClick={async () => {
                    if (pickingPoint) return;
                    setPickingPoint(true);
                    try {
                      const pt = await api.pickScreenPoint();
                      if (pt) {
                        updateStep(idx, { ...step, x: pt[0], y: pt[1] });
                      }
                    } finally {
                      setPickingPoint(false);
                    }
                  }}
                >
                  <Crosshair size={12} />
                  {pickingPoint ? tr(language, "macroPickingPos") : tr(language, "macroPickPos")}
                </button>
                {step.x != null && step.y != null && (
                  <button
                    type="button"
                    className="macro-quick-pill"
                    onClick={() => updateStep(idx, { kind: "mouseClick", button: step.button })}
                  >
                    {tr(language, "macroClearPos")}
                  </button>
                )}
              </div>
            )}

            {step.kind === "system" && (
              <select
                className="select"
                value={step.command}
                onChange={(e) =>
                  updateStep(idx, { kind: "system", command: e.target.value as SystemCommand })
                }
              >
                {(Object.keys(SYSTEM_COMMAND_LABELS) as SystemCommand[]).map((cmd) => (
                  <option key={cmd} value={cmd}>
                    {getSystemCommandLabel(cmd, language)}
                  </option>
                ))}
              </select>
            )}

            {step.kind === "preset" && (
              <select
                className="select"
                value={step.presetId}
                onChange={(e) => updateStep(idx, { kind: "preset", presetId: e.target.value })}
              >
                {availablePresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        );
      })()}

      {/* Add Step Selector & Quick Tray */}
      <div className="macro-add-panel">
        <div className="macro-add-tabs">
          {(
            [
              ["key", tr(language, "macroAddKey"), Keyboard],
              ["mouseClick", tr(language, "macroAddMouse"), MousePointerClick],
              ["text", tr(language, "macroAddText"), MessageSquareText],
              ["delay", tr(language, "macroAddDelay"), Clock],
              ["system", tr(language, "macroAddSystem"), Zap],
              ...(availablePresets.length > 0
                ? ([["preset", tr(language, "macroAddPreset"), Layers]] as Array<
                    [Exclude<AddTrayKind, null>, string, React.ComponentType<{ size?: number }>]
                  >)
                : []),
            ] as Array<[Exclude<AddTrayKind, null>, string, React.ComponentType<{ size?: number }>]>
          ).map(([kind, lbl, IconComp]) => (
            <button
              key={kind}
              type="button"
              className={`macro-add-tab ${addTray === kind ? "active" : ""}`}
              onClick={() => setAddTray((curr) => (curr === kind ? null : kind))}
            >
              <Plus size={12} />
              <IconComp size={13} />
              <span>{lbl}</span>
            </button>
          ))}
        </div>

        {addTray === "key" && (
          <div className="macro-add-tray">
            <div className="macro-quick-row">
              <span className="macro-quick-label">{tr(language, "macroQuickKeys")}</span>
              {QUICK_KEYS.map((k) => (
                <button
                  key={k}
                  type="button"
                  className="macro-quick-pill"
                  onClick={() => appendStep({ kind: "key", keys: k })}
                >
                  {k}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="input"
                placeholder="Ctrl+Shift+T / F5 / Win+D"
                value={keyDraft}
                onChange={(e) => setKeyDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && keyDraft.trim()) {
                    e.preventDefault();
                    appendStep({ kind: "key", keys: keyDraft.trim() });
                    setKeyDraft("");
                  }
                }}
              />
              <button
                type="button"
                className="btn-secondary"
                disabled={!keyDraft.trim()}
                onClick={() => {
                  appendStep({ kind: "key", keys: keyDraft.trim() });
                  setKeyDraft("");
                }}
              >
                <Plus size={14} />
              </button>
            </div>
          </div>
        )}

        {addTray === "mouseClick" && (
          <div className="macro-add-tray">
            <div className="macro-quick-row">
              {(["left", "right", "middle", "doubleLeft"] as MacroMouseButton[]).map((btn) => (
                <button
                  key={btn}
                  type="button"
                  className="btn-secondary"
                  style={{ padding: "6px 11px", fontSize: "0.8rem" }}
                  onClick={() => appendStep({ kind: "mouseClick", button: btn })}
                >
                  <MousePointerClick size={13} />
                  {mouseButtonLabel(btn, language)}
                </button>
              ))}
              <button
                type="button"
                className="btn-primary"
                disabled={pickingPoint}
                style={{ padding: "6px 12px", fontSize: "0.8rem" }}
                onClick={async () => {
                  if (pickingPoint) return;
                  setPickingPoint(true);
                  try {
                    const pt = await api.pickScreenPoint();
                    if (pt) {
                      appendStep({ kind: "mouseClick", button: "left", x: pt[0], y: pt[1] });
                    }
                  } finally {
                    setPickingPoint(false);
                  }
                }}
              >
                <Crosshair size={13} />
                {pickingPoint ? tr(language, "macroPickingPos") : tr(language, "macroPickPos")}
              </button>
            </div>
          </div>
        )}

        {addTray === "text" && (
          <div className="macro-add-tray">
            <div className="macro-quick-row">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  className="macro-quick-pill"
                  onClick={() => appendStep({ kind: "text", value: em })}
                >
                  {em}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="input"
                placeholder={tr(language, "macroTextPlaceholder")}
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && textDraft.length > 0) {
                    e.preventDefault();
                    appendStep({ kind: "text", value: textDraft });
                    setTextDraft("");
                  }
                }}
              />
              <button
                type="button"
                className="btn-secondary"
                disabled={textDraft.length === 0}
                onClick={() => {
                  appendStep({ kind: "text", value: textDraft });
                  setTextDraft("");
                }}
              >
                <Plus size={14} />
              </button>
            </div>
          </div>
        )}

        {addTray === "delay" && (
          <div className="macro-add-tray">
            <div className="macro-quick-row">
              {QUICK_DELAYS.map((ms) => (
                <button
                  key={ms}
                  type="button"
                  className="macro-quick-pill"
                  onClick={() => appendStep({ kind: "delay", ms })}
                >
                  {ms} ms
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                type="number"
                min={10}
                max={30000}
                step={50}
                className="input"
                value={delayDraft}
                onChange={(e) => setDelayDraft(Math.max(10, Math.min(30000, Number(e.target.value) || 50)))}
              />
              <button
                type="button"
                className="btn-secondary"
                onClick={() => appendStep({ kind: "delay", ms: delayDraft })}
              >
                <Plus size={14} />
                ms
              </button>
            </div>
          </div>
        )}

        {addTray === "system" && (
          <div className="macro-add-tray">
            <div style={{ display: "flex", gap: 6 }}>
              <select
                className="select"
                value={sysDraft}
                onChange={(e) => setSysDraft(e.target.value as SystemCommand)}
              >
                {(Object.keys(SYSTEM_COMMAND_LABELS) as SystemCommand[]).map((cmd) => (
                  <option key={cmd} value={cmd}>
                    {getSystemCommandLabel(cmd, language)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => appendStep({ kind: "system", command: sysDraft })}
              >
                <Plus size={14} />
              </button>
            </div>
          </div>
        )}

        {addTray === "preset" && (
          <div className="macro-add-tray">
            <div className="routine-picker-bar">
              <div style={{ position: "relative", flex: 1, minWidth: 150 }}>
                <Search
                  size={13}
                  style={{
                    position: "absolute",
                    left: 9,
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "var(--text-secondary)",
                    pointerEvents: "none",
                  }}
                />
                <input
                  className="input"
                  style={{ paddingLeft: 28, paddingTop: 5, paddingBottom: 5, fontSize: "0.8rem" }}
                  placeholder={tr(language, "wheelSearchPresets")}
                  value={presetSearch}
                  onChange={(e) => setPresetSearch(e.target.value)}
                />
              </div>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={`filter-pill ${presetGroup === "all" ? "active" : ""}`}
                  onClick={() => setPresetGroup("all")}
                >
                  {tr(language, "wheelFilterAll")}
                </button>
                {resolvedGroups
                  .filter((g) => g.id !== "group")
                  .map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      className={`filter-pill ${presetGroup === g.id ? "active" : ""}`}
                      onClick={() => setPresetGroup(g.id)}
                    >
                      {getPresetGroupLabel(g.id, language, resolvedGroups)}
                    </button>
                  ))}
              </div>
            </div>
            <div className="routine-picker-grid">
              {filteredPresets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="routine-pick-chip"
                  onClick={() => appendStep({ kind: "preset", presetId: p.id })}
                >
                  <SlotIcon name={p.icon} customIconDataUrl={p.customIconDataUrl} size={16} />
                  <span className="routine-pick-label">{p.label}</span>
                  <Plus size={13} style={{ marginLeft: "auto", opacity: 0.65, flexShrink: 0 }} />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
