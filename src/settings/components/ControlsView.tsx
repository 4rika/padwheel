import React, { useMemo, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { getButtonLabel, getPresetGroupLabel, getSystemCommandLabel, tr } from "../../shared/i18n";
import { SlotIcon } from "../../shared/icons";
import { useHotkeyRecorder } from "../../shared/useHotkeyRecorder";
import {
  DEFAULT_BUTTON_MAPPINGS,
  DEFAULT_MOUSE_SETTINGS,
  SYSTEM_COMMAND_LABELS,
  type AppConfig,
  type BindingTarget,
  type ButtonCombo,
  type GamepadButton,
  getResolvedLibraryGroups,
  type PresetGroup,
  type SystemCommand,
} from "../../shared/types";
import { XboxDiagram } from "./XboxDiagram";

const ALL_GAMEPAD_BUTTONS: GamepadButton[] = [
  "rb",
  "lb",
  "lt",
  "rt",
  "a",
  "b",
  "x",
  "y",
  "dpadUp",
  "dpadDown",
  "dpadLeft",
  "dpadRight",
  "l3",
  "r3",
  "back",
  "start",
];

const PREFERRED_COMBO_PAIRS: Array<[GamepadButton, GamepadButton]> = [
  ["rb", "dpadRight"],
  ["rb", "x"],
  ["lt", "rt"],
  ["rb", "dpadLeft"],
  ["rb", "dpadUp"],
  ["rb", "dpadDown"],
  ["lb", "x"],
  ["lb", "y"],
  ["rb", "y"],
  ["rb", "a"],
  ["rb", "b"],
];

interface ControlsViewProps {
  config: AppConfig;
  onChangeConfig: (next: AppConfig) => void;
}

export const ControlsView: React.FC<ControlsViewProps> = ({ config, onChangeConfig }) => {
  const [selectedBtn, setSelectedBtn] = useState<GamepadButton>("l3");
  const [presetPickerOpen, setPresetPickerOpen] = useState(false);
  const [presetSearch, setPresetSearch] = useState("");
  const [presetGroup, setPresetGroup] = useState<PresetGroup | "all">("all");
  const [openComboPickerId, setOpenComboPickerId] = useState<string | null>(null);
  const [comboPresetSearch, setComboPresetSearch] = useState("");
  const [comboPresetGroup, setComboPresetGroup] = useState<PresetGroup | "all">("all");
  const [recordingComboId, setRecordingComboId] = useState<string | null>(null);
  const configRef = useRef(config);
  configRef.current = config;
  const selectedBtnRef = useRef(selectedBtn);
  selectedBtnRef.current = selectedBtn;
  const recordingComboIdRef = useRef<string | null>(null);
  recordingComboIdRef.current = recordingComboId;

  const sortedPresets = useMemo(
    () =>
      config.presets
        .filter((p) => p.action.type !== "group")
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" })),
    [config.presets]
  );

  const filteredPresets = useMemo(() => {
    const q = presetSearch.trim().toLowerCase();
    return sortedPresets.filter((p) => {
      if (presetGroup !== "all" && p.group !== presetGroup) return false;
      if (!q) return true;
      return p.label.toLowerCase().includes(q) || p.subtitle.toLowerCase().includes(q);
    });
  }, [sortedPresets, presetGroup, presetSearch]);

  const filteredComboPresets = useMemo(() => {
    const q = comboPresetSearch.trim().toLowerCase();
    return sortedPresets.filter((p) => {
      if (comboPresetGroup !== "all" && p.group !== comboPresetGroup) return false;
      if (!q) return true;
      return p.label.toLowerCase().includes(q) || p.subtitle.toLowerCase().includes(q);
    });
  }, [sortedPresets, comboPresetGroup, comboPresetSearch]);

  const combos = config.bindings.combos ?? [];

  const isWheelTrigger = selectedBtn === config.wheel.triggerButton;
  const selectedMapping = config.bindings.mappings.find((m) => m.button === selectedBtn) ?? {
    button: selectedBtn,
    target: { kind: "none" } as BindingTarget,
  };

  const updateMouse = (patch: Partial<AppConfig["mouse"]>) => {
    onChangeConfig({
      ...config,
      mouse: { ...config.mouse, ...patch },
    });
  };

  const updateMapping = (
    button: GamepadButton,
    target: BindingTarget,
    nextTriggerButton?: GamepadButton
  ) => {
    const latest = configRef.current;
    const exists = latest.bindings.mappings.some((m) => m.button === button);
    const nextMappings = exists
      ? latest.bindings.mappings.map((m) => (m.button === button ? { ...m, target } : m))
      : [...latest.bindings.mappings, { button, target }];
    onChangeConfig({
      ...latest,
      wheel: nextTriggerButton
        ? { ...latest.wheel, triggerButton: nextTriggerButton }
        : latest.wheel,
      bindings: { ...latest.bindings, mappings: nextMappings },
    });
  };

  const assignRadialWheelTo = (button: GamepadButton) => {
    const latest = configRef.current;
    const prevTrigger = latest.wheel.triggerButton;
    const hasPrevEntry = latest.bindings.mappings.some((m) => m.button === prevTrigger);
    const nextMappings = hasPrevEntry
      ? latest.bindings.mappings
      : [...latest.bindings.mappings, { button: prevTrigger, target: { kind: "none" } as BindingTarget }];
    onChangeConfig({
      ...latest,
      wheel: { ...latest.wheel, triggerButton: button },
      bindings: { ...latest.bindings, mappings: nextMappings },
    });
  };

  const recorder = useHotkeyRecorder((captured) => {
    const latest = configRef.current;
    const activeComboId = recordingComboIdRef.current;
    if (activeComboId) {
      const nextCombos = (latest.bindings.combos ?? []).map((c) =>
        c.id === activeComboId
          ? { ...c, target: { kind: "hotkey", keys: captured, holdKey: false } as BindingTarget }
          : c
      );
      setRecordingComboId(null);
      onChangeConfig({
        ...latest,
        bindings: { ...latest.bindings, combos: nextCombos },
      });
      return;
    }
    const currMapping = latest.bindings.mappings.find((m) => m.button === selectedBtnRef.current);
    const keepHold =
      currMapping?.target.kind === "hotkey" ? Boolean(currMapping.target.holdKey) : false;
    updateMapping(selectedBtnRef.current, { kind: "hotkey", keys: captured, holdKey: keepHold });
  });

  const updateCombos = (nextCombos: ButtonCombo[]) => {
    const latest = configRef.current;
    onChangeConfig({
      ...latest,
      bindings: { ...latest.bindings, combos: nextCombos },
    });
  };

  const addCombo = () => {
    const latest = configRef.current;
    const existing = latest.bindings.combos ?? [];
    const trigger = latest.wheel.triggerButton;
    const used = new Set(existing.map((c) => `${c.modifier}+${c.button}`));

    let chosen: [GamepadButton, GamepadButton] | null = null;
    for (const pair of PREFERRED_COMBO_PAIRS) {
      if (pair[0] === trigger || pair[1] === trigger) continue;
      if (!used.has(`${pair[0]}+${pair[1]}`)) {
        chosen = pair;
        break;
      }
    }
    if (!chosen) {
      outer: for (const m of ALL_GAMEPAD_BUTTONS) {
        if (m === trigger) continue;
        for (const b of ALL_GAMEPAD_BUTTONS) {
          if (b === m || b === trigger) continue;
          if (!used.has(`${m}+${b}`)) {
            chosen = [m, b];
            break outer;
          }
        }
      }
    }
    const [modifier, button] = chosen ?? (trigger === "rb" ? ["lb", "x"] : ["rb", "x"]);
    const id = `combo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const nextCombo: ButtonCombo = {
      id,
      modifier,
      button,
      target: { kind: "system", command: "showDesktop" },
    };
    updateCombos([...existing, nextCombo]);
  };

  const patchCombo = (id: string, patch: Partial<ButtonCombo>) => {
    const latest = configRef.current;
    const nextCombos = (latest.bindings.combos ?? []).map((c) => {
      if (c.id !== id) return c;
      const merged = { ...c, ...patch };
      if (merged.modifier === merged.button) {
        if (patch.modifier && !patch.button) {
          merged.button = c.modifier;
        } else if (patch.button && !patch.modifier) {
          merged.modifier = c.button;
        }
      }
      return merged;
    });
    updateCombos(nextCombos);
  };

  const changeComboTargetKind = (id: string, kind: BindingTarget["kind"]) => {
    if (recordingComboId === id) {
      recorder.stop();
      setRecordingComboId(null);
    }
    setOpenComboPickerId((prev) => (prev === id ? null : prev));
    const latest = configRef.current;
    switch (kind) {
      case "action": {
        const firstPreset = latest.presets.find((p) => p.action.type !== "group");
        if (firstPreset) {
          patchCombo(id, {
            target: { kind: "action", action: structuredClone(firstPreset.action) },
          });
          setOpenComboPickerId(id);
        }
        break;
      }
      case "hotkey":
        patchCombo(id, { target: { kind: "hotkey", keys: "Win+Shift+S", holdKey: false } });
        break;
      case "system":
        patchCombo(id, { target: { kind: "system", command: "showDesktop" } });
        break;
      case "volumeDial":
        patchCombo(id, { target: { kind: "volumeDial" } });
        break;
      case "virtualKeyboard":
        patchCombo(id, { target: { kind: "virtualKeyboard" } });
        break;
      default:
        break;
    }
  };

  const removeCombo = (id: string) => {
    if (recordingComboId === id) {
      recorder.stop();
      setRecordingComboId(null);
    }
    if (openComboPickerId === id) {
      setOpenComboPickerId(null);
    }
    const latest = configRef.current;
    updateCombos((latest.bindings.combos ?? []).filter((c) => c.id !== id));
  };

  const resetControlsToDefault = () => {
    recorder.stop();
    setRecordingComboId(null);
    setOpenComboPickerId(null);
    const latest = configRef.current;
    onChangeConfig({
      ...latest,
      mouse: { ...DEFAULT_MOUSE_SETTINGS },
      wheel: {
        ...latest.wheel,
        triggerButton: "start",
        triggerMode: "holdRelease",
        dpadMode: "eightWay",
        stickMode: "both",
      },
      bindings: {
        ...latest.bindings,
        gameModeToggleChord: ["back", "start"],
        precisionModifier: "lt",
        boostModifier: "rt",
        mappings: structuredClone(DEFAULT_BUTTON_MAPPINGS),
        combos: [],
      },
    });
  };

  const changeTargetKind = (
    button: GamepadButton,
    kind: BindingTarget["kind"] | "radialWheel"
  ) => {
    recorder.stop();
    if (kind === "radialWheel") {
      assignRadialWheelTo(button);
      return;
    }
    // If the user reassigns the button currently holding Radial Wheel to another action,
    // move Radial Wheel cleanly to a fallback button so it is never left without a trigger.
    const latest = configRef.current;
    const fallbackTrigger: GamepadButton | undefined =
      latest.wheel.triggerButton === button
        ? button === "start"
          ? "back"
          : "start"
        : undefined;

    switch (kind) {
      case "none":
        updateMapping(button, { kind: "none" }, fallbackTrigger);
        break;
      case "mouseLeft":
        updateMapping(button, { kind: "mouseLeft" }, fallbackTrigger);
        break;
      case "mouseRight":
        updateMapping(button, { kind: "mouseRight" }, fallbackTrigger);
        break;
      case "mouseMiddle":
        updateMapping(button, { kind: "mouseMiddle" }, fallbackTrigger);
        break;
      case "precisionSlow":
        updateMapping(button, { kind: "precisionSlow" }, fallbackTrigger);
        break;
      case "speedBoost":
        updateMapping(button, { kind: "speedBoost" }, fallbackTrigger);
        break;
      case "virtualKeyboard":
        updateMapping(button, { kind: "virtualKeyboard" }, fallbackTrigger);
        break;
      case "volumeDial":
        updateMapping(button, { kind: "volumeDial" }, fallbackTrigger);
        break;
      case "hotkey":
        updateMapping(button, { kind: "hotkey", keys: "Ctrl+T", holdKey: false }, fallbackTrigger);
        break;
      case "system":
        updateMapping(button, { kind: "system", command: "volumeMute" }, fallbackTrigger);
        break;
      case "action": {
        const firstPreset = latest.presets.find((p) => p.action.type !== "group");
        if (firstPreset) {
          updateMapping(
            button,
            { kind: "action", action: structuredClone(firstPreset.action) },
            fallbackTrigger
          );
        }
        break;
      }
      default:
        break;
    }
  };

  const lang = config.general.language;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Interactive 8BitDo-Style Xbox Button Remapper */}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <span>{tr(lang, "ctrlMapHeading")}</span>
            <div style={{ fontSize: "0.8125rem", color: "var(--text-secondary)", fontWeight: 400, marginTop: 2 }}>
              {tr(lang, "ctrlMapHint")}
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={resetControlsToDefault}
          >
            <RotateCcw size={14} />
            {tr(lang, "ctrlResetDefaults")}
          </button>
        </div>

        <div className="xbox-callout-wrap">
          <XboxDiagram
            config={config}
            selectedButton={selectedBtn}
            interactive={true}
            onSelectButton={(btn) => {
              setSelectedBtn(btn);
              setPresetPickerOpen(false);
              setRecordingComboId(null);
              recorder.stop();
            }}
          />
        </div>

        {/* Inline Editor for Selected Button */}
        {selectedMapping && (
          <div
            style={{
              marginTop: 16,
              padding: 14,
              borderRadius: 12,
              background: "var(--bg-elevated)",
              border: "1px solid var(--border-subtle)",
              display: "grid",
              gridTemplateColumns: "180px 210px 1fr",
              gap: 12,
              alignItems: "center",
            }}
          >
            <div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)", fontWeight: 600 }}>
                {tr(lang, "ctrlSelectedBtn")}
              </div>
              <div style={{ fontWeight: 700, fontSize: "1rem", marginTop: 2 }}>
                {getButtonLabel(selectedBtn, lang)}
              </div>
            </div>

            <select
              className="select"
              aria-label={tr(lang, "ctrlSelectedBtn")}
              value={isWheelTrigger ? "radialWheel" : selectedMapping.target.kind}
              onChange={(e) =>
                changeTargetKind(
                  selectedBtn,
                  e.target.value as BindingTarget["kind"] | "radialWheel"
                )
              }
            >
              <option value="radialWheel">{tr(lang, "ctrlOptRadialWheel")}</option>
              <option value="mouseLeft">{tr(lang, "ctrlOptMouseLeft")}</option>
              <option value="mouseRight">{tr(lang, "ctrlOptMouseRight")}</option>
              <option value="mouseMiddle">{tr(lang, "ctrlOptMouseMiddle")}</option>
              <option value="precisionSlow">{tr(lang, "ctrlOptPrecision")}</option>
              <option value="speedBoost">{tr(lang, "ctrlOptBoost")}</option>
              <option value="virtualKeyboard">{tr(lang, "ctrlOptKeyboard")}</option>
              <option value="volumeDial">{tr(lang, "ctrlOptVolumeDial")}</option>
              <option value="hotkey">{tr(lang, "ctrlOptHotkey")}</option>
              <option value="system">{tr(lang, "ctrlOptSystem")}</option>
              {config.presets.length > 0 && (
                <option value="action">{tr(lang, "ctrlOptAction")}</option>
              )}
              <option value="none">{tr(lang, "ctrlOptNone")}</option>
            </select>

            <div>
              {isWheelTrigger && (
                <span className="helper-text">{tr(lang, "ctrlHelperRadialWheel")}</span>
              )}

              {!isWheelTrigger && selectedMapping.target.kind === "hotkey" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      aria-label={tr(lang, "dlgHotkeyLabel")}
                      className="input"
                      value={
                        recorder.recording && recordingComboId === null
                          ? recorder.preview
                            ? `${tr(lang, "dlgRecordingPrefix")} ${recorder.preview}`
                            : tr(lang, "dlgRecordingPrompt")
                          : selectedMapping.target.keys
                      }
                      readOnly={recorder.recording && recordingComboId === null}
                      onChange={(e) =>
                        updateMapping(selectedBtn, {
                          kind: "hotkey",
                          keys: e.target.value,
                          holdKey:
                            selectedMapping.target.kind === "hotkey"
                              ? Boolean(selectedMapping.target.holdKey)
                              : false,
                        })
                      }
                    />
                    <button
                      type="button"
                      className={recorder.recording && recordingComboId === null ? "btn-danger" : "btn-secondary"}
                      style={{ whiteSpace: "nowrap" }}
                      onClick={() => {
                        if (recordingComboId !== null) {
                          setRecordingComboId(null);
                          recorder.stop();
                          recorder.start();
                        } else {
                          recorder.toggle();
                        }
                      }}
                    >
                      {recorder.recording && recordingComboId === null ? tr(lang, "dlgCancel") : tr(lang, "dlgRecord")}
                    </button>
                  </div>
                  <label
                    title={tr(lang, "ctrlHoldKeyHint")}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                      fontSize: "0.78rem",
                      color: "var(--text-secondary)",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(selectedMapping.target.holdKey)}
                      onChange={(e) =>
                        updateMapping(selectedBtn, {
                          kind: "hotkey",
                          keys:
                            selectedMapping.target.kind === "hotkey"
                              ? selectedMapping.target.keys
                              : "",
                          holdKey: e.target.checked,
                        })
                      }
                    />
                    <span>{tr(lang, "ctrlHoldKeyLabel")}</span>
                  </label>
                  {recorder.error && (
                    <span style={{ fontSize: "0.75rem", color: "var(--danger)" }}>
                      {recorder.error}
                    </span>
                  )}
                </div>
              )}

              {!isWheelTrigger && selectedMapping.target.kind === "system" && (
                <select
                  className="select"
                  value={selectedMapping.target.command}
                  onChange={(e) =>
                    updateMapping(selectedBtn, {
                      kind: "system",
                      command: e.target.value as SystemCommand,
                    })
                  }
                >
                  {(Object.keys(SYSTEM_COMMAND_LABELS) as SystemCommand[]).map((cmd) => (
                    <option key={cmd} value={cmd}>
                      {getSystemCommandLabel(cmd, lang)}
                    </option>
                  ))}
                </select>
              )}

              {!isWheelTrigger && selectedMapping.target.kind === "action" && (() => {
                const matchedPreset = config.presets.find(
                  (p) =>
                    selectedMapping.target.kind === "action" &&
                    JSON.stringify(p.action) === JSON.stringify(selectedMapping.target.action)
                );
                return (
                  <button
                    type="button"
                    className="ctrl-preset-trigger"
                    aria-expanded={presetPickerOpen}
                    aria-label={tr(lang, "ctrlOptAction")}
                    onClick={() => setPresetPickerOpen((open) => !open)}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                      <SlotIcon
                        name={matchedPreset?.icon ?? "Zap"}
                        customIconDataUrl={matchedPreset?.customIconDataUrl}
                        size={18}
                      />
                      <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {matchedPreset?.label ?? tr(lang, "ctrlOptAction")}
                      </span>
                    </span>
                    <ChevronDown
                      size={15}
                      style={{
                        flexShrink: 0,
                        opacity: 0.65,
                        transform: presetPickerOpen ? "rotate(180deg)" : "none",
                        transition: "transform 160ms ease",
                      }}
                    />
                  </button>
                );
              })()}

              {!isWheelTrigger &&
                (selectedMapping.target.kind === "precisionSlow" ||
                  selectedMapping.target.kind === "speedBoost") && (
                  <span className="helper-text">{tr(lang, "ctrlHelperModifier")}</span>
                )}

              {!isWheelTrigger && selectedMapping.target.kind === "volumeDial" && (
                <span className="helper-text">{tr(lang, "ctrlHelperVolume")}</span>
              )}

              {!isWheelTrigger && selectedMapping.target.kind === "virtualKeyboard" && (
                <span className="helper-text">{tr(lang, "ctrlHelperKeyboard")}</span>
              )}

              {!isWheelTrigger &&
                (selectedMapping.target.kind === "mouseLeft" ||
                  selectedMapping.target.kind === "mouseRight" ||
                  selectedMapping.target.kind === "mouseMiddle") && (
                  <span className="helper-text">{tr(lang, "ctrlHelperMouse")}</span>
                )}

              {!isWheelTrigger && selectedMapping.target.kind === "none" && (
                <span className="helper-text">{tr(lang, "ctrlHelperNone")}</span>
              )}
            </div>

            {/* Expandable Searchable A-Z Icon Preset Picker for Favorite Preset */}
            {!isWheelTrigger && selectedMapping.target.kind === "action" && presetPickerOpen && (
              <div className="routine-picker-box" style={{ gridColumn: "1 / -1", marginTop: 4 }}>
                <div className="routine-picker-bar">
                  <div style={{ position: "relative", flex: 1, minWidth: 160 }}>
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
                      aria-label={tr(lang, "wheelSearchPresets")}
                      className="input"
                      style={{ padding: "6px 8px 6px 28px", fontSize: "0.78rem" }}
                      value={presetSearch}
                      placeholder={tr(lang, "wheelSearchPresets")}
                      onChange={(e) => setPresetSearch(e.target.value)}
                    />
                  </div>
                  <div className="filter-strip">
                    {(() => {
                      const groups = getResolvedLibraryGroups(
                        config.presetGroups,
                        config.customPresetGroups,
                        config.presets
                      );
                      return (
                        <>
                          <button
                            type="button"
                            className={`filter-pill ${presetGroup === "all" ? "active" : ""}`}
                            onClick={() => setPresetGroup("all")}
                          >
                            {tr(lang, "wheelFilterAll")}
                          </button>
                          {groups.map((g) => (
                            <button
                              key={g.id}
                              type="button"
                              className={`filter-pill ${presetGroup === g.id ? "active" : ""}`}
                              onClick={() => setPresetGroup(g.id)}
                            >
                              {getPresetGroupLabel(g.id, lang, groups)}
                            </button>
                          ))}
                        </>
                      );
                    })()}
                  </div>
                </div>

                <div className="routine-picker-grid wide">
                  {filteredPresets.length === 0 ? (
                    <span className="helper-text" style={{ gridColumn: "1 / -1", padding: 6 }}>
                      {tr(lang, "wheelNoPresetMatch")}
                    </span>
                  ) : (
                    filteredPresets.map((p) => {
                      const isCurrent =
                        selectedMapping.target.kind === "action" &&
                        JSON.stringify(p.action) === JSON.stringify(selectedMapping.target.action);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={`routine-pick-chip ${isCurrent ? "active" : ""}`}
                          title={p.subtitle || p.label}
                          onClick={() => {
                            updateMapping(selectedBtn, {
                              kind: "action",
                              action: structuredClone(p.action),
                            });
                            setPresetPickerOpen(false);
                          }}
                        >
                          <SlotIcon
                            name={p.icon}
                            customIconDataUrl={p.customIconDataUrl}
                            size={18}
                          />
                          <span className="routine-pick-label">{p.label}</span>
                          {isCurrent && (
                            <Check size={14} style={{ marginLeft: "auto", color: "var(--accent)", flexShrink: 0 }} />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Custom Two-Button Gamepad Combos */}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <span>{tr(lang, "ctrlCombosHeading")}</span>
            <div style={{ fontSize: "0.8125rem", color: "var(--text-secondary)", fontWeight: 400, marginTop: 2 }}>
              {tr(lang, "ctrlCombosHint")}
            </div>
          </div>
          <button type="button" className="btn-secondary" onClick={addCombo}>
            <Plus size={14} />
            {tr(lang, "ctrlCombosAdd")}
          </button>
        </div>

        {combos.length === 0 ? (
          <div className="combo-empty-state">{tr(lang, "ctrlCombosEmpty")}</div>
        ) : (
          <div className="combo-list">
            {combos.map((combo, idx) => {
              const usesWheelTrigger =
                combo.modifier === config.wheel.triggerButton ||
                combo.button === config.wheel.triggerButton;
              const isDuplicate = combos.some(
                (other, otherIdx) =>
                  otherIdx !== idx &&
                  other.modifier === combo.modifier &&
                  other.button === combo.button
              );
              const isRecordingThis = recorder.recording && recordingComboId === combo.id;
              const isPickerOpen = openComboPickerId === combo.id;
              const matchedPreset =
                combo.target.kind === "action"
                  ? config.presets.find(
                      (p) =>
                        combo.target.kind === "action" &&
                        JSON.stringify(p.action) === JSON.stringify(combo.target.action)
                    )
                  : undefined;

              return (
                <div key={combo.id} className="combo-card">
                  <div className="combo-row">
                    <div className="combo-keys-group">
                      <select
                        className="select combo-btn-select"
                        aria-label={`${tr(lang, "ctrlComboHold")} ${idx + 1}`}
                        value={combo.modifier}
                        onChange={(e) =>
                          patchCombo(combo.id, { modifier: e.target.value as GamepadButton })
                        }
                      >
                        {ALL_GAMEPAD_BUTTONS.map((b) => (
                          <option key={b} value={b}>
                            {getButtonLabel(b, lang)}
                          </option>
                        ))}
                      </select>
                      <span className="combo-op">+</span>
                      <select
                        className="select combo-btn-select"
                        aria-label={`${tr(lang, "ctrlComboPress")} ${idx + 1}`}
                        value={combo.button}
                        onChange={(e) =>
                          patchCombo(combo.id, { button: e.target.value as GamepadButton })
                        }
                      >
                        {ALL_GAMEPAD_BUTTONS.map((b) => (
                          <option key={b} value={b}>
                            {getButtonLabel(b, lang)}
                          </option>
                        ))}
                      </select>
                      <ArrowRight size={14} className="combo-arrow" />
                    </div>

                    <select
                      className="select combo-kind-select"
                      aria-label={`${tr(lang, "ctrlComboAction")} ${idx + 1}`}
                      value={combo.target.kind}
                      onChange={(e) =>
                        changeComboTargetKind(combo.id, e.target.value as BindingTarget["kind"])
                      }
                    >
                      {sortedPresets.length > 0 && (
                        <option value="action">{tr(lang, "ctrlOptAction")}</option>
                      )}
                      <option value="hotkey">{tr(lang, "ctrlOptHotkey")}</option>
                      <option value="system">{tr(lang, "ctrlOptSystem")}</option>
                      <option value="volumeDial">{tr(lang, "ctrlOptVolumeDial")}</option>
                      <option value="virtualKeyboard">{tr(lang, "ctrlOptKeyboard")}</option>
                    </select>

                    <div className="combo-detail">
                      {combo.target.kind === "system" && (
                        <select
                          className="select"
                          aria-label={`${tr(lang, "ctrlOptSystem")} ${idx + 1}`}
                          value={combo.target.command}
                          onChange={(e) =>
                            patchCombo(combo.id, {
                              target: { kind: "system", command: e.target.value as SystemCommand },
                            })
                          }
                        >
                          {(Object.keys(SYSTEM_COMMAND_LABELS) as SystemCommand[]).map((cmd) => (
                            <option key={cmd} value={cmd}>
                              {getSystemCommandLabel(cmd, lang)}
                            </option>
                          ))}
                        </select>
                      )}

                      {combo.target.kind === "hotkey" && (
                        <div style={{ display: "flex", gap: 6 }}>
                          <input
                            aria-label={`${tr(lang, "dlgHotkeyLabel")} ${idx + 1}`}
                            className="input"
                            value={
                              isRecordingThis
                                ? recorder.preview
                                  ? `${tr(lang, "dlgRecordingPrefix")} ${recorder.preview}`
                                  : tr(lang, "dlgRecordingPrompt")
                                : combo.target.keys
                            }
                            readOnly={isRecordingThis}
                            onChange={(e) =>
                              patchCombo(combo.id, {
                                target: { kind: "hotkey", keys: e.target.value, holdKey: false },
                              })
                            }
                          />
                          <button
                            type="button"
                            className={isRecordingThis ? "btn-danger" : "btn-secondary"}
                            style={{ whiteSpace: "nowrap" }}
                            onClick={() => {
                              if (isRecordingThis) {
                                recorder.stop();
                                setRecordingComboId(null);
                              } else {
                                recorder.stop();
                                setRecordingComboId(combo.id);
                                recorder.start();
                              }
                            }}
                          >
                            {isRecordingThis ? tr(lang, "dlgCancel") : tr(lang, "dlgRecord")}
                          </button>
                        </div>
                      )}

                      {combo.target.kind === "action" && (
                        <button
                          type="button"
                          className="ctrl-preset-trigger"
                          aria-expanded={isPickerOpen}
                          onClick={() => {
                            setOpenComboPickerId(isPickerOpen ? null : combo.id);
                            setComboPresetSearch("");
                            setComboPresetGroup("all");
                          }}
                        >
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                            <SlotIcon
                              name={matchedPreset?.icon ?? "Zap"}
                              customIconDataUrl={matchedPreset?.customIconDataUrl}
                              size={17}
                            />
                            <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {matchedPreset?.label ?? tr(lang, "ctrlOptAction")}
                            </span>
                          </span>
                          <ChevronDown
                            size={15}
                            style={{
                              flexShrink: 0,
                              opacity: 0.65,
                              transform: isPickerOpen ? "rotate(180deg)" : "none",
                              transition: "transform 160ms ease",
                            }}
                          />
                        </button>
                      )}

                      {combo.target.kind === "volumeDial" && (
                        <span className="helper-text">{tr(lang, "ctrlOptVolumeDial")}</span>
                      )}

                      {combo.target.kind === "virtualKeyboard" && (
                        <span className="helper-text">{tr(lang, "ctrlOptKeyboard")}</span>
                      )}
                    </div>

                    <button
                      type="button"
                      className="btn-icon-subtle danger"
                      title={tr(lang, "ctrlComboDelete")}
                      aria-label={tr(lang, "ctrlComboDelete")}
                      onClick={() => removeCombo(combo.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>

                  {(usesWheelTrigger || isDuplicate) && (
                    <div className="combo-warn">
                      {usesWheelTrigger
                        ? tr(lang, "ctrlComboWheelTriggerWarn")
                        : tr(lang, "ctrlComboDuplicateWarn")}
                    </div>
                  )}

                  {combo.target.kind === "action" && isPickerOpen && (
                    <div className="routine-picker-box" style={{ marginTop: 10 }}>
                      <div className="routine-picker-bar">
                        <div style={{ position: "relative", flex: 1, minWidth: 160 }}>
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
                            aria-label={tr(lang, "wheelSearchPresets")}
                            className="input"
                            style={{ padding: "6px 8px 6px 28px", fontSize: "0.78rem" }}
                            value={comboPresetSearch}
                            placeholder={tr(lang, "wheelSearchPresets")}
                            onChange={(e) => setComboPresetSearch(e.target.value)}
                          />
                        </div>
                        <div className="filter-strip">
                          {(() => {
                            const groups = getResolvedLibraryGroups(
                              config.presetGroups,
                              config.customPresetGroups,
                              config.presets
                            );
                            return (
                              <>
                                <button
                                  type="button"
                                  className={`filter-pill ${comboPresetGroup === "all" ? "active" : ""}`}
                                  onClick={() => setComboPresetGroup("all")}
                                >
                                  {tr(lang, "wheelFilterAll")}
                                </button>
                                {groups.map((g) => (
                                  <button
                                    key={g.id}
                                    type="button"
                                    className={`filter-pill ${comboPresetGroup === g.id ? "active" : ""}`}
                                    onClick={() => setComboPresetGroup(g.id)}
                                  >
                                    {getPresetGroupLabel(g.id, lang, groups)}
                                  </button>
                                ))}
                              </>
                            );
                          })()}
                        </div>
                      </div>

                      <div className="routine-picker-grid wide">
                        {filteredComboPresets.length === 0 ? (
                          <span className="helper-text" style={{ gridColumn: "1 / -1", padding: 6 }}>
                            {tr(lang, "wheelNoPresetMatch")}
                          </span>
                        ) : (
                          filteredComboPresets.map((p) => {
                            const isCurrent =
                              combo.target.kind === "action" &&
                              JSON.stringify(p.action) === JSON.stringify(combo.target.action);
                            return (
                              <button
                                key={p.id}
                                type="button"
                                className={`routine-pick-chip ${isCurrent ? "active" : ""}`}
                                title={p.subtitle || p.label}
                                onClick={() => {
                                  patchCombo(combo.id, {
                                    target: {
                                      kind: "action",
                                      action: structuredClone(p.action),
                                    },
                                  });
                                  setOpenComboPickerId(null);
                                }}
                              >
                                <SlotIcon
                                  name={p.icon}
                                  customIconDataUrl={p.customIconDataUrl}
                                  size={18}
                                />
                                <span className="routine-pick-label">{p.label}</span>
                                {isCurrent && (
                                  <Check size={14} style={{ marginLeft: "auto", color: "var(--accent)", flexShrink: 0 }} />
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Mouse & Scroll Tuning */}
      <section className="panel">
        <div className="panel-heading">
          <span>{tr(lang, "ctrlStickHeading")}</span>
        </div>

        <div className="form-grid">
          <div className="field">
            <label>{tr(lang, "ctrlCursorSpeed")}</label>
            <div className="range-row">
              <input
                type="range"
                min={5}
                max={40}
                step={0.5}
                value={config.mouse.cursorSpeed}
                onChange={(e) => updateMouse({ cursorSpeed: Number(e.target.value) })}
              />
              <span className="range-val">{config.mouse.cursorSpeed.toFixed(1)}</span>
            </div>
          </div>

          <div className="field">
            <label>{tr(lang, "ctrlAccelCurve")}</label>
            <div className="range-row">
              <input
                type="range"
                min={1}
                max={3.2}
                step={0.1}
                value={config.mouse.accelerationCurve}
                onChange={(e) => updateMouse({ accelerationCurve: Number(e.target.value) })}
              />
              <span className="range-val">{config.mouse.accelerationCurve.toFixed(1)}x</span>
            </div>
          </div>

          <div className="field">
            <label>{tr(lang, "ctrlDeadzone")}</label>
            <div className="range-row">
              <input
                type="range"
                min={0.08}
                max={0.38}
                step={0.01}
                value={config.mouse.deadzone}
                onChange={(e) => updateMouse({ deadzone: Number(e.target.value) })}
              />
              <span className="range-val">{Math.round(config.mouse.deadzone * 100)}%</span>
            </div>
          </div>

          <div className="field">
            <label>{tr(lang, "ctrlScrollSpeed")}</label>
            <div className="range-row">
              <input
                type="range"
                min={4}
                max={34}
                step={1}
                value={config.mouse.scrollSpeed}
                onChange={(e) => updateMouse({ scrollSpeed: Number(e.target.value) })}
              />
              <span className="range-val">{config.mouse.scrollSpeed}</span>
            </div>
          </div>

          <div className="field">
            <label>{tr(lang, "ctrlPrecisionMult")}</label>
            <div className="range-row">
              <input
                type="range"
                min={0.15}
                max={0.75}
                step={0.05}
                value={config.mouse.precisionMultiplier}
                onChange={(e) => updateMouse({ precisionMultiplier: Number(e.target.value) })}
              />
              <span className="range-val">{Math.round(config.mouse.precisionMultiplier * 100)}%</span>
            </div>
          </div>

          <div className="field">
            <label>{tr(lang, "ctrlBoostMult")}</label>
            <div className="range-row">
              <input
                type="range"
                min={1.2}
                max={3.5}
                step={0.1}
                value={config.mouse.boostMultiplier}
                onChange={(e) => updateMouse({ boostMultiplier: Number(e.target.value) })}
              />
              <span className="range-val">{config.mouse.boostMultiplier.toFixed(1)}x</span>
            </div>
          </div>
        </div>

        <div className="toggle-row" style={{ marginTop: 10 }}>
          <div>
            <div className="toggle-title">{tr(lang, "ctrlInvertScrollTitle")}</div>
            <div className="toggle-desc">{tr(lang, "ctrlInvertScrollDesc")}</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={config.mouse.invertScrollY}
            className={`switch ${config.mouse.invertScrollY ? "on" : ""}`}
            onClick={() => updateMouse({ invertScrollY: !config.mouse.invertScrollY })}
          >
            <span className="switch-knob" />
          </button>
        </div>
      </section>
    </div>
  );
};
