import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConsoleKeyboard } from "../overlay/ConsoleKeyboard";
import { RadialWheel } from "../overlay/RadialWheel";
import { VolumeDial } from "../overlay/VolumeDial";
import { AboutView } from "../settings/components/AboutView";
import { ControlsView } from "../settings/components/ControlsView";
import { DashboardView } from "../settings/components/DashboardView";
import { GeneralView } from "../settings/components/GeneralView";
import { PresetEditDialog } from "../settings/components/PresetEditDialog";
import { api } from "../shared/tauriApi";
import type { WheelCategory } from "../shared/types";

describe("RadialWheel, ConsoleKeyboard, VolumeDial & Settings Views", () => {
  const sampleCategories: WheelCategory[] = [
    {
      id: "cat-1",
      name: "Kerja & Web",
      accentColor: "#466859",
      slotCount: 8,
      slots: [
        {
          id: "s1",
          label: "YouTube",
          subtitle: "Buka YouTube",
          icon: "Youtube",
          action: { type: "openUrl", url: "https://youtube.com", useDedicatedChrome: false },
        },
        null,
        null,
        null,
        null,
        null,
        null,
        null,
      ],
    },
  ];

  it("renders Huly-inspired RadialWheel with selected slot details", () => {
    const onSelect = vi.fn();
    const onExecute = vi.fn();
    render(
      <RadialWheel
        categories={sampleCategories}
        categoryIndex={0}
        selectedSlot={0}
        theme="graphite"
        onSelectSlot={onSelect}
        onExecuteSlot={onExecute}
      />
    );
    expect(screen.getAllByText("YouTube").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Buka YouTube")).toBeInTheDocument();
  });

  it("renders ConsoleKeyboard quick chips, key grid, and fires cell/special handlers", () => {
    const onPressCell = vi.fn();
    const onSpecial = vi.fn();
    const onClose = vi.fn();
    render(
      <ConsoleKeyboard
        state={{ open: true, row: 2, col: 4, layer: "lower", capsLock: false }}
        theme="graphite"
        onPressCell={onPressCell}
        onSpecialAction={onSpecial}
        onClose={onClose}
      />
    );
    fireEvent.click(screen.getByText("@gmail.com"));
    expect(onPressCell).toHaveBeenCalledWith(0, 1);

    fireEvent.click(screen.getByText("Spasi"));
    expect(onSpecial).toHaveBeenCalledWith("space");
  });

  it("renders circular VolumeDial percentage and toggles mute on center click", () => {
    const onSet = vi.fn();
    const onMute = vi.fn();
    const onClose = vi.fn();
    render(
      <VolumeDial
        state={{ open: true, volume: 68, muted: false }}
        theme="graphite"
        onSetVolume={onSet}
        onToggleMute={onMute}
        onClose={onClose}
      />
    );
    expect(screen.getByText("68%")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Klik untuk Mute / Unmute"));
    expect(onMute).toHaveBeenCalledTimes(1);
  });

  it("renders interactive AboutView with 4rika badge, crafted bar, and no original poster toggle", () => {
    const onOpenWheel = vi.fn();
    render(<AboutView language="en" onOpenWheel={onOpenWheel} />);
    expect(screen.getByText("About ME.")).toBeInTheDocument();
    expect(screen.getByText("4rika")).toBeInTheDocument();
    expect(screen.getByText("Kawanari96@gmail.com")).toBeInTheDocument();
    expect(screen.getByText(/Crafted by 4rika/i)).toBeInTheDocument();
    expect(screen.queryByText(/Original Poster/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("try PADwheels now."));
    expect(onOpenWheel).toHaveBeenCalledTimes(1);
  });

  it("supports polar hover selection on RadialWheel without flicker", () => {
    const onSelect = vi.fn();
    const { container } = render(
      <RadialWheel
        categories={sampleCategories}
        categoryIndex={0}
        selectedSlot={null}
        size={520}
        opacity={0.55}
        hoverSelect={true}
        onSelectSlot={onSelect}
      />
    );
    const wrap = container.firstElementChild as HTMLDivElement;
    wrap.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 520,
        height: 520,
        right: 520,
        bottom: 520,
        x: 0,
        y: 0,
        toJSON: () => {},
      }) as DOMRect;
    // Move pointer to East (3 o'clock -> slice 2)
    fireEvent.mouseMove(wrap, { clientX: 430, clientY: 260 });
    expect(onSelect).toHaveBeenCalledWith(2);
  });

  it("renders confirmation prompt in RadialWheel when pendingConfirm is active", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <RadialWheel
        categories={[{ ...sampleCategories[0], confirmBeforeRun: true }]}
        categoryIndex={0}
        selectedSlot={0}
        pendingConfirm={0}
        language="en"
        onConfirmSlot={onConfirm}
        onCancelConfirm={onCancel}
      />
    );
    expect(screen.getByText("Confirm Launch?")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Run (A)"));
    expect(onConfirm).toHaveBeenCalledWith(0);
    fireEvent.click(screen.getByText("Cancel (B)"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("allows assigning Radial Wheel to RB, supports Hotkey option, and supports Reset to Default", async () => {
    const cfg = await api.getConfig();
    cfg.general.language = "en";
    const onChangeConfig = vi.fn();
    render(<ControlsView config={cfg} onChangeConfig={onChangeConfig} />);

    // Hotkey option is cleanly labeled "Hotkey" in Controls dropdown
    expect(screen.getByRole("option", { name: "Hotkey" })).toBeInTheDocument();

    // Click RB callout, then choose Radial Wheel from the dropdown
    fireEvent.click(screen.getByText("RB"));
    const select = screen.getByLabelText("Selected Button");
    fireEvent.change(select, { target: { value: "radialWheel" } });

    expect(onChangeConfig).toHaveBeenCalled();
    const updated = onChangeConfig.mock.calls[onChangeConfig.mock.calls.length - 1][0];
    expect(updated.wheel.triggerButton).toBe("rb");

    // Click Reset to Default -> restores Start as Radial Wheel, cursorSpeed=14, R3=VolumeDial
    fireEvent.click(screen.getByText("Reset to Default"));
    const resetCfg = onChangeConfig.mock.calls[onChangeConfig.mock.calls.length - 1][0];
    expect(resetCfg.wheel.triggerButton).toBe("start");
    expect(resetCfg.wheel.triggerMode).toBe("holdRelease");
    expect(resetCfg.mouse.cursorSpeed).toBe(14);
    expect(resetCfg.bindings.mappings.find((m: { button: string }) => m.button === "r3")?.target).toEqual({
      kind: "volumeDial",
    });
  });

  it("allows adding, editing, and removing custom gamepad Button Combos in ControlsView", async () => {
    const cfg = await api.getConfig();
    cfg.general.language = "en";
    cfg.bindings.combos = [];
    let currentCfg = cfg;
    const onChangeConfig = vi.fn((next) => {
      currentCfg = next;
    });

    const { rerender } = render(<ControlsView config={currentCfg} onChangeConfig={onChangeConfig} />);

    fireEvent.click(screen.getByRole("button", { name: "Add Combo" }));
    expect(currentCfg.bindings.combos).toHaveLength(1);
    expect(currentCfg.bindings.combos?.[0].modifier).toBe("rb");
    expect(currentCfg.bindings.combos?.[0].button).toBe("dpadRight");

    rerender(<ControlsView config={currentCfg} onChangeConfig={onChangeConfig} />);
    fireEvent.change(screen.getByLabelText("Hold 1"), { target: { value: "lt" } });
    rerender(<ControlsView config={currentCfg} onChangeConfig={onChangeConfig} />);
    fireEvent.change(screen.getByLabelText("Press 1"), { target: { value: "rt" } });
    rerender(<ControlsView config={currentCfg} onChangeConfig={onChangeConfig} />);
    fireEvent.change(screen.getByLabelText("Action 1"), { target: { value: "hotkey" } });

    expect(currentCfg.bindings.combos?.[0].modifier).toBe("lt");
    expect(currentCfg.bindings.combos?.[0].button).toBe("rt");
    expect(currentCfg.bindings.combos?.[0].target).toEqual({
      kind: "hotkey",
      keys: "Win+Shift+S",
      holdKey: false,
    });

    rerender(<ControlsView config={currentCfg} onChangeConfig={onChangeConfig} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove combo" }));
    expect(currentCfg.bindings.combos).toHaveLength(0);
  });

  it("displays dynamic global keyboard shortcut keycaps on Dashboard and Record button in Settings", async () => {
    const cfg = await api.getConfig();
    cfg.general.language = "en";
    cfg.general.globalWheelHotkey = "Alt+Q";

    const status = await api.getRuntimeStatus();
    render(
      <DashboardView
        config={cfg}
        status={status}
        telemetry={{
          connected: false,
          controllerIndex: null,
          leftX: 0,
          leftY: 0,
          rightX: 0,
          rightY: 0,
          lt: 0,
          rt: 0,
          buttons: [],
        }}
        onOpenWheel={vi.fn()}
        onOpenKeyboard={vi.fn()}
        onOpenVolumeDial={vi.fn()}
        onToggleGameMode={vi.fn()}
        onTestRumble={vi.fn()}
      />
    );
    expect(screen.getByText("Keyboard & Mouse Mode (No Gamepad Needed)")).toBeInTheDocument();
    expect(screen.getByText("Alt")).toBeInTheDocument();
    expect(screen.getByText("Q")).toBeInTheDocument();

    render(
      <GeneralView
        config={cfg}
        onChangeConfig={vi.fn()}
        onExportJson={vi.fn()}
        onImportJson={vi.fn()}
        onResetDefaults={vi.fn()}
      />
    );
    expect(screen.getByRole("button", { name: "Record" })).toBeInTheDocument();
  });

  it("allows chaining multiple presets into a Multi-Action Routine inside PresetEditDialog", async () => {
    const cfg = await api.getConfig();
    const onSave = vi.fn();
    // jsdom <dialog>.showModal polyfill
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();

    render(
      <PresetEditDialog
        preset={{
          id: "preset-stream",
          label: "Mode Streaming",
          subtitle: "OBS + Discord",
          icon: "Zap",
          group: "shortcuts",
          action: { type: "openUrl", url: "https://", useDedicatedChrome: false },
        }}
        isNew={true}
        language="en"
        allPresets={cfg.presets}
        onSave={onSave}
        onTest={vi.fn()}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText("Macro"));
    fireEvent.click(screen.getByText("Preset / App"));
    // Click YouTube & GitHub chips from the searchable A-Z icon picker inside unified Macro Builder
    fireEvent.click(screen.getByText("YouTube"));
    fireEvent.click(screen.getByText("GitHub"));
    fireEvent.click(screen.getByText("Save Preset"));

    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0][0];
    expect(saved.action.type).toBe("hotkeySystem");
    expect(saved.action.mode).toBe("macro");
    expect(saved.action.macroSteps).toEqual([
      { kind: "preset", presetId: "preset-slot-yt" },
      { kind: "preset", presetId: "preset-slot-github" },
    ]);
  });

  it("renders concentric outer Group ring on RadialWheel, supports outer click & sub-slot confirm", () => {
    const onSelectSub = vi.fn();
    const onExecuteSub = vi.fn();
    const onConfirm = vi.fn();
    const groupCategories: WheelCategory[] = [
      {
        id: "cat-g",
        name: "Work",
        accentColor: "#466859",
        slots: [
          {
            id: "slot-group-1",
            label: "Browsers",
            subtitle: "Web shortcuts",
            icon: "Globe",
            action: { type: "group", items: ["p-yt", "p-gh"], confirmBeforeRun: true },
          },
          null,
          null,
          null,
          null,
          null,
          null,
          null,
        ],
      },
    ];
    const presets = [
      {
        id: "p-yt",
        label: "YouTube",
        subtitle: "Open YouTube",
        icon: "Youtube",
        group: "web" as const,
        action: { type: "openUrl" as const, url: "https://youtube.com", useDedicatedChrome: false },
      },
      {
        id: "p-gh",
        label: "GitHub",
        subtitle: "Open GitHub",
        icon: "Globe",
        group: "web" as const,
        action: { type: "openUrl" as const, url: "https://github.com", useDedicatedChrome: false },
      },
    ];

    const { rerender } = render(
      <RadialWheel
        categories={groupCategories}
        presets={presets}
        categoryIndex={0}
        selectedSlot={0}
        hoverSelect={true}
        language="en"
        onSelectSubSlot={onSelectSub}
        onExecuteSubSlot={onExecuteSub}
        onConfirmSlot={onConfirm}
      />
    );

    expect(screen.getByTestId("wheel-outer-ring")).toBeInTheDocument();
    expect(screen.getByText("YouTube")).toBeInTheDocument();
    expect(screen.getByText("GitHub")).toBeInTheDocument();
    expect(screen.getByText("2 items")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("wheel-outer-slice-1"));
    expect(onSelectSub).toHaveBeenCalledWith(0, 1);
    expect(onExecuteSub).toHaveBeenCalledWith(0, 1);

    // Confirm prompt for sub-slot 1 shows child item label and passes (0, 1)
    rerender(
      <RadialWheel
        categories={groupCategories}
        presets={presets}
        categoryIndex={0}
        selectedSlot={0}
        activeGroupSlot={0}
        selectedSubSlot={1}
        pendingConfirm={0}
        pendingConfirmSub={1}
        hoverSelect={true}
        language="en"
        onConfirmSlot={onConfirm}
      />
    );
    expect(screen.getByText("Confirm Launch?")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Run (A)"));
    expect(onConfirm).toHaveBeenCalledWith(0, 1);
  });

  it("allows building a Group Menu (max 6 items, 1 level deep) in PresetEditDialog", async () => {
    const cfg = await api.getConfig();
    const onSave = vi.fn();
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();

    render(
      <PresetEditDialog
        preset={{
          id: "preset-my-group",
          label: "Browser Pack",
          subtitle: "",
          icon: "Layers",
          group: "shortcuts",
          action: { type: "openUrl", url: "https://", useDedicatedChrome: false },
        }}
        isNew={true}
        language="en"
        allPresets={[
          ...cfg.presets,
          {
            id: "preset-nested-group",
            label: "Nested Forbidden",
            subtitle: "",
            icon: "Layers",
            group: "shortcuts",
            action: { type: "group", items: ["preset-slot-yt"], confirmBeforeRun: false },
          },
        ]}
        onSave={onSave}
        onTest={vi.fn()}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText("Group Menu"));
    // Nested groups must never appear in the picker
    expect(screen.queryByText("Nested Forbidden")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("YouTube"));
    fireEvent.click(screen.getByText("GitHub"));
    fireEvent.click(screen.getByText("Confirm before running"));
    fireEvent.click(screen.getByText("Save Preset"));

    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0][0];
    expect(saved.action).toEqual({
      type: "group",
      items: ["preset-slot-yt", "preset-slot-github"],
      confirmBeforeRun: true,
    });
  });

  it("renders and updates Radial Wheel Size slider in GeneralView and compact RadialWheel", async () => {
    const cfg = await api.getConfig();
    cfg.general.language = "en";
    const onChangeConfig = vi.fn();

    render(
      <GeneralView
        config={cfg}
        onChangeConfig={onChangeConfig}
        onExportJson={vi.fn()}
        onImportJson={vi.fn()}
        onResetDefaults={vi.fn()}
      />
    );

    const slider = screen.getByLabelText(/Radial Wheel Size/i) as HTMLInputElement;
    expect(slider.value).toBe("1");
    fireEvent.change(slider, { target: { value: "0.75" } });
    expect(onChangeConfig).toHaveBeenCalled();
    const updated = onChangeConfig.mock.calls[onChangeConfig.mock.calls.length - 1][0];
    expect(updated.general.wheelScale).toBe(0.75);

    const { container } = render(
      <RadialWheel
        categories={sampleCategories}
        categoryIndex={0}
        selectedSlot={0}
        size={380}
        hoverSelect={true}
        language="en"
      />
    );
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
    expect(Number(svg?.getAttribute("width"))).toBeLessThan(600);
  });

  it("renders Seamless Glass Donut with gliding highlight wedge and no top category bar clutter", () => {
    const onSwitchCategory = vi.fn();
    const multiCategories: WheelCategory[] = [
      ...sampleCategories,
      {
        id: "cat-media",
        name: "Media",
        accentColor: "#9c4751",
        slots: [null, null, null, null, null, null, null, null],
      },
    ];
    render(
      <RadialWheel
        categories={multiCategories}
        categoryIndex={0}
        selectedSlot={2}
        hoverSelect={true}
        showHints={true}
        language="en"
        onSwitchCategory={onSwitchCategory}
      />
    );
    expect(screen.queryByTestId("wheel-cat-bar")).not.toBeInTheDocument();
    const wedge = screen.getByTestId("wheel-gliding-wedge");
    expect(wedge).toBeInTheDocument();
    expect(wedge.style.transform).toContain("rotate(90");

    fireEvent.click(screen.getByLabelText(/Category Media/i));
    expect(onSwitchCategory).toHaveBeenCalledWith(1);
  });

  it("renders Control Center Theme selector in GeneralView and switches to Dark mode", async () => {
    const cfg = await api.getConfig();
    cfg.general.language = "en";
    const onChangeConfig = vi.fn();

    render(
      <GeneralView
        config={cfg}
        onChangeConfig={onChangeConfig}
        onExportJson={vi.fn()}
        onImportJson={vi.fn()}
        onResetDefaults={vi.fn()}
      />
    );

    expect(screen.getByText("Control Center Theme")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(onChangeConfig).toHaveBeenCalled();
    const updated = onChangeConfig.mock.calls[onChangeConfig.mock.calls.length - 1][0];
    expect(updated.general.uiTheme).toBe("dark");
  });

  it("builds a Visual Macro (Mouse Click + Tab x2 + Emoji + Toggle repeat) in PresetEditDialog", async () => {
    const cfg = await api.getConfig();
    const onSave = vi.fn();
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();

    render(
      <PresetEditDialog
        preset={{
          id: "preset-jempol",
          label: "Jempol EKIN",
          subtitle: "",
          icon: "Zap",
          group: "shortcuts",
          action: { type: "openUrl", url: "https://", useDedicatedChrome: false },
        }}
        isNew={true}
        language="en"
        allPresets={cfg.presets}
        onSave={onSave}
        onTest={vi.fn()}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText("Macro"));
    fireEvent.click(screen.getByText("Toggle On/Off"));

    // Add Left Click
    fireEvent.click(screen.getByText("Mouse Click"));
    fireEvent.click(screen.getByText("Left Click"));

    // Switch back to Key and add Tab + Duplicate Tab
    fireEvent.click(screen.getByText("Key"));
    fireEvent.click(screen.getByText("Tab"));
    fireEvent.click(screen.getByLabelText("Duplicate step 2"));

    // Add 👍 Emoji
    fireEvent.click(screen.getByText("Text & Emoji"));
    fireEvent.click(screen.getByText("👍"));

    fireEvent.click(screen.getByText("Save Preset"));

    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0][0];
    expect(saved.action).toMatchObject({
      type: "hotkeySystem",
      mode: "macro",
      macroRepeatMode: "toggle",
      macroDelayMs: 50,
      macroSteps: [
        { kind: "mouseClick", button: "left" },
        { kind: "key", keys: "Tab" },
        { kind: "key", keys: "Tab" },
        { kind: "text", value: "👍" },
      ],
    });
  });

  it("opens Edit / Cancel popup on right-click in RadialWheel and fires edit/cancel handlers", () => {
    const onContext = vi.fn();
    const onEdit = vi.fn();
    const onCancel = vi.fn();
    const { rerender } = render(
      <RadialWheel
        categories={sampleCategories}
        categoryIndex={0}
        selectedSlot={0}
        hoverSelect={true}
        language="en"
        onContextMenuSlot={onContext}
        onEditContextSlot={onEdit}
        onCancelContext={onCancel}
      />
    );

    const ytLabel = screen.getAllByText("YouTube")[0];
    fireEvent.contextMenu(ytLabel);
    expect(onContext).toHaveBeenCalledWith(0, null);

    rerender(
      <RadialWheel
        categories={sampleCategories}
        categoryIndex={0}
        selectedSlot={0}
        contextMenuTarget={{ slotIndex: 0, subIndex: null }}
        hoverSelect={true}
        language="en"
        onContextMenuSlot={onContext}
        onEditContextSlot={onEdit}
        onCancelContext={onCancel}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(onEdit).toHaveBeenCalledWith(0, null);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
