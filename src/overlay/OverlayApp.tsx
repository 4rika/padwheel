import React, { useEffect, useRef, useState } from "react";
import { Pipette } from "lucide-react";
import { tr } from "../shared/i18n";
import { api, isTauriRuntime } from "../shared/tauriApi";
import { resolveDisplayWheelSlots } from "../shared/wheelGeometry";
import type {
  ActiveWindowInfo,
  AppConfig,
  EyedropperState,
  HudToastPayload,
  KeyboardOverlayState,
  VolumeOverlayState,
  WheelOverlayState,
} from "../shared/types";
import { ConsoleKeyboard } from "./ConsoleKeyboard";
import { RadialWheel } from "./RadialWheel";
import { VolumeDial } from "./VolumeDial";
import { playHudBack, playHudCategory, playHudConfirm, playHudOpen, playHudTick } from "./sound";

export const OverlayApp: React.FC = () => {
  const search = typeof window !== "undefined" && !isTauriRuntime() ? window.location.search : "";
  const previewKb = search.includes("keyboard=1");
  const previewVol = search.includes("volume=1");

  const [config, setConfig] = useState<AppConfig | null>(null);
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() =>
    typeof window !== "undefined"
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1920, height: 1080 }
  );
  const [wheel, setWheel] = useState<WheelOverlayState>({
    open: !isTauriRuntime() && !previewKb && !previewVol,
    categoryIndex: 0,
    selectedSlot: 0,
    activeGroupSlot: null,
    selectedSubSlot: null,
    pendingConfirm: null,
    pendingConfirmSub: null,
    stickAngleDeg: 0,
  });
  const [keyboard, setKeyboard] = useState<KeyboardOverlayState>({
    open: previewKb,
    row: 2,
    col: 4,
    layer: "lower",
    capsLock: false,
  });
  const [volume, setVolume] = useState<VolumeOverlayState>({
    open: previewVol,
    volume: 68,
    muted: false,
  });
  const [activeWindowsList, setActiveWindowsList] = useState<ActiveWindowInfo[]>([]);
  const [toasts, setToasts] = useState<Array<HudToastPayload & { leaving?: boolean }>>([]);
  const [pulseSlot, setPulseSlot] = useState<number | null>(null);
  const [contextTarget, setContextTarget] = useState<{
    slotIndex: number;
    subIndex: number | null;
  } | null>(null);
  const [eyedropper, setEyedropper] = useState<EyedropperState>({
    active: false,
    x: 0,
    y: 0,
    hex: "",
  });

  const prevWheelRef = useRef<WheelOverlayState>(wheel);
  const prevKbRef = useRef<KeyboardOverlayState>(keyboard);
  const prevVolRef = useRef<VolumeOverlayState>(volume);
  const configRef = useRef<AppConfig | null>(null);
  const toastTimers = useRef<Map<string, number>>(new Map());
  const pulseTimerRef = useRef<number | null>(null);
  const lastConfirmTsRef = useRef<number>(0);

  const triggerLaunchPulse = (slotIdx: number) => {
    lastConfirmTsRef.current = Date.now();
    setPulseSlot(slotIdx);
    if (pulseTimerRef.current !== null) {
      window.clearTimeout(pulseTimerRef.current);
    }
    pulseTimerRef.current = window.setTimeout(() => {
      setPulseSlot(null);
      pulseTimerRef.current = null;
    }, 180);
  };

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    let cancelled = false;
    let unlistenWheel: (() => void) | null = null;
    let unlistenKb: (() => void) | null = null;
    let unlistenVol: (() => void) | null = null;
    let unlistenToast: (() => void) | null = null;
    let unlistenConfig: (() => void) | null = null;
    let unlistenEyedropper: (() => void) | null = null;

    const bind = (fn: () => void, assign: (u: () => void) => void) => {
      if (cancelled) {
        fn();
      } else {
        assign(fn);
      }
    };

    void (async () => {
      // Register live listeners FIRST so no wheel/keyboard/volume open event during startup is ever missed
      const uConfig = await api.onConfigUpdated((nextCfg) => {
        if (!cancelled) setConfig(nextCfg);
      });
      bind(uConfig, (u) => {
        unlistenConfig = u;
      });

      const uWheel = await api.onWheelState((nextState) => {
        if (cancelled) return;
        const prev = prevWheelRef.current;
        if (
          prev.open === nextState.open &&
          prev.categoryIndex === nextState.categoryIndex &&
          prev.selectedSlot === nextState.selectedSlot &&
          (prev.activeGroupSlot ?? null) === (nextState.activeGroupSlot ?? null) &&
          (prev.selectedSubSlot ?? null) === (nextState.selectedSubSlot ?? null) &&
          (prev.pendingConfirm ?? null) === (nextState.pendingConfirm ?? null) &&
          (prev.pendingConfirmSub ?? null) === (nextState.pendingConfirmSub ?? null) &&
          (prev.stickAngleDeg ?? null) === (nextState.stickAngleDeg ?? null) &&
          (prev.anchorX ?? null) === (nextState.anchorX ?? null) &&
          (prev.anchorY ?? null) === (nextState.anchorY ?? null)
        ) {
          return;
        }
        const c = configRef.current;
        if (c?.general.enableSound) {
          if (!prev.open && nextState.open) {
            playHudOpen(c.general.soundVolume);
          } else if (prev.open && !nextState.open) {
            if (Date.now() - lastConfirmTsRef.current > 260) {
              playHudBack(c.general.soundVolume);
            }
          } else if (nextState.open && prev.categoryIndex !== nextState.categoryIndex) {
            playHudCategory(c.general.soundVolume);
          } else if (
            nextState.open &&
            (prev.selectedSlot !== nextState.selectedSlot ||
              prev.selectedSubSlot !== nextState.selectedSubSlot ||
              prev.activeGroupSlot !== nextState.activeGroupSlot)
          ) {
            playHudTick(c.general.soundVolume);
          }
        }
        prevWheelRef.current = nextState;
        setWheel(nextState);
      });
      bind(uWheel, (u) => {
        unlistenWheel = u;
      });

      const uKb = await api.onKeyboardState((nextKb) => {
        if (cancelled) return;
        const prev = prevKbRef.current;
        const c = configRef.current;
        if (c?.general.enableSound) {
          if (!prev.open && nextKb.open) {
            playHudOpen(c.general.soundVolume);
          } else if (nextKb.open && (prev.row !== nextKb.row || prev.col !== nextKb.col)) {
            playHudTick(c.general.soundVolume * 0.75);
          }
        }
        prevKbRef.current = nextKb;
        setKeyboard(nextKb);
      });
      bind(uKb, (u) => {
        unlistenKb = u;
      });

      const uVol = await api.onVolumeState((nextVol) => {
        if (cancelled) return;
        const prev = prevVolRef.current;
        const c = configRef.current;
        if (c?.general.enableSound && !prev.open && nextVol.open) {
          playHudOpen(c.general.soundVolume);
        }
        prevVolRef.current = nextVol;
        setVolume(nextVol);
      });
      bind(uVol, (u) => {
        unlistenVol = u;
      });

      const uToast = await api.onHudToast((toast) => {
        if (cancelled) return;
        setToasts((curr) => {
          if (curr.some((t) => t.id === toast.id)) return curr;
          return [...curr.slice(-2), toast];
        });
        const existingTimer = toastTimers.current.get(toast.id);
        if (existingTimer !== undefined) {
          window.clearTimeout(existingTimer);
        }
        const holdMs = toast.kind === "error" ? 1800 : 650;
        const exitMs = 240;
        const tid = window.setTimeout(() => {
          setToasts((curr) =>
            curr.map((t) => (t.id === toast.id ? { ...t, leaving: true } : t))
          );
          const removeTid = window.setTimeout(() => {
            setToasts((curr) => curr.filter((t) => t.id !== toast.id));
            toastTimers.current.delete(toast.id);
          }, exitMs);
          toastTimers.current.set(toast.id, removeTid);
        }, holdMs);
        toastTimers.current.set(toast.id, tid);
      });
      bind(uToast, (u) => {
        unlistenToast = u;
      });

      const uEye = await api.onEyedropperState((st) => {
        if (!cancelled) setEyedropper(st);
      });
      bind(uEye, (u) => {
        unlistenEyedropper = u;
      });

      if (cancelled) return;
      const [cfg, status] = await Promise.all([api.getConfig(), api.getRuntimeStatus()]);
      if (cancelled) return;
      setConfig(cfg);
      if (isTauriRuntime()) {
        setWheel(status.wheel);
        setKeyboard(status.keyboard);
        setVolume(status.volume);
        prevWheelRef.current = status.wheel;
        prevKbRef.current = status.keyboard;
        prevVolRef.current = status.volume;
      }
    })();

    return () => {
      cancelled = true;
      unlistenWheel?.();
      unlistenKb?.();
      unlistenVol?.();
      unlistenToast?.();
      unlistenConfig?.();
      unlistenEyedropper?.();
      for (const tid of toastTimers.current.values()) {
        window.clearTimeout(tid);
      }
      toastTimers.current.clear();
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
        pulseTimerRef.current = null;
      }
    };
  }, []);

  // Sync viewport dimensions on resize and whenever the wheel opens (handles multi-monitor DPI)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncViewport = () => {
      const nextW = window.innerWidth;
      const nextH = window.innerHeight;
      setViewport((prev) =>
        prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }
      );
    };
    syncViewport();
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, [wheel.open]);

  // Keep the transparent overlay warm & click-through when idle (avoiding WebView2
  // compositor suspend/hide flicker); only sync click-through state when all stages close.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    if (!wheel.open && !keyboard.open && !volume.open && toasts.length === 0) {
      void api.hideOverlayIfIdle();
    }
  }, [wheel.open, keyboard.open, volume.open, toasts.length]);

  // Pre-fetch open desktop windows with live thumbnails whenever the wheel opens
  // on a category containing an "Active Windows" slot so hovering it blooms instantly.
  useEffect(() => {
    if (!wheel.open || !config) {
      if (!wheel.open) setActiveWindowsList([]);
      return;
    }
    const cats = config.wheel.categories;
    const cat = cats[wheel.categoryIndex % Math.max(1, cats.length)];
    const hasActiveWinSlot = Boolean(
      cat?.slots.some(
        (s) => s && s.action.type === "internal" && s.action.command === "openActiveWindows"
      )
    );
    if (!hasActiveWinSlot) {
      setActiveWindowsList([]);
      return;
    }
    let cancelled = false;
    void api.getActiveWindows().then((list) => {
      if (!cancelled) setActiveWindowsList(list);
    });
    return () => {
      cancelled = true;
    };
  }, [wheel.open, wheel.categoryIndex, config]);

  // Clear right-click Edit/Cancel popup whenever the wheel closes or switches category
  useEffect(() => {
    setContextTarget(null);
  }, [wheel.open, wheel.categoryIndex]);

  // Keyboard fallback navigation when wheel is open
  useEffect(() => {
    if (!wheel.open || !config) return;
    const catCount = config.wheel.categories.length || 1;
    const activeCat = config.wheel.categories[wheel.categoryIndex % catCount];
    const displaySlots = resolveDisplayWheelSlots(activeCat, false);
    const sliceCount = Math.max(2, displaySlots.length);
    const activeGroupIdx = wheel.activeGroupSlot ?? null;
    const groupItemCount = (() => {
      if (activeGroupIdx === null) return 0;
      const s = displaySlots[activeGroupIdx]?.slot;
      if (s && s.action.type === "internal" && s.action.command === "openActiveWindows") {
        return activeWindowsList.length;
      }
      return s && s.action.type === "group" ? s.action.items.length : 0;
    })();

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (contextTarget !== null) {
          setContextTarget(null);
        } else if (
          activeGroupIdx !== null &&
          (wheel.pendingConfirm === null || wheel.pendingConfirm === undefined)
        ) {
          void api.selectWheelSlot(wheel.categoryIndex, activeGroupIdx, true, null, null);
        } else {
          void api.closeWheel();
        }
      } else if (e.key === "Tab") {
        e.preventDefault();
        const delta = e.shiftKey ? -1 : 1;
        const nextCat = (wheel.categoryIndex + delta + catCount) % catCount;
        void api.selectWheelSlot(nextCat, wheel.selectedSlot, true, null, null);
      } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
        if (activeGroupIdx !== null && groupItemCount > 0) {
          const nextSub = ((wheel.selectedSubSlot ?? -1) + 1) % groupItemCount;
          void api.selectWheelSlot(wheel.categoryIndex, activeGroupIdx, true, activeGroupIdx, nextSub);
        } else {
          const next = ((wheel.selectedSlot ?? -1) + 1) % sliceCount;
          void api.selectWheelSlot(wheel.categoryIndex, next, true, null, null);
        }
      } else if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
        if (activeGroupIdx !== null && groupItemCount > 0) {
          const nextSub = ((wheel.selectedSubSlot ?? 0) + groupItemCount - 1) % groupItemCount;
          void api.selectWheelSlot(wheel.categoryIndex, activeGroupIdx, true, activeGroupIdx, nextSub);
        } else {
          const next = ((wheel.selectedSlot ?? 0) + sliceCount - 1) % sliceCount;
          void api.selectWheelSlot(wheel.categoryIndex, next, true, null, null);
        }
      } else if (e.key === "q" || e.key === "Q") {
        void api.selectWheelSlot((wheel.categoryIndex + catCount - 1) % catCount, wheel.selectedSlot, true, null, null);
      } else if (e.key === "e" || e.key === "E") {
        void api.selectWheelSlot((wheel.categoryIndex + 1) % catCount, wheel.selectedSlot, true, null, null);
      } else if (e.key === "Enter") {
        if (wheel.pendingConfirm !== null && wheel.pendingConfirm !== undefined) {
          if (config.general.enableSound) playHudConfirm(config.general.soundVolume);
          void api.executeWheelSlot(
            wheel.categoryIndex,
            wheel.pendingConfirm,
            wheel.pendingConfirmSub ?? null
          );
        } else if (
          activeGroupIdx !== null &&
          wheel.selectedSubSlot !== null &&
          wheel.selectedSubSlot !== undefined
        ) {
          if (config.general.enableSound) playHudConfirm(config.general.soundVolume);
          void api.executeWheelSlot(wheel.categoryIndex, activeGroupIdx, wheel.selectedSubSlot);
        } else if (wheel.selectedSlot !== null) {
          if (config.general.enableSound) playHudConfirm(config.general.soundVolume);
          void api.executeWheelSlot(wheel.categoryIndex, wheel.selectedSlot);
        }
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [wheel, config, contextTarget]);

  const categories = config?.wheel.categories ?? [];
  const overlayTheme = config?.general.overlayTheme ?? "graphite";
  const lang = config?.general.language ?? "id";
  const triggerHint =
    config?.wheel.triggerMode === "holdRelease"
      ? tr(lang, "ovTriggerRelease")
      : tr(lang, "ovTriggerClick");

  const wheelScale = config?.general.wheelScale ?? 1.0;
  const baseTargetSize = Math.round(448 * wheelScale);
  const maxSafeSize = Math.floor(Math.min(viewport.width, viewport.height) * 0.5);
  const computedWheelSize = Math.max(280, Math.min(baseTargetSize, maxSafeSize));

  // Anchor wheel at cursor when triggered via mouse/keyboard (auto-clamped inside viewport),
  // or stay cleanly centered when triggered via gamepad.
  const isCursorTriggered =
    wheel.anchorX !== null &&
    wheel.anchorX !== undefined &&
    wheel.anchorY !== null &&
    wheel.anchorY !== undefined;
  const halfWheel = computedWheelSize / 2;
  const outerAllowance = Math.round(computedWheelSize * 0.16);
  const padX = Math.min(viewport.width / 2, halfWheel + outerAllowance);
  const padTop = Math.min(viewport.height / 2, halfWheel + outerAllowance);
  const padBottom = Math.min(
    viewport.height / 2,
    halfWheel + (isCursorTriggered ? outerAllowance : 68)
  );
  const wheelCenterX = isCursorTriggered
    ? Math.max(padX, Math.min(viewport.width - padX, wheel.anchorX! * viewport.width))
    : viewport.width / 2;
  const wheelCenterY = isCursorTriggered
    ? Math.max(padTop, Math.min(viewport.height - padBottom, wheel.anchorY! * viewport.height))
    : viewport.height / 2;

  return (
    <div
      className="overlay-root"
      onContextMenu={(e) => {
        e.preventDefault();
        if (contextTarget !== null) {
          setContextTarget(null);
          return;
        }
        if (wheel.open) void api.closeWheel();
        else if (volume.open) void api.closeVolumeDial();
      }}
    >
      {/* HUD Toast Stack */}
      {toasts.length > 0 && (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`hud-toast ${overlayTheme} ${t.kind}${t.leaving ? " leaving" : ""}`}>
              <div className="hud-toast-title">{t.title}</div>
              <div className="hud-toast-msg">{t.message}</div>
            </div>
          ))}
        </div>
      )}

      {/* Subtle Backdrop when Wheel or Volume Dial is open */}
      <button
        type="button"
        aria-label="Tutup Overlay"
        tabIndex={wheel.open || volume.open ? 0 : -1}
        className={`overlay-backdrop ${wheel.open || volume.open ? "open" : ""}`}
        onClick={() => {
          if (contextTarget !== null) {
            setContextTarget(null);
            return;
          }
          if (wheel.open) void api.closeWheel();
          if (volume.open) void api.closeVolumeDial();
        }}
      />

      {/* Huly-Inspired Tactile Radial Wheel */}
      <div
        className={`wheel-stage ${wheel.open ? "open" : ""}`}
        style={{
          left: `${wheelCenterX.toFixed(1)}px`,
          top: `${wheelCenterY.toFixed(1)}px`,
        }}
      >
        {categories.length > 0 && (
          <RadialWheel
            categories={categories}
            presets={config?.presets ?? []}
            activeWindows={activeWindowsList}
            categoryIndex={wheel.categoryIndex}
            selectedSlot={wheel.selectedSlot}
            activeGroupSlot={wheel.activeGroupSlot ?? null}
            selectedSubSlot={wheel.selectedSubSlot ?? null}
            pendingConfirm={wheel.pendingConfirm ?? null}
            pendingConfirmSub={wheel.pendingConfirmSub ?? null}
            contextMenuTarget={contextTarget}
            pulseSlot={pulseSlot}
            stickAngleDeg={wheel.stickAngleDeg}
            size={computedWheelSize}
            theme={overlayTheme}
            opacity={config?.general.wheelOpacity ?? 0.8}
            language={lang}
            interactive={wheel.open}
            hoverSelect={true}
            showHints={!isCursorTriggered}
            triggerModeLabel={triggerHint}
            onSelectSlot={(idx) => {
              if (wheel.pendingConfirm !== null && wheel.pendingConfirm !== undefined) return;
              if (
                idx === wheel.selectedSlot &&
                (wheel.activeGroupSlot ?? null) === null &&
                (wheel.selectedSubSlot ?? null) === null
              ) {
                return;
              }
              if (config?.general.enableSound && idx !== null) {
                playHudTick(config.general.soundVolume);
              }
              const activeCat = categories[wheel.categoryIndex % Math.max(1, categories.length)];
              const sliceN = Math.max(2, resolveDisplayWheelSlots(activeCat, false).length);
              const nextState: WheelOverlayState = {
                ...wheel,
                selectedSlot: idx,
                activeGroupSlot: null,
                selectedSubSlot: null,
                stickAngleDeg: idx !== null ? idx * (360 / sliceN) : null,
              };
              prevWheelRef.current = nextState;
              setWheel(nextState);
              void api.selectWheelSlot(wheel.categoryIndex, idx, false, null, null);
            }}
            onSelectSubSlot={(groupSlot, subIdx) => {
              if (wheel.pendingConfirm !== null && wheel.pendingConfirm !== undefined) return;
              if (
                wheel.selectedSlot === groupSlot &&
                (wheel.selectedSubSlot ?? null) === subIdx
              ) {
                return;
              }
              if (config?.general.enableSound && subIdx !== null) {
                playHudTick(config.general.soundVolume);
              }
              const nextState: WheelOverlayState = {
                ...wheel,
                selectedSlot: groupSlot,
                selectedSubSlot: subIdx,
              };
              prevWheelRef.current = nextState;
              setWheel(nextState);
              void api.selectWheelSlot(
                wheel.categoryIndex,
                groupSlot,
                false,
                subIdx !== null ? groupSlot : null,
                subIdx
              );
            }}
            onExecuteSlot={(idx) => {
              const activeCat = categories[wheel.categoryIndex % Math.max(1, categories.length)];
              const clickedSlot = resolveDisplayWheelSlots(activeCat, false)[idx]?.slot;
              if (
                clickedSlot?.action.type === "internal" &&
                clickedSlot.action.command === "openActiveWindows"
              ) {
                if (config?.general.enableSound) playHudTick(config.general.soundVolume);
                void api.getActiveWindows().then((list) => setActiveWindowsList(list));
                return;
              }
              triggerLaunchPulse(idx);
              if (config?.general.enableSound) {
                playHudConfirm(config.general.soundVolume);
              }
              void api.executeWheelSlot(wheel.categoryIndex, idx);
            }}
            onExecuteSubSlot={(groupSlot, subIdx) => {
              const activeCat = categories[wheel.categoryIndex % Math.max(1, categories.length)];
              const parentSlot = resolveDisplayWheelSlots(activeCat, false)[groupSlot]?.slot;
              if (
                parentSlot?.action.type === "internal" &&
                parentSlot.action.command === "openActiveWindows"
              ) {
                const targetWin = activeWindowsList[subIdx];
                if (targetWin) {
                  triggerLaunchPulse(groupSlot);
                  if (config?.general.enableSound) playHudConfirm(config.general.soundVolume);
                  void api.focusActiveWindow(targetWin.hwnd);
                }
                return;
              }
              triggerLaunchPulse(groupSlot);
              if (config?.general.enableSound) {
                playHudConfirm(config.general.soundVolume);
              }
              void api.executeWheelSlot(wheel.categoryIndex, groupSlot, subIdx);
            }}
            onConfirmSlot={(idx, subIdx) => {
              triggerLaunchPulse(idx);
              if (config?.general.enableSound) {
                playHudConfirm(config.general.soundVolume);
              }
              void api.executeWheelSlot(wheel.categoryIndex, idx, subIdx ?? null);
            }}
            onCancelConfirm={() => {
              if (config?.general.enableSound) {
                playHudBack(config.general.soundVolume);
              }
              void api.closeWheel();
            }}
            onContextMenuSlot={(slotIdx, subIdx) => {
              if (config?.general.enableSound) {
                playHudTick(config.general.soundVolume);
              }
              setContextTarget({ slotIndex: slotIdx, subIndex: subIdx });
            }}
            onEditContextSlot={(slotIdx, subIdx) => {
              if (config?.general.enableSound) {
                playHudConfirm(config.general.soundVolume);
              }
              setContextTarget(null);
              void api.openWheelEditor(wheel.categoryIndex, slotIdx, subIdx);
            }}
            onCancelContext={() => {
              if (config?.general.enableSound) {
                playHudBack(config.general.soundVolume);
              }
              setContextTarget(null);
            }}
            onFocusActiveWindow={(hwnd) => {
              if (config?.general.enableSound) {
                playHudConfirm(config.general.soundVolume);
              }
              void api.focusActiveWindow(hwnd);
            }}
            onOutsideClick={() => {
              if (contextTarget !== null) {
                setContextTarget(null);
                return;
              }
              void api.closeWheel();
            }}
            onSwitchCategory={(nextCat) => {
              if (config?.general.enableSound) {
                playHudCategory(config.general.soundVolume);
              }
              setWheel((w) => ({
                ...w,
                categoryIndex: nextCat,
                activeGroupSlot: null,
                selectedSubSlot: null,
              }));
              void api.selectWheelSlot(nextCat, wheel.selectedSlot, true, null, null);
            }}
          />
        )}
      </div>

      {/* Circular Volume Dial (0-100%, Right Analog Stick) */}
      <VolumeDial
        state={volume}
        theme={overlayTheme}
        language={lang}
        onSetVolume={(pct) => {
          setVolume((v) => ({ ...v, volume: pct, muted: pct > 0 ? false : v.muted }));
          void api.setVolumePercent(pct);
        }}
        onToggleMute={() => {
          setVolume((v) => ({ ...v, muted: !v.muted }));
          void api.toggleVolumeMute();
        }}
        onClose={() => void api.closeVolumeDial()}
      />

      {/* Console Virtual Keyboard (bottom-docked, WS_EX_NOACTIVATE) */}
      <ConsoleKeyboard
        state={keyboard}
        theme={overlayTheme}
        language={lang}
        onPressCell={(r, c) => {
          if (config?.general.enableSound) playHudTick(config.general.soundVolume);
          void api.keyboardPressCell(r, c);
        }}
        onSpecialAction={(act) => void api.keyboardSpecialAction(act)}
        onClose={() => void api.closeKeyboard()}
      />

      {/* Native Screen Eyedropper Reticle & Live #HEX Badge (hollow center so GetPixel reads desktop) */}
      {eyedropper.active && eyedropper.hex && (() => {
        const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
        const cx = eyedropper.x / dpr;
        const cy = eyedropper.y / dpr;
        const vw = typeof window !== "undefined" ? window.innerWidth : 1920;
        const vh = typeof window !== "undefined" ? window.innerHeight : 1080;
        const flipX = cx > vw - 160;
        const flipY = cy > vh - 76;
        return (
          <div
            className="eyedropper-cursor-layer"
            style={{ transform: `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)` }}
          >
            <div className="eyedropper-reticle" />
            <div
              className="eyedropper-pill"
              style={{
                transform: `translate(${flipX ? "-112%" : "18px"}, ${flipY ? "-118%" : "18px"})`,
              }}
            >
              {eyedropper.hex.startsWith("#") && (
                <>
                  <Pipette size={13} />
                  <span
                    className="eyedropper-swatch"
                    style={{ backgroundColor: eyedropper.hex }}
                  />
                </>
              )}
              <span className="eyedropper-hex">{eyedropper.hex.toUpperCase()}</span>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
