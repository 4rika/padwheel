import React, { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { tr } from "../../shared/i18n";
import { api } from "../../shared/tauriApi";
import type { ActionConfig, AppLanguage, AutoLoginConfig, WebStep } from "../../shared/types";

type WebFlowAction = Extract<ActionConfig, { type: "webFlow" }>;

interface WebFlowEditorProps {
  presetId: string;
  action: WebFlowAction;
  language: AppLanguage;
  iconBusy: boolean;
  pendingSecrets: Record<string, string>;
  clearedSecrets: Set<string>;
  onChangeAction: (next: WebFlowAction) => void;
  onChangePendingSecret: (key: string, value: string) => void;
  onClearSavedSecret: (key: string) => void;
  onFetchWebsiteLogo: () => void;
}

export function defaultAutoLogin(): AutoLoginConfig {
  return {
    enabled: true,
    username: "",
    passwordKey: "",
    totpSecretKey: "",
    autoSubmit: true,
    usernameSelector: "",
    passwordSelector: "",
    totpSelector: "",
    submitSelector: "",
  };
}

export function makePresetPasswordKey(presetId: string): string {
  return `pw_preset_${presetId}_pass`;
}

export function makePresetTotpKey(presetId: string): string {
  return `pw_preset_${presetId}_totp`;
}

export function makeStepSecretKey(presetId: string, suffix: string): string {
  return `pw_step_${presetId}_${suffix}`;
}

function defaultStepForKind(kind: WebStep["kind"], presetId: string): WebStep {
  const uid = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  switch (kind) {
    case "click":
      return { kind: "click", selector: "" };
    case "fill":
      return { kind: "fill", selector: "", value: "" };
    case "fillSecret":
      return { kind: "fillSecret", selector: "", credentialKey: makeStepSecretKey(presetId, `sec_${uid}`) };
    case "fillTotp":
      return { kind: "fillTotp", selector: "", secretKey: makeStepSecretKey(presetId, `otp_${uid}`) };
    case "waitSelector":
      return { kind: "waitSelector", selector: "", timeoutMs: 12000 };
    case "waitMs":
      return { kind: "waitMs", ms: 1000 };
    case "pressKey":
      return { kind: "pressKey", key: "Enter" };
    case "goto":
      return { kind: "goto", url: "https://" };
    case "scroll":
      return { kind: "scroll", deltaY: 500 };
    case "evalJs":
      return { kind: "evalJs", script: "" };
  }
}

export const WebFlowEditor: React.FC<WebFlowEditorProps> = ({
  presetId,
  action,
  language,
  iconBusy,
  pendingSecrets,
  clearedSecrets,
  onChangeAction,
  onChangePendingSecret,
  onClearSavedSecret,
  onFetchWebsiteLogo,
}) => {
  const login: AutoLoginConfig = action.autoLogin ?? {
    ...defaultAutoLogin(),
    enabled: false,
  };

  const passKey = login.passwordKey || makePresetPasswordKey(presetId);
  const totpKey = login.totpSecretKey || makePresetTotpKey(presetId);

  const [showPass, setShowPass] = useState(false);
  const [showTotp, setShowTotp] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(
      login.usernameSelector ||
        login.passwordSelector ||
        login.totpSelector ||
        login.submitSelector
    )
  );
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});
  const [stepShowSecret, setStepShowSecret] = useState<Record<number, boolean>>({});
  const [totpPreview, setTotpPreview] = useState<{
    code: string;
    remainingSecs: number;
  } | null>(null);
  const [totpError, setTotpError] = useState("");

  // Check which inline secrets already exist in Windows Credential Manager
  useEffect(() => {
    let cancelled = false;
    const keysToCheck = new Set<string>();
    if (login.passwordKey) keysToCheck.add(login.passwordKey);
    if (login.totpSecretKey) keysToCheck.add(login.totpSecretKey);
    for (const s of action.steps) {
      if (s.kind === "fillSecret" && s.credentialKey) keysToCheck.add(s.credentialKey);
      if (s.kind === "fillTotp" && s.secretKey) keysToCheck.add(s.secretKey);
    }
    if (keysToCheck.size === 0) return;

    Promise.all(
      Array.from(keysToCheck).map(async (k) => [k, await api.vaultHasSecret(k)] as const)
    ).then((entries) => {
      if (cancelled) return;
      const map: Record<string, boolean> = {};
      for (const [k, ok] of entries) map[k] = ok;
      setSavedKeys(map);
    });
    return () => {
      cancelled = true;
    };
  }, [presetId, login.passwordKey, login.totpSecretKey, action.steps.length]);

  const rawPendingTotp = pendingSecrets[totpKey] ?? "";
  const hasSavedTotp =
    Boolean(login.totpSecretKey) &&
    Boolean(savedKeys[login.totpSecretKey]) &&
    !clearedSecrets.has(login.totpSecretKey);
  const hasSavedPass =
    Boolean(login.passwordKey) &&
    Boolean(savedKeys[login.passwordKey]) &&
    !clearedSecrets.has(login.passwordKey);

  // Live 6-digit TOTP preview + 1s countdown when secret key is entered or saved
  useEffect(() => {
    const activeRaw = rawPendingTotp.trim();
    const activeVaultKey = !activeRaw && hasSavedTotp ? login.totpSecretKey : null;
    if (!activeRaw && !activeVaultKey) {
      setTotpPreview(null);
      setTotpError("");
      return;
    }

    let cancelled = false;
    const tick = async () => {
      try {
        const res = await api.previewTotpCode(activeRaw, activeVaultKey);
        if (!cancelled) {
          setTotpPreview({ code: res.code, remainingSecs: res.remainingSecs });
          setTotpError("");
        }
      } catch (err) {
        if (!cancelled) {
          setTotpPreview(null);
          setTotpError(String(err));
        }
      }
    };

    void tick();
    const id = window.setInterval(() => void tick(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [rawPendingTotp, hasSavedTotp, login.totpSecretKey]);

  const updateLogin = (patch: Partial<AutoLoginConfig>) => {
    onChangeAction({
      ...action,
      autoLogin: { ...login, ...patch },
    });
  };

  const setSteps = (nextSteps: WebStep[]) => {
    onChangeAction({
      ...action,
      steps: nextSteps,
    });
  };

  const formatOtpCode = (code: string) =>
    code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {/* Start URL + Get Logo */}
      <div className="field">
        <label htmlFor="wf-start-url">{tr(language, "wfStartUrl")}</label>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            id="wf-start-url"
            className="input"
            value={action.startUrl}
            placeholder="https://example.com/login"
            onChange={(e) => onChangeAction({ ...action, startUrl: e.target.value })}
          />
          <button
            type="button"
            className="btn-secondary"
            disabled={iconBusy || !action.startUrl.trim()}
            style={{ whiteSpace: "nowrap" }}
            onClick={onFetchWebsiteLogo}
          >
            <Globe size={14} />
            {tr(language, "dlgGetWebLogo")}
          </button>
        </div>
      </div>

      {/* Inline Auto-Login Card */}
      <div
        style={{
          padding: 12,
          borderRadius: 12,
          background: "var(--bg-elevated)",
          border: "1px solid var(--border-subtle)",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              cursor: "pointer",
              fontSize: "0.86rem",
              fontWeight: 700,
              color: "var(--text-primary)",
            }}
          >
            <input
              type="checkbox"
              checked={login.enabled}
              onChange={(e) => updateLogin({ enabled: e.target.checked })}
            />
            {tr(language, "wfAutoLoginHeading")}
          </label>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              fontSize: "0.72rem",
              color: "var(--text-secondary)",
            }}
          >
            <ShieldCheck size={13} />
            {tr(language, "wfEncryptedBadge")}
          </span>
        </div>

        {login.enabled && (
          <>
            <div className="form-grid">
              <div className="field">
                <label>{tr(language, "wfUsernameLabel")}</label>
                <input
                  className="input"
                  value={login.username}
                  placeholder={tr(language, "wfUsernamePlaceholder")}
                  onChange={(e) => updateLogin({ username: e.target.value })}
                />
              </div>

              <div className="field">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <label>{tr(language, "wfPasswordLabel")}</label>
                  {hasSavedPass && !(pendingSecrets[passKey] ?? "") && (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: "0.7rem", color: "#2d6a4f", fontWeight: 600 }}>
                      {tr(language, "wfSecretSaved")}
                      <button
                        type="button"
                        className="btn-icon"
                        style={{ width: 18, height: 18 }}
                        title={tr(language, "wfClearSecret")}
                        onClick={() => {
                          onClearSavedSecret(login.passwordKey);
                          updateLogin({ passwordKey: "" });
                        }}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  )}
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    className="input"
                    type={showPass ? "text" : "password"}
                    value={pendingSecrets[passKey] ?? ""}
                    placeholder={
                      hasSavedPass
                        ? tr(language, "wfPasswordSavedPlaceholder")
                        : tr(language, "wfPasswordPlaceholder")
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      onChangePendingSecret(passKey, v);
                      if (v && login.passwordKey !== passKey) {
                        updateLogin({ passwordKey: passKey });
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn-icon"
                    aria-label="Toggle password"
                    onClick={() => setShowPass((v) => !v)}
                  >
                    {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>
            </div>

            {/* TOTP Secret Key + Live 6-Digit Preview */}
            <div className="field">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <KeyRound size={13} />
                  {tr(language, "wfOtpSecretLabel")}
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {totpPreview && (
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        padding: "2px 8px",
                        borderRadius: 999,
                        background: "var(--bg-surface)",
                        border: "1px solid var(--border-subtle)",
                        fontFamily: "ui-monospace, Consolas, monospace",
                        fontSize: "0.78rem",
                        fontWeight: 700,
                        color: "var(--text-primary)",
                      }}
                    >
                      <span>{formatOtpCode(totpPreview.code)}</span>
                      <span style={{ fontSize: "0.7rem", color: "var(--text-secondary)", fontWeight: 600 }}>
                        {totpPreview.remainingSecs}s
                      </span>
                    </span>
                  )}
                  {hasSavedTotp && !rawPendingTotp && (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: "0.7rem", color: "#2d6a4f", fontWeight: 600 }}>
                      {tr(language, "wfSecretSaved")}
                      <button
                        type="button"
                        className="btn-icon"
                        style={{ width: 18, height: 18 }}
                        title={tr(language, "wfClearSecret")}
                        onClick={() => {
                          onClearSavedSecret(login.totpSecretKey);
                          updateLogin({ totpSecretKey: "" });
                        }}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  )}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  className="input"
                  type={showTotp ? "text" : "password"}
                  value={rawPendingTotp}
                  placeholder={
                    hasSavedTotp
                      ? tr(language, "wfOtpSavedPlaceholder")
                      : tr(language, "wfOtpSecretPlaceholder")
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    onChangePendingSecret(totpKey, v);
                    if (v && login.totpSecretKey !== totpKey) {
                      updateLogin({ totpSecretKey: totpKey });
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn-icon"
                  aria-label="Toggle OTP secret"
                  onClick={() => setShowTotp((v) => !v)}
                >
                  {showTotp ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              {totpError && (
                <span style={{ fontSize: "0.73rem", color: "var(--danger)" }}>{totpError}</span>
              )}
            </div>

            {/* Auto-submit + Reuse window + Optional target overrides */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: "0.8rem", fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={login.autoSubmit}
                    onChange={(e) => updateLogin({ autoSubmit: e.target.checked })}
                  />
                  {tr(language, "wfAutoSubmit")}
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: "0.8rem" }}>
                  <input
                    type="checkbox"
                    checked={action.reuseWindow}
                    onChange={(e) => onChangeAction({ ...action, reuseWindow: e.target.checked })}
                  />
                  {tr(language, "wfReuseWindowShort")}
                </label>
              </div>

              <button
                type="button"
                className="btn-secondary"
                style={{ padding: "4px 9px", fontSize: "0.74rem" }}
                onClick={() => setShowAdvanced((v) => !v)}
              >
                {showAdvanced ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                {tr(language, "wfCustomTargets")}
              </button>
            </div>

            {showAdvanced && (
              <div className="form-grid" style={{ paddingTop: 4 }}>
                <div className="field">
                  <label>{tr(language, "wfTargetUsername")}</label>
                  <input
                    className="input"
                    value={login.usernameSelector}
                    placeholder={tr(language, "wfTargetAutoPlaceholder")}
                    onChange={(e) => updateLogin({ usernameSelector: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>{tr(language, "wfTargetPassword")}</label>
                  <input
                    className="input"
                    value={login.passwordSelector}
                    placeholder={tr(language, "wfTargetAutoPlaceholder")}
                    onChange={(e) => updateLogin({ passwordSelector: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>{tr(language, "wfTargetOtp")}</label>
                  <input
                    className="input"
                    value={login.totpSelector}
                    placeholder={tr(language, "wfTargetAutoPlaceholder")}
                    onChange={(e) => updateLogin({ totpSelector: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>{tr(language, "wfTargetSubmit")}</label>
                  <input
                    className="input"
                    value={login.submitSelector}
                    placeholder={tr(language, "wfTargetAutoPlaceholder")}
                    onChange={(e) => updateLogin({ submitSelector: e.target.value })}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Custom WebFlow Steps */}
      <div className="field">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <label>{tr(language, "wfStepsHeading")}</label>
          <button
            type="button"
            className="btn-secondary"
            style={{ padding: "4px 10px", fontSize: "0.76rem" }}
            onClick={() => setSteps([...action.steps, defaultStepForKind("click", presetId)])}
          >
            <Plus size={13} />
            {tr(language, "wfAddStep")}
          </button>
        </div>

        {action.steps.length === 0 ? (
          <p className="helper-text">{tr(language, "wfNoStepsCompact")}</p>
        ) : (
          <div className="step-list">
            {action.steps.map((step, idx) => {
              const updateStep = (next: WebStep) =>
                setSteps(action.steps.map((s, si) => (si === idx ? next : s)));
              const isSecretVisible = Boolean(stepShowSecret[idx]);

              return (
                <div
                  key={idx}
                  className="step-row"
                  style={{ gridTemplateColumns: "22px 135px 1fr auto", alignItems: "center" }}
                >
                  <span className="step-num" style={{ paddingTop: 0 }}>
                    {idx + 1}.
                  </span>

                  <select
                    className="select"
                    style={{ padding: "6px 8px", fontSize: "0.78rem" }}
                    value={step.kind}
                    onChange={(e) =>
                      updateStep(defaultStepForKind(e.target.value as WebStep["kind"], presetId))
                    }
                  >
                    <option value="click">{tr(language, "wfStepClick")}</option>
                    <option value="fill">{tr(language, "wfStepFill")}</option>
                    <option value="fillSecret">{tr(language, "wfStepFillSecret")}</option>
                    <option value="fillTotp">{tr(language, "wfStepFillTotp")}</option>
                    <option value="waitSelector">{tr(language, "wfStepWaitEl")}</option>
                    <option value="waitMs">{tr(language, "wfStepWaitMs")}</option>
                    <option value="pressKey">{tr(language, "wfStepPressKey")}</option>
                    <option value="goto">{tr(language, "wfStepGoto")}</option>
                    <option value="scroll">{tr(language, "wfStepScroll")}</option>
                  </select>

                  <div style={{ display: "flex", gap: 6, minWidth: 0 }}>
                    {step.kind === "click" && (
                      <input
                        className="input"
                        style={{ fontSize: "0.78rem", padding: "6px 8px" }}
                        value={step.selector}
                        placeholder={tr(language, "wfTargetClickPlaceholder")}
                        onChange={(e) => updateStep({ kind: "click", selector: e.target.value })}
                      />
                    )}

                    {step.kind === "fill" && (
                      <>
                        <input
                          className="input"
                          style={{ fontSize: "0.78rem", padding: "6px 8px", flex: 1 }}
                          value={step.selector}
                          placeholder={tr(language, "wfTargetInputPlaceholder")}
                          onChange={(e) => updateStep({ ...step, selector: e.target.value })}
                        />
                        <input
                          className="input"
                          style={{ fontSize: "0.78rem", padding: "6px 8px", flex: 1 }}
                          value={step.value}
                          placeholder={tr(language, "wfFillValuePlaceholder")}
                          onChange={(e) => updateStep({ ...step, value: e.target.value })}
                        />
                      </>
                    )}

                    {step.kind === "fillSecret" && (
                      <>
                        <input
                          className="input"
                          style={{ fontSize: "0.78rem", padding: "6px 8px", flex: 1 }}
                          value={step.selector}
                          placeholder={tr(language, "wfTargetInputPlaceholder")}
                          onChange={(e) => updateStep({ ...step, selector: e.target.value })}
                        />
                        <div style={{ display: "flex", gap: 4, flex: 1 }}>
                          <input
                            className="input"
                            type={isSecretVisible ? "text" : "password"}
                            style={{ fontSize: "0.78rem", padding: "6px 8px" }}
                            value={pendingSecrets[step.credentialKey] ?? ""}
                            placeholder={
                              savedKeys[step.credentialKey] && !clearedSecrets.has(step.credentialKey)
                                ? tr(language, "wfSecretSaved")
                                : tr(language, "wfPasswordPlaceholder")
                            }
                            onChange={(e) => {
                              const k =
                                step.credentialKey || makeStepSecretKey(presetId, `sec_${idx}`);
                              if (!step.credentialKey) {
                                updateStep({ ...step, credentialKey: k });
                              }
                              onChangePendingSecret(k, e.target.value);
                            }}
                          />
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() =>
                              setStepShowSecret((p) => ({ ...p, [idx]: !p[idx] }))
                            }
                          >
                            {isSecretVisible ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                        </div>
                      </>
                    )}

                    {step.kind === "fillTotp" && (
                      <>
                        <input
                          className="input"
                          style={{ fontSize: "0.78rem", padding: "6px 8px", flex: 1 }}
                          value={step.selector}
                          placeholder={tr(language, "wfTargetAutoPlaceholder")}
                          onChange={(e) => updateStep({ ...step, selector: e.target.value })}
                        />
                        <div style={{ display: "flex", gap: 4, flex: 1 }}>
                          <input
                            className="input"
                            type={isSecretVisible ? "text" : "password"}
                            style={{ fontSize: "0.78rem", padding: "6px 8px" }}
                            value={pendingSecrets[step.secretKey] ?? ""}
                            placeholder={
                              savedKeys[step.secretKey] && !clearedSecrets.has(step.secretKey)
                                ? tr(language, "wfSecretSaved")
                                : tr(language, "wfOtpSecretPlaceholder")
                            }
                            onChange={(e) => {
                              const k =
                                step.secretKey || makeStepSecretKey(presetId, `otp_${idx}`);
                              if (!step.secretKey) {
                                updateStep({ ...step, secretKey: k });
                              }
                              onChangePendingSecret(k, e.target.value);
                            }}
                          />
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() =>
                              setStepShowSecret((p) => ({ ...p, [idx]: !p[idx] }))
                            }
                          >
                            {isSecretVisible ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                        </div>
                      </>
                    )}

                    {step.kind === "waitSelector" && (
                      <>
                        <input
                          className="input"
                          style={{ fontSize: "0.78rem", padding: "6px 8px", flex: 1 }}
                          value={step.selector}
                          placeholder={tr(language, "wfTargetClickPlaceholder")}
                          onChange={(e) => updateStep({ ...step, selector: e.target.value })}
                        />
                        <input
                          type="number"
                          min={500}
                          max={60000}
                          step={500}
                          className="input"
                          style={{ fontSize: "0.78rem", padding: "6px 8px", width: 82 }}
                          value={step.timeoutMs}
                          onChange={(e) =>
                            updateStep({ ...step, timeoutMs: Number(e.target.value) || 12000 })
                          }
                        />
                      </>
                    )}

                    {step.kind === "waitMs" && (
                      <input
                        type="number"
                        min={100}
                        max={60000}
                        step={250}
                        className="input"
                        style={{ fontSize: "0.78rem", padding: "6px 8px" }}
                        value={step.ms}
                        onChange={(e) =>
                          updateStep({ kind: "waitMs", ms: Math.max(100, Number(e.target.value) || 500) })
                        }
                      />
                    )}

                    {step.kind === "pressKey" && (
                      <select
                        className="select"
                        style={{ fontSize: "0.78rem", padding: "6px 8px" }}
                        value={step.key}
                        onChange={(e) => updateStep({ kind: "pressKey", key: e.target.value })}
                      >
                        <option value="Enter">Enter</option>
                        <option value="Tab">Tab</option>
                        <option value="Escape">Escape</option>
                        <option value="Space">Space</option>
                        <option value="ArrowDown">ArrowDown</option>
                        <option value="ArrowUp">ArrowUp</option>
                      </select>
                    )}

                    {step.kind === "goto" && (
                      <input
                        className="input"
                        style={{ fontSize: "0.78rem", padding: "6px 8px" }}
                        value={step.url}
                        placeholder="https://..."
                        onChange={(e) => updateStep({ kind: "goto", url: e.target.value })}
                      />
                    )}

                    {step.kind === "scroll" && (
                      <input
                        type="number"
                        step={100}
                        className="input"
                        style={{ fontSize: "0.78rem", padding: "6px 8px" }}
                        value={step.deltaY}
                        onChange={(e) =>
                          updateStep({ kind: "scroll", deltaY: Number(e.target.value) || 0 })
                        }
                      />
                    )}

                    {step.kind === "evalJs" && (
                      <input
                        className="input"
                        style={{ fontSize: "0.78rem", padding: "6px 8px" }}
                        value={step.script}
                        placeholder={tr(language, "wfJsPlaceholder")}
                        onChange={(e) => updateStep({ kind: "evalJs", script: e.target.value })}
                      />
                    )}
                  </div>

                  <div className="step-controls">
                    <button
                      type="button"
                      className="btn-icon"
                      disabled={idx === 0}
                      aria-label={tr(language, "wfMoveUp")}
                      onClick={() => {
                        if (idx === 0) return;
                        const next = [...action.steps];
                        [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                        setSteps(next);
                      }}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      disabled={idx === action.steps.length - 1}
                      aria-label={tr(language, "wfMoveDown")}
                      onClick={() => {
                        if (idx >= action.steps.length - 1) return;
                        const next = [...action.steps];
                        [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                        setSteps(next);
                      }}
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      aria-label={tr(language, "wfRemoveStep")}
                      onClick={() => {
                        if (step.kind === "fillSecret" && step.credentialKey) {
                          onClearSavedSecret(step.credentialKey);
                        } else if (step.kind === "fillTotp" && step.secretKey) {
                          onClearSavedSecret(step.secretKey);
                        }
                        setSteps(action.steps.filter((_, si) => si !== idx));
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
