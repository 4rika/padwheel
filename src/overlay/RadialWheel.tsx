import React, { useId, useMemo, useRef } from "react";
import { AppWindow } from "lucide-react";
import { tr } from "../shared/i18n";
import { SlotIcon } from "../shared/icons";
import type {
  ActionPreset,
  ActiveWindowInfo,
  AppLanguage,
  OverlayTheme,
  WheelCategory,
  WheelSlot,
} from "../shared/types";
import {
  buildArcPath,
  buildOuterGroupSlices,
  buildSlicePath,
  buildWheelSlices,
  pointToOuterSliceIndex,
  pointToSliceIndex,
  polarToCartesian,
  resolveDisplayWheelSlots,
} from "../shared/wheelGeometry";

interface RadialWheelProps {
  categories: WheelCategory[];
  presets?: ActionPreset[];
  activeWindows?: ActiveWindowInfo[];
  categoryIndex: number;
  selectedSlot: number | null;
  activeGroupSlot?: number | null;
  selectedSubSlot?: number | null;
  pendingConfirm?: number | null;
  pendingConfirmSub?: number | null;
  contextMenuTarget?: { slotIndex: number; subIndex: number | null } | null;
  dropHoverSlot?: number | null;
  dropHoverSubSlot?: number | null;
  pulseSlot?: number | null;
  stickAngleDeg?: number | null;
  size?: number;
  theme?: OverlayTheme;
  opacity?: number;
  language?: AppLanguage;
  interactive?: boolean;
  hoverSelect?: boolean;
  draggableSlots?: boolean;
  showHints?: boolean;
  triggerModeLabel?: string;
  wheelRef?: React.RefObject<HTMLDivElement | null>;
  onSelectSlot?: (index: number | null) => void;
  onSelectSubSlot?: (groupSlot: number, subIndex: number | null) => void;
  onExecuteSlot?: (index: number) => void;
  onExecuteSubSlot?: (groupSlot: number, subIndex: number) => void;
  onConfirmSlot?: (index: number, subIndex?: number | null) => void;
  onCancelConfirm?: () => void;
  onContextMenuSlot?: (index: number, subIndex: number | null) => void;
  onEditContextSlot?: (index: number, subIndex: number | null) => void;
  onCancelContext?: () => void;
  onFocusActiveWindow?: (hwnd: number) => void;
  onOutsideClick?: () => void;
  onSwitchCategory?: (nextIndex: number) => void;
  onDoubleClickSlot?: (index: number) => void;
  onDoubleClickSubSlot?: (groupSlot: number, subIndex: number) => void;
  onPointerStartSlotDrag?: (sourceIndex: number, e: React.PointerEvent) => void;
  onPointerStartSubSlotDrag?: (groupSlot: number, subIndex: number, e: React.PointerEvent) => void;
}

const RadialWheelComponent: React.FC<RadialWheelProps> = ({
  categories,
  presets = [],
  activeWindows = [],
  categoryIndex,
  selectedSlot,
  activeGroupSlot = null,
  selectedSubSlot = null,
  pendingConfirm = null,
  pendingConfirmSub = null,
  contextMenuTarget = null,
  dropHoverSlot = null,
  dropHoverSubSlot = null,
  pulseSlot = null,
  stickAngleDeg = null,
  size = 520,
  theme = "graphite",
  opacity = 0.68,
  language = "id",
  interactive = true,
  hoverSelect = false,
  draggableSlots = false,
  showHints = true,
  triggerModeLabel,
  wheelRef,
  onSelectSlot,
  onSelectSubSlot,
  onExecuteSlot,
  onExecuteSubSlot,
  onConfirmSlot,
  onCancelConfirm,
  onContextMenuSlot,
  onEditContextSlot,
  onCancelContext,
  onFocusActiveWindow,
  onOutsideClick,
  onSwitchCategory,
  onDoubleClickSlot,
  onDoubleClickSubSlot,
  onPointerStartSlotDrag,
  onPointerStartSubSlotDrag,
}) => {
  const uid = useId().replace(/:/g, "");
  const resolvedTriggerLabel = triggerModeLabel ?? tr(language, "ovTriggerClick");

  const safeCatIndex =
    categories.length > 0
      ? ((categoryIndex % categories.length) + categories.length) % categories.length
      : 0;
  const category = categories[safeCatIndex];

  const subGap = Math.max(18, Math.round(size * 0.048));
  const subThickness = Math.max(58, Math.round(size * 0.155));
  const extraPad = hoverSelect ? Math.round((subGap + subThickness) * 2 + 24) : 0;
  const canvasSize = size + extraPad;
  const cx = canvasSize / 2;
  const cy = canvasSize / 2;
  const outerR = size * 0.418;
  const innerR = size * 0.218;
  const ringMidR = (outerR + innerR) / 2;
  const ringWidth = outerR - innerR;
  const subInnerR = outerR + subGap;
  const subOuterR = subInnerR + subThickness;
  const orbitR = (subInnerR + subOuterR) / 2;
  const outerStepDeg = 28;

  const displaySlots = useMemo(
    () => resolveDisplayWheelSlots(category, draggableSlots),
    [category, draggableSlots]
  );
  const sliceCount = Math.max(2, displaySlots.length);
  const mainStepDeg = 360 / sliceCount;

  const slices = useMemo(
    () => buildWheelSlices(cx, cy, innerR, outerR, 1.2, sliceCount),
    [cx, cy, innerR, outerR, sliceCount]
  );

  // Subtle hairline radial ticks between slots on the seamless glass donut
  const dividerTicks = useMemo(() => {
    const ticks: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (let i = 0; i < sliceCount; i++) {
      const boundaryDeg = i * mainStepDeg - mainStepDeg / 2;
      const p1 = polarToCartesian(cx, cy, innerR + 10, boundaryDeg);
      const p2 = polarToCartesian(cx, cy, outerR - 10, boundaryDeg);
      ticks.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
    }
    return ticks;
  }, [cx, cy, innerR, outerR, sliceCount, mainStepDeg]);

  // Single GPU-composited gliding highlight wedge centered at 0 deg (rotated to active slot)
  const glidingWedgeD = useMemo(
    () => buildSlicePath(cx, cy, innerR + 1, outerR - 1, -mainStepDeg / 2 + 0.8, mainStepDeg / 2 - 0.8),
    [cx, cy, innerR, outerR, mainStepDeg]
  );
  const glidingOuterArcD = useMemo(
    () => buildArcPath(cx, cy, outerR - 0.5, -mainStepDeg / 2 + 3.2, mainStepDeg / 2 - 3.2),
    [cx, cy, outerR, mainStepDeg]
  );
  const glidingInnerArcD = useMemo(
    () => buildArcPath(cx, cy, innerR + 1.5, -mainStepDeg / 2 + 6, mainStepDeg / 2 - 6),
    [cx, cy, innerR, mainStepDeg]
  );

  const presetById = useMemo(
    () => new Map(presets.map((p) => [p.id, p])),
    [presets]
  );

  const confirmSlot: WheelSlot | null =
    pendingConfirm !== null ? (displaySlots[pendingConfirm]?.slot ?? null) : null;
  const isConfirming = pendingConfirm !== null && confirmSlot !== null;

  const contextSlot: WheelSlot | null =
    !isConfirming && contextMenuTarget !== null
      ? (displaySlots[contextMenuTarget.slotIndex]?.slot ?? null)
      : null;
  const isContextOpen = contextMenuTarget !== null && contextSlot !== null;
  const isHubLocked = isConfirming || isContextOpen;

  const isDynamicActiveWinSlot = (slot: WheelSlot | null | undefined): boolean =>
    Boolean(
      !draggableSlots &&
        slot &&
        slot.action.type === "internal" &&
        slot.action.command === "openActiveWindows"
    );

  const previewGroupSlot: number | null = (() => {
    if (!category) return null;
    if (isConfirming) {
      if (pendingConfirm !== null && pendingConfirmSub !== null) return pendingConfirm;
      return null;
    }
    if (isContextOpen && contextMenuTarget !== null) {
      if (contextMenuTarget.subIndex !== null) return contextMenuTarget.slotIndex;
      return null;
    }
    if (activeGroupSlot !== null && activeGroupSlot !== undefined) {
      const slot = displaySlots[activeGroupSlot]?.slot;
      if (slot?.action.type === "group" || (isDynamicActiveWinSlot(slot) && activeWindows.length > 0)) {
        return activeGroupSlot;
      }
    }
    if (selectedSlot !== null) {
      const slot = displaySlots[selectedSlot]?.slot;
      if (slot?.action.type === "group" || (isDynamicActiveWinSlot(slot) && activeWindows.length > 0)) {
        return selectedSlot;
      }
    }
    return null;
  })();

  const isPreviewingActiveWindows =
    previewGroupSlot !== null && isDynamicActiveWinSlot(displaySlots[previewGroupSlot]?.slot);

  const activeWindowSliceItems = useMemo(
    () => (isPreviewingActiveWindows ? activeWindows : []),
    [isPreviewingActiveWindows, activeWindows]
  );

  const groupItems = useMemo<ActionPreset[]>(() => {
    if (previewGroupSlot === null) return [];
    const slot = displaySlots[previewGroupSlot]?.slot;
    if (!slot) return [];
    if (isDynamicActiveWinSlot(slot)) {
      return activeWindows.map((w) => {
        const proc = w.processName.replace(/\.exe$/i, "").trim();
        const shortLabel =
          proc.length > 0 && proc.length <= 13
            ? proc
            : w.title.trim().length > 13
              ? `${w.title.trim().slice(0, 12)}…`
              : w.title.trim();
        return {
          id: `active-win-${w.hwnd}`,
          label: shortLabel || w.title,
          subtitle: w.title,
          icon: "AppWindow",
          customIconDataUrl: w.iconDataUrl ?? null,
          group: "system",
          action: { type: "internal", command: "openActiveWindows" },
        };
      });
    }
    if (slot.action.type !== "group") return [];
    return slot.action.items
      .map((id) => presetById.get(id))
      .filter((p): p is ActionPreset => Boolean(p));
  }, [previewGroupSlot, displaySlots, presetById, activeWindows, draggableSlots]);

  const showEditorAddSlice = draggableSlots && previewGroupSlot !== null;
  const outerSliceCount = groupItems.length + (showEditorAddSlice ? 1 : 0);

  const effectiveOuterStepDeg = useMemo(() => {
    if (outerSliceCount <= 0) return outerStepDeg;
    if (outerSliceCount * outerStepDeg > 360) {
      return 360 / outerSliceCount;
    }
    return outerStepDeg;
  }, [outerSliceCount, outerStepDeg]);

  const isFullOrbitCircle =
    outerSliceCount >= 3 && effectiveOuterStepDeg * outerSliceCount >= 359;

  const outerSlices = useMemo(
    () =>
      previewGroupSlot !== null && outerSliceCount > 0
        ? buildOuterGroupSlices(
            cx,
            cy,
            subInnerR,
            subOuterR,
            previewGroupSlot * mainStepDeg,
            outerSliceCount,
            effectiveOuterStepDeg,
            outerSliceCount > 12 ? 1.0 : 1.6
          )
        : [],
    [previewGroupSlot, mainStepDeg, outerSliceCount, effectiveOuterStepDeg, cx, cy, subInnerR, subOuterR]
  );

  const outerOrbitArcD = useMemo(() => {
    if (outerSlices.length === 0 || isFullOrbitCircle) return null;
    const fanStart = outerSlices[0].midAngleDeg - 16;
    const fanEnd = outerSlices[outerSlices.length - 1].midAngleDeg + 16;
    return buildArcPath(cx, cy, orbitR, fanStart, fanEnd);
  }, [outerSlices, isFullOrbitCircle, cx, cy, orbitR]);

  const outerConnector = useMemo(() => {
    if (previewGroupSlot === null || outerSlices.length === 0) return null;
    const angle = previewGroupSlot * mainStepDeg;
    return {
      start: polarToCartesian(cx, cy, outerR, angle),
      end: polarToCartesian(cx, cy, orbitR, angle),
    };
  }, [previewGroupSlot, outerSlices.length, mainStepDeg, cx, cy, outerR, orbitR]);

  const confirmSubPreset: ActionPreset | null =
    isConfirming && pendingConfirmSub !== null && groupItems[pendingConfirmSub]
      ? groupItems[pendingConfirmSub]
      : null;

  const contextSubPreset: ActionPreset | null =
    isContextOpen &&
    contextMenuTarget !== null &&
    contextMenuTarget.subIndex !== null &&
    groupItems[contextMenuTarget.subIndex]
      ? groupItems[contextMenuTarget.subIndex]
      : null;

  const activeSubPreset: ActionPreset | null =
    !isHubLocked &&
    previewGroupSlot !== null &&
    selectedSubSlot !== null &&
    selectedSubSlot !== undefined &&
    groupItems[selectedSubSlot]
      ? groupItems[selectedSubSlot]
      : null;

  const activeGroupParentSlot: WheelSlot | null =
    previewGroupSlot !== null ? (displaySlots[previewGroupSlot]?.slot ?? null) : null;

  const activeSlot: WheelSlot | null = isConfirming
    ? confirmSlot
    : isContextOpen
      ? contextSlot
      : selectedSlot !== null
        ? (displaySlots[selectedSlot]?.slot ?? null)
        : null;

  // Determine which main slice the gliding highlight wedge should rest on
  const validDropHover =
    dropHoverSlot !== null && dropHoverSlot >= 0 && dropHoverSlot < sliceCount
      ? dropHoverSlot
      : null;
  const activeHighlightIdx: number | null = isConfirming
    ? pendingConfirm
    : isContextOpen && contextMenuTarget !== null
      ? contextMenuTarget.slotIndex
      : validDropHover !== null
        ? validDropHover
      : activeGroupSlot !== null && activeGroupSlot !== undefined
        ? activeGroupSlot
        : selectedSlot;

  const wedgeTargetDeg: number | null =
    activeHighlightIdx !== null && activeHighlightIdx >= 0 && activeHighlightIdx < sliceCount
      ? activeHighlightIdx * mainStepDeg
      : null;

  // Shortest-path continuous rotation for the gliding highlight wedge (315° -> 0° glides +45°)
  const lastWedgeAngleRef = useRef<number | null>(null);
  const continuousWedgeRef = useRef<number>(0);
  if (wedgeTargetDeg !== null) {
    if (lastWedgeAngleRef.current === null) {
      continuousWedgeRef.current = wedgeTargetDeg;
    } else {
      const delta = ((wedgeTargetDeg - lastWedgeAngleRef.current + 540) % 360) - 180;
      continuousWedgeRef.current += delta;
    }
    lastWedgeAngleRef.current = wedgeTargetDeg;
  }
  const glidingWedgeDeg = continuousWedgeRef.current;

  const effectiveAngleDeg =
    !isConfirming &&
    isContextOpen &&
    contextMenuTarget !== null &&
    contextMenuTarget.subIndex !== null &&
    outerSlices[contextMenuTarget.subIndex]
      ? outerSlices[contextMenuTarget.subIndex].midAngleDeg
      : !isHubLocked &&
          selectedSubSlot !== null &&
          selectedSubSlot !== undefined &&
          outerSlices[selectedSubSlot]
        ? outerSlices[selectedSubSlot].midAngleDeg
        : wedgeTargetDeg ?? stickAngleDeg;

  const lastPointerAngleRef = useRef<number | null>(null);
  const continuousPointerRef = useRef<number>(0);
  if (effectiveAngleDeg !== null) {
    if (lastPointerAngleRef.current === null) {
      continuousPointerRef.current = effectiveAngleDeg;
    } else {
      const delta = ((effectiveAngleDeg - lastPointerAngleRef.current + 540) % 360) - 180;
      continuousPointerRef.current += delta;
    }
    lastPointerAngleRef.current = effectiveAngleDeg;
  }
  const pointerSweepDeg = continuousPointerRef.current;

  const isLight = theme === "light";
  const accent = category?.accentColor?.trim() || "";
  const hasAccent = accent.length > 0;
  const activeRim = hasAccent ? accent : isLight ? "#24282b" : "#eef2f6";

  const frostA = Math.max(0.25, Math.min(0.95, opacity));
  const hubA = Math.min(0.95, frostA + 0.14);

  const footerTopPx = useMemo(() => {
    let lowestY = cy + outerR;
    for (const s of outerSlices) {
      const pStart = polarToCartesian(cx, cy, subOuterR, s.startAngleDeg);
      const pMid = polarToCartesian(cx, cy, subOuterR, s.midAngleDeg);
      const pEnd = polarToCartesian(cx, cy, subOuterR, s.endAngleDeg);
      lowestY = Math.max(lowestY, pStart.y, pMid.y, pEnd.y);
    }
    return Math.round(lowestY + 20);
  }, [outerSlices, cx, cy, outerR, subOuterR]);

  // Polar-coordinate mouse hover covers BOTH the main ring and the concentric outer Group ring
  // without highlight glitches across slice gaps.
  const handleWheelMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!interactive || !hoverSelect || !onSelectSlot || isHubLocked) return;
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(dx, dy);
    const hubRadius = innerR * 0.94;
    if (dist < hubRadius) {
      if (selectedSlot !== null || selectedSubSlot !== null) {
        onSelectSlot(null);
      }
      return;
    }

    // Outer concentric Group ring zone
    if (dist > outerR + 4) {
      if (previewGroupSlot !== null && groupItems.length > 0 && dist <= subOuterR + 24) {
        const subHit = pointToOuterSliceIndex(
          dx,
          dy,
          subInnerR,
          subOuterR,
          previewGroupSlot * mainStepDeg,
          groupItems.length,
          effectiveOuterStepDeg
        );
        if (subHit !== null && subHit !== selectedSubSlot) {
          onSelectSubSlot?.(previewGroupSlot, subHit);
        }
      }
      return;
    }

    // Main dynamic-count ring zone
    const hit = pointToSliceIndex(dx, dy, hubRadius, sliceCount);
    if (hit !== null) {
      if (hit === previewGroupSlot && selectedSubSlot !== null) {
        onSelectSubSlot?.(hit, null);
      } else if (hit !== selectedSlot || activeGroupSlot !== null) {
        onSelectSlot(hit);
      }
    }
  };

  const handleWrapperClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!interactive || !hoverSelect || !onOutsideClick) return;
    if (e.target !== e.currentTarget && (e.target as Element).tagName.toLowerCase() !== "svg") {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(dx, dy);
    if (dist > outerR + 8) {
      if (
        previewGroupSlot !== null &&
        groupItems.length > 0 &&
        pointToOuterSliceIndex(
          dx,
          dy,
          subInnerR,
          subOuterR,
          previewGroupSlot * mainStepDeg,
          groupItems.length,
          effectiveOuterStepDeg
        ) !== null
      ) {
        return;
      }
      onOutsideClick();
    }
  };

  return (
    <div
      ref={wheelRef}
      onMouseMove={handleWheelMouseMove}
      onClick={handleWrapperClick}
      style={{
        position: "relative",
        width: canvasSize,
        height: canvasSize,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        pointerEvents: interactive ? "auto" : "none",
        touchAction: draggableSlots ? "none" : undefined,
      }}
    >
      <svg
        width={canvasSize}
        height={canvasSize}
        viewBox={`0 0 ${canvasSize} ${canvasSize}`}
        style={{
          overflow: "visible",
          filter: hoverSelect
            ? undefined
            : isLight
              ? "drop-shadow(0 12px 24px rgba(24,27,26,0.16))"
              : "drop-shadow(0 16px 34px rgba(0,0,0,0.4))",
        }}
      >
        <defs>
          {/* Ambient radial elevation shadow behind the floating wheel (0ms GPU blur pass) */}
          <radialGradient id={`wheel-shadow-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="56%" stopColor={isLight ? "rgba(12, 16, 20, 0.3)" : "rgba(0, 0, 0, 0.56)"} />
            <stop offset="76%" stopColor={isLight ? "rgba(12, 16, 20, 0.16)" : "rgba(0, 0, 0, 0.32)"} />
            <stop offset="90%" stopColor={isLight ? "rgba(12, 16, 20, 0.05)" : "rgba(0, 0, 0, 0.09)"} />
            <stop offset="100%" stopColor="rgba(0, 0, 0, 0)" />
          </radialGradient>

          {/* Soft radial accent glaze sweeping inward from the outer edge of the gliding wedge */}
          {hasAccent && (
            <>
              <radialGradient
                id={`accent-edge-main-${uid}`}
                gradientUnits="userSpaceOnUse"
                cx={cx}
                cy={cy}
                r={outerR}
              >
                <stop offset={`${((innerR / outerR) * 100).toFixed(1)}%`} stopColor={accent} stopOpacity={isLight ? 0.03 : 0.06} />
                <stop offset={`${(((innerR + (outerR - innerR) * 0.42) / outerR) * 100).toFixed(1)}%`} stopColor={accent} stopOpacity={isLight ? 0.09 : 0.15} />
                <stop offset={`${(((innerR + (outerR - innerR) * 0.78) / outerR) * 100).toFixed(1)}%`} stopColor={accent} stopOpacity={isLight ? 0.22 : 0.32} />
                <stop offset="100%" stopColor={accent} stopOpacity={isLight ? 0.42 : 0.56} />
              </radialGradient>
              <radialGradient
                id={`accent-edge-outer-${uid}`}
                gradientUnits="userSpaceOnUse"
                cx={cx}
                cy={cy}
                r={subOuterR}
              >
                <stop offset={`${((subInnerR / subOuterR) * 100).toFixed(1)}%`} stopColor={accent} stopOpacity={isLight ? 0.02 : 0.05} />
                <stop offset={`${(((subInnerR + (subOuterR - subInnerR) * 0.42) / subOuterR) * 100).toFixed(1)}%`} stopColor={accent} stopOpacity={isLight ? 0.09 : 0.14} />
                <stop offset={`${(((subInnerR + (subOuterR - subInnerR) * 0.78) / subOuterR) * 100).toFixed(1)}%`} stopColor={accent} stopOpacity={isLight ? 0.2 : 0.3} />
                <stop offset="100%" stopColor={accent} stopOpacity={isLight ? 0.42 : 0.56} />
              </radialGradient>
            </>
          )}

          {/* Seamless frosted satin glass donut surface */}
          <radialGradient id={`frost-donut-${uid}`} cx="36%" cy="24%" r="78%">
            <stop offset="0%" stopColor={isLight ? `rgba(251, 252, 251, ${frostA.toFixed(3)})` : `rgba(38, 43, 52, ${frostA.toFixed(3)})`} />
            <stop offset="56%" stopColor={isLight ? `rgba(241, 244, 242, ${(frostA * 0.96).toFixed(3)})` : `rgba(24, 28, 34, ${(frostA * 0.96).toFixed(3)})`} />
            <stop offset="100%" stopColor={isLight ? `rgba(232, 236, 234, ${(frostA * 0.94).toFixed(3)})` : `rgba(17, 20, 25, ${(frostA * 0.95).toFixed(3)})`} />
          </radialGradient>
          <radialGradient id={`frost-outer-base-${uid}`} cx="40%" cy="28%" r="76%">
            <stop offset="0%" stopColor={isLight ? `rgba(249, 250, 249, ${(frostA * 0.95).toFixed(3)})` : `rgba(34, 39, 47, ${(frostA * 0.95).toFixed(3)})`} />
            <stop offset="100%" stopColor={isLight ? `rgba(234, 238, 236, ${(frostA * 0.92).toFixed(3)})` : `rgba(19, 22, 28, ${(frostA * 0.93).toFixed(3)})`} />
          </radialGradient>
          <linearGradient id={`frost-sheen-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={isLight ? "rgba(255,255,255,0.46)" : "rgba(255,255,255,0.12)"} />
            <stop offset="45%" stopColor="rgba(255,255,255,0.015)" />
            <stop offset="100%" stopColor={isLight ? "rgba(20,24,22,0.05)" : "rgba(0,0,0,0.16)"} />
          </linearGradient>
        </defs>

        {/* 1. Ambient soft elevation shadow behind wheel */}
        {hoverSelect && (
          <circle
            cx={cx}
            cy={cy + 8}
            r={outerR + 58}
            fill={`url(#wheel-shadow-${uid})`}
            pointerEvents="none"
          />
        )}

        {/* 2. Seamless Glass Donut Base (single continuous ring — zero harsh pie seams) */}
        <circle
          cx={cx}
          cy={cy}
          r={ringMidR}
          fill="none"
          stroke={`url(#frost-donut-${uid})`}
          strokeWidth={ringWidth}
          pointerEvents="none"
        />
        <circle
          cx={cx}
          cy={cy}
          r={ringMidR}
          fill="none"
          stroke={`url(#frost-sheen-${uid})`}
          strokeWidth={ringWidth}
          pointerEvents="none"
        />

        {/* Delicate hairline radial ticks separating slots softly */}
        <g pointerEvents="none">
          {dividerTicks.map((t, i) => (
            <line
              key={i}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={isLight ? "rgba(24, 27, 26, 0.08)" : "rgba(255, 255, 255, 0.075)"}
              strokeWidth={1}
              strokeLinecap="round"
            />
          ))}
        </g>

        {/* Crisp, single hairline outer & inner glass rim */}
        <circle
          cx={cx}
          cy={cy}
          r={outerR}
          fill="none"
          stroke={isLight ? "rgba(24, 27, 26, 0.14)" : "rgba(255, 255, 255, 0.14)"}
          strokeWidth={1.1}
          pointerEvents="none"
        />
        <circle
          cx={cx}
          cy={cy}
          r={innerR}
          fill="none"
          stroke={isLight ? "rgba(24, 27, 26, 0.11)" : "rgba(255, 255, 255, 0.12)"}
          strokeWidth={1}
          pointerEvents="none"
        />

        {/* 3. Single GPU-Composited Gliding Highlight Wedge (rotates smoothly across slots) */}
        <g
          data-testid="wheel-gliding-wedge"
          pointerEvents="none"
          style={{
            opacity: wedgeTargetDeg !== null ? 1 : 0,
            transform: `rotate(${glidingWedgeDeg.toFixed(1)}deg)`,
            transformOrigin: `${cx}px ${cy}px`,
            transition:
              "transform 110ms cubic-bezier(0.22, 1, 0.36, 1), opacity 90ms ease",
          }}
        >
          {/* Illuminated frosted surface boost */}
          <path
            d={glidingWedgeD}
            fill={isLight ? "rgba(255, 255, 255, 0.56)" : "rgba(255, 255, 255, 0.095)"}
          />
          {/* Soft radial accent glaze */}
          {hasAccent && (
            <path
              d={glidingWedgeD}
              fill={`url(#accent-edge-main-${uid})`}
            />
          )}
          {/* Layered outer ambient rim glow (0ms blur cost) */}
          <path
            d={glidingOuterArcD}
            fill="none"
            stroke={activeRim}
            strokeOpacity={isLight ? 0.15 : 0.22}
            strokeWidth={9}
            strokeLinecap="round"
          />
          <path
            d={glidingOuterArcD}
            fill="none"
            stroke={activeRim}
            strokeOpacity={isLight ? 0.34 : 0.44}
            strokeWidth={4.2}
            strokeLinecap="round"
          />
          <path
            d={glidingOuterArcD}
            fill="none"
            stroke={activeRim}
            strokeOpacity={isLight ? 0.78 : 0.94}
            strokeWidth={2}
            strokeLinecap="round"
          />
        </g>

        {/* 4. Interactive Slot Hit-Areas, Group Markers, Icons & Labels (animated on category switch) */}
        <g
          key={category?.id ?? safeCatIndex}
          className={hoverSelect ? "wheel-cat-content" : undefined}
          style={{ transformOrigin: `${cx}px ${cy}px` }}
        >
          {slices.map((slice) => {
            const disp = displaySlots[slice.index];
            const slotData = disp?.slot ?? null;
            const isAddMainPlaceholder = Boolean(disp?.isAddPlaceholder);
            const isGroupSlice = slotData?.action.type === "group";
            const isSelected = activeHighlightIdx === slice.index;
            const isDimmedByConfirm =
              (isConfirming && pendingConfirm !== slice.index) ||
              (isContextOpen && contextMenuTarget?.slotIndex !== slice.index);
            const isDimmedByGroupLock =
              !isHubLocked &&
              activeGroupSlot !== null &&
              activeGroupSlot !== undefined &&
              activeGroupSlot !== slice.index;
            const isDropHover = dropHoverSlot === slice.index;
            const isEmpty = !slotData;
            const hasAnySelection = activeHighlightIdx !== null;

            const rad = ((slice.midAngleDeg - 90) * Math.PI) / 180;
            const push = (isSelected && selectedSubSlot === null) || isDropHover ? 4 : 0;
            const tx = Math.cos(rad) * push;
            const ty = Math.sin(rad) * push;

            const slotOpacity = isDimmedByConfirm
              ? 0.36
              : isDimmedByGroupLock
                ? 0.5
                : hoverSelect && hasAnySelection && !isSelected
                  ? 0.74
                  : 1;

            const textColor = isSelected
              ? isLight
                ? "#111416"
                : "#ffffff"
              : isEmpty
                ? isLight
                  ? "rgba(24, 27, 26, 0.42)"
                  : "rgba(232, 236, 239, 0.36)"
                : isLight
                  ? "#23282a"
                  : "#e4e9ee";

            const groupIndicatorArcD = isGroupSlice
              ? buildArcPath(cx, cy, outerR - 4.5, slice.midAngleDeg - 7, slice.midAngleDeg + 7)
              : null;

            return (
              <g
                key={slice.index}
                style={{
                  cursor: draggableSlots && slotData ? "grab" : interactive ? "pointer" : "default",
                  opacity: slotOpacity,
                  transition: "opacity 110ms ease",
                }}
                onPointerDown={(e) => {
                  if (draggableSlots && slotData && e.button === 0) {
                    onPointerStartSlotDrag?.(slice.index, e);
                  }
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!interactive) return;
                  if (isContextOpen) {
                    onCancelContext?.();
                    return;
                  }
                  if (isConfirming) {
                    if (pendingConfirm === slice.index && pendingConfirmSub === null) {
                      onConfirmSlot?.(slice.index);
                    } else {
                      onCancelConfirm?.();
                    }
                    return;
                  }
                  onSelectSlot?.(slice.index);
                  onExecuteSlot?.(slice.index);
                }}
                onContextMenu={(e) => {
                  if (!interactive || !hoverSelect || !slotData || !onContextMenuSlot) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (isConfirming) return;
                  onContextMenuSlot(slice.index, null);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (interactive && draggableSlots) {
                    onDoubleClickSlot?.(slice.index);
                  }
                }}
              >
                {/* Transparent hit-target slice (and subtle dashed frame for Editor +/drop targets) */}
                <path
                  d={slice.pathD}
                  fill={
                    isDropHover
                      ? isLight
                        ? "rgba(61, 99, 84, 0.16)"
                        : "rgba(255, 255, 255, 0.12)"
                      : "transparent"
                  }
                  stroke={
                    isDropHover
                      ? hasAccent
                        ? `${accent}88`
                        : "#3d6354"
                      : isAddMainPlaceholder
                        ? isLight
                          ? "rgba(24, 27, 26, 0.18)"
                          : "rgba(255, 255, 255, 0.2)"
                        : "none"
                  }
                  strokeWidth={isDropHover ? 1.5 : 1}
                  strokeDasharray={isAddMainPlaceholder && !isDropHover ? "5 3" : undefined}
                />

                {/* Non-blocking launch pulse overlay when slice is executed */}
                {pulseSlot === slice.index && (
                  <path
                    d={slice.pathD}
                    className="wheel-slice-pulse-ring"
                    fill={hasAccent ? accent : isLight ? "#1b1e20" : "#ffffff"}
                    pointerEvents="none"
                  />
                )}

                {/* Minimal outward arc cue for Group Menu slices */}
                {groupIndicatorArcD && (
                  <path
                    d={groupIndicatorArcD}
                    fill="none"
                    stroke={isSelected ? activeRim : isLight ? "rgba(24,27,26,0.32)" : "rgba(255,255,255,0.4)"}
                    strokeWidth={2}
                    strokeLinecap="round"
                    pointerEvents="none"
                  />
                )}

                {/* Icon & Label with smooth micro-lift on selection */}
                <g
                  transform={`translate(${tx.toFixed(2)}, ${ty.toFixed(2)})`}
                  style={{
                    transition: "transform 110ms cubic-bezier(0.22, 1, 0.36, 1)",
                    pointerEvents: "none",
                  }}
                >
                  <foreignObject
                    x={slice.iconPos.x - (size >= 460 ? 48 : size >= 390 ? 44 : size >= 320 ? 40 : 34)}
                    y={slice.iconPos.y - (size >= 460 ? 34 : size >= 390 ? 30 : size >= 320 ? 27 : 22)}
                    width={size >= 460 ? 96 : size >= 390 ? 88 : size >= 320 ? 80 : 68}
                    height={size >= 460 ? 68 : size >= 390 ? 60 : size >= 320 ? 54 : 44}
                    style={{ pointerEvents: "none" }}
                  >
                    <div
                      style={{
                        width: "100%",
                        height: "100%",
                        padding: "0 3px",
                        boxSizing: "border-box",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: size >= 460 ? 5 : size >= 390 ? 4 : 2,
                        color: textColor,
                        userSelect: "none",
                      }}
                    >
                      {slotData ? (
                        <>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              flexShrink: 0,
                              transform: isSelected ? "scale(1.12)" : "scale(1)",
                              transition: "transform 110ms cubic-bezier(0.22, 1, 0.36, 1)",
                            }}
                          >
                            <SlotIcon
                              name={slotData.icon}
                              customIconDataUrl={slotData.customIconDataUrl}
                              size={size >= 460 ? 30 : size >= 390 ? 25 : size >= 320 ? 22 : 17}
                            />
                          </div>
                          <span
                            style={{
                              display: "block",
                              width: "100%",
                              fontSize: size >= 460 ? "12px" : size >= 390 ? "11px" : size >= 320 ? "10.5px" : "9.5px",
                              fontWeight: isSelected ? 700 : 600,
                              lineHeight: 1.12,
                              textAlign: "center",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {slotData.label}
                          </span>
                        </>
                      ) : isAddMainPlaceholder ? (
                        <span
                          style={{
                            fontSize: isDropHover ? (size >= 320 ? "11px" : "9.5px") : "18px",
                            fontWeight: 700,
                            lineHeight: 1.1,
                          }}
                        >
                          {isDropHover ? tr(language, "ovDropHere") : "+"}
                        </span>
                      ) : draggableSlots ? (
                        <span style={{ fontSize: size >= 320 ? "11px" : "9.5px", fontWeight: 600 }}>
                          {isDropHover ? tr(language, "ovDropHere") : `Slot ${slice.index + 1}`}
                        </span>
                      ) : null}
                    </div>
                  </foreignObject>
                </g>
              </g>
            );
          })}
        </g>

        {/* 5. Floating Orbital Sub-Menu Tiles for Active Group Menu (delicate arc + glass icon cards) */}
        {outerSlices.length > 0 && previewGroupSlot !== null && (
          <g
            key={`outer-group-${category?.id}-${previewGroupSlot}`}
            className="wheel-outer-ring"
            data-testid="wheel-outer-ring"
            style={{ transformOrigin: `${cx}px ${cy}px` }}
          >
            {/* Delicate hair-thin orbital guide arc or full circle */}
            {isFullOrbitCircle ? (
              <circle
                cx={cx}
                cy={cy}
                r={orbitR}
                fill="none"
                stroke={hasAccent ? accent : isLight ? "rgba(24, 27, 26, 0.35)" : "rgba(255, 255, 255, 0.36)"}
                strokeOpacity={hasAccent ? (isLight ? 0.34 : 0.42) : 1}
                strokeWidth={1.15}
                pointerEvents="none"
              />
            ) : (
              outerOrbitArcD && (
                <path
                  d={outerOrbitArcD}
                  fill="none"
                  stroke={hasAccent ? accent : isLight ? "rgba(24, 27, 26, 0.35)" : "rgba(255, 255, 255, 0.36)"}
                  strokeOpacity={hasAccent ? (isLight ? 0.34 : 0.42) : 1}
                  strokeWidth={1.15}
                  strokeLinecap="round"
                  pointerEvents="none"
                />
              )
            )}
            {/* Fine radial connector + glowing rim anchor node */}
            {outerConnector && (
              <g pointerEvents="none">
                <line
                  x1={outerConnector.start.x}
                  y1={outerConnector.start.y}
                  x2={outerConnector.end.x}
                  y2={outerConnector.end.y}
                  stroke={activeRim}
                  strokeOpacity={isLight ? 0.4 : 0.56}
                  strokeWidth={1.25}
                  strokeLinecap="round"
                />
                <circle
                  cx={outerConnector.start.x}
                  cy={outerConnector.start.y}
                  r={5.5}
                  fill={activeRim}
                  fillOpacity={isLight ? 0.2 : 0.3}
                />
                <circle
                  cx={outerConnector.start.x}
                  cy={outerConnector.start.y}
                  r={2.5}
                  fill={activeRim}
                  fillOpacity={0.95}
                />
              </g>
            )}
            {outerSlices.map((subSlice) => {
              const item = groupItems[subSlice.index] ?? null;
              const isAddPlaceholder = !item;
              if (isAddPlaceholder && !showEditorAddSlice) return null;
              const isSubSelected = isConfirming
                ? !isAddPlaceholder && pendingConfirmSub === subSlice.index
                : selectedSubSlot === subSlice.index;
              const isSubDropHover = dropHoverSubSlot === subSlice.index;
              const isSubDimmed = isConfirming && pendingConfirmSub !== subSlice.index;

              const rad = ((subSlice.midAngleDeg - 90) * Math.PI) / 180;
              const push = isSubSelected || isSubDropHover ? 4 : 0;
              const tx = Math.cos(rad) * push;
              const ty = Math.sin(rad) * push;

              const baseTileSize = size >= 460 ? 50 : size >= 390 ? 44 : 34;
              const baseBoxW = size >= 460 ? 96 : size >= 390 ? 86 : 64;
              const arcSpacing =
                outerSliceCount > 10
                  ? 2 * Math.PI * orbitR * (effectiveOuterStepDeg / 360)
                  : Infinity;
              const tileSize = Number.isFinite(arcSpacing)
                ? Math.max(28, Math.min(baseTileSize, Math.floor(arcSpacing - 14)))
                : baseTileSize;
              const boxW = Number.isFinite(arcSpacing)
                ? Math.max(54, Math.min(baseBoxW, Math.floor(arcSpacing - 2)))
                : baseBoxW;
              const boxH = tileSize + (size >= 390 ? 34 : 24);
              const tileCenterOffsetY = tileSize / 2 + 4;

              const tileBg =
                isSubSelected || isSubDropHover
                  ? isLight
                    ? "rgba(255, 255, 255, 0.98)"
                    : "rgba(38, 46, 56, 0.96)"
                  : isAddPlaceholder
                    ? isLight
                      ? "rgba(245, 247, 246, 0.72)"
                      : "rgba(24, 29, 36, 0.68)"
                    : isLight
                      ? "rgba(246, 248, 247, 0.92)"
                      : "rgba(24, 29, 36, 0.9)";

              const tileBorder =
                isSubSelected || isSubDropHover
                  ? activeRim
                  : isAddPlaceholder
                    ? isLight
                      ? "rgba(24, 27, 26, 0.24)"
                      : "rgba(255, 255, 255, 0.22)"
                    : isLight
                      ? "rgba(24, 27, 26, 0.14)"
                      : "rgba(255, 255, 255, 0.15)";

              const tileShadow =
                isSubSelected || isSubDropHover
                  ? `0 0 0 3px ${activeRim}33, 0 10px 22px rgba(0, 0, 0, ${isLight ? 0.18 : 0.46})`
                  : isLight
                    ? "0 6px 16px rgba(20, 24, 22, 0.14)"
                    : "0 8px 20px rgba(0, 0, 0, 0.42)";

              const labelColor = isLight ? "#181d20" : "#eef2f6";

              return (
                <g
                  key={`sub-${previewGroupSlot}-${item ? item.id : "add"}-${subSlice.index}`}
                  data-testid={`wheel-outer-slice-${subSlice.index}`}
                  transform={`translate(${tx.toFixed(2)}, ${ty.toFixed(2)})`}
                  style={{
                    cursor:
                      draggableSlots && item
                        ? "grab"
                        : interactive && (hoverSelect || draggableSlots)
                          ? "pointer"
                          : "default",
                    opacity: isSubDimmed ? 0.4 : 1,
                    transition: "transform 110ms cubic-bezier(0.22, 1, 0.36, 1), opacity 100ms ease",
                  }}
                  onPointerDown={(e) => {
                    if (draggableSlots && item && e.button === 0) {
                      onPointerStartSubSlotDrag?.(previewGroupSlot, subSlice.index, e);
                    }
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!interactive) return;
                    if (isContextOpen) {
                      onCancelContext?.();
                      return;
                    }
                    if (hoverSelect) {
                      if (isAddPlaceholder) return;
                      if (isPreviewingActiveWindows) {
                        const targetWin = activeWindowSliceItems[subSlice.index];
                        if (targetWin) {
                          onFocusActiveWindow?.(targetWin.hwnd);
                        }
                        return;
                      }
                      if (isConfirming) {
                        if (
                          pendingConfirm === previewGroupSlot &&
                          pendingConfirmSub === subSlice.index
                        ) {
                          onConfirmSlot?.(previewGroupSlot, subSlice.index);
                        } else {
                          onCancelConfirm?.();
                        }
                        return;
                      }
                      onSelectSubSlot?.(previewGroupSlot, subSlice.index);
                      onExecuteSubSlot?.(previewGroupSlot, subSlice.index);
                    } else if (draggableSlots) {
                      onSelectSubSlot?.(previewGroupSlot, subSlice.index);
                    }
                  }}
                  onContextMenu={(e) => {
                    if (
                      !interactive ||
                      !hoverSelect ||
                      isAddPlaceholder ||
                      isPreviewingActiveWindows ||
                      !item ||
                      !onContextMenuSlot
                    ) {
                      return;
                    }
                    e.preventDefault();
                    e.stopPropagation();
                    if (isConfirming) return;
                    onContextMenuSlot(previewGroupSlot, subSlice.index);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (interactive && draggableSlots) {
                      onDoubleClickSubSlot?.(previewGroupSlot, subSlice.index);
                    }
                  }}
                >
                  {/* Generous invisible sector hit-area for effortless hover, click & drag-drop */}
                  <path d={subSlice.pathD} fill="transparent" stroke="none" />
                  <foreignObject
                    x={subSlice.iconPos.x - boxW / 2}
                    y={subSlice.iconPos.y - tileCenterOffsetY}
                    width={boxW}
                    height={boxH}
                    style={{ pointerEvents: "none", overflow: "visible" }}
                  >
                    <div
                      style={{
                        width: "100%",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: size >= 390 ? 5 : 3,
                        paddingTop: 4,
                        userSelect: "none",
                      }}
                    >
                      <div
                        style={{
                          width: tileSize,
                          height: tileSize,
                          borderRadius: size >= 390 ? 12 : 9,
                          background: tileBg,
                          border: `${isSubSelected || isSubDropHover ? 1.5 : 1}px ${
                            isAddPlaceholder && !isSubDropHover ? "dashed" : "solid"
                          } ${tileBorder}`,
                          boxShadow: tileShadow,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: isSubSelected || isSubDropHover ? activeRim : labelColor,
                          transform: isSubSelected || isSubDropHover ? "scale(1.08)" : "scale(1)",
                          transition:
                            "transform 110ms cubic-bezier(0.22, 1, 0.36, 1), border-color 110ms ease, box-shadow 110ms ease",
                        }}
                      >
                        {item ? (
                          <SlotIcon
                            name={item.icon}
                            customIconDataUrl={item.customIconDataUrl}
                            size={Math.max(14, Math.round(tileSize * 0.5))}
                          />
                        ) : (
                          <span
                            style={{
                              fontSize: isSubDropHover ? "8.5px" : "16px",
                              fontWeight: 700,
                              lineHeight: 1.1,
                              textAlign: "center",
                            }}
                          >
                            {isSubDropHover ? tr(language, "ovDropHere") : "+"}
                          </span>
                        )}
                      </div>
                      {item && (
                        <span
                          style={{
                            maxWidth: "100%",
                            padding: size >= 390 ? "2px 6px" : "1px 4px",
                            borderRadius: 6,
                            background: isLight
                              ? "rgba(246, 248, 247, 0.86)"
                              : "rgba(18, 22, 27, 0.78)",
                            color: labelColor,
                            fontSize:
                              outerSliceCount > 14
                                ? "8.8px"
                                : size >= 460
                                  ? "10.5px"
                                  : size >= 390
                                    ? "10px"
                                    : "8px",
                            fontWeight: isSubSelected ? 700 : 600,
                            lineHeight: 1.18,
                            textAlign: "center",
                            display: "-webkit-box",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            wordBreak: "break-word",
                          }}
                        >
                          {item.label}
                        </span>
                      )}
                    </div>
                  </foreignObject>
                </g>
              );
            })}
          </g>
        )}

        {/* 6. Sweeping Inner Dial Arc & Pointer Dot (glides in sync with active direction) */}
        <g
          pointerEvents="none"
          style={{
            opacity: effectiveAngleDeg !== null ? 1 : 0,
            transform: `rotate(${pointerSweepDeg.toFixed(1)}deg)`,
            transformOrigin: `${cx}px ${cy}px`,
            transition:
              "transform 110ms cubic-bezier(0.22, 1, 0.36, 1), opacity 90ms ease",
          }}
        >
          <path
            d={glidingInnerArcD}
            fill="none"
            stroke={activeRim}
            strokeOpacity={isLight ? 0.2 : 0.28}
            strokeWidth={5.5}
            strokeLinecap="round"
          />
          <path
            d={glidingInnerArcD}
            fill="none"
            stroke={activeRim}
            strokeOpacity={isLight ? 0.84 : 0.96}
            strokeWidth={2}
            strokeLinecap="round"
          />
          <circle
            cx={cx}
            cy={cy - (innerR - 6.5)}
            r={3.8}
            fill={activeRim}
          />
        </g>
      </svg>

      {/* Taskbar-style Live Thumbnail Preview Card for hovered Active Window orbital sub-tile */}
      {isPreviewingActiveWindows &&
        !isHubLocked &&
        selectedSubSlot !== null &&
        selectedSubSlot !== undefined &&
        activeWindowSliceItems[selectedSubSlot] &&
        outerSlices[selectedSubSlot] && (() => {
          const previewWin = activeWindowSliceItems[selectedSubSlot];
          const subSlice = outerSlices[selectedSubSlot];
          const cardW = 248;
          const cardH = 178;
          const tilePad = 48;
          const angleRad = ((subSlice.midAngleDeg - 90) * Math.PI) / 180;
          const ux = Math.cos(angleRad);
          const uy = Math.sin(angleRad);
          let rawLeft: number;
          let rawTop: number;
          if (Math.abs(ux) >= Math.abs(uy)) {
            rawLeft =
              ux < 0
                ? subSlice.iconPos.x - cardW - tilePad
                : subSlice.iconPos.x + tilePad;
            rawTop = subSlice.iconPos.y - cardH / 2;
          } else {
            rawLeft = subSlice.iconPos.x - cardW / 2;
            rawTop =
              uy < 0
                ? subSlice.iconPos.y - cardH - tilePad
                : subSlice.iconPos.y + tilePad;
          }
          return (
            <div
              data-testid="active-win-preview-card"
              className={`active-win-preview-card floating ${theme}`}
              style={{
                left: `${rawLeft.toFixed(1)}px`,
                top: `${rawTop.toFixed(1)}px`,
                width: cardW,
              }}
              onClick={(e) => {
                e.stopPropagation();
                onFocusActiveWindow?.(previewWin.hwnd);
              }}
            >
              <div className="active-win-preview-head">
                {previewWin.iconDataUrl ? (
                  <img
                    src={previewWin.iconDataUrl}
                    alt=""
                    width={16}
                    height={16}
                    className="active-win-preview-icon"
                  />
                ) : (
                  <AppWindow size={15} />
                )}
                <span className="active-win-preview-title" title={previewWin.title}>
                  {previewWin.title}
                </span>
              </div>
              <div className="active-win-preview-frame">
                {previewWin.thumbnailDataUrl ? (
                  <img
                    src={previewWin.thumbnailDataUrl}
                    alt={previewWin.title}
                    className="active-win-preview-img"
                    draggable={false}
                  />
                ) : (
                  <div className="active-win-preview-fallback">
                    {previewWin.iconDataUrl ? (
                      <img src={previewWin.iconDataUrl} alt="" width={34} height={34} />
                    ) : (
                      <AppWindow size={30} />
                    )}
                    {previewWin.isMinimized && (
                      <span>{tr(language, "activeWinMinimized")}</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

      {/* 7. Unified Center Hub (harmoniously matched to ring theme, concise copy) */}
      <div
        className={`wheel-center-dial ${theme}`}
        style={{
          width: innerR * 1.84,
          height: innerR * 1.84,
          padding: size >= 460 ? 15 : size >= 310 ? 10 : 7,
          gap: size < 310 ? 2 : 4,
          borderColor: hasAccent
            ? `${accent}66`
            : isLight
              ? "rgba(24, 27, 26, 0.14)"
              : "rgba(255, 255, 255, 0.15)",
          boxShadow: hasAccent
            ? isLight
              ? `0 0 18px ${accent}24, 0 8px 22px rgba(0, 0, 0, 0.14)`
              : `0 0 24px ${accent}2e, inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 10px 28px rgba(0, 0, 0, 0.42)`
            : undefined,
          pointerEvents: isHubLocked && interactive ? "auto" : "none",
          background: isLight
            ? `radial-gradient(circle at 38% 28%, rgba(250, 251, 250, ${hubA.toFixed(3)}) 0%, rgba(235, 238, 236, ${hubA.toFixed(3)}) 100%)`
            : `radial-gradient(circle at 38% 28%, rgba(33, 38, 46, ${hubA.toFixed(3)}) 0%, rgba(18, 21, 26, ${hubA.toFixed(3)}) 100%)`,
        }}
      >
        {isConfirming && confirmSlot ? (
          <>
            <div
              className="wheel-cat-label"
              style={{
                fontSize: "0.68rem",
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                color: isLight ? "#9e6728" : "#f5c95c",
                opacity: 1,
              }}
            >
              {tr(language, "ovConfirmTitle")}
            </div>
            <div style={{ display: "flex", marginTop: 2 }}>
              <SlotIcon
                name={(confirmSubPreset ?? confirmSlot).icon}
                customIconDataUrl={(confirmSubPreset ?? confirmSlot).customIconDataUrl}
                size={size >= 460 ? 30 : 22}
              />
            </div>
            <div
              className="wheel-slot-title"
              style={{
                fontSize: size >= 460 ? "0.96rem" : "0.82rem",
                maxWidth: innerR * 1.5,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {(confirmSubPreset ?? confirmSlot).label}
            </div>
            <div className="wheel-confirm-actions">
              <button
                type="button"
                className={`wheel-confirm-btn primary ${theme}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (pendingConfirmSub !== null) {
                    onConfirmSlot?.(pendingConfirm!, pendingConfirmSub);
                  } else {
                    onConfirmSlot?.(pendingConfirm!);
                  }
                }}
              >
                {tr(language, "ovConfirmRun")} (A)
              </button>
              <button
                type="button"
                className={`wheel-confirm-btn cancel ${theme}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onCancelConfirm?.();
                }}
              >
                {tr(language, "ovConfirmCancel")} (B)
              </button>
            </div>
          </>
        ) : isContextOpen && contextSlot && contextMenuTarget ? (
          <>
            <div
              className="wheel-cat-label"
              style={{
                maxWidth: innerR * 1.48,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                fontSize: "0.68rem",
                color: hasAccent ? accent : undefined,
                opacity: hasAccent ? 0.96 : 0.78,
              }}
            >
              {contextSubPreset ? `‹ ${contextSlot.label}` : (category?.name ?? "PadWheel")}
            </div>
            <div style={{ display: "flex", marginTop: 2 }}>
              <SlotIcon
                name={(contextSubPreset ?? contextSlot).icon}
                customIconDataUrl={(contextSubPreset ?? contextSlot).customIconDataUrl}
                size={size >= 460 ? 30 : 22}
              />
            </div>
            <div
              className="wheel-slot-title"
              style={{
                fontSize: size >= 460 ? "0.96rem" : "0.82rem",
                maxWidth: innerR * 1.5,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {(contextSubPreset ?? contextSlot).label}
            </div>
            <div className="wheel-confirm-actions">
              <button
                type="button"
                className={`wheel-confirm-btn primary ${theme}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onEditContextSlot?.(contextMenuTarget.slotIndex, contextMenuTarget.subIndex);
                }}
              >
                {tr(language, "wheelEdit")}
              </button>
              <button
                type="button"
                className={`wheel-confirm-btn cancel ${theme}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onCancelContext?.();
                }}
              >
                {tr(language, "ovConfirmCancel")}
              </button>
            </div>
          </>
        ) : activeSubPreset ? (
          <>
            <div
              className="wheel-cat-label"
              style={{
                maxWidth: innerR * 1.48,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                fontSize: size >= 460 ? "0.72rem" : size >= 310 ? "0.66rem" : "0.58rem",
                color: hasAccent ? accent : undefined,
                opacity: hasAccent ? 0.95 : 0.72,
              }}
            >
              {activeGroupParentSlot ? `‹ ${activeGroupParentSlot.label}` : (category?.name ?? "PadWheel")}
            </div>
            <div style={{ display: "flex", marginTop: 1 }}>
              <SlotIcon
                name={activeSubPreset.icon}
                customIconDataUrl={activeSubPreset.customIconDataUrl}
                size={size >= 460 ? 30 : size >= 310 ? 21 : 17}
              />
            </div>
            <div
              className="wheel-slot-title"
              style={{
                fontSize: size >= 460 ? "1.02rem" : size >= 310 ? "0.86rem" : "0.78rem",
                maxWidth: innerR * 1.45,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {activeSubPreset.label}
            </div>
            <div
              className="wheel-slot-sub"
              style={{
                maxWidth: size >= 460 ? 156 : size >= 310 ? 116 : 92,
                fontSize: size >= 460 ? "0.74rem" : size >= 310 ? "0.66rem" : "0.6rem",
                WebkitLineClamp: 1,
              }}
            >
              {activeSubPreset.subtitle || tr(language, "ovReady")}
            </div>
          </>
        ) : (
          <>
            <div
              className="wheel-cat-label"
              style={{
                maxWidth: innerR * 1.48,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                fontSize: size >= 460 ? "0.74rem" : size >= 310 ? "0.66rem" : "0.58rem",
                color: hasAccent ? accent : undefined,
                opacity: hasAccent ? 0.95 : 0.72,
              }}
            >
              {category?.name ?? "PadWheel"}
            </div>

            {activeSlot ? (
              <>
                <div style={{ display: "flex", marginTop: 1 }}>
                  <SlotIcon
                    name={activeSlot.icon}
                    customIconDataUrl={activeSlot.customIconDataUrl}
                    size={size >= 460 ? 30 : size >= 310 ? 21 : 17}
                  />
                </div>
                <div
                  className="wheel-slot-title"
                  style={{
                    fontSize: size >= 460 ? "1.02rem" : size >= 310 ? "0.86rem" : "0.78rem",
                    maxWidth: innerR * 1.45,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {activeSlot.label}
                </div>
                <div
                  className="wheel-slot-sub"
                  style={{
                    maxWidth: size >= 460 ? 156 : size >= 310 ? 116 : 92,
                    fontSize: size >= 460 ? "0.74rem" : size >= 310 ? "0.66rem" : "0.6rem",
                    WebkitLineClamp: 1,
                  }}
                >
                  {activeSlot.action.type === "group"
                    ? `${groupItems.length} ${tr(language, "ovGroupItemsSuffix")}`
                    : activeSlot.subtitle || tr(language, "ovReady")}
                </div>
              </>
            ) : selectedSlot === null ? (
              <>
                <div
                  className="wheel-slot-title"
                  style={{ fontSize: size >= 460 ? "0.94rem" : "0.8rem", opacity: 0.82, marginTop: 2 }}
                >
                  {tr(language, "ovCancelTitle")}
                </div>
                <div
                  className="wheel-slot-sub"
                  style={{
                    maxWidth: size >= 460 ? 150 : 112,
                    fontSize: size >= 460 ? "0.73rem" : "0.65rem",
                    WebkitLineClamp: 2,
                  }}
                >
                  {tr(language, "ovCancelSub")}
                </div>
              </>
            ) : (
              <>
                <div
                  className="wheel-slot-title"
                  style={{ fontSize: size >= 460 ? "0.92rem" : "0.8rem", opacity: 0.64 }}
                >
                  {tr(language, "ovEmptySlot")}
                </div>
                <div
                  className="wheel-slot-sub"
                  style={{ maxWidth: size >= 460 ? 150 : 112, fontSize: size >= 460 ? "0.72rem" : "0.64rem", WebkitLineClamp: 1 }}
                >
                  {draggableSlots
                    ? tr(language, "ovDragHere")
                    : tr(language, "ovConfigureInCenter")}
                </div>
              </>
            )}

            {categories.length > 1 && (
              <div className="wheel-dots" style={{ pointerEvents: interactive ? "auto" : "none" }}>
                {categories.map((cat, idx) => (
                  <button
                    key={cat.id}
                    type="button"
                    aria-label={`${tr(language, "ovHintCategory")} ${cat.name}`}
                    className={`wheel-dot ${idx === safeCatIndex ? "active" : ""}`}
                    style={{
                      border: "none",
                      padding: 0,
                      cursor: interactive ? "pointer" : "default",
                      background:
                        idx === safeCatIndex && hasAccent ? accent : undefined,
                    }}
                    onClick={() => interactive && onSwitchCategory?.(idx)}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* 8. Concise Console Footer Hint Bar */}
      {showHints && (
        <div
          className={`wheel-footer-hint ${theme}`}
          style={
            hoverSelect
              ? {
                  top: footerTopPx,
                  bottom: "auto",
                  transition: "top 110ms cubic-bezier(0.22, 1, 0.36, 1)",
                }
              : undefined
          }
        >
          {isConfirming ? (
            <>
              <span className="wheel-hint-item">
                <kbd className={`wheel-keycap ${theme}`}>{tr(language, "ovTriggerClick")}</kbd> {tr(language, "ovConfirmRun")}
              </span>
              <span className="wheel-hint-sep">·</span>
              <span className="wheel-hint-item">
                <kbd className={`wheel-keycap ${theme}`}>B / Esc</kbd> {tr(language, "ovConfirmCancel")}
              </span>
            </>
          ) : activeGroupSlot !== null && activeGroupSlot !== undefined ? (
            <>
              <span className="wheel-hint-item">
                <kbd className={`wheel-keycap ${theme}`}>{tr(language, "ovTriggerClick")}</kbd> {tr(language, "ovHintRun")}
              </span>
              <span className="wheel-hint-sep">·</span>
              <span className="wheel-hint-item">
                <kbd className={`wheel-keycap ${theme}`}>B / Esc</kbd> {tr(language, "ovHintBack")}
              </span>
            </>
          ) : (
            <>
              <span className="wheel-hint-item">
                <kbd className={`wheel-keycap ${theme}`}>LB/RB · Tab · Scroll</kbd> {tr(language, "ovHintCategory")}
              </span>
              <span className="wheel-hint-sep">·</span>
              <span className="wheel-hint-item">
                <kbd className={`wheel-keycap ${theme}`}>{resolvedTriggerLabel}</kbd> {tr(language, "ovHintRun")}
              </span>
              <span className="wheel-hint-sep">·</span>
              <span className="wheel-hint-item">
                <kbd className={`wheel-keycap ${theme}`}>B / Esc</kbd> {tr(language, "ovHintClose")}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export const RadialWheel = React.memo(RadialWheelComponent);
