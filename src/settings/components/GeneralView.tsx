import React, { useRef } from "react";
import { Download, RotateCcw, Upload } from "lucide-react";
import { getButtonLabel, tr } from "../../shared/i18n";
import { api } from "../../shared/tauriApi";
import { useHotkeyRecorder } from "../../shared/useHotkeyRecorder";
import {
  type AppConfig,
  type AppLanguage,
  type DpadWheelMode,
  type GamepadButton,
  type OverlayTheme,
  type UiTheme,
  type WheelStickMode,
  type WheelTriggerMode,
} from "../../shared/types";

interface GeneralViewProps {
  config: AppConfig;
  onChangeConfig: (next: AppConfig) => void;
  onExportJson: () => Promise<string>;
  onImportJson: (raw: string) => Promise<void>;
  onResetDefaults: () => Promise<void>;
}

const TRIGGER_CHOICES: GamepadButton[] = [
  "start",
  "back",
  "lb",
  "rb",
  "lt",
  "rt",
  "l3",
  "r3",
  "a",
  "b",
  "x",
  "y",
  "dpadUp",
  "dpadDown",
  "dpadLeft",
  "dpadRight",
];

export const GeneralView: React.FC<GeneralViewProps> = ({
  config,
  onChangeConfig,
  onExportJson,
  onImportJson,
  onResetDefaults,
}) => {
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const configRef = useRef(config);
  configRef.current = config;

  const lang = config.general.language;

  const updateGeneral = (patch: Partial<AppConfig["general"]>) => {
    const latest = configRef.current;
    onChangeConfig({
      ...latest,
      general: { ...latest.general, ...patch },
    });
  };

  const hotkeyRecorder = useHotkeyRecorder(
    (captured) => {
      updateGeneral({ globalWheelHotkey: captured });
    },
    { allowMouse: true }
  );

  const updateWheel = (patch: Partial<AppConfig["wheel"]>) => {
    onChangeConfig({
      ...config,
      wheel: { ...config.wheel, ...patch },
    });
  };

  const handleExport = async () => {
    const raw = await onExportJson();
    if (!raw) return;
    await api.saveJsonFile(
      "padwheel-config.json",
      tr(lang, "genExportJson"),
      raw
    );
  };

  const handleImportClick = async () => {
    const raw = await api.openJsonFile(tr(lang, "genImportJson"));
    if (raw !== null) {
      await onImportJson(raw);
      return;
    }
    if (typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window)) {
      importFileRef.current?.click();
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* Radial Wheel Trigger Behavior */}
      <section className="panel">
        <div className="panel-heading">
          <span>{tr(lang, "genWheelHeading")}</span>
        </div>

        <div className="form-grid">
          <div className="field">
            <label>{tr(lang, "genTriggerBtn")}</label>
            <select
              className="select"
              value={config.wheel.triggerButton}
              onChange={(e) =>
                updateWheel({ triggerButton: e.target.value as GamepadButton })
              }
            >
              {TRIGGER_CHOICES.map((btn) => (
                <option key={btn} value={btn}>
                  {getButtonLabel(btn, lang)}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>{tr(lang, "genTriggerMode")}</label>
            <select
              className="select"
              value={config.wheel.triggerMode}
              onChange={(e) =>
                updateWheel({ triggerMode: e.target.value as WheelTriggerMode })
              }
            >
              <option value="toggle">{tr(lang, "genTriggerToggle")}</option>
              <option value="holdRelease">{tr(lang, "genTriggerHold")}</option>
            </select>
          </div>

          <div className="field">
            <label>{tr(lang, "genStickMode")}</label>
            <select
              className="select"
              value={config.wheel.stickMode ?? "both"}
              onChange={(e) =>
                updateWheel({ stickMode: e.target.value as WheelStickMode })
              }
            >
              <option value="both">{tr(lang, "genStickBoth")}</option>
              <option value="left">{tr(lang, "genStickLeft")}</option>
              <option value="right">{tr(lang, "genStickRight")}</option>
            </select>
          </div>

          <div className="field">
            <label>{tr(lang, "genDpadMode")}</label>
            <select
              className="select"
              value={config.wheel.dpadMode}
              onChange={(e) => updateWheel({ dpadMode: e.target.value as DpadWheelMode })}
            >
              <option value="eightWay">{tr(lang, "genDpad8Way")}</option>
              <option value="cycleLeftRight">{tr(lang, "genDpadCycle")}</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="gen-global-hotkey">{tr(lang, "genGlobalHotkey")}</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                id="gen-global-hotkey"
                className="input"
                readOnly={hotkeyRecorder.recording}
                value={
                  hotkeyRecorder.recording
                    ? hotkeyRecorder.preview
                      ? `${tr(lang, "dlgRecordingPrefix")} ${hotkeyRecorder.preview}`
                      : tr(lang, "dlgRecordingPrompt")
                    : config.general.globalWheelHotkey
                }
                placeholder="Ctrl+Alt+Space / Mouse4"
                onChange={(e) => updateGeneral({ globalWheelHotkey: e.target.value })}
              />
              <button
                type="button"
                className={hotkeyRecorder.recording ? "btn-danger" : "btn-secondary"}
                style={{ whiteSpace: "nowrap" }}
                onClick={() => hotkeyRecorder.toggle()}
              >
                {hotkeyRecorder.recording ? tr(lang, "dlgCancel") : tr(lang, "dlgRecord")}
              </button>
            </div>
            {hotkeyRecorder.error && (
              <span style={{ fontSize: "0.75rem", color: "var(--danger)" }}>
                {hotkeyRecorder.error}
              </span>
            )}
          </div>

          <div className="field">
            <label>{tr(lang, "genLanguageLabel")}</label>
            <div className="segmented" style={{ alignSelf: "flex-start" }}>
              {(
                [
                  ["id", "Bahasa Indonesia"],
                  ["en", "English"],
                ] as Array<[AppLanguage, string]>
              ).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  className={config.general.language === code ? "active" : ""}
                  onClick={() => updateGeneral({ language: code })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="field full">
            <label>{tr(lang, "genUiThemeLabel")}</label>
            <div className="segmented" style={{ alignSelf: "flex-start" }}>
              {(
                [
                  ["light", tr(lang, "genUiThemeLight")],
                  ["dark", tr(lang, "genUiThemeDark")],
                ] as Array<[UiTheme, string]>
              ).map(([theme, label]) => (
                <button
                  key={theme}
                  type="button"
                  className={(config.general.uiTheme ?? "light") === theme ? "active" : ""}
                  onClick={() => updateGeneral({ uiTheme: theme })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="field full">
            <label>{tr(lang, "genOverlayThemeLabel")}</label>
            <div className="segmented" style={{ alignSelf: "flex-start" }}>
              {(
                [
                  ["graphite", tr(lang, "genThemeGraphiteOpt")],
                  ["light", tr(lang, "genThemeLightOpt")],
                ] as Array<[OverlayTheme, string]>
              ).map(([theme, label]) => (
                <button
                  key={theme}
                  type="button"
                  className={config.general.overlayTheme === theme ? "active" : ""}
                  onClick={() => updateGeneral({ overlayTheme: theme })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="field full">
            <label htmlFor="gen-wheel-opacity">
              {tr(lang, "genWheelOpacityLabel")}{" "}
              <span style={{ fontWeight: 500, color: "var(--text-secondary)" }}>
                ({tr(lang, "genWheelOpacityHint")})
              </span>
            </label>
            <div className="range-row">
              <input
                id="gen-wheel-opacity"
                type="range"
                min={0.25}
                max={0.95}
                step={0.05}
                value={config.general.wheelOpacity ?? 0.68}
                onChange={(e) => updateGeneral({ wheelOpacity: Number(e.target.value) })}
              />
              <span className="range-val">
                {Math.round((config.general.wheelOpacity ?? 0.68) * 100)}%
              </span>
            </div>
          </div>

          <div className="field full">
            <label htmlFor="gen-wheel-scale">
              {tr(lang, "genWheelScaleLabel")}{" "}
              <span style={{ fontWeight: 500, color: "var(--text-secondary)" }}>
                ({tr(lang, "genWheelScaleHint")})
              </span>
            </label>
            <div className="range-row">
              <input
                id="gen-wheel-scale"
                type="range"
                min={0.65}
                max={1.15}
                step={0.05}
                value={config.general.wheelScale ?? 1.0}
                onChange={(e) => updateGeneral({ wheelScale: Number(e.target.value) })}
              />
              <span className="range-val">
                {Math.round((config.general.wheelScale ?? 1.0) * 100)}%
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Feedback & Windows Behavior */}
      <section className="panel">
        <div className="panel-heading">
          <span>{tr(lang, "genWinHeading")}</span>
        </div>

        <div className="toggle-row">
          <div>
            <div className="toggle-title">{tr(lang, "genAutoPauseTitle")}</div>
            <div className="toggle-desc">{tr(lang, "genAutoPauseDesc")}</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={config.general.autoPauseFullscreen}
            className={`switch ${config.general.autoPauseFullscreen ? "on" : ""}`}
            onClick={() =>
              updateGeneral({ autoPauseFullscreen: !config.general.autoPauseFullscreen })
            }
          >
            <span className="switch-knob" />
          </button>
        </div>

        <div className="toggle-row">
          <div>
            <div className="toggle-title">{tr(lang, "genAutostartTitle")}</div>
            <div className="toggle-desc">{tr(lang, "genAutostartDesc")}</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={config.general.startWithWindows}
            className={`switch ${config.general.startWithWindows ? "on" : ""}`}
            onClick={() => updateGeneral({ startWithWindows: !config.general.startWithWindows })}
          >
            <span className="switch-knob" />
          </button>
        </div>

        <div className="toggle-row">
          <div>
            <div className="toggle-title">{tr(lang, "genMinimizedTitle")}</div>
            <div className="toggle-desc">{tr(lang, "genMinimizedDesc")}</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={config.general.startMinimized}
            className={`switch ${config.general.startMinimized ? "on" : ""}`}
            onClick={() => updateGeneral({ startMinimized: !config.general.startMinimized })}
          >
            <span className="switch-knob" />
          </button>
        </div>

        <div className="toggle-row">
          <div>
            <div className="toggle-title">{tr(lang, "genRumbleTitle")}</div>
            <div className="toggle-desc">{tr(lang, "genRumbleDesc")}</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={config.general.enableRumble}
            className={`switch ${config.general.enableRumble ? "on" : ""}`}
            onClick={() => updateGeneral({ enableRumble: !config.general.enableRumble })}
          >
            <span className="switch-knob" />
          </button>
        </div>

        <div className="toggle-row">
          <div>
            <div className="toggle-title">{tr(lang, "genSoundTitle")}</div>
            <div className="toggle-desc">{tr(lang, "genSoundDesc")}</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={config.general.enableSound}
            className={`switch ${config.general.enableSound ? "on" : ""}`}
            onClick={() => updateGeneral({ enableSound: !config.general.enableSound })}
          >
            <span className="switch-knob" />
          </button>
        </div>

        {config.general.enableSound && (
          <div className="field" style={{ marginTop: 12 }}>
            <label>{tr(lang, "genSoundVolume")}</label>
            <div className="range-row">
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={config.general.soundVolume}
                onChange={(e) => updateGeneral({ soundVolume: Number(e.target.value) })}
              />
              <span className="range-val">{Math.round(config.general.soundVolume * 100)}%</span>
            </div>
          </div>
        )}
      </section>

      {/* Backup & Reset */}
      <section className="panel">
        <div className="panel-heading">
          <span>{tr(lang, "genBackupHeading")}</span>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input
            ref={importFileRef}
            type="file"
            accept=".json,application/json"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) {
                void f.text().then((txt) => onImportJson(txt));
              }
            }}
          />
          <button type="button" className="btn-secondary" onClick={() => void handleExport()}>
            <Upload size={15} />
            {tr(lang, "genExportJson")}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void handleImportClick()}
          >
            <Download size={15} />
            {tr(lang, "genImportJson")}
          </button>
          <button type="button" className="btn-danger" onClick={() => void onResetDefaults()}>
            <RotateCcw size={15} />
            {tr(lang, "genResetDefaults")}
          </button>
        </div>
      </section>
    </div>
  );
};
