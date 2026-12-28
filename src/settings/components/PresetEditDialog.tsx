import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, FolderOpen, FolderSearch, Globe, Image, Link, Pencil, Play, Plus, Search, Trash2, Upload, X } from "lucide-react";
import { getPresetGroupLabel, getSystemCommandLabel, tr } from "../../shared/i18n";
import { ICON_NAMES, SlotIcon } from "../../shared/icons";
import { api } from "../../shared/tauriApi";
import { useHotkeyRecorder } from "../../shared/useHotkeyRecorder";
import { legacyMacroKeysToSteps, MacroBuilder, stepsToLegacySummary } from "./MacroBuilder";
import { defaultAutoLogin, WebFlowEditor } from "./WebFlowEditor";
import {
  getResolvedLibraryGroups,
  SYSTEM_COMMAND_LABELS,
  type ActionConfig,
  type ActionPreset,
  type AppLanguage,
  type HotkeySystemMode,
  type InternalCommand,
  type LibraryGroup,
  type PresetGroup,
  type SystemCommand,
} from "../../shared/types";

interface PresetEditDialogProps {
  preset: ActionPreset | null;
  isNew: boolean;
  language?: AppLanguage;
  allPresets?: ActionPreset[];
  libraryGroups?: LibraryGroup[];
  onAddLibraryGroup?: (name: string) => void;
  onRenameLibraryGroup?: (id: string, newLabel: string) => void;
  onDeleteLibraryGroup?: (id: string) => void;
  onSave: (saved: ActionPreset) => void;
  onDelete?: (presetId: string) => void;
  onTest: (label: string, action: ActionConfig) => void;
  onClose: () => void;
}

function defaultActionForType(type: ActionConfig["type"], firstPresetId?: string): ActionConfig {
  switch (type) {
    case "openUrl":
      return { type: "openUrl", url: "https://", useDedicatedChrome: false };
    case "openFolder":
      return { type: "openFolder", path: "" };
    case "runAppScript":
      return { type: "runAppScript", path: "", args: "", workingDir: "", hideConsole: true };
    case "hotkeySystem":
      return { type: "hotkeySystem", mode: "hotkey", keys: "Ctrl+T", systemCommand: null };
    case "routine":
      return {
        type: "routine",
        steps: firstPresetId ? [{ presetId: firstPresetId, delayMs: 400 }] : [],
      };
    case "group":
      return {
        type: "group",
        items: [],
        confirmBeforeRun: false,
      };
    case "webFlow":
      return {
        type: "webFlow",
        startUrl: "https://",
        reuseWindow: true,
        autoLogin: defaultAutoLogin(),
        steps: [],
      };
    case "internal":
      return { type: "internal", command: "openVolumeDial" };
  }
}

function inferGroup(action: ActionConfig): PresetGroup {
  switch (action.type) {
    case "openUrl":
    case "webFlow":
      return "web";
    case "openFolder":
    case "runAppScript":
      return "apps";
    case "hotkeySystem":
      return action.mode === "system" ? "system" : "shortcuts";
    case "routine":
      return "shortcuts";
    case "group":
      return "group";
    case "internal":
      return "system";
  }
}

async function optimizeIconDataUrl(dataUrl: string): Promise<string> {
  if (!dataUrl || dataUrl.startsWith("data:image/svg+xml")) {
    return dataUrl;
  }
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      try {
        const maxDim = 96;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/png"));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export const PresetEditDialog: React.FC<PresetEditDialogProps> = ({
  preset,
  isNew,
  language = "id",
  allPresets = [],
  libraryGroups,
  onAddLibraryGroup,
  onRenameLibraryGroup,
  onDeleteLibraryGroup,
  onSave,
  onDelete,
  onTest,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [draft, setDraft] = useState<ActionPreset | null>(preset);
  const [iconTab, setIconTab] = useState<"vectors" | "online" | "url">("vectors");
  const [iconQuery, setIconQuery] = useState("");
  const [onlineQuery, setOnlineQuery] = useState("");
  const [onlineIcons, setOnlineIcons] = useState<string[]>([]);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [iconUrlInput, setIconUrlInput] = useState("");
  const [iconBusy, setIconBusy] = useState(false);
  const [iconError, setIconError] = useState("");
  const [routineSearch, setRoutineSearch] = useState("");
  const [routineGroup, setRoutineGroup] = useState<PresetGroup | "all">("all");
  const [pendingSecrets, setPendingSecrets] = useState<Record<string, string>>({});
  const [clearedSecrets, setClearedSecrets] = useState<Set<string>>(new Set());
  const [macroRecording, setMacroRecording] = useState(false);
  const [groupEditMode, setGroupEditMode] = useState<"add" | "rename" | null>(null);
  const [groupInputValue, setGroupInputValue] = useState("");

  const resolvedLibraryGroups = useMemo(
    () => getResolvedLibraryGroups(libraryGroups, undefined, allPresets),
    [libraryGroups, allPresets]
  );

  const recorder = useHotkeyRecorder((captured) => {
    setDraft((curr) => {
      if (!curr || curr.action.type !== "hotkeySystem") return curr;
      return {
        ...curr,
        action: { ...curr.action, keys: captured },
      };
    });
  });

  useEffect(() => {
    if (preset) {
      setDraft(structuredClone(preset));
    } else {
      setDraft(null);
    }
    setIconTab("vectors");
    setIconQuery("");
    setOnlineQuery("");
    setOnlineIcons([]);
    setIconUrlInput("");
    setIconError("");
    setIconBusy(false);
    setGroupEditMode(null);
    setGroupInputValue("");
    setRoutineSearch("");
    setRoutineGroup("all");
    setPendingSecrets({});
    setClearedSecrets(new Set());
    setMacroRecording(false);
    recorder.stop();
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (preset && !dlg.open) {
      dlg.showModal();
    } else if (!preset && dlg.open) {
      dlg.close();
    }
  }, [preset, recorder.stop]);

  const filteredIcons = useMemo(() => {
    const q = iconQuery.trim().toLowerCase();
    if (!q) return ICON_NAMES;
    return ICON_NAMES.filter((name) => name.toLowerCase().includes(q));
  }, [iconQuery]);

  const chainablePresets = useMemo(
    () =>
      allPresets
        .filter((p) => p.id !== draft?.id && p.action.type !== "routine" && p.action.type !== "group")
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" })),
    [allPresets, draft?.id]
  );

  const groupablePresets = useMemo(
    () =>
      allPresets
        .filter((p) => p.id !== draft?.id && p.action.type !== "group")
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" })),
    [allPresets, draft?.id]
  );

  const filteredRoutinePresets = useMemo(() => {
    const q = routineSearch.trim().toLowerCase();
    const source = draft?.action.type === "group" ? groupablePresets : chainablePresets;
    return source.filter((p) => {
      if (routineGroup !== "all" && p.group !== routineGroup) return false;
      if (!q) return true;
      return (
        p.label.toLowerCase().includes(q) || p.subtitle.toLowerCase().includes(q)
      );
    });
  }, [chainablePresets, groupablePresets, draft?.action.type, routineGroup, routineSearch]);

  if (!draft) {
    return <dialog ref={dialogRef} className="preset-dialog" />;
  }

  const presetTabActive =
    draft.action.type === "hotkeySystem" && draft.action.mode === "macro";
  const isMacroOrLegacyRoutine = presetTabActive || draft.action.type === "routine";
  const resolvedMacroSteps = (() => {
    if (draft.action.type === "routine") {
      const out: import("../../shared/types").MacroStep[] = [];
      draft.action.steps.forEach((st, i, arr) => {
        out.push({ kind: "preset", presetId: st.presetId });
        if (i + 1 < arr.length && st.delayMs > 0) {
          out.push({ kind: "delay", ms: st.delayMs });
        }
      });
      return out;
    }
    if (draft.action.type === "hotkeySystem" && draft.action.mode === "macro") {
      return draft.action.macroSteps && draft.action.macroSteps.length > 0
        ? draft.action.macroSteps
        : draft.action.keys
          ? legacyMacroKeysToSteps(draft.action.keys)
          : [];
    }
    return [];
  })();

  const updateAction = (nextAction: ActionConfig) => {
    setDraft((curr) =>
      curr ? { ...curr, action: nextAction, group: inferGroup(nextAction) } : null
    );
  };

  const handleBrowseApp = async () => {
    const picked = await api.browseExecutableFile();
    if (!picked) return;
    const extracted = await api.extractAppIcon(picked);
    const fileBase = picked
      .split(/[\\/]/)
      .pop()
      ?.replace(/\.[^.]+$/, "");
    setDraft((curr) => {
      if (!curr) return null;
      return {
        ...curr,
        label: curr.label === "Preset Baru" && fileBase ? fileBase.slice(0, 22) : curr.label,
        subtitle: curr.subtitle || (fileBase ? `Buka ${fileBase}` : curr.subtitle),
        customIconDataUrl: extracted ?? curr.customIconDataUrl,
        action:
          curr.action.type === "runAppScript"
            ? { ...curr.action, path: picked }
            : { type: "runAppScript", path: picked, args: "", workingDir: "", hideConsole: true },
        group: "apps",
      };
    });
  };

  const handleBrowseFolder = async () => {
    const picked = await api.browseFolder();
    if (!picked) return;
    const folderName = picked.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
    setDraft((curr) => {
      if (!curr) return null;
      return {
        ...curr,
        label: curr.label === "Preset Baru" && folderName ? folderName.slice(0, 22) : curr.label,
        subtitle: curr.subtitle || (folderName ? `Buka folder ${folderName}` : curr.subtitle),
        icon: curr.icon === "Zap" ? "FolderOpen" : curr.icon,
        action: { type: "openFolder", path: picked },
        group: "apps",
      };
    });
  };

  const handleExtractFromCurrentPath = async () => {
    if (draft.action.type !== "runAppScript" || !draft.action.path.trim()) return;
    const icon = await api.extractAppIcon(draft.action.path.trim());
    if (icon) {
      setDraft((curr) => (curr ? { ...curr, customIconDataUrl: icon } : null));
    }
  };

  const handleFetchWebsiteLogo = async () => {
    const targetUrl =
      draft.action.type === "openUrl"
        ? draft.action.url.trim()
        : draft.action.type === "webFlow"
        ? draft.action.startUrl.trim()
        : "";
    if (!targetUrl) return;
    setIconBusy(true);
    setIconError("");
    try {
      const raw = await api.fetchWebsiteFavicon(targetUrl);
      if (raw) {
        const optimized = await optimizeIconDataUrl(raw);
        setDraft((curr) => (curr ? { ...curr, customIconDataUrl: optimized } : null));
      }
    } catch (err) {
      setIconError(String(err));
    } finally {
      setIconBusy(false);
    }
  };

  const handleFetchIconUrl = async () => {
    const url = iconUrlInput.trim();
    if (!url) return;
    setIconBusy(true);
    setIconError("");
    try {
      const raw = await api.fetchIconFromUrl(url);
      const optimized = await optimizeIconDataUrl(raw);
      setDraft((curr) => (curr ? { ...curr, customIconDataUrl: optimized } : null));
    } catch (err) {
      setIconError(String(err));
    } finally {
      setIconBusy(false);
    }
  };

  const handleUploadIconFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setIconError("");
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== "string") return;
      const optimized = await optimizeIconDataUrl(reader.result);
      setDraft((curr) => (curr ? { ...curr, customIconDataUrl: optimized } : null));
    };
    reader.readAsDataURL(file);
  };

  const runOnlineIconSearch = async (queryText: string) => {
    const q = queryText.trim();
    if (!q) {
      setOnlineIcons([]);
      return;
    }
    setOnlineLoading(true);
    setIconError("");
    try {
      const results = await api.searchOnlineIcons(q);
      setOnlineIcons(results);
    } catch (err) {
      setIconError(String(err));
      setOnlineIcons([]);
    } finally {
      setOnlineLoading(false);
    }
  };

  const handlePickOnlineIcon = async (iconifyId: string) => {
    const [prefix, name] = iconifyId.split(":");
    if (!prefix || !name) return;
    setIconBusy(true);
    setIconError("");
    try {
      const svgUrl = `https://api.iconify.design/${encodeURIComponent(prefix)}/${encodeURIComponent(name)}.svg?width=64&height=64`;
      const dataUrl = await api.fetchIconFromUrl(svgUrl);
      setDraft((curr) => (curr ? { ...curr, customIconDataUrl: dataUrl } : null));
    } catch (err) {
      setIconError(String(err));
    } finally {
      setIconBusy(false);
    }
  };

  const flushInlineSecrets = async () => {
    for (const key of clearedSecrets) {
      if (key && !(pendingSecrets[key] ?? "").trim()) {
        await api.vaultRemoveInlineSecret(key).catch(() => {});
      }
    }
    for (const [key, val] of Object.entries(pendingSecrets)) {
      if (key && val.trim()) {
        await api.vaultStoreInlineSecret(key, val);
      }
    }
  };

  const cleanupPresetSecrets = async (action: ActionConfig) => {
    if (action.type !== "webFlow") return;
    const keys = new Set<string>();
    if (action.autoLogin?.passwordKey) keys.add(action.autoLogin.passwordKey);
    if (action.autoLogin?.totpSecretKey) keys.add(action.autoLogin.totpSecretKey);
    for (const s of action.steps) {
      if (s.kind === "fillSecret" && s.credentialKey) keys.add(s.credentialKey);
      if (s.kind === "fillTotp" && s.secretKey) keys.add(s.secretKey);
    }
    for (const k of keys) {
      await api.vaultRemoveInlineSecret(k).catch(() => {});
    }
  };

  const hasInlineSecretChanges = () =>
    clearedSecrets.size > 0 || Object.values(pendingSecrets).some((v) => v.trim().length > 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.label.trim()) return;
    const saved = { ...draft, label: draft.label.trim(), subtitle: draft.subtitle.trim() };
    if (!hasInlineSecretChanges()) {
      onSave(saved);
      return;
    }
    void flushInlineSecrets().then(() => onSave(saved));
  };

  return (
    <dialog
      ref={dialogRef}
      className="preset-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!recorder.recording && !macroRecording) {
          onClose();
        }
      }}
    >
      <form onSubmit={handleSubmit}>
        <div className="dialog-head">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <SlotIcon
              name={draft.icon}
              customIconDataUrl={draft.customIconDataUrl}
              size={22}
            />
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700 }}>
              {isNew ? tr(language, "dlgCreateTitle") : `${tr(language, "dlgEditTitle")} ${draft.label}`}
            </h2>
          </div>
          <button
            type="button"
            className="btn-icon"
            aria-label={tr(language, "dlgCloseAria")}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="dialog-body">
          <div className="form-grid">
            <div className="field">
              <label>{tr(language, "dlgName")}</label>
              <input
                className="input"
                required
                value={draft.label}
                onChange={(e) => setDraft({ ...draft, label: e.target.value })}
              />
            </div>
            <div className="field">
              <label>{tr(language, "dlgSubtitle")}</label>
              <input
                className="input"
                value={draft.subtitle}
                placeholder={tr(language, "dlgSubtitlePlaceholder")}
                onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })}
              />
            </div>
          </div>

          <div className="field">
            <label>{tr(language, "dlgGroup")}</label>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              <div className="segmented" style={{ flexWrap: "wrap", alignSelf: "flex-start" }}>
                {resolvedLibraryGroups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={draft.group === g.id ? "active" : ""}
                    onClick={() => {
                      setDraft({ ...draft, group: g.id });
                      if (groupEditMode === "rename") {
                        setGroupInputValue(getPresetGroupLabel(g.id, language, resolvedLibraryGroups));
                      }
                    }}
                  >
                    {getPresetGroupLabel(g.id, language, resolvedLibraryGroups)}
                  </button>
                ))}
              </div>

              {(onAddLibraryGroup || onRenameLibraryGroup || onDeleteLibraryGroup) && (
                <div className="group-manage-actions">
                  {onAddLibraryGroup && (
                    <button
                      type="button"
                      className={`btn-icon ${groupEditMode === "add" ? "active" : ""}`}
                      title={tr(language, "dlgAddGroupBtn")}
                      aria-label={tr(language, "dlgAddGroupBtn")}
                      onClick={() => {
                        if (groupEditMode === "add") {
                          setGroupEditMode(null);
                          setGroupInputValue("");
                        } else {
                          setGroupEditMode("add");
                          setGroupInputValue("");
                        }
                      }}
                    >
                      <Plus size={13} />
                    </button>
                  )}
                  {onRenameLibraryGroup && (
                    <button
                      type="button"
                      className={`btn-icon ${groupEditMode === "rename" ? "active" : ""}`}
                      title={tr(language, "dlgRenameGroupTitle")}
                      aria-label={tr(language, "dlgRenameGroupTitle")}
                      onClick={() => {
                        if (groupEditMode === "rename") {
                          setGroupEditMode(null);
                          setGroupInputValue("");
                        } else {
                          setGroupEditMode("rename");
                          setGroupInputValue(
                            getPresetGroupLabel(draft.group, language, resolvedLibraryGroups)
                          );
                        }
                      }}
                    >
                      <Pencil size={12} />
                    </button>
                  )}
                  {onDeleteLibraryGroup && (
                    <button
                      type="button"
                      className="btn-icon"
                      disabled={resolvedLibraryGroups.length <= 1}
                      title={tr(language, "dlgDeleteGroupTitle")}
                      aria-label={tr(language, "dlgDeleteGroupTitle")}
                      onClick={() => {
                        if (resolvedLibraryGroups.length <= 1) return;
                        const targetId = draft.group;
                        const fallback =
                          resolvedLibraryGroups.find((g) => g.id !== targetId)?.id ?? "shortcuts";
                        onDeleteLibraryGroup(targetId);
                        setDraft({ ...draft, group: fallback });
                        setGroupEditMode(null);
                        setGroupInputValue("");
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              )}
            </div>

            {groupEditMode && (
              <div className="inline-group-add" style={{ marginTop: 6 }}>
                <input
                  className="input"
                  autoFocus
                  style={{ width: 170, padding: "5px 9px", fontSize: "0.78rem" }}
                  value={groupInputValue}
                  placeholder={tr(language, "dlgAddGroupPlaceholder")}
                  onChange={(e) => setGroupInputValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const trimmed = groupInputValue.trim();
                      if (trimmed) {
                        if (groupEditMode === "add" && onAddLibraryGroup) {
                          onAddLibraryGroup(trimmed);
                          setDraft({ ...draft, group: trimmed });
                        } else if (groupEditMode === "rename" && onRenameLibraryGroup) {
                          onRenameLibraryGroup(draft.group, trimmed);
                        }
                      }
                      setGroupEditMode(null);
                      setGroupInputValue("");
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      setGroupEditMode(null);
                      setGroupInputValue("");
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: "5px 10px", fontSize: "0.76rem" }}
                  disabled={!groupInputValue.trim()}
                  onClick={() => {
                    const trimmed = groupInputValue.trim();
                    if (!trimmed) return;
                    if (groupEditMode === "add" && onAddLibraryGroup) {
                      onAddLibraryGroup(trimmed);
                      setDraft({ ...draft, group: trimmed });
                    } else if (groupEditMode === "rename" && onRenameLibraryGroup) {
                      onRenameLibraryGroup(draft.group, trimmed);
                    }
                    setGroupEditMode(null);
                    setGroupInputValue("");
                  }}
                >
                  {groupEditMode === "add"
                    ? tr(language, "dlgAddGroupBtn")
                    : tr(language, "macroEditDone")}
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  aria-label={tr(language, "dlgCancel")}
                  onClick={() => {
                    setGroupEditMode(null);
                    setGroupInputValue("");
                  }}
                >
                  <X size={13} />
                </button>
              </div>
            )}
          </div>

          {/* Action Type Selector */}
          <div className="field">
            <label>{tr(language, "dlgActionType")}</label>
            <div className="segmented" style={{ flexWrap: "wrap" }}>
              {(
                [
                  ["openUrl", tr(language, "dlgTypeUrl")],
                  ["webFlow", tr(language, "dlgTypeWebFlow")],
                  ["openFolder", tr(language, "dlgTypeFolder")],
                  ["runAppScript", tr(language, "dlgTypeApp")],
                  ["hotkeySystem", tr(language, "dlgTypeHotkey")],
                  ["macro", tr(language, "dlgTypeMacro")],
                  ["group", tr(language, "dlgTypeGroup")],
                  ["internal", tr(language, "dlgTypeInternal")],
                ] as Array<[ActionConfig["type"] | "macro", string]>
              ).map(([type, lbl]) => {
                const isMacroTab = type === "macro";
                const active = isMacroTab
                  ? isMacroOrLegacyRoutine
                  : type === "hotkeySystem"
                    ? draft.action.type === "hotkeySystem" && draft.action.mode !== "macro"
                    : draft.action.type === type;
                return (
                  <button
                    key={type}
                    type="button"
                    className={active ? "active" : ""}
                    onClick={() => {
                      if (isMacroTab) {
                        updateAction({
                          type: "hotkeySystem",
                          mode: "macro",
                          keys: "",
                          systemCommand: null,
                          macroSteps: [],
                          macroDelayMs: 50,
                          macroRepeatMode: "once",
                        });
                      } else {
                        updateAction(defaultActionForType(type, chainablePresets[0]?.id));
                      }
                    }}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Action-Specific Fields */}
          {draft.action.type === "openUrl" && (
            <div className="field">
              <label htmlFor="preset-url-input">{tr(language, "dlgUrlLabel")}</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  id="preset-url-input"
                  className="input"
                  value={draft.action.url}
                  placeholder="https://www.youtube.com"
                  onChange={(e) =>
                    updateAction({
                      type: "openUrl",
                      url: e.target.value,
                      useDedicatedChrome: false,
                    })
                  }
                />
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={iconBusy || !draft.action.url.trim()}
                  style={{ whiteSpace: "nowrap" }}
                  onClick={() => void handleFetchWebsiteLogo()}
                >
                  <Globe size={14} />
                  {tr(language, "dlgGetWebLogo")}
                </button>
              </div>
            </div>
          )}

          {draft.action.type === "webFlow" && (
            <WebFlowEditor
              presetId={draft.id}
              action={draft.action}
              language={language}
              iconBusy={iconBusy}
              pendingSecrets={pendingSecrets}
              clearedSecrets={clearedSecrets}
              onChangeAction={(next) => updateAction(next)}
              onChangePendingSecret={(key, value) => {
                setPendingSecrets((prev) => ({ ...prev, [key]: value }));
                if (value.trim()) {
                  setClearedSecrets((prev) => {
                    if (!prev.has(key)) return prev;
                    const next = new Set(prev);
                    next.delete(key);
                    return next;
                  });
                }
              }}
              onClearSavedSecret={(key) => {
                setPendingSecrets((prev) => {
                  const next = { ...prev };
                  delete next[key];
                  return next;
                });
                setClearedSecrets((prev) => new Set(prev).add(key));
              }}
              onFetchWebsiteLogo={() => void handleFetchWebsiteLogo()}
            />
          )}

          {draft.action.type === "openFolder" && (
            <div className="field">
              <label htmlFor="preset-folder-input">{tr(language, "dlgFolderLabel")}</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  id="preset-folder-input"
                  className="input"
                  value={draft.action.path}
                  placeholder={tr(language, "dlgFolderPlaceholder")}
                  onChange={(e) =>
                    updateAction({ type: "openFolder", path: e.target.value })
                  }
                />
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ whiteSpace: "nowrap" }}
                  onClick={() => void handleBrowseFolder()}
                >
                  <FolderOpen size={14} />
                  {tr(language, "dlgPickFolder")}
                </button>
              </div>
              <p className="helper-text">{tr(language, "dlgFolderHelper")}</p>
            </div>
          )}

          {draft.action.type === "runAppScript" && (
            <div className="form-grid">
              <div className="field full">
                <label>{tr(language, "dlgAppPathLabel")}</label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    className="input"
                    value={draft.action.path}
                    placeholder={tr(language, "dlgAppPathPlaceholder")}
                    onChange={(e) =>
                      updateAction({
                        ...draft.action,
                        path: e.target.value,
                      } as ActionConfig)
                    }
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ whiteSpace: "nowrap" }}
                    onClick={() => void handleBrowseApp()}
                  >
                    <FolderSearch size={14} />
                    {tr(language, "dlgBrowseFile")}
                  </button>
                </div>
              </div>
              <div className="field">
                <label>{tr(language, "dlgArgsLabel")}</label>
                <input
                  className="input"
                  value={draft.action.args}
                  onChange={(e) =>
                    updateAction({ ...draft.action, args: e.target.value } as ActionConfig)
                  }
                />
              </div>
              <div className="field">
                <label>{tr(language, "dlgWorkDirLabel")}</label>
                <input
                  className="input"
                  value={draft.action.workingDir}
                  onChange={(e) =>
                    updateAction({ ...draft.action, workingDir: e.target.value } as ActionConfig)
                  }
                />
              </div>
              <div className="field full" style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={draft.action.hideConsole}
                    onChange={(e) =>
                      updateAction({
                        ...draft.action,
                        hideConsole: e.target.checked,
                      } as ActionConfig)
                    }
                  />
                  {tr(language, "dlgHideConsole")}
                </label>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void handleExtractFromCurrentPath()}
                >
                  {tr(language, "dlgExtractIcon")}
                </button>
              </div>
            </div>
          )}

          {(draft.action.type === "hotkeySystem" || draft.action.type === "routine") && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {isMacroOrLegacyRoutine ? (
                <MacroBuilder
                  steps={resolvedMacroSteps}
                  delayMs={
                    draft.action.type === "hotkeySystem" ? (draft.action.macroDelayMs ?? 50) : 50
                  }
                  repeatMode={
                    draft.action.type === "hotkeySystem"
                      ? (draft.action.macroRepeatMode ?? "once")
                      : "once"
                  }
                  language={language}
                  macroName={draft.label}
                  availablePresets={chainablePresets}
                  libraryGroups={resolvedLibraryGroups}
                  onRecordingChange={setMacroRecording}
                  onChange={({ steps, delayMs, repeatMode }) =>
                    updateAction({
                      type: "hotkeySystem",
                      mode: "macro",
                      keys: stepsToLegacySummary(steps),
                      systemCommand: null,
                      macroSteps: steps,
                      macroDelayMs: delayMs,
                      macroRepeatMode: repeatMode,
                    })
                  }
                />
              ) : draft.action.type === "hotkeySystem" ? (
                <>
                  <div className="field">
                    <label>{tr(language, "dlgShortcutMode")}</label>
                    <select
                      className="select"
                      value={draft.action.mode}
                      onChange={(e) => {
                        const nextMode = e.target.value as HotkeySystemMode;
                        const cur = draft.action.type === "hotkeySystem" ? draft.action : null;
                        const existingSteps = cur?.macroSteps ?? [];
                        const migratedSteps =
                          nextMode === "macro" && existingSteps.length === 0 && cur?.keys
                            ? legacyMacroKeysToSteps(cur.keys)
                            : existingSteps;
                        updateAction({
                          type: "hotkeySystem",
                          mode: nextMode,
                          keys: cur?.keys ?? "",
                          systemCommand: nextMode === "system" ? (cur?.systemCommand ?? "volumeMute") : null,
                          macroSteps: migratedSteps,
                          macroDelayMs: cur?.macroDelayMs ?? 50,
                          macroRepeatMode: cur?.macroRepeatMode ?? "once",
                        });
                      }}
                    >
                      <option value="hotkey">{tr(language, "dlgModeHotkey")}</option>
                      <option value="system">{tr(language, "dlgModeSystem")}</option>
                    </select>
                  </div>
                  {draft.action.mode === "system" ? (
                    <div className="field">
                      <label>{tr(language, "dlgWinCmdLabel")}</label>
                      <select
                        className="select"
                        value={draft.action.systemCommand ?? "volumeMute"}
                        onChange={(e) =>
                          updateAction({
                            type: "hotkeySystem",
                            mode: "system",
                            keys: "",
                            systemCommand: e.target.value as SystemCommand,
                          })
                        }
                      >
                        {(Object.keys(SYSTEM_COMMAND_LABELS) as SystemCommand[]).map((cmd) => (
                          <option key={cmd} value={cmd}>
                            {getSystemCommandLabel(cmd, language)}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="field">
                      <label htmlFor="preset-hotkey-input">{tr(language, "dlgHotkeyLabel")}</label>
                      <div style={{ display: "flex", gap: 8 }}>
                        <input
                          id="preset-hotkey-input"
                          className="input"
                          readOnly={recorder.recording}
                          value={
                            recorder.recording
                              ? recorder.preview
                                ? `${tr(language, "dlgRecordingPrefix")} ${recorder.preview}`
                                : tr(language, "dlgRecordingPrompt")
                              : draft.action.keys
                          }
                          placeholder="Ctrl+Shift+T"
                          onChange={(e) =>
                            updateAction({ ...draft.action, keys: e.target.value } as ActionConfig)
                          }
                        />
                        <button
                          type="button"
                          className={recorder.recording ? "btn-danger" : "btn-secondary"}
                          style={{ whiteSpace: "nowrap" }}
                          onClick={() => recorder.toggle()}
                        >
                          {recorder.recording ? tr(language, "dlgCancel") : tr(language, "dlgRecord")}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          )}

          {draft.action.type === "group" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="field">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <label>{tr(language, "dlgGroupHeading")}</label>
                  <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--text-secondary)" }}>
                    {draft.action.items.length}/6
                  </span>
                </div>

                {groupablePresets.length === 0 ? (
                  <p className="helper-text">{tr(language, "dlgRoutineNoPresets")}</p>
                ) : (
                  <>
                    {draft.action.items.length === 0 ? (
                      <p className="helper-text">{tr(language, "dlgGroupEmpty")}</p>
                    ) : (
                      <div className="step-list">
                        {draft.action.items.map((itemId, idx, allItems) => {
                          const presetObj = groupablePresets.find((p) => p.id === itemId);
                          const setItems = (nextItems: string[]) =>
                            updateAction({
                              type: "group",
                              items: nextItems,
                              confirmBeforeRun:
                                draft.action.type === "group"
                                  ? Boolean(draft.action.confirmBeforeRun)
                                  : false,
                            });
                          return (
                            <div
                              key={`${itemId}-${idx}`}
                              className="step-row"
                              style={{ gridTemplateColumns: "24px 1fr auto", alignItems: "center" }}
                            >
                              <span className="step-num" style={{ paddingTop: 0 }}>
                                {idx + 1}.
                              </span>
                              <div className="routine-step-pill">
                                <SlotIcon
                                  name={presetObj?.icon ?? "Zap"}
                                  customIconDataUrl={presetObj?.customIconDataUrl}
                                  size={18}
                                />
                                <div style={{ minWidth: 0 }}>
                                  <div className="routine-step-name">
                                    {presetObj?.label ?? itemId}
                                  </div>
                                  {presetObj?.subtitle && (
                                    <div className="routine-step-sub">{presetObj.subtitle}</div>
                                  )}
                                </div>
                              </div>
                              <div className="step-controls">
                                <button
                                  type="button"
                                  className="btn-icon"
                                  disabled={idx === 0}
                                  aria-label={tr(language, "wfMoveUp")}
                                  onClick={() => {
                                    if (idx === 0) return;
                                    const next = [...allItems];
                                    [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                    setItems(next);
                                  }}
                                >
                                  <ArrowUp size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="btn-icon"
                                  disabled={idx === allItems.length - 1}
                                  aria-label={tr(language, "wfMoveDown")}
                                  onClick={() => {
                                    if (idx >= allItems.length - 1) return;
                                    const next = [...allItems];
                                    [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                                    setItems(next);
                                  }}
                                >
                                  <ArrowDown size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="btn-icon"
                                  aria-label={tr(language, "wfRemoveStep")}
                                  onClick={() => {
                                    setItems(allItems.filter((_, si) => si !== idx));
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

                    {/* Searchable, A-Z Sorted, Icon-First Preset Picker (1 level deep) */}
                    <div className="routine-picker-box">
                      <div className="routine-picker-bar">
                        <div style={{ position: "relative", flex: 1, minWidth: 140 }}>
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
                            aria-label={tr(language, "dlgGroupHeading")}
                            className="input"
                            style={{ padding: "6px 8px 6px 28px", fontSize: "0.78rem" }}
                            value={routineSearch}
                            placeholder={tr(language, "wheelSearchPresets")}
                            onChange={(e) => setRoutineSearch(e.target.value)}
                          />
                        </div>
                        <div className="filter-strip">
                          <button
                            type="button"
                            className={`filter-pill ${routineGroup === "all" ? "active" : ""}`}
                            onClick={() => setRoutineGroup("all")}
                          >
                            {tr(language, "wheelFilterAll")}
                          </button>
                          {resolvedLibraryGroups
                            .filter((g) => g.id !== "group")
                            .map((g) => (
                              <button
                                key={g.id}
                                type="button"
                                className={`filter-pill ${routineGroup === g.id ? "active" : ""}`}
                                onClick={() => setRoutineGroup(g.id)}
                              >
                                {getPresetGroupLabel(g.id, language, resolvedLibraryGroups)}
                              </button>
                            ))}
                        </div>
                      </div>

                      <div className="routine-picker-grid">
                        {filteredRoutinePresets.length === 0 ? (
                          <span className="helper-text" style={{ gridColumn: "1 / -1", padding: 6 }}>
                            {tr(language, "wheelNoPresetMatch")}
                          </span>
                        ) : (
                          filteredRoutinePresets.map((p) => {
                            return (
                              <button
                                key={p.id}
                                type="button"
                                className="routine-pick-chip"
                                title={p.subtitle || p.label}
                                onClick={() => {
                                  if (draft.action.type !== "group") return;
                                  updateAction({
                                    type: "group",
                                    items: [...draft.action.items, p.id],
                                    confirmBeforeRun: Boolean(draft.action.confirmBeforeRun),
                                  });
                                }}
                              >
                                <SlotIcon
                                  name={p.icon}
                                  customIconDataUrl={p.customIconDataUrl}
                                  size={18}
                                />
                                <span className="routine-pick-label">{p.label}</span>
                                <Plus size={13} style={{ marginLeft: "auto", opacity: 0.6, flexShrink: 0 }} />
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>

                    <label style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: "0.85rem", fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(draft.action.confirmBeforeRun)}
                        onChange={(e) => {
                          if (draft.action.type !== "group") return;
                          updateAction({
                            type: "group",
                            items: draft.action.items,
                            confirmBeforeRun: e.target.checked,
                          });
                        }}
                      />
                      {tr(language, "dlgGroupConfirm")}
                    </label>
                  </>
                )}
              </div>
            </div>
          )}

          {draft.action.type === "internal" && (
            <div className="field">
              <label>{tr(language, "dlgInternalLabel")}</label>
              <select
                className="select"
                value={draft.action.command}
                onChange={(e) =>
                  updateAction({
                    type: "internal",
                    command: e.target.value as InternalCommand,
                  })
                }
              >
                <option value="openVolumeDial">{tr(language, "dlgInternalVolume")}</option>
                <option value="openActiveWindows">{tr(language, "dlgInternalActiveWindows")}</option>
                <option value="openKeyboard">{tr(language, "dlgInternalKeyboard")}</option>
                <option value="toggleGameMode">{tr(language, "dlgInternalGameMode")}</option>
                <option value="openSettings">{tr(language, "dlgInternalSettings")}</option>
              </select>
            </div>
          )}

          {/* Icon Section: Vectors, Iconify Online Search (200k+), Image URL & Local File */}
          <div className="field">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <label>{tr(language, "dlgIconLabel")}</label>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div className="segmented">
                  <button
                    type="button"
                    className={iconTab === "vectors" ? "active" : ""}
                    style={{ padding: "4px 9px", fontSize: "0.75rem" }}
                    onClick={() => setIconTab("vectors")}
                  >
                    {tr(language, "dlgIconTabVectors")} ({ICON_NAMES.length})
                  </button>
                  <button
                    type="button"
                    className={iconTab === "online" ? "active" : ""}
                    style={{ padding: "4px 9px", fontSize: "0.75rem" }}
                    onClick={() => {
                      setIconTab("online");
                      if (!onlineQuery.trim() && draft.label.trim() && draft.label !== "New Preset" && draft.label !== "Preset Baru") {
                        const seed = draft.label.trim();
                        setOnlineQuery(seed);
                        void runOnlineIconSearch(seed);
                      }
                    }}
                  >
                    {tr(language, "dlgIconTabOnline")}
                  </button>
                  <button
                    type="button"
                    className={iconTab === "url" ? "active" : ""}
                    style={{ padding: "4px 9px", fontSize: "0.75rem" }}
                    onClick={() => setIconTab("url")}
                  >
                    {tr(language, "dlgIconTabUrlFile")}
                  </button>
                </div>
                {draft.customIconDataUrl && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "4px 9px", fontSize: "0.74rem" }}
                    onClick={() => setDraft({ ...draft, customIconDataUrl: null })}
                  >
                    {tr(language, "dlgUseVectorOnly")}
                  </button>
                )}
              </div>
            </div>

            {draft.customIconDataUrl && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "7px 10px",
                  borderRadius: 9,
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-subtle)",
                  fontSize: "0.8rem",
                }}
              >
                <img
                  src={draft.customIconDataUrl}
                  alt=""
                  width={26}
                  height={26}
                  style={{ objectFit: "contain", borderRadius: 4 }}
                />
                <span>{tr(language, "dlgUsingNativeIcon")}</span>
              </div>
            )}

            {iconError && (
              <span style={{ fontSize: "0.76rem", color: "var(--danger)" }}>{iconError}</span>
            )}

            {iconTab === "vectors" && (
              <>
                <div style={{ position: "relative" }}>
                  <Search
                    size={14}
                    style={{
                      position: "absolute",
                      left: 10,
                      top: "50%",
                      transform: "translateY(-50%)",
                      color: "var(--text-secondary)",
                      pointerEvents: "none",
                    }}
                  />
                  <input
                    aria-label={tr(language, "dlgIconLabel")}
                    className="input"
                    style={{ paddingLeft: 32 }}
                    value={iconQuery}
                    placeholder={tr(language, "dlgIconSearchPlaceholder")}
                    onChange={(e) => setIconQuery(e.target.value)}
                  />
                </div>

                <div className="icon-grid">
                  {filteredIcons.map((name) => (
                    <button
                      key={name}
                      type="button"
                      title={name}
                      className={`icon-choice ${!draft.customIconDataUrl && draft.icon === name ? "selected" : ""}`}
                      onClick={() => setDraft({ ...draft, icon: name, customIconDataUrl: null })}
                    >
                      <SlotIcon name={name} size={16} />
                    </button>
                  ))}
                </div>
              </>
            )}

            {iconTab === "online" && (
              <>
                <div style={{ display: "flex", gap: 8 }}>
                  <div style={{ position: "relative", flex: 1 }}>
                    <Search
                      size={14}
                      style={{
                        position: "absolute",
                        left: 10,
                        top: "50%",
                        transform: "translateY(-50%)",
                        color: "var(--text-secondary)",
                        pointerEvents: "none",
                      }}
                    />
                    <input
                      aria-label={tr(language, "dlgIconTabOnline")}
                      className="input"
                      style={{ paddingLeft: 32 }}
                      value={onlineQuery}
                      placeholder={tr(language, "dlgOnlineIconPlaceholder")}
                      onChange={(e) => setOnlineQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void runOnlineIconSearch(onlineQuery);
                        }
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={onlineLoading || !onlineQuery.trim()}
                    onClick={() => void runOnlineIconSearch(onlineQuery)}
                  >
                    <Search size={13} />
                    {tr(language, "dlgFetchIcon")}
                  </button>
                </div>

                <div className="icon-grid" style={{ gridTemplateColumns: "repeat(9, minmax(0, 1fr))" }}>
                  {onlineLoading ? (
                    <span className="helper-text" style={{ gridColumn: "1 / -1", padding: 10 }}>
                      {tr(language, "dlgSearchingIcons")}
                    </span>
                  ) : onlineIcons.length === 0 ? (
                    <span className="helper-text" style={{ gridColumn: "1 / -1", padding: 10 }}>
                      {tr(language, "dlgNoOnlineIcons")}
                    </span>
                  ) : (
                    onlineIcons.map((id) => {
                      const [prefix, name] = id.split(":");
                      const previewSrc = `https://api.iconify.design/${encodeURIComponent(prefix)}/${encodeURIComponent(name)}.svg?width=32&height=32`;
                      return (
                        <button
                          key={id}
                          type="button"
                          title={id}
                          disabled={iconBusy}
                          className="icon-choice"
                          style={{ height: 38 }}
                          onClick={() => void handlePickOnlineIcon(id)}
                        >
                          <img
                            src={previewSrc}
                            alt={name}
                            width={22}
                            height={22}
                            loading="lazy"
                            style={{ objectFit: "contain" }}
                          />
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            )}

            {iconTab === "url" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", gap: 8 }}>
                  <div style={{ position: "relative", flex: 1 }}>
                    <Link
                      size={14}
                      style={{
                        position: "absolute",
                        left: 10,
                        top: "50%",
                        transform: "translateY(-50%)",
                        color: "var(--text-secondary)",
                        pointerEvents: "none",
                      }}
                    />
                    <input
                      aria-label={tr(language, "dlgIconTabUrlFile")}
                      className="input"
                      style={{ paddingLeft: 32 }}
                      value={iconUrlInput}
                      placeholder={tr(language, "dlgIconUrlPlaceholder")}
                      onChange={(e) => setIconUrlInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleFetchIconUrl();
                        }
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={iconBusy || !iconUrlInput.trim()}
                    style={{ whiteSpace: "nowrap" }}
                    onClick={() => void handleFetchIconUrl()}
                  >
                    <Image size={14} />
                    {tr(language, "dlgFetchIcon")}
                  </button>
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,.ico,.svg"
                    style={{ display: "none" }}
                    onChange={handleUploadIconFile}
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={14} />
                    {tr(language, "dlgUploadIconFile")}
                  </button>
                  {(draft.action.type === "openUrl" || draft.action.type === "webFlow") && (
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={
                        iconBusy ||
                        !(draft.action.type === "openUrl"
                          ? draft.action.url.trim()
                          : draft.action.startUrl.trim())
                      }
                      onClick={() => void handleFetchWebsiteLogo()}
                    >
                      <Globe size={14} />
                      {tr(language, "dlgGetWebLogo")}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="dialog-foot">
          <div style={{ display: "flex", gap: 8 }}>
            {draft.action.type !== "group" && (
              <button
                type="button"
                className="btn-secondary"
                onClick={async () => {
                  await flushInlineSecrets();
                  onTest(draft.label, draft.action);
                }}
              >
                <Play size={14} />
                {tr(language, "dlgTestAction")}
              </button>
            )}
            {!isNew && onDelete && (
              <button
                type="button"
                className="btn-danger"
                onClick={async () => {
                  await cleanupPresetSecrets(draft.action);
                  onDelete(draft.id);
                }}
              >
                <Trash2 size={14} />
                {tr(language, "dlgDeletePreset")}
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn-secondary" onClick={onClose}>
              {tr(language, "dlgCancel")}
            </button>
            <button type="submit" className="btn-primary">
              {tr(language, "dlgSavePreset")}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
};
