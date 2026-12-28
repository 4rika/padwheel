import { describe, expect, it } from "vitest";
import {
  getButtonLabel,
  getDirectionLabel,
  getPresetGroupLabel,
  getSystemCommandLabel,
  I18N_DICTS,
  summarizeBindingTargetLocalized,
  tr,
  type I18nKey,
} from "./i18n";

describe("i18n completeness and localization helpers", () => {
  it("has non-empty English and Indonesian strings for every key", () => {
    const idKeys = Object.keys(I18N_DICTS.id) as I18nKey[];
    const enKeys = Object.keys(I18N_DICTS.en) as I18nKey[];
    expect(enKeys.sort()).toEqual(idKeys.sort());
    for (const k of idKeys) {
      expect(I18N_DICTS.id[k].trim().length).toBeGreaterThan(0);
      expect(I18N_DICTS.en[k].trim().length).toBeGreaterThan(0);
    }
  });

  it("translates core UI labels between Indonesian and English", () => {
    expect(tr("id", "navControls")).toBe("Kontrol & Tombol");
    expect(tr("en", "navControls")).toBe("Controls & Buttons");
    expect(getButtonLabel("l3", "id")).toBe("L3 (Stick Kiri)");
    expect(getButtonLabel("l3", "en")).toBe("L3 (Left Stick)");
    expect(getDirectionLabel(0, "en")).toBe("Top (N)");
    expect(getPresetGroupLabel("shortcuts", "en")).toBe("Shortcuts");
    expect(getPresetGroupLabel("group", "en")).toBe("Group");
    expect(getPresetGroupLabel("group", "id")).toBe("Grup");
    expect(getSystemCommandLabel("volumeUp", "en")).toBe("Volume Up");
    expect(summarizeBindingTargetLocalized({ kind: "mouseLeft" }, "en")).toBe("Left Click");
  });
});
