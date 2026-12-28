import type { WheelCategory, WheelSlot } from "./types";

export interface Point {
  x: number;
  y: number;
}

export interface DisplayWheelSlot {
  visualIndex: number;
  rawIndex: number;
  slot: WheelSlot | null;
  isAddPlaceholder?: boolean;
}

/**
 * Resolves the visible wheel slices for a category.
 * - Fixed `4 | 6 | 8`: always renders `N` slices at fixed positions `slots[0..N]`.
 * - `Auto` (`null` / `undefined`): packs only filled slots (0 empty slots on live overlay),
 *   and appends 1 `+` drop-target slice in Editor mode when `< 8` items are filled.
 */
export function resolveDisplayWheelSlots(
  category: WheelCategory | undefined | null,
  includeEditorAddSlice = false
): DisplayWheelSlot[] {
  if (!category) return [];
  const fixed = category.slotCount;
  if (fixed === 4 || fixed === 6 || fixed === 8) {
    return Array.from({ length: fixed }, (_, i) => ({
      visualIndex: i,
      rawIndex: i,
      slot: category.slots[i] ?? null,
    }));
  }

  const filled: DisplayWheelSlot[] = [];
  let firstEmptyRaw = -1;
  for (let i = 0; i < 8; i++) {
    const s = category.slots[i] ?? null;
    if (s) {
      filled.push({ visualIndex: filled.length, rawIndex: i, slot: s });
    } else if (firstEmptyRaw === -1) {
      firstEmptyRaw = i;
    }
  }

  if (includeEditorAddSlice) {
    if (filled.length < 8) {
      filled.push({
        visualIndex: filled.length,
        rawIndex: firstEmptyRaw >= 0 ? firstEmptyRaw : filled.length,
        slot: null,
        isAddPlaceholder: true,
      });
    }
    if (filled.length < 2) {
      const nextRaw = filled.some((d) => d.rawIndex === 0) ? 1 : 0;
      filled.push({
        visualIndex: filled.length,
        rawIndex: nextRaw,
        slot: null,
        isAddPlaceholder: true,
      });
    }
    return filled;
  }

  while (filled.length < 2) {
    filled.push({
      visualIndex: filled.length,
      rawIndex: filled.length,
      slot: null,
    });
  }
  return filled;
}

export interface SliceGeometry {
  index: number;
  startAngleDeg: number;
  endAngleDeg: number;
  midAngleDeg: number;
  pathD: string;
  outerArcD: string;
  iconPos: Point;
}

export function polarToCartesian(
  cx: number,
  cy: number,
  radius: number,
  angleDeg: number
): Point {
  // 0 deg is at 12 o'clock (North), moving clockwise
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

export function buildSlicePath(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number
): string {
  const outerStart = polarToCartesian(cx, cy, outerR, startDeg);
  const outerEnd = polarToCartesian(cx, cy, outerR, endDeg);
  const innerEnd = polarToCartesian(cx, cy, innerR, endDeg);
  const innerStart = polarToCartesian(cx, cy, innerR, startDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export function buildArcPath(
  cx: number,
  cy: number,
  radius: number,
  startDeg: number,
  endDeg: number
): string {
  const start = polarToCartesian(cx, cy, radius, startDeg);
  const end = polarToCartesian(cx, cy, radius, endDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/**
 * Generates geometry for an 8-slice radial wheel where Slice 0 is centered at North (0 deg).
 */
export function buildWheelSlices(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  gapDeg = 2.6,
  count = 8
): SliceGeometry[] {
  const step = 360 / count;
  const halfStep = step / 2;
  const midR = innerR + (outerR - innerR) * 0.54;
  const slices: SliceGeometry[] = [];

  for (let i = 0; i < count; i++) {
    const midAngleDeg = i * step;
    const startAngleDeg = midAngleDeg - halfStep + gapDeg / 2;
    const endAngleDeg = midAngleDeg + halfStep - gapDeg / 2;

    slices.push({
      index: i,
      startAngleDeg,
      endAngleDeg,
      midAngleDeg,
      pathD: buildSlicePath(cx, cy, innerR, outerR, startAngleDeg, endAngleDeg),
      outerArcD: buildArcPath(cx, cy, outerR + 6, startAngleDeg + 1, endAngleDeg - 1),
      iconPos: polarToCartesian(cx, cy, midR, midAngleDeg),
    });
  }
  return slices;
}

export function pointToSliceIndex(
  dx: number,
  dy: number,
  minRadius: number,
  count = 8
): number | null {
  const dist = Math.hypot(dx, dy);
  if (dist < minRadius) return null;
  let deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  const step = 360 / count;
  return Math.floor(((deg + step / 2) % 360) / step) % count;
}

/**
 * Generates concentric outer-ring arc slices fanned symmetrically around a parent Group slice.
 */
export function buildOuterGroupSlices(
  cx: number,
  cy: number,
  subInnerR: number,
  subOuterR: number,
  parentMidDeg: number,
  count: number,
  stepDeg = 36,
  gapDeg = 2.2
): SliceGeometry[] {
  if (count <= 0) return [];
  const halfStep = stepDeg / 2;
  const startCenterDeg = parentMidDeg - ((count - 1) * stepDeg) / 2;
  const midR = subInnerR + (subOuterR - subInnerR) * 0.52;
  const slices: SliceGeometry[] = [];

  for (let i = 0; i < count; i++) {
    const midAngleDeg = startCenterDeg + i * stepDeg;
    const startAngleDeg = midAngleDeg - halfStep + gapDeg / 2;
    const endAngleDeg = midAngleDeg + halfStep - gapDeg / 2;
    slices.push({
      index: i,
      startAngleDeg,
      endAngleDeg,
      midAngleDeg,
      pathD: buildSlicePath(cx, cy, subInnerR, subOuterR, startAngleDeg, endAngleDeg),
      outerArcD: buildArcPath(cx, cy, subOuterR + 5, startAngleDeg + 0.8, endAngleDeg - 0.8),
      iconPos: polarToCartesian(cx, cy, midR, midAngleDeg),
    });
  }
  return slices;
}

/**
 * Hit-tests a cursor offset (dx, dy) against the concentric outer-ring Group arc.
 */
export function pointToOuterSliceIndex(
  dx: number,
  dy: number,
  subInnerR: number,
  subOuterR: number,
  parentMidDeg: number,
  count: number,
  stepDeg = 36
): number | null {
  if (count <= 0) return null;
  const dist = Math.hypot(dx, dy);
  if (dist < subInnerR - 6 || dist > subOuterR + 20) return null;

  let deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  if (deg < 0) deg += 360;

  const startCenterDeg = parentMidDeg - ((count - 1) * stepDeg) / 2;
  const halfStep = stepDeg / 2;
  let bestIdx: number | null = null;
  let bestDiff = Infinity;

  for (let i = 0; i < count; i++) {
    const mid = (((startCenterDeg + i * stepDeg) % 360) + 360) % 360;
    const diff = Math.abs((((deg - mid + 540) % 360) + 360) % 360 - 180);
    if (diff <= halfStep + 1.5 && diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}
