import React from "react";
import { Disc3, Keyboard, PauseCircle, PlayCircle, Vibrate, Volume2 } from "lucide-react";
import { tr } from "../../shared/i18n";
import type { AppConfig, GamepadSnapshot, RuntimeStatus } from "../../shared/types";
import { XboxDiagram } from "./XboxDiagram";

interface DashboardViewProps {
  config: AppConfig;
  status: RuntimeStatus;
  telemetry: GamepadSnapshot;
  onOpenWheel: () => void;
  onOpenKeyboard: () => void;
  onOpenVolumeDial: () => void;
  onToggleGameMode: () => void;
  onTestRumble: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  config,
  status,
  telemetry,
  onOpenWheel,
  onOpenKeyboard,
  onOpenVolumeDial,
  onToggleGameMode,
  onTestRumble,
}) => {
  const lang = config.general.language;
  const isPaused =
    status.mode === "gamePausedManual" || status.mode === "gamePausedAuto";
  const hotkeyTokens = config.general.globalWheelHotkey
    .split("+")
    .map((k) => k.trim())
    .filter(Boolean);

  const modeLabel =
    status.mode === "desktop"
      ? tr(lang, "dashModeDesktop")
      : status.mode === "wheelOpen"
        ? tr(lang, "dashModeWheel")
        : status.mode === "keyboardOpen"
          ? tr(lang, "dashModeKeyboard")
          : status.mode === "volumeDialOpen"
            ? tr(lang, "dashModeVolume")
            : status.mode === "gamePausedAuto"
              ? tr(lang, "dashModeAutoPause")
              : tr(lang, "dashModeManualPause");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="dashboard-grid">
        {/* Live Sculpted Xbox Monitor */}
        <section className="panel">
          <div className="panel-heading">
            <span>{tr(lang, "dashMonitorTitle")}</span>
            <span
              style={{
                fontSize: "0.8125rem",
                color: telemetry.connected ? "var(--success)" : "var(--text-secondary)",
                fontWeight: 600,
              }}
            >
              {telemetry.connected
                ? `XInput #${(telemetry.controllerIndex ?? 0) + 1} ${tr(lang, "dashConnectedSuffix")}`
                : tr(lang, "dashStandbyHint")}
            </span>
          </div>

          <XboxDiagram config={config} telemetry={telemetry} interactive={false} />

          <p className="helper-text" style={{ textAlign: "center", marginTop: 8 }}>
            {tr(lang, "dashControlsSummary")}
          </p>
        </section>

        {/* Status & Controls */}
        <section className="panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="panel-heading" style={{ marginBottom: 4 }}>
            <span>{tr(lang, "dashQuickTitle")}</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="status-row">
              <span>{tr(lang, "dashOpMode")}</span>
              <span className={`status-value ${isPaused ? "paused" : "online"}`}>{modeLabel}</span>
            </div>
            <div className="status-row">
              <span>{tr(lang, "dashWheelTrigger")}</span>
              <span className="status-value">
                {config.wheel.triggerButton.toUpperCase()} / {config.general.globalWheelHotkey}
              </span>
            </div>
            <div className="status-row">
              <span>{tr(lang, "dashOverlayTheme")}</span>
              <span className="status-value">
                {config.general.overlayTheme === "graphite"
                  ? tr(lang, "dashThemeGraphite")
                  : tr(lang, "dashThemeLight")}
              </span>
            </div>
            <div className="status-row">
              <span>{tr(lang, "dashPresetCollection")}</span>
              <span className="status-value">
                {config.presets.length} {tr(lang, "dashPresetsLabel")} ·{" "}
                {config.wheel.categories.length} {tr(lang, "dashCategoriesLabel")}
              </span>
            </div>
            <div className="status-row">
              <span>{tr(lang, "dashAutoPause")}</span>
              <span className="status-value">
                {config.general.autoPauseFullscreen
                  ? tr(lang, "dashActive")
                  : tr(lang, "dashInactive")}
              </span>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: "auto" }}>
            <button type="button" className="btn-primary" onClick={onOpenWheel}>
              <Disc3 size={16} />
              {tr(lang, "dashShowWheel")}
            </button>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <button type="button" className="btn-secondary" onClick={onOpenKeyboard}>
                <Keyboard size={15} />
                {tr(lang, "dashKeyboardBtn")}
              </button>
              <button type="button" className="btn-secondary" onClick={onOpenVolumeDial}>
                <Volume2 size={15} />
                {tr(lang, "dashVolumeBtn")}
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <button type="button" className="btn-secondary" onClick={onToggleGameMode}>
                {isPaused ? <PlayCircle size={15} /> : <PauseCircle size={15} />}
                {isPaused ? tr(lang, "dashResumeDesktop") : tr(lang, "dashPauseGame")}
              </button>
              <button type="button" className="btn-secondary" onClick={onTestRumble}>
                <Vibrate size={15} />
                {tr(lang, "dashTestRumble")}
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Keyboard & Mouse Quick Reference (shows live Global Wheel Hotkey for gamepad-free use) */}
      <section className="panel" aria-label={tr(lang, "dashKbGuideTitle")}>
        <div className="panel-heading" style={{ marginBottom: 12 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Keyboard size={16} />
            {tr(lang, "dashKbGuideTitle")}
          </span>
          <span className="about-tech-pill">{tr(lang, "dashKbGuideBadge")}</span>
        </div>

        <div className="kb-guide-grid">
          <div className="kb-guide-card highlight">
            <div className="kb-guide-label">{tr(lang, "dashKbOpenWheel")}</div>
            <div className="kbd-combo">
              {hotkeyTokens.length > 0 ? (
                hotkeyTokens.map((tok, i) => (
                  <React.Fragment key={`${tok}-${i}`}>
                    {i > 0 && <span className="kbd-plus">+</span>}
                    <kbd className="kbd-cap accent">{tok}</kbd>
                  </React.Fragment>
                ))
              ) : (
                <span className="helper-text">{tr(lang, "dashKbUnset")}</span>
              )}
            </div>
          </div>

          <div className="kb-guide-card">
            <div className="kb-guide-label">{tr(lang, "dashKbPickRun")}</div>
            <div className="kbd-combo">
              <kbd className="kbd-cap">{tr(lang, "dashKbMouseHint")}</kbd>
              <span className="kbd-sep">/</span>
              <kbd className="kbd-cap">←</kbd>
              <kbd className="kbd-cap">→</kbd>
              <kbd className="kbd-cap">Enter</kbd>
            </div>
          </div>

          <div className="kb-guide-card">
            <div className="kb-guide-label">{tr(lang, "dashKbSwitchCat")}</div>
            <div className="kbd-combo">
              <kbd className="kbd-cap">Scroll</kbd>
              <span className="kbd-sep">/</span>
              <kbd className="kbd-cap">Tab</kbd>
            </div>
          </div>

          <div className="kb-guide-card">
            <div className="kb-guide-label">{tr(lang, "dashKbClose")}</div>
            <div className="kbd-combo">
              <kbd className="kbd-cap">Esc</kbd>
              <span className="kbd-sep">/</span>
              <kbd className="kbd-cap">{tr(lang, "dashKbClickOut")}</kbd>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
