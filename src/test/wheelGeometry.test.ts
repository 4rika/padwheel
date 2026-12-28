import { describe, expect, it } from "vitest";
import {
  buildOuterGroupSlices,
  buildWheelSlices,
  pointToOuterSliceIndex,
  pointToSliceIndex,
  polarToCartesian,
  resolveDisplayWheelSlots,
} from "../shared/wheelGeometry";
import type { WheelCategory } from "../shared/types";

describe("wheelGeometry", () => {
  it("builds 8 slices starting at North (0 deg) clockwise", () => {
    const slices = buildWheelSlices(270, 270, 110, 240);
    expect(slices).toHaveLength(8);
    expect(slices[0].midAngleDeg).toBe(0);
    expect(slices[2].midAngleDeg).toBe(90);
    expect(slices[4].midAngleDeg).toBe(180);
    expect(slices[6].midAngleDeg).toBe(270);
    expect(slices[0].pathD).toContain("M ");
    expect(slices[0].outerArcD).toContain("A ");
  });

  it("maps polar coordinates cleanly", () => {
    const north = polarToCartesian(100, 100, 50, 0);
    expect(Math.round(north.x)).toBe(100);
    expect(Math.round(north.y)).toBe(50);

    const east = polarToCartesian(100, 100, 50, 90);
    expect(Math.round(east.x)).toBe(150);
    expect(Math.round(east.y)).toBe(100);
  });

  it("resolves pointer offsets to the right 8-way slice", () => {
    expect(pointToSliceIndex(0, -100, 30)).toBe(0); // N
    expect(pointToSliceIndex(100, -100, 30)).toBe(1); // NE
    expect(pointToSliceIndex(100, 0, 30)).toBe(2); // E
    expect(pointToSliceIndex(0, 100, 30)).toBe(4); // S
    expect(pointToSliceIndex(-100, 0, 30)).toBe(6); // W
    expect(pointToSliceIndex(5, 5, 30)).toBeNull(); // inside deadzone
  });

  it("builds symmetric concentric outer Group slices around North (0 deg) including wrap-around", () => {
    const outer = buildOuterGroupSlices(350, 350, 240, 314, 0, 3, 36, 2.2);
    expect(outer).toHaveLength(3);
    expect(outer[0].midAngleDeg).toBe(-36);
    expect(outer[1].midAngleDeg).toBe(0);
    expect(outer[2].midAngleDeg).toBe(36);
    expect(outer[0].pathD).toContain("M ");
    expect(outer[0].outerArcD).toContain("A ");
  });

  it("hit-tests concentric outer Group slices across 0/360 boundary and rejects inner/outside points", () => {
    const subInnerR = 240;
    const subOuterR = 314;
    const midR = 277;

    // 3 items centered around North (0 deg): -36 deg (idx 0), 0 deg (idx 1), +36 deg (idx 2)
    const p0 = polarToCartesian(0, 0, midR, 324); // -36 deg
    const p1 = polarToCartesian(0, 0, midR, 0);
    const p2 = polarToCartesian(0, 0, midR, 36);
    expect(pointToOuterSliceIndex(p0.x, p0.y, subInnerR, subOuterR, 0, 3, 36)).toBe(0);
    expect(pointToOuterSliceIndex(p1.x, p1.y, subInnerR, subOuterR, 0, 3, 36)).toBe(1);
    expect(pointToOuterSliceIndex(p2.x, p2.y, subInnerR, subOuterR, 0, 3, 36)).toBe(2);

    // Inside main ring or far outside outer ring returns null
    expect(pointToOuterSliceIndex(0, -160, subInnerR, subOuterR, 0, 3, 36)).toBeNull();
    expect(pointToOuterSliceIndex(0, -360, subInnerR, subOuterR, 0, 3, 36)).toBeNull();
    // Opposite side of the wheel (South = 180 deg) returns null
    expect(pointToOuterSliceIndex(0, midR, subInnerR, subOuterR, 0, 3, 36)).toBeNull();
  });

  it("resolves Auto-Fit (compacted filled + editor add slice) and Fixed 4/6/8 slot layouts", () => {
    const mkSlot = (id: string) => ({
      id,
      label: id,
      subtitle: "",
      icon: "Zap",
      action: { type: "openUrl" as const, url: "https://example.com", useDedicatedChrome: false },
    });
    const cat: WheelCategory = {
      id: "cat-auto",
      name: "Media",
      accentColor: "#3d6354",
      slotCount: null,
      slots: [mkSlot("A"), mkSlot("B"), null, mkSlot("C"), mkSlot("D"), null, null, null],
    };

    // Live overlay Auto-Fit -> 4 filled slices, zero empty slots!
    const overlayAuto = resolveDisplayWheelSlots(cat, false);
    expect(overlayAuto).toHaveLength(4);
    expect(overlayAuto.map((d) => d.slot?.label)).toEqual(["A", "B", "C", "D"]);
    expect(overlayAuto.map((d) => d.rawIndex)).toEqual([0, 1, 3, 4]);

    // Editor Auto-Fit -> 4 filled + 1 '+' placeholder pointing to first empty raw slot (2)
    const editorAuto = resolveDisplayWheelSlots(cat, true);
    expect(editorAuto).toHaveLength(5);
    expect(editorAuto[4].isAddPlaceholder).toBe(true);
    expect(editorAuto[4].rawIndex).toBe(2);

    // Fixed 6 -> always 6 slices preserving original positions
    const fixed6 = resolveDisplayWheelSlots({ ...cat, slotCount: 6 }, false);
    expect(fixed6).toHaveLength(6);
    expect(fixed6[2].slot).toBeNull();
    expect(fixed6[3].slot?.label).toBe("C");
  });
});
