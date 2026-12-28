import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  GripVertical,
  Layers,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { RadialWheel } from "../../overlay/RadialWheel";
import { getDirectionLabel, getPresetGroupLabel, tr } from "../../shared/i18n";
import { SlotIcon } from "../../shared/icons";
import { api } from "../../shared/tauriApi";
import {
  pointToOuterSliceIndex,
  pointToSliceIndex,
  resolveDisplayWheelSlots,
} from "../../shared/wheelGeometry";
import {
  getResolvedLibraryGroups,
  type ActionConfig,
  type ActionPreset,
  type AppConfig,
  type InstalledApp,
  type PresetGroup,
  type WheelCategory,
  type WheelSlot,
} from "../../shared/types";
import { AccentColorPicker } from "./AccentColorPicker";
import { PresetEditDialog } from "./PresetEditDialog";

interface WheelEditorViewProps {
  config: AppConfig;
  requestedCategory?: { cat: number; slot?: number; sub?: number | null; nonce: number } | null;
  onChangeConfig: (next: AppConfig) => void;
  onTestAction: (label: string, action: ActionConfig) => void;
}

type DragPayload =
  | { source: "preset"; presetId: string; label: string; icon: string; customIconDataUrl?: string | null }
  | { source: "slot"; slotIndex: number; label: string; icon: string; customIconDataUrl?: string | null }
  | {
      source: "subSlot";
      groupSlotIndex: number;
      subIndex: number;
      presetId: string;
      label: string;
      icon: string;
      customIconDataUrl?: string | null;
    }
  | { source: "installedApp"; app: InstalledApp; label: string; icon: string; customIconDataUrl?: string | null };

type DropTarget =
  | { ring: "main"; index: number }
  | { ring: "outer"; index: number };

interface ActivePointerDrag {
  payload: DragPayload;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
}

export const WheelEditorView: React.FC<WheelEditorViewProps> = ({
  config,
  requestedCategory = null,
  onChangeConfig,
  onTestAction,
}) => {
  const [catIndex, setCatIndex] = useState(() =>
    requestedCategory
      ? Math.min(requestedCategory.cat, Math.max(0, config.wheel.categories.length - 1))
      : 0
  );

  const [selectedSlot, setSelectedSlot] = useState(() =>
    requestedCategory && typeof requestedCategory.slot === "number"
      ? requestedCategory.slot
      : 0
  );
  const [selectedSubSlot, setSelectedSubSlot] = useState<number | null>(() =>
    requestedCategory && typeof requestedCategory.sub === "number"
      ? requestedCategory.sub
      : null
  );

  useEffect(() => {
    if (!requestedCategory) return;
    setCatIndex(Math.min(requestedCategory.cat, Math.max(0, config.wheel.categories.length - 1)));
    if (typeof requestedCategory.slot === "number") {
      setSelectedSlot(requestedCategory.slot);
    }
    setSelectedSubSlot(
      typeof requestedCategory.sub === "number" ? requestedCategory.sub : null
    );
  }, [
    requestedCategory?.nonce,
    requestedCategory?.cat,
    requestedCategory?.slot,
    requestedCategory?.sub,
    config.wheel.categories.length,
  ]);
  const [pickingColor, setPickingColor] = useState(false);
  const [rightTab, setRightTab] = useState<"presets" | "apps">("presets");
  const [groupFilter, setGroupFilter] = useState<PresetGroup | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [undoStack, setUndoStack] = useState<Array<{ categories: WheelCategory[]; presets: ActionPreset[] }>>([]);

  // Explicit modal editor state (never overwrites live until user clicks Simpan Preset)
  const [editingPreset, setEditingPreset] = useState<{
    preset: ActionPreset;
    isNew: boolean;
    targetSlotIndex?: number;
    targetAutoAppend?: boolean;
    targetGroupSubSlot?: { groupRawSlotIdx: number; subIndex: number };
  } | null>(null);

  // Installed PC Apps + lazy extracted native Windows icons
  const [installedApps, setInstalledApps] = useState<InstalledApp[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [nativeIcons, setNativeIcons] = useState<Record<string, string>>({});

  // Pointer-based Drag & Drop (100% reliable in WebView2, Mouse, Touch, & Controller)
  const wheelBoxRef = useRef<HTMLDivElement | null>(null);
  const [dragState, setDragState] = useState<ActivePointerDrag | null>(null);
  const [dropHoverSlot, setDropHoverSlot] = useState<number | null>(null);
  const [dropHoverSubSlot, setDropHoverSubSlot] = useState<number | null>(null);
  const [osFileDrag, setOsFileDrag] = useState<{
    active: boolean;
    x: number;
    y: number;
    count: number;
    firstName: string;
  }>({ active: false, x: 0, y: 0, count: 0, firstName: "" });
  const [osDropNotice, setOsDropNotice] = useState<string | null>(null);
  const [pendingOsDrop, setPendingOsDrop] = useState<{
    items: ActionPreset[];
    targetSlotIndex: number;
    targetRawIndex: number;
  } | null>(null);
  const osDropNoticeTimerRef = useRef<number | null>(null);
  const dragRef = useRef<ActivePointerDrag | null>(null);
  const dropHoverRef = useRef<DropTarget | null>(null);
  const hitTestRef = useRef<(clientX: number, clientY: number, payload: DragPayload) => DropTarget | null>(() => null);
  const dropHandlerRef = useRef<(target: DropTarget, payload: DragPayload) => void>(() => {});
  const osDropHandlerRef = useRef<(paths: string[], x: number, y: number) => void>(() => {});

  const lang = config.general.language;
  const categories = config.wheel.categories;
  const safeCatIdx = Math.min(catIndex, Math.max(0, categories.length - 1));
  const activeCat = categories[safeCatIdx];
  const displaySlots = useMemo(() => resolveDisplayWheelSlots(activeCat, true), [activeCat]);
  const sliceCount = Math.max(2, displaySlots.length);
  const safeSelectedSlot = Math.min(selectedSlot, Math.max(0, displaySlots.length - 1));
  const activeDisplay = displaySlots[safeSelectedSlot];
  const activeSlot = activeDisplay?.slot ?? null;
  const activeRawSlotIdx = activeDisplay?.rawIndex ?? 0;
  const isGroupSelected = activeSlot?.action.type === "group";
  const activeGroupItems = useMemo(() => {
    if (!activeSlot || activeSlot.action.type !== "group") return [];
    const byId = new Map(config.presets.map((p) => [p.id, p]));
    return activeSlot.action.items
      .map((id) => byId.get(id))
      .filter((p): p is ActionPreset => Boolean(p));
  }, [activeSlot, config.presets]);
  const selectedSubPreset =
    isGroupSelected && selectedSubSlot !== null ? (activeGroupItems[selectedSubSlot] ?? null) : null;
  const isOuterAddSelected =
    isGroupSelected &&
    selectedSubSlot !== null &&
    selectedSubSlot >= activeGroupItems.length;
  const isTargetingGroupSub = isGroupSelected && selectedSubSlot !== null;
  const hasGroupPreview = isGroupSelected;

  const loadApps = async () => {
    setAppsLoading(true);
    try {
      const list = await api.listInstalledApps();
      setInstalledApps(list);
    } finally {
      setAppsLoading(false);
    }
  };

  useEffect(() => {
    void loadApps();
  }, []);

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return installedApps;
    return installedApps.filter(
      (a) => a.name.toLowerCase().includes(q) || a.path.toLowerCase().includes(q)
    );
  }, [installedApps, searchQuery]);

  // Extract native Windows icons in crisp small batches for visible PC apps
  useEffect(() => {
    if (rightTab !== "apps" || filteredApps.length === 0) return;
    const missing = filteredApps
      .slice(0, 45)
      .map((a) => a.path)
      .filter((p) => !(p in nativeIcons));
    if (missing.length === 0) return;

    let cancelled = false;
    void api.extractAppIcons(missing).then((map) => {
      if (cancelled || Object.keys(map).length === 0) return;
      setNativeIcons((prev) => ({ ...prev, ...map }));
    });
    return () => {
      cancelled = true;
    };
  }, [rightTab, filteredApps, nativeIcons]);

  const filteredPresets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return config.presets
      .filter((p) => {
        if (groupFilter !== "all" && p.group !== groupFilter) return false;
        if (!q) return true;
        return (
          p.label.toLowerCase().includes(q) ||
          p.subtitle.toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        a.label.localeCompare(b.label, undefined, { sensitivity: "base" })
      );
  }, [config.presets, groupFilter, searchQuery]);

  const commitCategoriesWithUndo = (
    nextCats: WheelCategory[],
    nextPresets?: ActionPreset[]
  ) => {
    setUndoStack((prev) => [
      ...prev.slice(-14),
      { categories: structuredClone(categories), presets: structuredClone(config.presets) },
    ]);
    onChangeConfig({
      ...config,
      wheel: { ...config.wheel, categories: nextCats },
      presets: nextPresets ?? config.presets,
    });
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prevSnap = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setSelectedSubSlot(null);
    onChangeConfig({
      ...config,
      wheel: { ...config.wheel, categories: prevSnap.categories },
      presets: prevSnap.presets,
    });
  };

  const updateActiveGroupItems = (
    nextItemIds: string[],
    updatedPresets?: ActionPreset[]
  ) => {
    if (!activeCat || !activeSlot || activeSlot.action.type !== "group") return;
    const nextAction: ActionConfig = {
      type: "group",
      items: nextItemIds,
      confirmBeforeRun: Boolean(activeSlot.action.confirmBeforeRun),
    };
    const basePresets = updatedPresets ?? config.presets;
    const linkedId = activeSlot.presetId;
    const nextPresets = linkedId
      ? basePresets.map((p) =>
          p.id === linkedId ? { ...p, action: structuredClone(nextAction) } : p
        )
      : basePresets;
    const nextCats = categories.map((c, cIdx) => ({
      ...c,
      slots: c.slots.map((s, sIdx) => {
        if (!s) return null;
        if (
          (cIdx === safeCatIdx && sIdx === activeRawSlotIdx) ||
          (linkedId && s.presetId === linkedId)
        ) {
          return { ...s, action: structuredClone(nextAction) };
        }
        return s;
      }),
    }));
    commitCategoriesWithUndo(nextCats, nextPresets);
  };

  const ensureInstalledAppPreset = async (
    app: InstalledApp
  ): Promise<{ preset: ActionPreset; presets: ActionPreset[] }> => {
    const iconUrl = nativeIcons[app.path] ?? (await api.extractAppIcon(app.path)) ?? null;
    if (iconUrl && !nativeIcons[app.path]) {
      setNativeIcons((prev) => ({ ...prev, [app.path]: iconUrl }));
    }
    const existing = config.presets.find(
      (p) => p.action.type === "runAppScript" && p.action.path === app.path
    );
    if (existing) {
      const updated =
        iconUrl && !existing.customIconDataUrl
          ? { ...existing, customIconDataUrl: iconUrl }
          : existing;
      return {
        preset: updated,
        presets: config.presets.map((p) => (p.id === updated.id ? updated : p)),
      };
    }
    const created: ActionPreset = {
      id: `preset-app-${Date.now()}`,
      label: app.name.slice(0, 22),
      subtitle: `${tr(lang, "wheelOpenAppPrefix")} ${app.name}`,
      icon: "AppWindow",
      customIconDataUrl: iconUrl,
      group: "apps",
      action: {
        type: "runAppScript",
        path: app.path,
        args: "",
        workingDir: "",
        hideConsole: true,
      },
    };
    return { preset: created, presets: [created, ...config.presets] };
  };

  const placePresetIntoOuterSlot = (
    preset: ActionPreset,
    subIdx: number,
    updatedPresets?: ActionPreset[]
  ) => {
    if (!activeSlot || activeSlot.action.type !== "group") return;
    if (preset.action.type === "group") return;
    const validIds = activeGroupItems.map((p) => p.id);
    const nextIds = [...validIds];
    if (subIdx < nextIds.length) {
      nextIds[subIdx] = preset.id;
      updateActiveGroupItems(nextIds, updatedPresets);
      setSelectedSubSlot(subIdx);
    } else {
      nextIds.push(preset.id);
      updateActiveGroupItems(nextIds, updatedPresets);
      setSelectedSubSlot(nextIds.length - 1);
    }
  };

  const placeInstalledAppIntoOuterSlot = async (app: InstalledApp, subIdx: number) => {
    const { preset, presets } = await ensureInstalledAppPreset(app);
    placePresetIntoOuterSlot(preset, subIdx, presets);
  };

  const placePresetIntoSlot = (
    preset: ActionPreset,
    visualSlotIdx: number,
    updatedPresets?: ActionPreset[]
  ) => {
    if (!activeCat) return;
    const targetDisplay = displaySlots[visualSlotIdx];
    const newSlot: WheelSlot = {
      id: `slot-${Date.now()}-${visualSlotIdx}`,
      presetId: preset.id,
      label: preset.label,
      subtitle: preset.subtitle,
      icon: preset.icon,
      customIconDataUrl: preset.customIconDataUrl ?? null,
      action: structuredClone(preset.action),
    };

    const isAutoAppend =
      activeCat.slotCount == null && Boolean(targetDisplay?.isAddPlaceholder);
    let nextVisualSelected = visualSlotIdx;

    const nextCats = categories.map((c, idx) => {
      if (idx !== safeCatIdx) return c;
      if (isAutoAppend) {
        const filled = c.slots.filter((s): s is WheelSlot => Boolean(s));
        if (filled.length < 8) {
          filled.push(newSlot);
        }
        nextVisualSelected = filled.length - 1;
        const padded: Array<WheelSlot | null> = [...filled];
        while (padded.length < 8) padded.push(null);
        return { ...c, slots: padded };
      }
      const rawIdx = targetDisplay ? targetDisplay.rawIndex : visualSlotIdx;
      return {
        ...c,
        slots: c.slots.map((s, si) => (si === rawIdx ? newSlot : s)),
      };
    });
    commitCategoriesWithUndo(nextCats, updatedPresets);
    setSelectedSlot(nextVisualSelected);
  };

  const placeInstalledAppIntoSlot = async (app: InstalledApp, slotIdx: number) => {
    const iconUrl = nativeIcons[app.path] ?? (await api.extractAppIcon(app.path)) ?? null;
    if (iconUrl && !nativeIcons[app.path]) {
      setNativeIcons((prev) => ({ ...prev, [app.path]: iconUrl }));
    }

    // Reuse existing preset for the same app path if already in library
    const existing = config.presets.find(
      (p) => p.action.type === "runAppScript" && p.action.path === app.path
    );
    if (existing) {
      const updated = iconUrl && !existing.customIconDataUrl
        ? { ...existing, customIconDataUrl: iconUrl }
        : existing;
      const nextPresets = config.presets.map((p) => (p.id === updated.id ? updated : p));
      placePresetIntoSlot(updated, slotIdx, nextPresets);
      return;
    }

    const created: ActionPreset = {
      id: `preset-app-${Date.now()}`,
      label: app.name.slice(0, 22),
      subtitle: `${tr(lang, "wheelOpenAppPrefix")} ${app.name}`,
      icon: "AppWindow",
      customIconDataUrl: iconUrl,
      group: "apps",
      action: {
        type: "runAppScript",
        path: app.path,
        args: "",
        workingDir: "",
        hideConsole: true,
      },
    };
    placePresetIntoSlot(created, slotIdx, [created, ...config.presets]);
  };

  const handleDropTarget = (target: DropTarget, payload: DragPayload) => {
    if (target.ring === "outer") {
      if (!activeSlot || activeSlot.action.type !== "group") return;
      const validIds = activeGroupItems.map((p) => p.id);

      if (payload.source === "subSlot") {
        if (payload.subIndex === target.index) return;
        const nextIds = [...validIds];
        if (target.index < nextIds.length) {
          [nextIds[payload.subIndex], nextIds[target.index]] = [
            nextIds[target.index],
            nextIds[payload.subIndex],
          ];
          updateActiveGroupItems(nextIds);
          setSelectedSubSlot(target.index);
        } else {
          const [moved] = nextIds.splice(payload.subIndex, 1);
          if (moved) {
            nextIds.push(moved);
            updateActiveGroupItems(nextIds);
            setSelectedSubSlot(nextIds.length - 1);
          }
        }
        return;
      }

      if (payload.source === "preset") {
        const preset = config.presets.find((p) => p.id === payload.presetId);
        if (preset && preset.action.type !== "group") {
          placePresetIntoOuterSlot(preset, target.index);
        }
        return;
      }

      if (payload.source === "installedApp") {
        void placeInstalledAppIntoOuterSlot(payload.app, target.index);
        return;
      }

      if (payload.source === "slot" && activeCat) {
        const srcSlot = displaySlots[payload.slotIndex]?.slot;
        if (!srcSlot || srcSlot.action.type === "group") return;
        const existing = srcSlot.presetId
          ? config.presets.find((p) => p.id === srcSlot.presetId)
          : undefined;
        if (existing) {
          placePresetIntoOuterSlot(existing, target.index);
        } else {
          const created: ActionPreset = {
            id: `preset-slot-${Date.now()}`,
            label: srcSlot.label,
            subtitle: srcSlot.subtitle,
            icon: srcSlot.icon,
            customIconDataUrl: srcSlot.customIconDataUrl ?? null,
            group: srcSlot.action.type === "runAppScript" ? "apps" : "shortcuts",
            action: structuredClone(srcSlot.action),
          };
          placePresetIntoOuterSlot(created, target.index, [created, ...config.presets]);
        }
        return;
      }
      return;
    }

    const targetIdx = target.index;
    if (payload.source === "preset") {
      const preset = config.presets.find((p) => p.id === payload.presetId);
      if (preset) {
        placePresetIntoSlot(preset, targetIdx);
        setSelectedSubSlot(null);
      }
    } else if (payload.source === "installedApp") {
      setSelectedSubSlot(null);
      void placeInstalledAppIntoSlot(payload.app, targetIdx);
    } else if (payload.source === "subSlot") {
      const preset = config.presets.find((p) => p.id === payload.presetId);
      if (preset) {
        placePresetIntoSlot(preset, targetIdx);
        setSelectedSubSlot(null);
      }
    } else if (payload.source === "slot" && activeCat) {
      if (payload.slotIndex === targetIdx) return;
      const srcDisp = displaySlots[payload.slotIndex];
      const dstDisp = displaySlots[targetIdx];
      if (!srcDisp || !dstDisp) return;
      const nextSlots = [...activeCat.slots];
      if (activeCat.slotCount == null && dstDisp.isAddPlaceholder) {
        const moved = nextSlots[srcDisp.rawIndex];
        if (!moved) return;
        const compacted = nextSlots.filter((s, i): s is WheelSlot => Boolean(s) && i !== srcDisp.rawIndex);
        compacted.push(moved);
        const padded: Array<WheelSlot | null> = [...compacted];
        while (padded.length < 8) padded.push(null);
        const nextCats = categories.map((c, idx) =>
          idx === safeCatIdx ? { ...c, slots: padded } : c
        );
        commitCategoriesWithUndo(nextCats);
        setSelectedSlot(compacted.length - 1);
        setSelectedSubSlot(null);
        return;
      }
      const tmp = nextSlots[dstDisp.rawIndex];
      nextSlots[dstDisp.rawIndex] = nextSlots[srcDisp.rawIndex];
      nextSlots[srcDisp.rawIndex] = tmp;
      const nextCats = categories.map((c, idx) =>
        idx === safeCatIdx ? { ...c, slots: nextSlots } : c
      );
      commitCategoriesWithUndo(nextCats);
      setSelectedSlot(targetIdx);
      setSelectedSubSlot(null);
    }
  };

  dropHandlerRef.current = handleDropTarget;

  const isPayloadGroup = (payload: DragPayload): boolean => {
    if (payload.source === "preset") {
      const p = config.presets.find((item) => item.id === payload.presetId);
      return p?.action.type === "group";
    }
    if (payload.source === "slot" && activeCat) {
      return displaySlots[payload.slotIndex]?.slot?.action.type === "group";
    }
    return false;
  };

  const hitTestWheelTarget = (
    clientX: number,
    clientY: number,
    payload: DragPayload
  ): DropTarget | null => {
    const el = wheelBoxRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const outerR = rect.width * 0.445;

    if (isGroupSelected && !isPayloadGroup(payload)) {
      const subGap = Math.max(18, Math.round(rect.width * 0.048));
      const subInnerR = outerR + subGap;
      const subOuterR = subInnerR + Math.max(58, Math.round(rect.width * 0.155));
      const outerCount = activeGroupItems.length + 1;
      const effectiveOuterStep = outerCount * 28 > 360 ? 360 / outerCount : 28;
      if (outerCount > 0 && dist > outerR + 2 && dist <= subOuterR + 22) {
        const subHit = pointToOuterSliceIndex(
          dx,
          dy,
          subInnerR,
          subOuterR,
          safeSelectedSlot * (360 / sliceCount),
          outerCount,
          effectiveOuterStep
        );
        if (subHit !== null) {
          return { ring: "outer", index: subHit };
        }
      }
    }

    const maxR = (rect.width / 2) * 0.98;
    const minR = (rect.width / 2) * 0.24;
    if (dist > maxR) return null;
    const mainHit = pointToSliceIndex(dx, dy, minR, sliceCount);
    return mainHit !== null ? { ring: "main", index: mainHit } : null;
  };

  hitTestRef.current = hitTestWheelTarget;

  const findExistingPresetForDropped = (
    incoming: ActionPreset,
    pool: ActionPreset[]
  ): ActionPreset | undefined => {
    const incomingPath =
      incoming.action.type === "openFolder"
        ? incoming.action.path
        : incoming.action.type === "runAppScript"
          ? incoming.action.path
          : "";
    if (!incomingPath) return undefined;
    const norm = incomingPath.trim().toLowerCase();
    return pool.find((p) => {
      if (p.action.type === "openFolder" && incoming.action.type === "openFolder") {
        return p.action.path.trim().toLowerCase() === norm;
      }
      if (p.action.type === "runAppScript" && incoming.action.type === "runAppScript") {
        return p.action.path.trim().toLowerCase() === norm;
      }
      return false;
    });
  };

  const flashOsDropNotice = (summary: string) => {
    setOsDropNotice(summary);
    if (osDropNoticeTimerRef.current !== null) {
      window.clearTimeout(osDropNoticeTimerRef.current);
    }
    osDropNoticeTimerRef.current = window.setTimeout(() => {
      setOsDropNotice(null);
      osDropNoticeTimerRef.current = null;
    }, 3000);
  };

  const commitPendingOsDrop = (saveAsPreset: boolean) => {
    if (!pendingOsDrop || !activeCat) return;
    const { items, targetSlotIndex, targetRawIndex } = pendingOsDrop;
    setPendingOsDrop(null);

    let workingPresets = [...config.presets];
    const resolvedItems: Array<{ preset: ActionPreset; presetId: string | null }> = [];
    for (const item of items) {
      if (saveAsPreset) {
        const existing = findExistingPresetForDropped(item, workingPresets);
        if (existing) {
          resolvedItems.push({ preset: existing, presetId: existing.id });
        } else {
          workingPresets = [item, ...workingPresets];
          resolvedItems.push({ preset: item, presetId: item.id });
        }
      } else {
        resolvedItems.push({ preset: item, presetId: null });
      }
    }

    const nextCats = categories.map((c) => ({ ...c, slots: [...c.slots] }));
    const targetCat = nextCats[safeCatIdx];
    while (targetCat.slots.length < 8) targetCat.slots.push(null);

    let firstPlaced = false;
    for (const { preset: p, presetId } of resolvedItems) {
      const newSlot: WheelSlot = {
        id: `slot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: p.label,
        subtitle: p.subtitle,
        icon: p.icon,
        customIconDataUrl: p.customIconDataUrl ?? null,
        presetId,
        action: structuredClone(p.action),
      };
      if (!firstPlaced) {
        targetCat.slots[targetRawIndex] = newSlot;
        firstPlaced = true;
      } else {
        const freeIdx = targetCat.slots.findIndex((s) => s === null);
        if (freeIdx !== -1) {
          targetCat.slots[freeIdx] = newSlot;
        }
      }
    }

    commitCategoriesWithUndo(nextCats, saveAsPreset ? workingPresets : undefined);
    setSelectedSlot(targetSlotIndex);
    setSelectedSubSlot(null);

    const suffix = saveAsPreset ? tr(lang, "wheelOsDropAdded") : tr(lang, "wheelOsDropSlotAdded");
    const summary =
      resolvedItems.length === 1
        ? `"${resolvedItems[0].preset.label}" ${suffix}`
        : `${resolvedItems.length} items ${suffix}`;
    flashOsDropNotice(summary);
  };

  const handleOsFileDrop = (paths: string[], x: number, y: number) => {
    if (!paths.length || !activeCat) return;
    const dummyPayload: DragPayload = {
      source: "preset",
      presetId: "",
      label: "",
      icon: "AppWindow",
    };
    const hit = hitTestWheelTarget(x, y, dummyPayload);

    void (async () => {
      try {
        const inspected = await api.inspectDroppedPaths(paths);
        if (inspected.length === 0) return;

        // Dropping onto a non-Group main wheel slot -> ask "Save as Preset?" vs "Slot Only"
        if (hit?.ring === "main") {
          const targetDisp = displaySlots[hit.index];
          const targetSlot = targetDisp?.slot ?? null;
          if (targetDisp && (!targetSlot || targetSlot.action.type !== "group")) {
            setPendingOsDrop({
              items: inspected,
              targetSlotIndex: hit.index,
              targetRawIndex: targetDisp.rawIndex,
            });
            return;
          }
        }

        let workingPresets = [...config.presets];
        const resolvedPresets: ActionPreset[] = [];
        for (const item of inspected) {
          const existing = findExistingPresetForDropped(item, workingPresets);
          if (existing) {
            resolvedPresets.push(existing);
          } else {
            workingPresets = [item, ...workingPresets];
            resolvedPresets.push(item);
          }
        }

        let nextCats = categories.map((c) => ({ ...c, slots: [...c.slots] }));
        let nextSelSlot = safeSelectedSlot;
        let nextSelSub = selectedSubSlot;

        if (hit?.ring === "outer" && isGroupSelected && activeSlot?.action.type === "group") {
          const currentItems = [...activeSlot.action.items];
          for (const p of resolvedPresets) {
            if (!currentItems.includes(p.id)) {
              currentItems.push(p.id);
            }
          }
          const nextGroupAction: ActionConfig = {
            ...activeSlot.action,
            items: currentItems,
          };
          if (activeSlot.presetId) {
            workingPresets = workingPresets.map((p) =>
              p.id === activeSlot.presetId ? { ...p, action: structuredClone(nextGroupAction) } : p
            );
          }
          nextCats = nextCats.map((c, ci) =>
            ci === safeCatIdx
              ? {
                  ...c,
                  slots: c.slots.map((s, si) =>
                    si === activeRawSlotIdx && s ? { ...s, action: nextGroupAction } : s
                  ),
                }
              : c
          );
          nextSelSub = Math.min(hit.index, Math.max(0, currentItems.length - 1));
        } else if (hit?.ring === "main") {
          const targetDisp = displaySlots[hit.index];
          const targetSlot = targetDisp?.slot ?? null;
          if (targetSlot && targetSlot.action.type === "group") {
            const currentItems = [...targetSlot.action.items];
            for (const p of resolvedPresets) {
              if (!currentItems.includes(p.id)) {
                currentItems.push(p.id);
              }
            }
            const nextGroupAction: ActionConfig = {
              ...targetSlot.action,
              items: currentItems,
            };
            if (targetSlot.presetId) {
              workingPresets = workingPresets.map((p) =>
                p.id === targetSlot.presetId ? { ...p, action: structuredClone(nextGroupAction) } : p
              );
            }
            nextCats = nextCats.map((c, ci) =>
              ci === safeCatIdx
                ? {
                    ...c,
                    slots: c.slots.map((s, si) =>
                      si === targetDisp.rawIndex && s ? { ...s, action: nextGroupAction } : s
                    ),
                  }
                : c
            );
            nextSelSlot = hit.index;
            nextSelSub = null;
          }
        } else {
          setRightTab("presets");
          setGroupFilter("all");
        }

        commitCategoriesWithUndo(nextCats, workingPresets);
        setSelectedSlot(nextSelSlot);
        setSelectedSubSlot(nextSelSub);

        const summary =
          resolvedPresets.length === 1
            ? `"${resolvedPresets[0].label}" ${tr(lang, "wheelOsDropAdded")}`
            : `${resolvedPresets.length} items ${tr(lang, "wheelOsDropAdded")}`;
        flashOsDropNotice(summary);
      } catch {
        // Ignore unexpected drop error
      }
    })();
  };

  osDropHandlerRef.current = handleOsFileDrop;

  useEffect(() => {
    let cancelled = false;
    let unDrag: (() => void) | null = null;
    let unDrop: (() => void) | null = null;

    void (async () => {
      const u1 = await api.onSettingsFileDrag((payload) => {
        if (cancelled) return;
        setOsFileDrag(payload);
        if (!payload.active) {
          setDropHoverSlot(null);
          setDropHoverSubSlot(null);
          return;
        }
        const dummyPayload: DragPayload = {
          source: "preset",
          presetId: "",
          label: "",
          icon: "AppWindow",
        };
        const hit = hitTestRef.current(payload.x, payload.y, dummyPayload);
        setDropHoverSlot(hit?.ring === "main" ? hit.index : null);
        setDropHoverSubSlot(hit?.ring === "outer" ? hit.index : null);
      });
      if (cancelled) u1();
      else unDrag = u1;

      const u2 = await api.onSettingsFileDrop((payload) => {
        if (cancelled) return;
        setDropHoverSlot(null);
        setDropHoverSubSlot(null);
        osDropHandlerRef.current(payload.paths, payload.x, payload.y);
      });
      if (cancelled) u2();
      else unDrop = u2;
    })();

    return () => {
      cancelled = true;
      unDrag?.();
      unDrop?.();
      if (osDropNoticeTimerRef.current !== null) {
        window.clearTimeout(osDropNoticeTimerRef.current);
        osDropNoticeTimerRef.current = null;
      }
    };
  }, []);

  const beginPointerDrag = (payload: DragPayload, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    // Don't start drag when clicking inner action buttons (+ / Edit)
    if ((e.target as HTMLElement).closest("button")) return;
    const next: ActivePointerDrag = {
      payload,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      active: false,
    };
    dragRef.current = next;
    setDragState(next);
  };

  useEffect(() => {
    if (!dragState) return;

    const onMove = (e: PointerEvent) => {
      const curr = dragRef.current;
      if (!curr) return;
      const moved = Math.hypot(e.clientX - curr.startX, e.clientY - curr.startY);
      const isNowActive = curr.active || moved >= 6;
      const updated: ActivePointerDrag = {
        ...curr,
        x: e.clientX,
        y: e.clientY,
        active: isNowActive,
      };
      dragRef.current = updated;
      setDragState(updated);
      if (isNowActive) {
        const hit = hitTestRef.current(e.clientX, e.clientY, curr.payload);
        const prev = dropHoverRef.current;
        if (hit?.ring !== prev?.ring || hit?.index !== prev?.index) {
          dropHoverRef.current = hit;
          setDropHoverSlot(hit?.ring === "main" ? hit.index : null);
          setDropHoverSubSlot(hit?.ring === "outer" ? hit.index : null);
        }
      }
    };

    const onUp = (e: PointerEvent) => {
      const curr = dragRef.current;
      dragRef.current = null;
      setDragState(null);
      if (curr?.active) {
        const hit = hitTestRef.current(e.clientX, e.clientY, curr.payload);
        if (hit !== null) {
          dropHandlerRef.current(hit, curr.payload);
        }
      }
      dropHoverRef.current = null;
      setDropHoverSlot(null);
      setDropHoverSubSlot(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [Boolean(dragState)]);

  const clearSelectedSlot = () => {
    if (!activeCat || !activeSlot) return;
    const nextCats = categories.map((c, idx) =>
      idx === safeCatIdx
        ? { ...c, slots: c.slots.map((s, si) => (si === activeRawSlotIdx ? null : s)) }
        : c
    );
    commitCategoriesWithUndo(nextCats);
    setSelectedSubSlot(null);
  };

  const setActiveCategorySlotCount = (slotCount: 4 | 6 | 8 | null) => {
    const nextCats = categories.map((c, idx) =>
      idx === safeCatIdx ? { ...c, slotCount } : c
    );
    onChangeConfig({ ...config, wheel: { ...config.wheel, categories: nextCats } });
    setSelectedSlot(0);
    setSelectedSubSlot(null);
  };

  const addCategory = () => {
    const nextCat: WheelCategory = {
      id: `cat-${Date.now()}`,
      name: `${tr(lang, "wheelNewCategoryPrefix")} ${categories.length + 1}`,
      accentColor: "#466859",
      confirmBeforeRun: false,
      slots: Array.from({ length: 8 }, () => null),
    };
    commitCategoriesWithUndo([...categories, nextCat]);
    setCatIndex(categories.length);
    setSelectedSlot(0);
  };

  const renameActiveCategory = (name: string) => {
    const nextCats = categories.map((c, idx) => (idx === safeCatIdx ? { ...c, name } : c));
    onChangeConfig({ ...config, wheel: { ...config.wheel, categories: nextCats } });
  };

  const setActiveCategoryAccent = (accentColor: string) => {
    const nextCats = categories.map((c, idx) =>
      idx === safeCatIdx ? { ...c, accentColor } : c
    );
    onChangeConfig({ ...config, wheel: { ...config.wheel, categories: nextCats } });
  };

  const handlePickScreenColor = async () => {
    if (pickingColor) return;
    const prevColor = activeCat?.accentColor ?? "";
    setPickingColor(true);
    let unlisten: (() => void) | null = null;
    try {
      unlisten = await api.onEyedropperPreview((hex) => {
        setActiveCategoryAccent(hex);
      });
      const picked = await api.pickScreenColor();
      if (picked) {
        setActiveCategoryAccent(picked);
      } else {
        setActiveCategoryAccent(prevColor);
      }
    } finally {
      unlisten?.();
      setPickingColor(false);
    }
  };

  const setActiveCategoryConfirm = (confirmBeforeRun: boolean) => {
    const nextCats = categories.map((c, idx) =>
      idx === safeCatIdx ? { ...c, confirmBeforeRun } : c
    );
    onChangeConfig({ ...config, wheel: { ...config.wheel, categories: nextCats } });
  };

  const deleteActiveCategory = () => {
    if (categories.length <= 1) return;
    const nextCats = categories.filter((_, idx) => idx !== safeCatIdx);
    commitCategoriesWithUndo(nextCats);
    setCatIndex(Math.max(0, safeCatIdx - 1));
  };

  const resolvedLibraryGroups = useMemo(
    () =>
      getResolvedLibraryGroups(
        config.presetGroups,
        config.customPresetGroups,
        config.presets
      ),
    [config.presetGroups, config.customPresetGroups, config.presets]
  );

  const handleAddLibraryGroup = (rawName: string) => {
    const trimmed = rawName.trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();
    if (
      resolvedLibraryGroups.some(
        (g) =>
          g.id.toLowerCase() === lower ||
          getPresetGroupLabel(g.id, lang, resolvedLibraryGroups).toLowerCase() === lower
      )
    ) {
      return;
    }
    onChangeConfig({
      ...config,
      presetGroups: [...resolvedLibraryGroups, { id: trimmed, label: trimmed }],
      customPresetGroups: [],
    });
  };

  const handleRenameLibraryGroup = (id: string, rawLabel: string) => {
    const trimmed = rawLabel.trim();
    if (!trimmed) return;
    onChangeConfig({
      ...config,
      presetGroups: resolvedLibraryGroups.map((g) =>
        g.id === id ? { ...g, label: trimmed } : g
      ),
      customPresetGroups: [],
    });
  };

  const handleDeleteLibraryGroup = (id: string) => {
    if (resolvedLibraryGroups.length <= 1) return;
    const nextGroups = resolvedLibraryGroups.filter((g) => g.id !== id);
    const fallbackId = nextGroups[0].id;
    const nextPresets = config.presets.map((p) =>
      p.group === id ? { ...p, group: fallbackId } : p
    );
    if (groupFilter === id) {
      setGroupFilter("all");
    }
    onChangeConfig({
      ...config,
      presetGroups: nextGroups,
      customPresetGroups: [],
      presets: nextPresets,
    });
  };

  const openNewPresetDialog = (targetSlotIndex?: number, targetAutoAppend = false) => {
    setEditingPreset({
      isNew: true,
      targetSlotIndex,
      targetAutoAppend,
      preset: {
        id: `preset-${Date.now()}`,
        label: tr(lang, "wheelNewPreset"),
        subtitle: "",
        icon: "Zap",
        customIconDataUrl: null,
        group: "web",
        action: { type: "openUrl", url: "https://", useDedicatedChrome: false },
      },
    });
  };

  const openNewGroupDialog = (targetSlotIndex?: number, targetAutoAppend = false) => {
    setEditingPreset({
      isNew: true,
      targetSlotIndex,
      targetAutoAppend,
      preset: {
        id: `preset-group-${Date.now()}`,
        label: tr(lang, "wheelNewGroup"),
        subtitle: "",
        icon: "Layers",
        customIconDataUrl: null,
        group: "group",
        action: { type: "group", items: [], confirmBeforeRun: false },
      },
    });
  };

  const openNewSubItemDialog = (subIndex: number) => {
    if (!isGroupSelected) return;
    setEditingPreset({
      isNew: true,
      targetGroupSubSlot: { groupRawSlotIdx: activeRawSlotIdx, subIndex },
      preset: {
        id: `preset-${Date.now()}`,
        label: tr(lang, "wheelNewPreset"),
        subtitle: "",
        icon: "Zap",
        customIconDataUrl: null,
        group: "web",
        action: { type: "openUrl", url: "https://", useDedicatedChrome: false },
      },
    });
  };

  const openEditSlotPreset = () => {
    if (!activeSlot) {
      openNewPresetDialog(activeRawSlotIdx);
      return;
    }
    const existing = activeSlot.presetId
      ? config.presets.find((p) => p.id === activeSlot.presetId)
      : undefined;
    if (existing) {
      setEditingPreset({ preset: existing, isNew: false, targetSlotIndex: activeRawSlotIdx });
    } else {
      setEditingPreset({
        isNew: true,
        targetSlotIndex: activeRawSlotIdx,
        preset: {
          id: `preset-${Date.now()}`,
          label: activeSlot.label,
          subtitle: activeSlot.subtitle,
          icon: activeSlot.icon,
          customIconDataUrl: activeSlot.customIconDataUrl ?? null,
          group: activeSlot.action.type === "runAppScript" ? "apps" : "web",
          action: structuredClone(activeSlot.action),
        },
      });
    }
  };

  const handleSavePresetDialog = (saved: ActionPreset) => {
    const exists = config.presets.some((p) => p.id === saved.id);
    const nextPresets = exists
      ? config.presets.map((p) => (p.id === saved.id ? saved : p))
      : [saved, ...config.presets];

    // Sync any wheel slots linked to this preset, or place into targetSlotIndex if creating from a slot
    let nextCats = categories.map((cat) => ({
      ...cat,
      slots: cat.slots.map((s) =>
        s && s.presetId === saved.id
          ? {
              ...s,
              label: saved.label,
              subtitle: saved.subtitle,
              icon: saved.icon,
              customIconDataUrl: saved.customIconDataUrl ?? null,
              action: structuredClone(saved.action),
            }
          : s
      ),
    }));

    let finalPresets = nextPresets;
    let nextSelectedVisual = safeSelectedSlot;
    let nextSelectedSub = selectedSubSlot;

    if (editingPreset?.targetGroupSubSlot && saved.action.type !== "group") {
      const { groupRawSlotIdx, subIndex } = editingPreset.targetGroupSubSlot;
      const groupSlot = nextCats[safeCatIdx]?.slots[groupRawSlotIdx];
      if (groupSlot && groupSlot.action.type === "group") {
        const validIds = groupSlot.action.items.filter((id) =>
          finalPresets.some((p) => p.id === id)
        );
        const nextIds = [...validIds];
        if (subIndex < nextIds.length) {
          nextIds[subIndex] = saved.id;
          nextSelectedSub = subIndex;
        } else {
          nextIds.push(saved.id);
          nextSelectedSub = nextIds.length - 1;
        }
        const nextAction: ActionConfig = {
          type: "group",
          items: nextIds,
          confirmBeforeRun: Boolean(groupSlot.action.confirmBeforeRun),
        };
        const linkedId = groupSlot.presetId;
        if (linkedId) {
          finalPresets = finalPresets.map((p) =>
            p.id === linkedId ? { ...p, action: structuredClone(nextAction) } : p
          );
        }
        nextCats = nextCats.map((cat, cIdx) => ({
          ...cat,
          slots: cat.slots.map((s, sIdx) => {
            if (!s) return null;
            if (
              (cIdx === safeCatIdx && sIdx === groupRawSlotIdx) ||
              (linkedId && s.presetId === linkedId)
            ) {
              return { ...s, action: structuredClone(nextAction) };
            }
            return s;
          }),
        }));
      }
    } else if (editingPreset?.targetSlotIndex !== undefined) {
      const si = editingPreset.targetSlotIndex;
      const newSlotObj: WheelSlot = {
        id: nextCats[safeCatIdx]?.slots[si]?.id ?? `slot-${Date.now()}`,
        presetId: saved.id,
        label: saved.label,
        subtitle: saved.subtitle,
        icon: saved.icon,
        customIconDataUrl: saved.customIconDataUrl ?? null,
        action: structuredClone(saved.action),
      };
      const isAutoAppend = Boolean(editingPreset.targetAutoAppend && activeCat?.slotCount == null);
      nextCats = nextCats.map((cat, idx) => {
        if (idx !== safeCatIdx) return cat;
        if (isAutoAppend) {
          const filled = cat.slots.filter((s): s is WheelSlot => Boolean(s));
          if (filled.length < 8) filled.push(newSlotObj);
          nextSelectedVisual = filled.length - 1;
          const padded: Array<WheelSlot | null> = [...filled];
          while (padded.length < 8) padded.push(null);
          return { ...cat, slots: padded };
        }
        return {
          ...cat,
          slots: cat.slots.map((s, i) => (i === si ? newSlotObj : s)),
        };
      });
      nextSelectedSub = null;
    }

    commitCategoriesWithUndo(nextCats, finalPresets);
    setSelectedSlot(nextSelectedVisual);
    setSelectedSubSlot(nextSelectedSub);
    setEditingPreset(null);
  };

  const handleDeletePreset = (presetId: string) => {
    const nextPresets = config.presets.filter((p) => p.id !== presetId);
    onChangeConfig({ ...config, presets: nextPresets });
    setEditingPreset(null);
  };

  return (
    <>
      <div className="filee-grid">
        {/* Column 1: Categories / Profiles (Filee-style) */}
        <section className="filee-col" aria-label={tr(lang, "wheelCol1Title")}>
          <div className="filee-col-title">
            <span>{tr(lang, "wheelCol1Title")}</span>
            <button
              type="button"
              className="btn-icon"
              title={tr(lang, "wheelAddCatTitle")}
              onClick={addCategory}
            >
              <Plus size={15} />
            </button>
          </div>

          <div
            className="preset-list-scroll"
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 4,
              maxHeight: 152,
              overflowY: "auto",
              paddingRight: 2,
            }}
          >
            {categories.map((cat, idx) => {
              const filled = cat.slots.filter(Boolean).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  className={`profile-row ${idx === safeCatIdx ? "active" : ""}`}
                  onClick={() => {
                    setCatIndex(idx);
                    setSelectedSubSlot(null);
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                    {cat.accentColor && (
                      <span
                        className="cat-accent-pip"
                        style={{ backgroundColor: cat.accentColor }}
                      />
                    )}
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {cat.name}
                    </span>
                    {cat.confirmBeforeRun && (
                      <span title={tr(lang, "wheelConfirmLabel")} style={{ display: "inline-flex", opacity: 0.72, flexShrink: 0 }}>
                        <ShieldCheck size={13} />
                      </span>
                    )}
                  </span>
                  <span className="profile-count">
                    {cat.slotCount ? `${filled}/${cat.slotCount}` : `${filled} · ${tr(lang, "wheelSlotAuto")}`}
                  </span>
                </button>
              );
            })}
          </div>

          {activeCat && (
            <div
              style={{
                marginTop: "auto",
                paddingTop: 12,
                borderTop: "1px solid var(--border-subtle)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div className="field">
                <label htmlFor="cat-name-input">{tr(lang, "wheelCatName")}</label>
                <input
                  id="cat-name-input"
                  className="input"
                  value={activeCat.name}
                  onChange={(e) => renameActiveCategory(e.target.value)}
                />
              </div>
              <div className="field">
                <label>{tr(lang, "wheelAccentColor")}</label>
                <AccentColorPicker
                  value={activeCat.accentColor || ""}
                  pickingColor={pickingColor}
                  noAccentLabel={tr(lang, "wheelNoAccent")}
                  customColorLabel={tr(lang, "wheelCustomColor")}
                  pickScreenLabel={
                    lang === "en" ? "Pick color from screen" : "Ambil warna dari layar"
                  }
                  pickingHintLabel={
                    lang === "en"
                      ? "Click screen to pick · Esc / Right-Click cancel"
                      : "Klik layar untuk ambil · Esc / Klik Kanan batal"
                  }
                  onChange={setActiveCategoryAccent}
                  onStartPickScreen={() => void handlePickScreenColor()}
                />
              </div>
              <div className="field">
                <label>{tr(lang, "wheelSlotCount")}</label>
                <div className="segmented" style={{ width: "100%" }}>
                  {([null, 4, 6, 8] as const).map((cnt) => (
                    <button
                      key={cnt ?? "auto"}
                      type="button"
                      style={{ flex: 1, padding: "5px 6px", fontSize: "0.75rem" }}
                      className={(activeCat.slotCount ?? null) === cnt ? "active" : ""}
                      onClick={() => setActiveCategorySlotCount(cnt)}
                    >
                      {cnt === null ? tr(lang, "wheelSlotAuto") : cnt}
                    </button>
                  ))}
                </div>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "8px 10px",
                  borderRadius: 10,
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--text-primary)" }}>
                    {tr(lang, "wheelConfirmLabel")}
                  </div>
                  <div style={{ fontSize: "0.7rem", color: "var(--text-secondary)", lineHeight: 1.3, marginTop: 2 }}>
                    {tr(lang, "wheelConfirmDesc")}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label={tr(lang, "wheelConfirmLabel")}
                  aria-checked={Boolean(activeCat.confirmBeforeRun)}
                  className={`switch ${activeCat.confirmBeforeRun ? "on" : ""}`}
                  style={{ flexShrink: 0 }}
                  onClick={() => setActiveCategoryConfirm(!activeCat.confirmBeforeRun)}
                >
                  <span className="switch-knob" />
                </button>
              </div>
              {categories.length > 1 && (
                <button type="button" className="btn-danger" onClick={deleteActiveCategory}>
                  <Trash2 size={14} />
                  {tr(lang, "wheelDeleteCat")}
                </button>
              )}
            </div>
          )}
        </section>

        {/* Column 2: Interactive Drag-and-Drop Donut Wheel */}
        <section className="filee-col" aria-label={tr(lang, "wheelCol2Title")}>
          <div className="filee-col-title">
            <span>{tr(lang, "wheelCol2Title")}</span>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <button
                type="button"
                className="btn-icon"
                title={tr(lang, "wheelUndoTitle")}
                disabled={undoStack.length === 0}
                onClick={handleUndo}
              >
                <Undo2 size={14} />
              </button>
              <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                Slot #{safeSelectedSlot + 1}
                {sliceCount === 8
                  ? ` · ${getDirectionLabel(safeSelectedSlot, lang)}`
                  : ` / ${sliceCount}`}
              </span>
            </div>
          </div>

          <div
            className={`wheel-drop-stage ${osFileDrag.active ? "os-drop-active" : ""}`}
            style={hasGroupPreview ? { padding: "68px 36px 24px", gap: 68 } : undefined}
          >
            {osFileDrag.active && (
              <div className="os-drop-pill">
                <strong>
                  {dropHoverSubSlot !== null ||
                  (dropHoverSlot !== null &&
                    displaySlots[dropHoverSlot]?.slot?.action.type === "group")
                    ? tr(lang, "wheelOsDropToGroup")
                    : dropHoverSlot !== null
                      ? tr(lang, "wheelOsDropToSlot")
                      : tr(lang, "wheelOsDropToPresets")}
                </strong>
                {osFileDrag.firstName && (
                  <span>
                    · {osFileDrag.count > 1 ? `${osFileDrag.count} items` : osFileDrag.firstName}
                  </span>
                )}
              </div>
            )}
            {!osFileDrag.active && osDropNotice && (
              <div className="os-drop-pill success">{osDropNotice}</div>
            )}
            <RadialWheel
              wheelRef={wheelBoxRef}
              categories={categories}
              presets={config.presets}
              categoryIndex={safeCatIdx}
              selectedSlot={safeSelectedSlot}
              selectedSubSlot={selectedSubSlot}
              dropHoverSlot={dropHoverSlot}
              dropHoverSubSlot={dropHoverSubSlot}
              stickAngleDeg={safeSelectedSlot * (360 / sliceCount)}
              size={hasGroupPreview ? 256 : 308}
              theme={(config.general.uiTheme ?? "light") === "dark" ? "graphite" : "light"}
              language={lang}
              interactive={true}
              draggableSlots={true}
              showHints={false}
              onSelectSlot={() => {}}
              onSelectSubSlot={(_groupSlot, subIdx) => setSelectedSubSlot(subIdx)}
              onExecuteSlot={(idx) => {
                setSelectedSlot(idx);
                setSelectedSubSlot(null);
              }}
              onSwitchCategory={(nextIdx) => {
                setCatIndex(nextIdx);
                setSelectedSubSlot(null);
              }}
              onDoubleClickSlot={(idx) => {
                setSelectedSlot(idx);
                setSelectedSubSlot(null);
                const disp = displaySlots[idx];
                const slot = disp?.slot;
                if (!slot) {
                  openNewPresetDialog(
                    disp?.rawIndex ?? idx,
                    Boolean(disp?.isAddPlaceholder)
                  );
                  return;
                }
                const existing = slot.presetId
                  ? config.presets.find((p) => p.id === slot.presetId)
                  : undefined;
                if (existing) {
                  setEditingPreset({
                    preset: existing,
                    isNew: false,
                    targetSlotIndex: disp.rawIndex,
                  });
                } else {
                  setEditingPreset({
                    isNew: true,
                    targetSlotIndex: disp.rawIndex,
                    preset: {
                      id: `preset-${Date.now()}`,
                      label: slot.label,
                      subtitle: slot.subtitle,
                      icon: slot.icon,
                      customIconDataUrl: slot.customIconDataUrl ?? null,
                      group: slot.action.type === "runAppScript" ? "apps" : "web",
                      action: structuredClone(slot.action),
                    },
                  });
                }
              }}
              onDoubleClickSubSlot={(_groupSlot, subIdx) => {
                const sub = activeGroupItems[subIdx];
                if (sub) {
                  setEditingPreset({ preset: sub, isNew: false });
                } else {
                  openNewSubItemDialog(subIdx);
                }
              }}
              onPointerStartSlotDrag={(sourceIdx, e) => {
                const slot = displaySlots[sourceIdx]?.slot;
                if (!slot) return;
                beginPointerDrag(
                  {
                    source: "slot",
                    slotIndex: sourceIdx,
                    label: slot.label,
                    icon: slot.icon,
                    customIconDataUrl: slot.customIconDataUrl,
                  },
                  e
                );
              }}
              onPointerStartSubSlotDrag={(groupSlotIdx, subIdx, e) => {
                const subItem = activeGroupItems[subIdx];
                if (!subItem) return;
                beginPointerDrag(
                  {
                    source: "subSlot",
                    groupSlotIndex: groupSlotIdx,
                    subIndex: subIdx,
                    presetId: subItem.id,
                    label: subItem.label,
                    icon: subItem.icon,
                    customIconDataUrl: subItem.customIconDataUrl,
                  },
                  e
                );
              }}
            />
            <p className="helper-text" style={{ textAlign: "center" }}>
              {tr(lang, "wheelDragHint")}
            </p>
          </div>

          {/* Selected Slot Quick Actions Bar */}
          <div className="slot-action-bar">
            {isOuterAddSelected && activeSlot ? (
              <>
                <div className="preset-chip-main">
                  <SlotIcon
                    name={activeSlot.icon}
                    customIconDataUrl={activeSlot.customIconDataUrl}
                    size={22}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div className="preset-chip-title">
                      {tr(lang, "wheelAddToGroup")} {activeSlot.label}
                    </div>
                    <div className="preset-chip-sub">
                      {activeGroupItems.length}/6 {tr(lang, "ovGroupItemsSuffix")}
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "6px 10px" }}
                    onClick={() => openNewSubItemDialog(activeGroupItems.length)}
                  >
                    <Plus size={13} />
                    {tr(lang, "wheelCreateHere")}
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    title={tr(lang, "dlgCancel")}
                    onClick={() => setSelectedSubSlot(null)}
                  >
                    <X size={14} />
                  </button>
                </div>
              </>
            ) : selectedSubPreset && activeSlot ? (
              <>
                <div className="preset-chip-main">
                  <SlotIcon
                    name={selectedSubPreset.icon}
                    customIconDataUrl={selectedSubPreset.customIconDataUrl}
                    size={22}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div className="preset-chip-title">{selectedSubPreset.label}</div>
                    <div className="preset-chip-sub">
                      ‹ {activeSlot.label} #{(selectedSubSlot ?? 0) + 1}
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "6px 10px" }}
                    onClick={() =>
                      setEditingPreset({ preset: selectedSubPreset, isNew: false })
                    }
                  >
                    <Pencil size={13} />
                    {tr(lang, "wheelEdit")}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "6px 10px" }}
                    onClick={() => onTestAction(selectedSubPreset.label, selectedSubPreset.action)}
                  >
                    <Play size={13} />
                    {tr(lang, "wheelTest")}
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    title={tr(lang, "wfRemoveStep")}
                    onClick={() => {
                      if (selectedSubSlot === null) return;
                      const nextIds = activeGroupItems
                        .filter((_, i) => i !== selectedSubSlot)
                        .map((p) => p.id);
                      updateActiveGroupItems(nextIds);
                      setSelectedSubSlot(null);
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </>
            ) : activeSlot ? (
              <>
                <div className="preset-chip-main">
                  <SlotIcon
                    name={activeSlot.icon}
                    customIconDataUrl={activeSlot.customIconDataUrl}
                    size={22}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div className="preset-chip-title">{activeSlot.label}</div>
                    <div className="preset-chip-sub">
                      {activeSlot.action.type === "group"
                        ? `${activeGroupItems.length} ${tr(lang, "ovGroupItemsSuffix")}`
                        : activeSlot.subtitle || getDirectionLabel(safeSelectedSlot, lang)}
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  {activeSlot.action.type === "group" && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: "6px 10px" }}
                      onClick={() => openNewSubItemDialog(activeGroupItems.length)}
                    >
                      <Plus size={13} />
                      {tr(lang, "wheelAddSubItem")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "6px 10px" }}
                    onClick={openEditSlotPreset}
                  >
                    <Pencil size={13} />
                    {tr(lang, "wheelEdit")}
                  </button>
                  {activeSlot.action.type !== "group" && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: "6px 10px" }}
                      onClick={() => onTestAction(activeSlot.label, activeSlot.action)}
                    >
                      <Play size={13} />
                      {tr(lang, "wheelTest")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-icon"
                    title={tr(lang, "wheelClearSlot")}
                    onClick={clearSelectedSlot}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="helper-text">
                  Slot #{safeSelectedSlot + 1} {tr(lang, "wheelSlotEmpty")}
                </span>
                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "6px 10px" }}
                    onClick={() =>
                      openNewPresetDialog(
                        activeRawSlotIdx,
                        Boolean(activeDisplay?.isAddPlaceholder)
                      )
                    }
                  >
                    <Plus size={13} />
                    {tr(lang, "wheelCreateHere")}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "6px 10px" }}
                    onClick={() =>
                      openNewGroupDialog(
                        activeRawSlotIdx,
                        Boolean(activeDisplay?.isAddPlaceholder)
                      )
                    }
                  >
                    <Layers size={13} />
                    {tr(lang, "wheelNewGroup")}
                  </button>
                </div>
              </>
            )}
          </div>
        </section>

        {/* Column 3: Available Presets & Installed PC Apps Library */}
        <section className="filee-col" aria-label={tr(lang, "wheelCol3Title")}>
          <div className="filee-col-title">
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {tr(lang, "wheelCol3Title")}
            </span>
            <div style={{ display: "flex", gap: 5, alignItems: "center", flexShrink: 0 }}>
              <button
                type="button"
                className="btn-icon"
                style={{ width: 28, height: 28, padding: 0 }}
                title={tr(lang, "wheelNewGroup")}
                aria-label={tr(lang, "wheelNewGroup")}
                onClick={() => openNewGroupDialog()}
              >
                <Layers size={14} />
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ padding: "5px 10px", fontSize: "0.75rem", whiteSpace: "nowrap" }}
                onClick={() => openNewPresetDialog()}
              >
                <Plus size={13} />
                {tr(lang, "wheelNewPreset")}
              </button>
            </div>
          </div>

          {isTargetingGroupSub && activeSlot && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                padding: "6px 10px",
                borderRadius: 9,
                background: "var(--accent-soft)",
                border: "1px solid rgba(61, 99, 84, 0.25)",
                fontSize: "0.76rem",
                fontWeight: 600,
                color: "var(--accent)",
              }}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                + {tr(lang, "wheelAddToGroup")} {activeSlot.label}
                {isOuterAddSelected
                  ? ` (${activeGroupItems.length}/6)`
                  : ` #${(selectedSubSlot ?? 0) + 1}`}
              </span>
              <button
                type="button"
                className="btn-icon"
                style={{ width: 20, height: 20, padding: 0 }}
                aria-label={tr(lang, "dlgCancel")}
                onClick={() => setSelectedSubSlot(null)}
              >
                <X size={12} />
              </button>
            </div>
          )}

          <div className="segmented" style={{ width: "100%" }}>
            <button
              type="button"
              style={{ flex: 1 }}
              className={rightTab === "presets" ? "active" : ""}
              onClick={() => setRightTab("presets")}
            >
              {tr(lang, "wheelTabPresets")} ({config.presets.length})
            </button>
            <button
              type="button"
              style={{ flex: 1 }}
              className={rightTab === "apps" ? "active" : ""}
              onClick={() => setRightTab("apps")}
            >
              {tr(lang, "wheelTabApps")} ({installedApps.length})
            </button>
          </div>

          <div style={{ display: "flex", gap: 6 }}>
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
                aria-label={tr(lang, "wheelSearchPresets")}
                className="input"
                style={{ paddingLeft: 30, paddingTop: 7, paddingBottom: 7 }}
                value={searchQuery}
                placeholder={
                  rightTab === "presets"
                    ? tr(lang, "wheelSearchPresets")
                    : tr(lang, "wheelSearchApps")
                }
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            {rightTab === "apps" && (
              <button
                type="button"
                className="btn-icon"
                title={tr(lang, "wheelRefreshApps")}
                onClick={() => void loadApps()}
              >
                <RefreshCw size={14} />
              </button>
            )}
          </div>

          {rightTab === "presets" && (
            <>
              <div className="filter-strip">
                <button
                  type="button"
                  className={`filter-pill ${groupFilter === "all" ? "active" : ""}`}
                  onClick={() => setGroupFilter("all")}
                >
                  {tr(lang, "wheelFilterAll")}
                </button>
                {resolvedLibraryGroups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={`filter-pill ${groupFilter === g.id ? "active" : ""}`}
                    onClick={() => setGroupFilter(g.id)}
                  >
                    {getPresetGroupLabel(g.id, lang, resolvedLibraryGroups)}
                  </button>
                ))}
              </div>

              <div className="preset-list">
                {filteredPresets.length === 0 ? (
                  <p className="helper-text">{tr(lang, "wheelNoPresetMatch")}</p>
                ) : (
                  filteredPresets.map((preset) => (
                    <div
                      key={preset.id}
                      className="preset-chip"
                      style={{ userSelect: "none", touchAction: "none" }}
                      onPointerDown={(e) =>
                        beginPointerDrag(
                          {
                            source: "preset",
                            presetId: preset.id,
                            label: preset.label,
                            icon: preset.icon,
                            customIconDataUrl: preset.customIconDataUrl,
                          },
                          e
                        )
                      }
                    >
                      <div className="preset-chip-main">
                        <GripVertical size={14} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
                        <SlotIcon
                          name={preset.icon}
                          customIconDataUrl={preset.customIconDataUrl}
                          size={19}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div className="preset-chip-title">{preset.label}</div>
                          <div className="preset-chip-sub">
                            {preset.subtitle || getPresetGroupLabel(preset.group, lang, resolvedLibraryGroups)}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn-icon"
                          disabled={isTargetingGroupSub && preset.action.type === "group"}
                          title={
                            isTargetingGroupSub && activeSlot
                              ? `${tr(lang, "wheelAddToGroup")} ${activeSlot.label}`
                              : `${tr(lang, "wheelPlaceIntoSlot")} #${safeSelectedSlot + 1}`
                          }
                          onClick={() => {
                            if (isTargetingGroupSub && selectedSubSlot !== null) {
                              if (preset.action.type === "group") return;
                              placePresetIntoOuterSlot(preset, selectedSubSlot);
                            } else {
                              placePresetIntoSlot(preset, safeSelectedSlot);
                            }
                          }}
                        >
                          <Plus size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          title={tr(lang, "wheelEditPresetTitle")}
                          onClick={() => setEditingPreset({ preset, isNew: false })}
                        >
                          <Pencil size={13} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {rightTab === "apps" && (
            <div className="preset-list">
              {appsLoading ? (
                <p className="helper-text">{tr(lang, "wheelScanningApps")}</p>
              ) : filteredApps.length === 0 ? (
                <p className="helper-text">{tr(lang, "wheelNoAppMatch")}</p>
              ) : (
                filteredApps.slice(0, 60).map((app) => (
                  <div
                    key={`${app.source}:${app.path}`}
                    className="preset-chip"
                    style={{ userSelect: "none", touchAction: "none" }}
                    onPointerDown={(e) =>
                      beginPointerDrag(
                        {
                          source: "installedApp",
                          app,
                          label: app.name,
                          icon: "AppWindow",
                          customIconDataUrl: nativeIcons[app.path] ?? null,
                        },
                        e
                      )
                    }
                  >
                    <div className="preset-chip-main">
                      <GripVertical size={14} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
                      <SlotIcon
                        name="AppWindow"
                        customIconDataUrl={nativeIcons[app.path] ?? null}
                        size={20}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div className="preset-chip-title">{app.name}</div>
                        <div className="preset-chip-sub">{app.source}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-icon"
                      title={
                        isTargetingGroupSub && activeSlot
                          ? `${tr(lang, "wheelAddToGroup")} ${activeSlot.label}`
                          : `${tr(lang, "wheelPlaceIntoSlot")} #${safeSelectedSlot + 1}`
                      }
                      onClick={() => {
                        if (isTargetingGroupSub && selectedSubSlot !== null) {
                          void placeInstalledAppIntoOuterSlot(app, selectedSubSlot);
                        } else {
                          void placeInstalledAppIntoSlot(app, safeSelectedSlot);
                        }
                      }}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>

      {dragState?.active && (
        <div
          className="drag-ghost-pill"
          style={{ left: dragState.x, top: dragState.y }}
        >
          <SlotIcon
            name={dragState.payload.icon}
            customIconDataUrl={dragState.payload.customIconDataUrl}
            size={16}
          />
          <span>{dragState.payload.label}</span>
        </div>
      )}

      {pendingOsDrop && (
        <div
          className="os-drop-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingOsDrop(null);
          }}
        >
          <div className="os-drop-modal">
            <div className="os-drop-modal-head">
              <strong>{tr(lang, "wheelOsDropAskTitle")}</strong>
              <button
                type="button"
                className="icon-btn"
                aria-label={tr(lang, "topbarCancel")}
                onClick={() => setPendingOsDrop(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="os-drop-modal-preview">
              <SlotIcon
                name={pendingOsDrop.items[0].icon}
                customIconDataUrl={pendingOsDrop.items[0].customIconDataUrl}
                size={22}
              />
              <div className="os-drop-modal-text">
                <div className="os-drop-modal-name">
                  {pendingOsDrop.items.length === 1
                    ? pendingOsDrop.items[0].label
                    : `${pendingOsDrop.items[0].label} (+${pendingOsDrop.items.length - 1})`}
                </div>
                <div className="os-drop-modal-path">{pendingOsDrop.items[0].subtitle}</div>
              </div>
            </div>
            <div className="os-drop-modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => commitPendingOsDrop(false)}
              >
                {tr(lang, "wheelOsDropSlotOnly")}
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => commitPendingOsDrop(true)}
              >
                {tr(lang, "wheelOsDropSavePreset")}
              </button>
            </div>
          </div>
        </div>
      )}

      <PresetEditDialog
        preset={editingPreset?.preset ?? null}
        isNew={editingPreset?.isNew ?? false}
        language={lang}
        allPresets={config.presets}
        libraryGroups={resolvedLibraryGroups}
        onAddLibraryGroup={handleAddLibraryGroup}
        onRenameLibraryGroup={handleRenameLibraryGroup}
        onDeleteLibraryGroup={handleDeleteLibraryGroup}
        onSave={handleSavePresetDialog}
        onDelete={handleDeletePreset}
        onTest={onTestAction}
        onClose={() => setEditingPreset(null)}
      />
    </>
  );
};
