import React, { useEffect, useState } from "react";
import {
  Disc3,
  LayoutDashboard,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Save,
  Settings,
  Sliders,
  Sparkles,
  Sun,
  Undo2,
  X,
} from "lucide-react";
import padwheelMarkUrl from "../assets/padwheel-mark.png";
import { tr, type I18nKey } from "../shared/i18n";
import { listen } from "@tauri-apps/api/event";
import { api, isTauriRuntime } from "../shared/tauriApi";
import type {
  ActionConfig,
  AppConfig,
  GamepadSnapshot,
  RuntimeStatus,
} from "../shared/types";
import { AboutView } from "./components/AboutView";
import { ControlsView } from "./components/ControlsView";
import { DashboardView } from "./components/DashboardView";
import { GeneralView } from "./components/GeneralView";
import { WheelEditorView } from "./components/WheelEditorView";

type TabId = "dashboard" | "wheel" | "controls" | "general" | "about";

function initialWheelTargetFromUrl(): { cat: number; slot?: number; sub?: number | null } | undefined {
  if (typeof window === "undefined") return undefined;
  const params = new URLSearchParams(window.location.search);
  const rawCat = params.get("cat");
  if (rawCat === null) return undefined;
  const cat = Number(rawCat);
  if (!Number.isFinite(cat) || cat < 0) return undefined;
  const rawSlot = params.get("slot");
  const rawSub = params.get("sub");
  const slotNum = rawSlot !== null ? Number(rawSlot) : NaN;
  const subNum = rawSub !== null ? Number(rawSub) : NaN;
  return {
    cat: Math.floor(cat),
    slot: Number.isFinite(slotNum) && slotNum >= 0 ? Math.floor(slotNum) : undefined,
    sub: Number.isFinite(subNum) && subNum >= 0 ? Math.floor(subNum) : null,
  };
}

const NAV_ITEMS: Array<{ id: TabId; labelKey: I18nKey; icon: React.ComponentType<{ size?: number }> }> = [
  { id: "dashboard", labelKey: "navDashboard", icon: LayoutDashboard },
  { id: "wheel", labelKey: "navWheel", icon: Disc3 },
  { id: "controls", labelKey: "navControls", icon: Sliders },
  { id: "general", labelKey: "navGeneral", icon: Settings },
  { id: "about", labelKey: "navAbout", icon: Sparkles },
];

const EMPTY_TELEMETRY: GamepadSnapshot = {
  connected: false,
  controllerIndex: null,
  leftX: 0,
  leftY: 0,
  rightX: 0,
  rightY: 0,
  lt: 0,
  rt: 0,
  buttons: [],
};

const VALID_TABS: TabId[] = ["dashboard", "wheel", "controls", "general", "about"];

function initialTabFromUrl(): TabId {
  if (typeof window === "undefined") return "dashboard";
  const param = new URLSearchParams(window.location.search).get("tab") as TabId | null;
  return param && VALID_TABS.includes(param) ? param : "dashboard";
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>(initialTabFromUrl);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("padwheel:sidebarCollapsed") === "1";
    } catch {
      return false;
    }
  });
  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("padwheel:sidebarCollapsed", next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const [navCatRequest, setNavCatRequest] = useState<{
    cat: number;
    slot?: number;
    sub?: number | null;
    nonce: number;
  } | null>(() => {
    const t = initialWheelTargetFromUrl();
    return t ? { ...t, nonce: 1 } : null;
  });
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [savedConfig, setSavedConfig] = useState<AppConfig | null>(null);
  const [undoStack, setUndoStack] = useState<AppConfig[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [banner, setBanner] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [status, setStatus] = useState<RuntimeStatus>({
    mode: "desktop",
    connected: false,
    controllerIndex: null,
    wheel: { open: false, categoryIndex: 0, selectedSlot: 0, stickAngleDeg: null },
    keyboard: { open: false, row: 2, col: 4, layer: "lower", capsLock: false },
    volume: { open: false, volume: 50, muted: false },
  });
  const [telemetry, setTelemetry] = useState<GamepadSnapshot>(EMPTY_TELEMETRY);

  const flashBanner = (kind: "success" | "error", text: string) => {
    setBanner({ kind, text });
    window.setTimeout(() => {
      setBanner((curr) => (curr?.text === text ? null : curr));
    }, 3500);
  };

  useEffect(() => {
    let cancelled = false;
    let unConfig: (() => void) | null = null;
    let unStatus: (() => void) | null = null;
    let unTelemetry: (() => void) | null = null;

    void (async () => {
      const [cfg, rt] = await Promise.all([api.getConfig(), api.getRuntimeStatus()]);
      if (cancelled) return;
      setConfig(cfg);
      setSavedConfig(structuredClone(cfg));
      setUndoStack([]);
      setStatus(rt);

      const uC = await api.onConfigUpdated((nextCfg) => {
        if (cancelled) return;
        setConfig(nextCfg);
        setSavedConfig(structuredClone(nextCfg));
        setUndoStack([]);
        setDirty(false);
      });
      if (cancelled) uC();
      else unConfig = uC;

      const uS = await api.onRuntimeStatus((nextStatus) => {
        if (!cancelled) setStatus(nextStatus);
      });
      if (cancelled) uS();
      else unStatus = uS;

      const uT = await api.onTelemetry((snap) => {
        if (!cancelled) setTelemetry(snap);
      });
      if (cancelled) uT();
      else unTelemetry = uT;
    })();

    let unNav: (() => void) | null = null;
    let unCloseConfirm: (() => void) | null = null;
    if (isTauriRuntime()) {
      void listen<{
        tab?: string;
        categoryIndex?: number | null;
        slotIndex?: number | null;
        subSlotIndex?: number | null;
      }>("settings:navigate", (ev) => {
        const nextTab = ev.payload?.tab as TabId | undefined;
        if (nextTab && VALID_TABS.includes(nextTab)) {
          setActiveTab(nextTab);
        }
        if (typeof ev.payload?.categoryIndex === "number" && ev.payload.categoryIndex >= 0) {
          setNavCatRequest((prev) => ({
            cat: ev.payload.categoryIndex!,
            slot:
              typeof ev.payload.slotIndex === "number" && ev.payload.slotIndex >= 0
                ? ev.payload.slotIndex
                : undefined,
            sub:
              typeof ev.payload.subSlotIndex === "number" && ev.payload.subSlotIndex >= 0
                ? ev.payload.subSlotIndex
                : null,
            nonce: (prev?.nonce ?? 0) + 1,
          }));
        }
      }).then((fn) => {
        if (cancelled) fn();
        else unNav = fn;
      });

      void listen("settings:confirm-close", () => {
        if (!cancelled) setConfirmCloseOpen(true);
      }).then((fn) => {
        if (cancelled) fn();
        else unCloseConfirm = fn;
      });
    }

    return () => {
      cancelled = true;
      unConfig?.();
      unStatus?.();
      unTelemetry?.();
      unNav?.();
      unCloseConfirm?.();
      void api.setSettingsDirty(false);
      void api.setTelemetryEnabled(false);
    };
  }, []);

  // Sync dirty flag to Rust so WindowEvent::CloseRequested warns before discarding edits
  useEffect(() => {
    void api.setSettingsDirty(dirty);
  }, [dirty]);

  // Only stream live 30Hz gamepad telemetry while Dashboard tab is active
  useEffect(() => {
    void api.setTelemetryEnabled(activeTab === "dashboard");
    return () => {
      void api.setTelemetryEnabled(false);
    };
  }, [activeTab]);

  const handleEditConfig = (next: AppConfig) => {
    setConfig((prev) => {
      if (prev) {
        setUndoStack((stack) => [...stack.slice(-29), structuredClone(prev)]);
      }
      return next;
    });
    setDirty(true);
  };

  const lang = config?.general.language ?? "id";
  const uiTheme = config?.general.uiTheme ?? "light";

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.theme = uiTheme;
    }
    try {
      window.localStorage.setItem("padwheel-ui-theme", uiTheme);
    } catch {
      // Ignore storage errors
    }
  }, [uiTheme]);

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    const remaining = undoStack.slice(0, -1);
    setUndoStack(remaining);
    setConfig(previous);
    const matchesSaved =
      savedConfig !== null && JSON.stringify(previous) === JSON.stringify(savedConfig);
    setDirty(!matchesSaved);
  };

  const handleCancelChanges = () => {
    if (!savedConfig) return;
    setConfig(structuredClone(savedConfig));
    setUndoStack([]);
    setDirty(false);
    flashBanner("success", tr(savedConfig.general.language, "bannerDiscarded"));
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
        if (undoStack.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const handleSave = async () => {
    if (!config) return;
    setSaving(true);
    try {
      const saved = await api.saveConfig(config);
      setConfig(saved);
      setSavedConfig(structuredClone(saved));
      setUndoStack([]);
      setDirty(false);
      flashBanner("success", tr(saved.general.language, "bannerSaved"));
    } catch (err) {
      flashBanner("error", `${tr(lang, "bannerSaveErr")} ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleTestAction = async (label: string, action: ActionConfig) => {
    if (dirty && config) {
      const saved = await api.saveConfig(config);
      setSavedConfig(structuredClone(saved));
      setUndoStack([]);
      setDirty(false);
    }
    try {
      await api.testAction(label, action);
      flashBanner("success", `${tr(lang, "bannerTestRun")} "${label}"...`);
    } catch (err) {
      flashBanner("error", `${tr(lang, "bannerTestErr")} ${String(err)}`);
    }
  };

  const handleTestRumble = async () => {
    try {
      await api.testRumble();
      flashBanner("success", tr(lang, "bannerRumbleSent"));
    } catch (err) {
      flashBanner("error", String(err));
    }
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab)!;

  return (
    <div
      className={`app-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}
      onContextMenu={(e) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA") {
          e.preventDefault();
        }
      }}
    >
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="brand-lockup" title={sidebarCollapsed ? "PadWheel" : undefined}>
          <span className="brand-mark">
            <img src={padwheelMarkUrl} alt="" width={24} height={24} style={{ display: "block" }} />
          </span>
          {!sidebarCollapsed && <span className="brand-title">PadWheel</span>}
        </div>

        <nav className="nav-list" aria-label="Navigasi Control Center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const label = tr(lang, item.labelKey);
            return (
              <button
                key={item.id}
                type="button"
                title={sidebarCollapsed ? label : undefined}
                aria-label={label}
                className={`nav-item ${activeTab === item.id ? "active" : ""}`}
                onClick={() => setActiveTab(item.id)}
              >
                <Icon size={18} />
                {!sidebarCollapsed && <span>{label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          {!sidebarCollapsed && (
            <>
              <div className="status-row">
                <span>{tr(lang, "sidebarController")}</span>
                <span className={`status-value ${status.connected || telemetry.connected ? "online" : ""}`}>
                  {status.connected || telemetry.connected
                    ? tr(lang, "sidebarConnected")
                    : tr(lang, "sidebarStandby")}
                </span>
              </div>
              <div className="status-row">
                <span>{tr(lang, "sidebarStatus")}</span>
                <span
                  className={`status-value ${
                    status.mode === "desktop" ? "online" : "paused"
                  }`}
                >
                  {status.mode === "desktop"
                    ? tr(lang, "sidebarModeDesktop")
                    : status.mode === "wheelOpen"
                      ? tr(lang, "sidebarModeWheel")
                      : tr(lang, "sidebarModePaused")}
                </span>
              </div>
            </>
          )}
          <button
            type="button"
            className="btn-secondary"
            title={sidebarCollapsed ? tr(lang, "sidebarOpenWheel") : undefined}
            aria-label={tr(lang, "sidebarOpenWheel")}
            style={{ width: "100%", justifyContent: "center" }}
            onClick={() => void api.openWheel()}
          >
            <Disc3 size={15} />
            {!sidebarCollapsed && tr(lang, "sidebarOpenWheel")}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="main-stage">
        <header className="topbar">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button
              type="button"
              className="btn-icon-subtle"
              title={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
              aria-label={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
              onClick={toggleSidebar}
            >
              {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>
            <h1 className="topbar-title">{tr(lang, activeNav.labelKey)}</h1>
          </div>
          <div className="topbar-actions">
            {dirty && (
              <span style={{ fontSize: "0.8125rem", color: "var(--warning)", fontWeight: 600 }}>
                {tr(lang, "topbarUnsaved")}
              </span>
            )}
            {undoStack.length > 0 && (
              <button
                type="button"
                className="btn-secondary"
                disabled={saving}
                onClick={handleUndo}
              >
                <Undo2 size={15} />
                {tr(lang, "topbarUndo")}
              </button>
            )}
            {dirty && (
              <button
                type="button"
                className="btn-secondary"
                disabled={saving}
                onClick={handleCancelChanges}
              >
                <X size={15} />
                {tr(lang, "topbarCancel")}
              </button>
            )}
            <button
              type="button"
              className="btn-secondary"
              aria-label={tr(lang, "topbarToggleTheme")}
              title={tr(lang, "topbarToggleTheme")}
              disabled={!config}
              onClick={() => {
                if (!config) return;
                handleEditConfig({
                  ...config,
                  general: {
                    ...config.general,
                    uiTheme: uiTheme === "dark" ? "light" : "dark",
                  },
                });
              }}
            >
              {uiTheme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={!config || saving}
              onClick={() => void handleSave()}
            >
              <Save size={15} />
              {saving ? tr(lang, "topbarSaving") : tr(lang, "topbarSave")}
            </button>
          </div>
        </header>

        <div className="page-content">
          {banner && <div className={`banner-msg ${banner.kind}`}>{banner.text}</div>}

          {!config ? (
            <div className="panel">{tr(lang, "loadingConfig")}</div>
          ) : (
            <>
              {activeTab === "dashboard" && (
                <DashboardView
                  config={config}
                  status={status}
                  telemetry={telemetry}
                  onOpenWheel={() => void api.openWheel()}
                  onOpenKeyboard={() => void api.openKeyboard()}
                  onOpenVolumeDial={() => void api.openVolumeDial()}
                  onToggleGameMode={() => void api.toggleGameMode()}
                  onTestRumble={() => void handleTestRumble()}
                />
              )}

              {activeTab === "wheel" && (
                <WheelEditorView
                  config={config}
                  requestedCategory={navCatRequest}
                  onChangeConfig={handleEditConfig}
                  onTestAction={(label, action) => void handleTestAction(label, action)}
                />
              )}

              {activeTab === "controls" && (
                <ControlsView config={config} onChangeConfig={handleEditConfig} />
              )}

              {activeTab === "general" && (
                <GeneralView
                  config={config}
                  onChangeConfig={handleEditConfig}
                  onExportJson={async () => {
                    const raw = await api.exportConfigJson();
                    flashBanner("success", tr(lang, "bannerExported"));
                    return raw;
                  }}
                  onImportJson={async (raw) => {
                    try {
                      const imported = await api.importConfigJson(raw);
                      setConfig(imported);
                      setSavedConfig(structuredClone(imported));
                      setUndoStack([]);
                      setDirty(false);
                      flashBanner("success", tr(imported.general.language, "bannerImported"));
                    } catch (err) {
                      flashBanner("error", String(err));
                    }
                  }}
                  onResetDefaults={async () => {
                    const reset = await api.resetConfig();
                    setConfig(reset);
                    setSavedConfig(structuredClone(reset));
                    setUndoStack([]);
                    setDirty(false);
                    flashBanner("success", tr(reset.general.language, "bannerReset"));
                  }}
                />
              )}
              {activeTab === "about" && (
                <AboutView language={lang} onOpenWheel={() => void api.openWheel()} />
              )}
            </>
          )}
        </div>
      </main>

      {confirmCloseOpen && (
        <div
          className="os-drop-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setConfirmCloseOpen(false);
          }}
        >
          <div className="os-drop-modal" style={{ maxWidth: 420 }}>
            <div className="os-drop-modal-head">
              <strong>{tr(lang, "closeConfirmTitle")}</strong>
              <button
                type="button"
                className="icon-btn"
                aria-label={tr(lang, "closeConfirmCancel")}
                disabled={saving}
                onClick={() => setConfirmCloseOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>
              {tr(lang, "closeConfirmDesc")}
            </p>
            <div className="os-drop-modal-actions" style={{ justifyContent: "flex-end", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn-secondary"
                disabled={saving}
                onClick={() => setConfirmCloseOpen(false)}
              >
                {tr(lang, "closeConfirmCancel")}
              </button>
              <button
                type="button"
                className="btn-danger"
                disabled={saving}
                onClick={() => {
                  setConfirmCloseOpen(false);
                  void api.forceCloseSettings();
                }}
              >
                {tr(lang, "closeConfirmDiscard")}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={saving || !config}
                onClick={async () => {
                  if (!config) return;
                  setSaving(true);
                  try {
                    const saved = await api.saveConfig(config);
                    setConfig(saved);
                    setSavedConfig(structuredClone(saved));
                    setUndoStack([]);
                    setDirty(false);
                    setConfirmCloseOpen(false);
                    await api.forceCloseSettings();
                  } catch (err) {
                    setConfirmCloseOpen(false);
                    flashBanner("error", `${tr(lang, "bannerSaveErr")} ${String(err)}`);
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                <Save size={14} />
                {tr(lang, "closeConfirmSave")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
