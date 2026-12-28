use crate::audio::VolumeOverlayState;
use crate::config::{
    ActionConfig, AppConfig, BindingTarget, DpadWheelMode, GamepadButton, HotkeySystemMode,
    InternalCommand, MacroRepeatMode, SystemCommand, WheelStickMode, WheelTriggerMode,
    SLOTS_PER_WHEEL,
};
use crate::keyboard::{KeyboardOutput, KeyboardOverlayState, VirtualKeyboardController};
use crate::win_input::{self, MouseBtn};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};

#[cfg(target_os = "windows")]
use windows::Win32::UI::Input::XboxController::{
    XInputGetState, XInputSetState, XINPUT_GAMEPAD, XINPUT_GAMEPAD_A, XINPUT_GAMEPAD_B,
    XINPUT_GAMEPAD_BACK, XINPUT_GAMEPAD_DPAD_DOWN, XINPUT_GAMEPAD_DPAD_LEFT,
    XINPUT_GAMEPAD_DPAD_RIGHT, XINPUT_GAMEPAD_DPAD_UP, XINPUT_GAMEPAD_LEFT_SHOULDER,
    XINPUT_GAMEPAD_LEFT_THUMB, XINPUT_GAMEPAD_RIGHT_SHOULDER, XINPUT_GAMEPAD_RIGHT_THUMB,
    XINPUT_GAMEPAD_START, XINPUT_GAMEPAD_X, XINPUT_GAMEPAD_Y, XINPUT_STATE, XINPUT_VIBRATION,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RuntimeMode {
    Desktop,
    WheelOpen,
    KeyboardOpen,
    VolumeDialOpen,
    GamePausedManual,
    GamePausedAuto,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GamepadSnapshot {
    pub connected: bool,
    pub controller_index: Option<u32>,
    pub left_x: f32,
    pub left_y: f32,
    pub right_x: f32,
    pub right_y: f32,
    pub lt: f32,
    pub rt: f32,
    pub buttons: Vec<GamepadButton>,
}

impl Default for GamepadSnapshot {
    fn default() -> Self {
        Self {
            connected: false,
            controller_index: None,
            left_x: 0.0,
            left_y: 0.0,
            right_x: 0.0,
            right_y: 0.0,
            lt: 0.0,
            rt: 0.0,
            buttons: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WheelOverlayState {
    pub open: bool,
    pub category_index: usize,
    pub selected_slot: Option<usize>,
    pub active_group_slot: Option<usize>,
    pub selected_sub_slot: Option<usize>,
    pub pending_confirm: Option<usize>,
    pub pending_confirm_sub: Option<usize>,
    pub stick_angle_deg: Option<f32>,
    #[serde(default)]
    pub anchor_x: Option<f32>,
    #[serde(default)]
    pub anchor_y: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatus {
    pub mode: RuntimeMode,
    pub connected: bool,
    pub controller_index: Option<u32>,
    pub wheel: WheelOverlayState,
    pub keyboard: KeyboardOverlayState,
    pub volume: VolumeOverlayState,
}

#[derive(Debug, Clone, PartialEq)]
pub enum EngineEvent {
    WheelChanged(WheelOverlayState),
    KeyboardChanged(KeyboardOverlayState),
    KeyboardType(KeyboardOutput),
    VolumeChanged(VolumeOverlayState),
    SetVolumePercent(u8),
    ToggleVolumeMute,
    OpenVolumeDialRequested,
    ExecuteWheelSlot {
        category_index: usize,
        slot_index: usize,
        sub_slot_index: Option<usize>,
    },
    ModeChanged {
        mode: RuntimeMode,
        reason: String,
    },
    RunBindingAction(BindingTarget),
    SendKeysDown(Vec<(u16, bool)>),
    SendKeysTap(Vec<(u16, bool)>),
    SendKeysUp(Vec<(u16, bool)>),
    StartHeldMacro {
        button: GamepadButton,
        action: ActionConfig,
    },
    StopHeldMacro(GamepadButton),
    StopAllHeldMacros,
    Rumble {
        left: u16,
        right: u16,
        duration_ms: u64,
    },
}

fn is_repeatable_target(target: &BindingTarget) -> bool {
    matches!(
        target,
        BindingTarget::Hotkey {
            hold_key: false,
            ..
        } | BindingTarget::System {
            command: SystemCommand::VolumeUp
                | SystemCommand::VolumeDown
                | SystemCommand::ArrowUp
                | SystemCommand::ArrowDown
                | SystemCommand::ArrowLeft
                | SystemCommand::ArrowRight
        }
    )
}

fn is_deferrable_single_target(target: &BindingTarget) -> bool {
    match target {
        BindingTarget::System { .. }
        | BindingTarget::VirtualKeyboard
        | BindingTarget::VolumeDial => true,
        BindingTarget::Hotkey {
            hold_key: false, ..
        } => true,
        BindingTarget::Action { action } => !matches!(
            action,
            ActionConfig::HotkeySystem {
                mode: HotkeySystemMode::Macro,
                macro_repeat_mode: MacroRepeatMode::WhileHolding,
                ..
            }
        ),
        _ => false,
    }
}

/// Applies radial deadzone and exponential response curve to a 2D analog stick vector.
pub fn apply_stick_curve(x: f32, y: f32, deadzone: f32, curve: f32) -> (f32, f32) {
    let mag = (x * x + y * y).sqrt();
    if mag <= deadzone || deadzone >= 0.99 {
        return (0.0, 0.0);
    }
    let norm_mag = ((mag - deadzone) / (1.0 - deadzone)).clamp(0.0, 1.0);
    let curved = norm_mag.powf(curve.max(1.0));
    let nx = x / mag;
    let ny = y / mag;
    (nx * curved, ny * curved)
}

/// Maps analog stick (x: right+, y: up+) to `count` wheel slices where 0 = North (12 o'clock) clockwise.
pub fn stick_to_slice_n(x: f32, y: f32, threshold: f32, count: usize) -> Option<(usize, f32)> {
    let mag = (x * x + y * y).sqrt();
    if mag < threshold {
        return None;
    }
    let n = count.max(2);
    // atan2(x, y) gives 0 deg at North (0, +1), 90 deg at East (+1, 0), clockwise!
    let mut deg = x.atan2(y).to_degrees();
    if deg < 0.0 {
        deg += 360.0;
    }
    let step = 360.0 / (n as f32);
    let slice = (((deg + step / 2.0) % 360.0) / step).floor() as usize % n;
    Some((slice, deg))
}

/// Maps analog stick (x: right+, y: up+) to 8 wheel slices where 0 = North (12 o'clock) clockwise.
pub fn stick_to_slice(x: f32, y: f32, threshold: f32) -> Option<(usize, f32)> {
    stick_to_slice_n(x, y, threshold, SLOTS_PER_WHEEL)
}

/// Maps D-Pad directional presses to `count` wheel slices (0 = North clockwise).
pub fn dpad_to_slice_n(up: bool, right: bool, down: bool, left: bool, count: usize) -> Option<usize> {
    let deg: f32 = match (up, right, down, left) {
        (true, false, false, false) => 0.0,   // N
        (true, true, false, false) => 45.0,   // NE
        (false, true, false, false) => 90.0,  // E
        (false, true, true, false) => 135.0,  // SE
        (false, false, true, false) => 180.0, // S
        (false, false, true, true) => 225.0,  // SW
        (false, false, false, true) => 270.0, // W
        (true, false, false, true) => 315.0,  // NW
        _ => return None,
    };
    let n = count.max(2);
    let step = 360.0 / (n as f32);
    Some((((deg + step / 2.0) % 360.0) / step).floor() as usize % n)
}

/// Maps D-Pad directional presses to 8-way wheel slice (0 = North clockwise).
pub fn dpad_to_slice(up: bool, right: bool, down: bool, left: bool) -> Option<usize> {
    dpad_to_slice_n(up, right, down, left, SLOTS_PER_WHEEL)
}

/// Maps an angle in degrees (0 = North clockwise) to the closest outer-ring slice (0..item_count).
/// Automatically compresses spacing around a full 360° ring when there are more than 12 items.
pub fn outer_slice_from_angle(
    deg: f32,
    parent_slot: usize,
    parent_slice_count: usize,
    item_count: usize,
) -> Option<usize> {
    if item_count == 0 {
        return None;
    }
    let base_step = 28.0f32;
    let step = if (item_count as f32) * base_step > 360.0 {
        360.0 / (item_count as f32)
    } else {
        base_step
    };
    let parent_step = 360.0 / (parent_slice_count.max(2) as f32);
    let parent_mid = (parent_slot as f32) * parent_step;
    let start_center = parent_mid - ((item_count as f32 - 1.0) * step) / 2.0;
    let mut best: Option<(usize, f32)> = None;
    for i in 0..item_count {
        let mid = (start_center + (i as f32) * step).rem_euclid(360.0);
        let diff = ((deg - mid + 540.0).rem_euclid(360.0) - 180.0).abs();
        if best.map(|(_, d)| diff < d).unwrap_or(true) {
            best = Some((i, diff));
        }
    }
    let max_diff = if step * (item_count as f32) >= 359.0 {
        step * 0.65
    } else {
        (step * 0.65).max(36.0)
    };
    best.and_then(|(idx, diff)| if diff <= max_diff { Some(idx) } else { None })
}

pub struct InputStateMachine {
    pub mode: RuntimeMode,
    pub category_index: usize,
    pub selected_slot: Option<usize>,
    pub active_group_slot: Option<usize>,
    pub selected_sub_slot: Option<usize>,
    pub active_windows_hwnds: Vec<isize>,
    pub pending_confirm: Option<usize>,
    pub pending_confirm_sub: Option<usize>,
    pub stick_angle_deg: Option<f32>,
    pub stick_engaged_in_wheel: bool,
    pub wheel_anchor: Option<(f32, f32)>,
    pub keyboard: VirtualKeyboardController,
    pub volume_level: f32,
    pub volume_muted: bool,
    last_applied_volume: u8,
    prev_buttons: HashSet<GamepadButton>,
    suppressed_until_release: HashSet<GamepadButton>,
    button_hold_timers: HashMap<GamepadButton, (Instant, Instant)>,
    held_hotkeys: HashMap<GamepadButton, (Vec<(u16, bool)>, bool, Instant, Instant)>,
    held_macro_buttons: HashSet<GamepadButton>,
    deferred_combo_modifiers: HashMap<GamepadButton, bool>,
    active_combos: HashSet<String>,
    chord_consumed: bool,
    mouse_rem_x: f32,
    mouse_rem_y: f32,
    scroll_rem_x: f32,
    scroll_rem_y: f32,
    held_mouse_left: bool,
    held_mouse_right: bool,
    held_mouse_middle: bool,
}

impl InputStateMachine {
    pub fn new() -> Self {
        Self {
            mode: RuntimeMode::Desktop,
            category_index: 0,
            selected_slot: Some(0),
            active_group_slot: None,
            selected_sub_slot: None,
            active_windows_hwnds: Vec::new(),
            pending_confirm: None,
            pending_confirm_sub: None,
            stick_angle_deg: None,
            stick_engaged_in_wheel: false,
            wheel_anchor: None,
            keyboard: VirtualKeyboardController::new(),
            volume_level: 50.0,
            volume_muted: false,
            last_applied_volume: 50,
            prev_buttons: HashSet::new(),
            suppressed_until_release: HashSet::new(),
            button_hold_timers: HashMap::new(),
            held_hotkeys: HashMap::new(),
            held_macro_buttons: HashSet::new(),
            deferred_combo_modifiers: HashMap::new(),
            active_combos: HashSet::new(),
            chord_consumed: false,
            mouse_rem_x: 0.0,
            mouse_rem_y: 0.0,
            scroll_rem_x: 0.0,
            scroll_rem_y: 0.0,
            held_mouse_left: false,
            held_mouse_right: false,
            held_mouse_middle: false,
        }
    }

    pub fn volume_state(&self) -> VolumeOverlayState {
        VolumeOverlayState {
            open: self.mode == RuntimeMode::VolumeDialOpen,
            volume: self.volume_level.round().clamp(0.0, 100.0) as u8,
            muted: self.volume_muted,
        }
    }

    fn release_all_held_hotkeys(&mut self, events: &mut Vec<EngineEvent>) {
        self.deferred_combo_modifiers.clear();
        self.active_combos.clear();
        if !self.held_macro_buttons.is_empty() {
            self.held_macro_buttons.clear();
            events.push(EngineEvent::StopAllHeldMacros);
        }
        if self.held_hotkeys.is_empty() {
            return;
        }
        let drained: Vec<_> = self.held_hotkeys.drain().collect();
        for (_, (keys, _, _, _)) in drained {
            if !keys.is_empty() {
                events.push(EngineEvent::SendKeysUp(keys));
            }
        }
    }

    pub fn open_volume_dial(&mut self, cfg: &AppConfig, volume: u8, muted: bool) -> Vec<EngineEvent> {
        self.release_held_mouse_buttons();
        self.button_hold_timers.clear();
        let was_wheel = self.mode == RuntimeMode::WheelOpen;
        let was_kb = self.mode == RuntimeMode::KeyboardOpen;
        let clamped = volume.min(100);
        self.volume_level = clamped as f32;
        self.last_applied_volume = clamped;
        self.volume_muted = muted;
        self.mode = RuntimeMode::VolumeDialOpen;

        let mut events = Vec::new();
        self.release_all_held_hotkeys(&mut events);
        if was_wheel {
            events.push(EngineEvent::WheelChanged(self.wheel_state()));
        }
        if was_kb {
            events.push(EngineEvent::KeyboardChanged(self.keyboard_state()));
        }
        events.push(EngineEvent::VolumeChanged(self.volume_state()));
        if cfg.general.enable_rumble {
            events.push(EngineEvent::Rumble {
                left: 10000,
                right: 14000,
                duration_ms: 40,
            });
        }
        events
    }

    pub fn close_volume_dial(&mut self) -> Vec<EngineEvent> {
        if self.mode != RuntimeMode::VolumeDialOpen {
            return Vec::new();
        }
        self.mode = RuntimeMode::Desktop;
        self.button_hold_timers.clear();
        vec![EngineEvent::VolumeChanged(self.volume_state())]
    }

    pub fn sync_external_volume(&mut self, volume: u8, muted: bool) -> VolumeOverlayState {
        let clamped = volume.min(100);
        self.volume_level = clamped as f32;
        self.last_applied_volume = clamped;
        self.volume_muted = muted;
        self.volume_state()
    }

    fn suppress_active_buttons(&mut self, curr: &HashSet<GamepadButton>) {
        for &b in curr {
            self.suppressed_until_release.insert(b);
        }
    }

    pub fn wheel_state(&self) -> WheelOverlayState {
        WheelOverlayState {
            open: self.mode == RuntimeMode::WheelOpen,
            category_index: self.category_index,
            selected_slot: self.selected_slot,
            active_group_slot: self.active_group_slot,
            selected_sub_slot: self.selected_sub_slot,
            pending_confirm: self.pending_confirm,
            pending_confirm_sub: self.pending_confirm_sub,
            stick_angle_deg: self.stick_angle_deg,
            anchor_x: self.wheel_anchor.map(|(x, _)| x),
            anchor_y: self.wheel_anchor.map(|(_, y)| y),
        }
    }

    fn category_slice_count(cfg: &AppConfig, category_index: usize) -> usize {
        cfg.wheel
            .categories
            .get(category_index)
            .map(|c| c.effective_slice_count())
            .unwrap_or(SLOTS_PER_WHEEL)
    }

    /// Returns `(valid_preset_count, group_confirm_before_run)` if the target visual slot is a non-empty Group.
    fn group_slot_info(&self, cfg: &AppConfig, category_index: usize, slot_index: usize) -> Option<(usize, bool)> {
        let cat = cfg.wheel.categories.get(category_index)?;
        let slot = cat.resolve_visual_slot(slot_index)?;
        match &slot.action {
            ActionConfig::Group {
                items,
                confirm_before_run,
            } => {
                let valid_count = items
                    .iter()
                    .filter(|pid| cfg.presets.iter().any(|p| &p.id == *pid))
                    .count();
                Some((valid_count, *confirm_before_run))
            }
            ActionConfig::Internal {
                command: InternalCommand::OpenActiveWindows,
            } if !self.active_windows_hwnds.is_empty() => {
                Some((self.active_windows_hwnds.len(), false))
            }
            _ => None,
        }
    }

    fn slot_requires_confirm(&self, cfg: &AppConfig, category_index: usize, slot_index: usize) -> bool {
        cfg.wheel
            .categories
            .get(category_index)
            .map(|cat| {
                cat.confirm_before_run
                    && cat.resolve_visual_slot(slot_index).is_some()
                    && self.group_slot_info(cfg, category_index, slot_index).is_none()
            })
            .unwrap_or(false)
    }

    pub fn enter_group_slot(&mut self, cfg: &AppConfig, category_index: usize, slot_index: usize) -> Vec<EngineEvent> {
        let cat_count = cfg.wheel.categories.len().max(1);
        let safe_cat = category_index % cat_count;
        let Some((count, _)) = self.group_slot_info(cfg, safe_cat, slot_index) else {
            return Vec::new();
        };
        if count == 0 {
            return self.close_wheel();
        }
        self.mode = RuntimeMode::WheelOpen;
        self.category_index = safe_cat;
        self.selected_slot = Some(slot_index);
        self.active_group_slot = Some(slot_index);
        self.selected_sub_slot = Some(0);
        self.pending_confirm = None;
        self.pending_confirm_sub = None;
        self.stick_engaged_in_wheel = false;
        let mut evs = vec![EngineEvent::WheelChanged(self.wheel_state())];
        if cfg.general.enable_rumble {
            evs.push(EngineEvent::Rumble {
                left: 11000,
                right: 16000,
                duration_ms: 38,
            });
        }
        evs
    }

    pub fn exit_group_slot(&mut self) -> Vec<EngineEvent> {
        if self.mode != RuntimeMode::WheelOpen || self.active_group_slot.is_none() {
            return Vec::new();
        }
        self.active_group_slot = None;
        self.selected_sub_slot = None;
        self.pending_confirm = None;
        self.pending_confirm_sub = None;
        self.stick_engaged_in_wheel = false;
        vec![EngineEvent::WheelChanged(self.wheel_state())]
    }

    pub fn request_or_execute_slot(
        &mut self,
        cfg: &AppConfig,
        category_index: usize,
        slot_index: usize,
        sub_slot_index: Option<usize>,
    ) -> Vec<EngineEvent> {
        let cat_count = cfg.wheel.categories.len().max(1);
        let safe_cat = category_index % cat_count;

        // Executing a child item inside a Group outer ring
        if let Some(sub_idx) = sub_slot_index {
            let Some((count, group_confirm)) = self.group_slot_info(cfg, safe_cat, slot_index) else {
                return self.close_wheel();
            };
            if sub_idx >= count {
                return self.close_wheel();
            }
            let cat_confirm = cfg
                .wheel
                .categories
                .get(safe_cat)
                .map(|c| c.confirm_before_run)
                .unwrap_or(false);
            let needs_confirm = cat_confirm || group_confirm;
            if needs_confirm
                && !(self.mode == RuntimeMode::WheelOpen
                    && self.category_index == safe_cat
                    && self.pending_confirm == Some(slot_index)
                    && self.pending_confirm_sub == Some(sub_idx))
            {
                self.mode = RuntimeMode::WheelOpen;
                self.category_index = safe_cat;
                self.selected_slot = Some(slot_index);
                self.active_group_slot = Some(slot_index);
                self.selected_sub_slot = Some(sub_idx);
                self.pending_confirm = Some(slot_index);
                self.pending_confirm_sub = Some(sub_idx);
                self.stick_engaged_in_wheel = false;
                let mut evs = vec![EngineEvent::WheelChanged(self.wheel_state())];
                if cfg.general.enable_rumble {
                    evs.push(EngineEvent::Rumble {
                        left: 14000,
                        right: 18000,
                        duration_ms: 45,
                    });
                }
                return evs;
            }
            let mut evs = self.close_wheel();
            evs.push(EngineEvent::ExecuteWheelSlot {
                category_index: safe_cat,
                slot_index,
                sub_slot_index: Some(sub_idx),
            });
            if cfg.general.enable_rumble {
                evs.push(EngineEvent::Rumble {
                    left: 26000,
                    right: 32000,
                    duration_ms: 85,
                });
            }
            return evs;
        }

        // Selecting/activating a Group (or Active Windows) slice on the main wheel enters its outer ring directly (never confirms!)
        if self.group_slot_info(cfg, safe_cat, slot_index).is_some() {
            return self.enter_group_slot(cfg, safe_cat, slot_index);
        }

        if self.slot_requires_confirm(cfg, safe_cat, slot_index)
            && !(self.mode == RuntimeMode::WheelOpen
                && self.category_index == safe_cat
                && self.pending_confirm == Some(slot_index)
                && self.pending_confirm_sub.is_none())
        {
            self.mode = RuntimeMode::WheelOpen;
            self.category_index = safe_cat;
            self.selected_slot = Some(slot_index);
            self.active_group_slot = None;
            self.selected_sub_slot = None;
            self.pending_confirm = Some(slot_index);
            self.pending_confirm_sub = None;
            self.stick_engaged_in_wheel = false;
            let mut evs = vec![EngineEvent::WheelChanged(self.wheel_state())];
            if cfg.general.enable_rumble {
                evs.push(EngineEvent::Rumble {
                    left: 14000,
                    right: 18000,
                    duration_ms: 45,
                });
            }
            return evs;
        }
        let mut evs = self.close_wheel();
        evs.push(EngineEvent::ExecuteWheelSlot {
            category_index: safe_cat,
            slot_index,
            sub_slot_index: None,
        });
        if cfg.general.enable_rumble {
            evs.push(EngineEvent::Rumble {
                left: 26000,
                right: 32000,
                duration_ms: 85,
            });
        }
        evs
    }

    pub fn confirm_pending_slot(&mut self, cfg: &AppConfig) -> Vec<EngineEvent> {
        if self.mode != RuntimeMode::WheelOpen {
            return Vec::new();
        }
        let Some(slot_index) = self.pending_confirm else {
            return Vec::new();
        };
        let sub_slot_index = self.pending_confirm_sub;
        let cat = self.category_index;
        let mut evs = self.close_wheel();
        evs.push(EngineEvent::ExecuteWheelSlot {
            category_index: cat,
            slot_index,
            sub_slot_index,
        });
        if cfg.general.enable_rumble {
            evs.push(EngineEvent::Rumble {
                left: 26000,
                right: 32000,
                duration_ms: 85,
            });
        }
        evs
    }

    /// Steps the selected slot (or outer Group sub-slot) via keyboard arrow keys without stealing focus.
    pub fn step_wheel_selection(&mut self, delta: i32, cfg: &AppConfig) -> Vec<EngineEvent> {
        if self.mode != RuntimeMode::WheelOpen || self.pending_confirm.is_some() {
            return Vec::new();
        }
        if let Some(group_idx) = self.active_group_slot {
            if let Some((count, _)) = self.group_slot_info(cfg, self.category_index, group_idx) {
                if count > 0 {
                    let curr = self.selected_sub_slot.unwrap_or(0) as i32;
                    let next = (curr + delta).rem_euclid(count as i32) as usize;
                    self.selected_sub_slot = Some(next);
                    self.stick_engaged_in_wheel = false;
                    return vec![EngineEvent::WheelChanged(self.wheel_state())];
                }
            }
        }
        let slice_count = Self::category_slice_count(cfg, self.category_index);
        let curr = match self.selected_slot {
            Some(s) => (s % slice_count) as i32,
            None => {
                if delta >= 0 {
                    -1
                } else {
                    0
                }
            }
        };
        let next = (curr + delta).rem_euclid(slice_count as i32) as usize;
        self.selected_slot = Some(next);
        self.stick_angle_deg = Some((next as f32) * (360.0 / (slice_count as f32)));
        self.stick_engaged_in_wheel = false;
        vec![EngineEvent::WheelChanged(self.wheel_state())]
    }

    /// Confirms a pending launch, runs an outer Group sub-slot, or enters/runs the selected main slot.
    pub fn activate_or_confirm_wheel(&mut self, cfg: &AppConfig) -> Vec<EngineEvent> {
        if self.mode != RuntimeMode::WheelOpen {
            return Vec::new();
        }
        if self.pending_confirm.is_some() {
            return self.confirm_pending_slot(cfg);
        }
        let cat = self.category_index;
        if let Some(group_idx) = self.active_group_slot {
            if let Some(sub_idx) = self.selected_sub_slot {
                return self.request_or_execute_slot(cfg, cat, group_idx, Some(sub_idx));
            }
        }
        if let Some(slot_idx) = self.selected_slot {
            return self.request_or_execute_slot(cfg, cat, slot_idx, None);
        }
        Vec::new()
    }

    pub fn keyboard_state(&self) -> KeyboardOverlayState {
        self.keyboard.snapshot(self.mode == RuntimeMode::KeyboardOpen)
    }

    pub fn open_keyboard(&mut self, cfg: &AppConfig) -> Vec<EngineEvent> {
        if self.mode == RuntimeMode::KeyboardOpen {
            return Vec::new();
        }
        self.release_held_mouse_buttons();
        self.button_hold_timers.clear();
        let was_wheel = self.mode == RuntimeMode::WheelOpen;
        let was_vol = self.mode == RuntimeMode::VolumeDialOpen;
        self.mode = RuntimeMode::KeyboardOpen;
        self.keyboard.reset_holds();
        let mut events = Vec::new();
        self.release_all_held_hotkeys(&mut events);
        if was_wheel {
            events.push(EngineEvent::WheelChanged(self.wheel_state()));
        }
        if was_vol {
            events.push(EngineEvent::VolumeChanged(self.volume_state()));
        }
        events.push(EngineEvent::KeyboardChanged(self.keyboard_state()));
        if cfg.general.enable_rumble {
            events.push(EngineEvent::Rumble {
                left: 10000,
                right: 14000,
                duration_ms: 40,
            });
        }
        events
    }

    pub fn close_keyboard(&mut self) -> Vec<EngineEvent> {
        if self.mode != RuntimeMode::KeyboardOpen {
            return Vec::new();
        }
        self.mode = RuntimeMode::Desktop;
        self.keyboard.reset_holds();
        vec![EngineEvent::KeyboardChanged(self.keyboard_state())]
    }

    pub fn toggle_keyboard(&mut self, cfg: &AppConfig) -> Vec<EngineEvent> {
        if self.mode == RuntimeMode::KeyboardOpen {
            self.close_keyboard()
        } else {
            self.open_keyboard(cfg)
        }
    }

    pub fn open_wheel(&mut self, cfg: &AppConfig) -> Vec<EngineEvent> {
        self.open_wheel_at(cfg, None)
    }

    pub fn open_wheel_at(
        &mut self,
        cfg: &AppConfig,
        anchor: Option<(f32, f32)>,
    ) -> Vec<EngineEvent> {
        if self.mode == RuntimeMode::WheelOpen {
            return Vec::new();
        }
        self.release_held_mouse_buttons();
        self.button_hold_timers.clear();
        let was_kb = self.mode == RuntimeMode::KeyboardOpen;
        let was_vol = self.mode == RuntimeMode::VolumeDialOpen;
        if self.category_index >= cfg.wheel.categories.len() {
            self.category_index = 0;
        }
        self.mode = RuntimeMode::WheelOpen;
        self.wheel_anchor = anchor;
        self.active_group_slot = None;
        self.selected_sub_slot = None;
        self.pending_confirm = None;
        self.pending_confirm_sub = None;
        self.stick_engaged_in_wheel = false;
        if cfg.wheel.trigger_mode == WheelTriggerMode::HoldRelease {
            // Start unselected in Hold-to-Release so peeking or keeping stick centered cancels cleanly
            self.selected_slot = None;
            self.stick_angle_deg = None;
        } else if self.selected_slot.is_none() {
            self.selected_slot = Some(0);
        }
        let mut events = Vec::new();
        self.release_all_held_hotkeys(&mut events);
        if was_kb {
            events.push(EngineEvent::KeyboardChanged(self.keyboard_state()));
        }
        if was_vol {
            events.push(EngineEvent::VolumeChanged(self.volume_state()));
        }
        events.push(EngineEvent::WheelChanged(self.wheel_state()));
        if cfg.general.enable_rumble {
            events.push(EngineEvent::Rumble {
                left: 12000,
                right: 18000,
                duration_ms: 45,
            });
        }
        events
    }

    pub fn close_wheel(&mut self) -> Vec<EngineEvent> {
        if self.mode != RuntimeMode::WheelOpen {
            return Vec::new();
        }
        self.mode = RuntimeMode::Desktop;
        self.active_group_slot = None;
        self.selected_sub_slot = None;
        self.pending_confirm = None;
        self.pending_confirm_sub = None;
        self.stick_angle_deg = None;
        self.stick_engaged_in_wheel = false;
        vec![EngineEvent::WheelChanged(self.wheel_state())]
    }

    pub fn cycle_wheel_category(&mut self, delta: isize, cfg: &AppConfig) -> Vec<EngineEvent> {
        if self.mode != RuntimeMode::WheelOpen
            || self.pending_confirm.is_some()
            || self.active_group_slot.is_some()
        {
            return Vec::new();
        }
        let cat_count = cfg.wheel.categories.len().max(1) as isize;
        let next = ((self.category_index as isize + delta) % cat_count + cat_count) % cat_count;
        self.category_index = next as usize;
        let next_slice_count = Self::category_slice_count(cfg, self.category_index);
        if let Some(sel) = self.selected_slot {
            if sel >= next_slice_count {
                self.selected_slot = Some(sel % next_slice_count);
            }
        }
        vec![EngineEvent::WheelChanged(self.wheel_state())]
    }

    pub fn toggle_wheel(&mut self, cfg: &AppConfig) -> Vec<EngineEvent> {
        self.toggle_wheel_at(cfg, None)
    }

    pub fn toggle_wheel_at(
        &mut self,
        cfg: &AppConfig,
        anchor: Option<(f32, f32)>,
    ) -> Vec<EngineEvent> {
        if self.mode == RuntimeMode::WheelOpen {
            self.close_wheel()
        } else {
            self.open_wheel_at(cfg, anchor)
        }
    }

    pub fn toggle_manual_game_mode(&mut self, cfg: &AppConfig) -> Vec<EngineEvent> {
        self.release_held_mouse_buttons();
        let (new_mode, reason) = match self.mode {
            RuntimeMode::GamePausedManual => (
                RuntimeMode::Desktop,
                "Mode Desktop Aktif — Controller siap mengontrol PC".to_string(),
            ),
            _ => (
                RuntimeMode::GamePausedManual,
                "Mode Game Aktif — Kontrol desktop dijeda (Back+Start untuk lanjut)".to_string(),
            ),
        };
        let was_wheel = self.mode == RuntimeMode::WheelOpen;
        let was_kb = self.mode == RuntimeMode::KeyboardOpen;
        let was_vol = self.mode == RuntimeMode::VolumeDialOpen;
        self.button_hold_timers.clear();
        self.mode = new_mode;
        let mut events = Vec::new();
        self.release_all_held_hotkeys(&mut events);
        if was_wheel {
            events.push(EngineEvent::WheelChanged(self.wheel_state()));
        }
        if was_kb {
            events.push(EngineEvent::KeyboardChanged(self.keyboard_state()));
        }
        if was_vol {
            events.push(EngineEvent::VolumeChanged(self.volume_state()));
        }
        events.push(EngineEvent::ModeChanged {
            mode: new_mode,
            reason,
        });
        if cfg.general.enable_rumble {
            events.push(EngineEvent::Rumble {
                left: 24000,
                right: 24000,
                duration_ms: 90,
            });
        }
        events
    }

    pub fn update_auto_pause(&mut self, fullscreen_active: bool, cfg: &AppConfig) -> Vec<EngineEvent> {
        if !cfg.general.auto_pause_fullscreen {
            if self.mode == RuntimeMode::GamePausedAuto {
                self.mode = RuntimeMode::Desktop;
                return vec![EngineEvent::ModeChanged {
                    mode: RuntimeMode::Desktop,
                    reason: "Mode Desktop Aktif".to_string(),
                }];
            }
            return Vec::new();
        }
        match (self.mode, fullscreen_active) {
            (RuntimeMode::Desktop, true) => {
                self.release_held_mouse_buttons();
                self.mode = RuntimeMode::GamePausedAuto;
                let mut events = Vec::new();
                self.release_all_held_hotkeys(&mut events);
                events.push(EngineEvent::ModeChanged {
                    mode: RuntimeMode::GamePausedAuto,
                    reason: "Auto-Pause: Aplikasi layar penuh terdeteksi".to_string(),
                });
                events
            }
            (RuntimeMode::GamePausedAuto, false) => {
                self.mode = RuntimeMode::Desktop;
                vec![EngineEvent::ModeChanged {
                    mode: RuntimeMode::Desktop,
                    reason: "Mode Desktop dilanjutkan".to_string(),
                }]
            }
            _ => Vec::new(),
        }
    }

    fn release_held_mouse_buttons(&mut self) {
        if self.held_mouse_left {
            win_input::mouse_button(MouseBtn::Left, false);
            self.held_mouse_left = false;
        }
        if self.held_mouse_right {
            win_input::mouse_button(MouseBtn::Right, false);
            self.held_mouse_right = false;
        }
        if self.held_mouse_middle {
            win_input::mouse_button(MouseBtn::Middle, false);
            self.held_mouse_middle = false;
        }
    }

    /// Processes a single 120Hz gamepad frame and returns high-level engine events.
    pub fn process_frame(
        &mut self,
        snap: &GamepadSnapshot,
        cfg: &AppConfig,
        apply_os_mouse: bool,
    ) -> Vec<EngineEvent> {
        self.process_frame_at(snap, cfg, apply_os_mouse, Instant::now())
    }

    pub fn process_frame_at(
        &mut self,
        snap: &GamepadSnapshot,
        cfg: &AppConfig,
        apply_os_mouse: bool,
        now: Instant,
    ) -> Vec<EngineEvent> {
        let mut events = Vec::new();
        let curr: HashSet<GamepadButton> = snap.buttons.iter().copied().collect();

        // 1. Check Game Mode toggle chord (default Back + Start)
        let chord = &cfg.bindings.game_mode_toggle_chord;
        let chord_down = !chord.is_empty() && chord.iter().all(|b| curr.contains(b));
        if chord_down && !self.chord_consumed {
            self.chord_consumed = true;
            events.extend(self.toggle_manual_game_mode(cfg));
            self.prev_buttons = curr;
            return events;
        } else if !chord_down {
            // Reset chord consumed only once all chord buttons are released
            if chord.iter().all(|b| !curr.contains(b)) {
                self.chord_consumed = false;
            }
        }

        // If chord is currently being held/released, suppress individual trigger buttons
        if self.chord_consumed {
            self.prev_buttons = curr;
            return events;
        }

        // If paused (Game Mode), ignore all other input
        if matches!(
            self.mode,
            RuntimeMode::GamePausedManual | RuntimeMode::GamePausedAuto
        ) {
            self.prev_buttons = curr;
            return events;
        }

        let trigger = cfg.wheel.trigger_button;
        let trigger_down = curr.contains(&trigger);
        let trigger_was_down = self.prev_buttons.contains(&trigger);
        let trigger_pressed = trigger_down && !trigger_was_down;
        let trigger_released = !trigger_down && trigger_was_down;

        // Release any suppressed buttons once they are physically lifted
        self.suppressed_until_release.retain(|b| curr.contains(b));

        // 2. Handle Radial Wheel open/close transitions (disabled while Console Keyboard
        // or Volume Dial is open so Start acts cleanly inside those overlays)
        if !matches!(
            self.mode,
            RuntimeMode::KeyboardOpen | RuntimeMode::VolumeDialOpen
        ) {
            match cfg.wheel.trigger_mode {
                WheelTriggerMode::Toggle => {
                    if trigger_pressed {
                        let closing = self.mode == RuntimeMode::WheelOpen;
                        events.extend(self.toggle_wheel(cfg));
                        if closing {
                            self.suppress_active_buttons(&curr);
                        }
                        self.prev_buttons = curr;
                        return events;
                    }
                }
                WheelTriggerMode::HoldRelease => {
                    if trigger_pressed && self.mode == RuntimeMode::Desktop {
                        events.extend(self.open_wheel(cfg));
                        self.prev_buttons = curr;
                        return events;
                    }
                    if trigger_released
                        && self.mode == RuntimeMode::WheelOpen
                        && self.pending_confirm.is_none()
                        && self.active_group_slot.is_none()
                    {
                        let chosen = self.selected_slot;
                        let cat = self.category_index;
                        if let Some(slot_index) = chosen {
                            if self.group_slot_info(cfg, cat, slot_index).is_some() {
                                events.extend(self.enter_group_slot(cfg, cat, slot_index));
                                self.suppress_active_buttons(&curr);
                            } else if self.slot_requires_confirm(cfg, cat, slot_index) {
                                events.extend(self.request_or_execute_slot(cfg, cat, slot_index, None));
                                self.suppress_active_buttons(&curr);
                            } else {
                                events.extend(self.close_wheel());
                                self.suppress_active_buttons(&curr);
                                events.push(EngineEvent::ExecuteWheelSlot {
                                    category_index: cat,
                                    slot_index,
                                    sub_slot_index: None,
                                });
                                if cfg.general.enable_rumble {
                                    events.push(EngineEvent::Rumble {
                                        left: 26000,
                                        right: 32000,
                                        duration_ms: 85,
                                    });
                                }
                            }
                        } else {
                            events.extend(self.close_wheel());
                            self.suppress_active_buttons(&curr);
                        }
                        self.prev_buttons = curr;
                        return events;
                    }
                }
            }
        }

        // 3. Process state-specific controls
        match self.mode {
            RuntimeMode::WheelOpen => {
                // While awaiting explicit confirmation on a protected category (e.g. Games),
                // lock selection and only accept A (Confirm) or B / Trigger (Cancel).
                if self.pending_confirm.is_some() {
                    let a_pressed = curr.contains(&GamepadButton::A)
                        && !self.prev_buttons.contains(&GamepadButton::A);
                    let b_pressed = curr.contains(&GamepadButton::B)
                        && !self.prev_buttons.contains(&GamepadButton::B);
                    if a_pressed {
                        events.extend(self.confirm_pending_slot(cfg));
                        self.suppress_active_buttons(&curr);
                    } else if b_pressed || trigger_pressed {
                        events.extend(self.close_wheel());
                        self.suppress_active_buttons(&curr);
                    }
                    self.prev_buttons = curr;
                    return events;
                }

                // While focused inside a Group's concentric outer ring, navigate 0..count-1
                // via Analog Stick or D-Pad; A runs (or confirms), B / Trigger returns to main wheel.
                if let Some(group_slot) = self.active_group_slot {
                    let count = self.group_slot_info(cfg, self.category_index, group_slot)
                        .map(|(c, _)| c)
                        .unwrap_or(0);
                    if count == 0 {
                        events.extend(self.exit_group_slot());
                        self.prev_buttons = curr;
                        return events;
                    }
                    let prev_sub = self.selected_sub_slot;

                    // D-Pad linear stepping around the outer arc
                    let next_edge = (curr.contains(&GamepadButton::DpadRight)
                        && !self.prev_buttons.contains(&GamepadButton::DpadRight))
                        || (curr.contains(&GamepadButton::DpadDown)
                            && !self.prev_buttons.contains(&GamepadButton::DpadDown));
                    let prev_edge = (curr.contains(&GamepadButton::DpadLeft)
                        && !self.prev_buttons.contains(&GamepadButton::DpadLeft))
                        || (curr.contains(&GamepadButton::DpadUp)
                            && !self.prev_buttons.contains(&GamepadButton::DpadUp));
                    if next_edge {
                        let next = self.selected_sub_slot.map(|i| (i + 1) % count).unwrap_or(0);
                        self.selected_sub_slot = Some(next);
                    } else if prev_edge {
                        let prev = self
                            .selected_sub_slot
                            .map(|i| (i + count - 1) % count)
                            .unwrap_or(count - 1);
                        self.selected_sub_slot = Some(prev);
                    }

                    // Analog stick angular projection onto the outer arc
                    let (sx, sy) = match cfg.wheel.stick_mode {
                        WheelStickMode::Left => (snap.left_x, snap.left_y),
                        WheelStickMode::Right => (snap.right_x, snap.right_y),
                        WheelStickMode::Both => {
                            let lm = snap.left_x * snap.left_x + snap.left_y * snap.left_y;
                            let rm = snap.right_x * snap.right_x + snap.right_y * snap.right_y;
                            if rm > lm {
                                (snap.right_x, snap.right_y)
                            } else {
                                (snap.left_x, snap.left_y)
                            }
                        }
                    };
                    let parent_slice_count = Self::category_slice_count(cfg, self.category_index);
                    if let Some((_, deg)) = stick_to_slice(sx, sy, 0.42) {
                        self.stick_angle_deg = Some(deg);
                        if let Some(sub_idx) =
                            outer_slice_from_angle(deg, group_slot, parent_slice_count, count)
                        {
                            self.selected_sub_slot = Some(sub_idx);
                        }
                    }

                    let a_pressed = curr.contains(&GamepadButton::A)
                        && !self.prev_buttons.contains(&GamepadButton::A);
                    let b_pressed = curr.contains(&GamepadButton::B)
                        && !self.prev_buttons.contains(&GamepadButton::B);

                    if a_pressed {
                        if let Some(sub_idx) = self.selected_sub_slot {
                            events.extend(self.request_or_execute_slot(
                                cfg,
                                self.category_index,
                                group_slot,
                                Some(sub_idx),
                            ));
                            self.suppress_active_buttons(&curr);
                        }
                    } else if b_pressed || trigger_pressed {
                        events.extend(self.exit_group_slot());
                        self.suppress_active_buttons(&curr);
                    } else if self.selected_sub_slot != prev_sub {
                        if cfg.general.enable_rumble {
                            events.push(EngineEvent::Rumble {
                                left: 8500,
                                right: 11500,
                                duration_ms: 24,
                            });
                        }
                        events.push(EngineEvent::WheelChanged(self.wheel_state()));
                    }
                    self.prev_buttons = curr;
                    return events;
                }

                let mut changed = false;
                let cat_count = cfg.wheel.categories.len().max(1);

                // Category switch via LB / RB
                let lb_pressed =
                    curr.contains(&GamepadButton::Lb) && !self.prev_buttons.contains(&GamepadButton::Lb);
                let rb_pressed =
                    curr.contains(&GamepadButton::Rb) && !self.prev_buttons.contains(&GamepadButton::Rb);

                if lb_pressed {
                    self.category_index = (self.category_index + cat_count - 1) % cat_count;
                    let next_n = Self::category_slice_count(cfg, self.category_index);
                    if let Some(sel) = self.selected_slot {
                        if sel >= next_n {
                            self.selected_slot = Some(sel % next_n);
                        }
                    }
                    changed = true;
                } else if rb_pressed {
                    self.category_index = (self.category_index + 1) % cat_count;
                    let next_n = Self::category_slice_count(cfg, self.category_index);
                    if let Some(sel) = self.selected_slot {
                        if sel >= next_n {
                            self.selected_slot = Some(sel % next_n);
                        }
                    }
                    changed = true;
                }

                let slice_count = Self::category_slice_count(cfg, self.category_index);
                let step_deg = 360.0 / (slice_count as f32);

                // D-Pad selection
                let up = curr.contains(&GamepadButton::DpadUp);
                let down = curr.contains(&GamepadButton::DpadDown);
                let left = curr.contains(&GamepadButton::DpadLeft);
                let right = curr.contains(&GamepadButton::DpadRight);
                let any_dpad = up || down || left || right;

                let prev_slot = self.selected_slot;
                let mut active_direction_selected = false;

                match cfg.wheel.dpad_mode {
                    DpadWheelMode::EightWay => {
                        if let Some(slice) = dpad_to_slice_n(up, right, down, left, slice_count) {
                            self.selected_slot = Some(slice);
                            self.stick_angle_deg = Some((slice as f32) * step_deg);
                            active_direction_selected = true;
                        }
                    }
                    DpadWheelMode::CycleLeftRight => {
                        let right_edge = (right && !self.prev_buttons.contains(&GamepadButton::DpadRight))
                            || (down && !self.prev_buttons.contains(&GamepadButton::DpadDown));
                        let left_edge = (left && !self.prev_buttons.contains(&GamepadButton::DpadLeft))
                            || (up && !self.prev_buttons.contains(&GamepadButton::DpadUp));
                        if right_edge {
                            let next = match self.selected_slot {
                                Some(s) => (s + 1) % slice_count,
                                None => 0,
                            };
                            self.selected_slot = Some(next);
                            active_direction_selected = true;
                        } else if left_edge {
                            let prev = match self.selected_slot {
                                Some(s) => (s + slice_count - 1) % slice_count,
                                None => slice_count - 1,
                            };
                            self.selected_slot = Some(prev);
                            active_direction_selected = true;
                        } else if any_dpad {
                            active_direction_selected = true;
                        }
                    }
                }

                // Analog Stick 360-degree selection (configurable: Left, Right, or Both)
                let (stick_x, stick_y) = match cfg.wheel.stick_mode {
                    WheelStickMode::Left => (snap.left_x, snap.left_y),
                    WheelStickMode::Right => (snap.right_x, snap.right_y),
                    WheelStickMode::Both => {
                        let lm = snap.left_x * snap.left_x + snap.left_y * snap.left_y;
                        let rm = snap.right_x * snap.right_x + snap.right_y * snap.right_y;
                        if rm > lm {
                            (snap.right_x, snap.right_y)
                        } else {
                            (snap.left_x, snap.left_y)
                        }
                    }
                };
                if let Some((slice, deg)) = stick_to_slice_n(stick_x, stick_y, 0.42, slice_count) {
                    self.stick_engaged_in_wheel = true;
                    self.selected_slot = Some(slice);
                    self.stick_angle_deg = Some(deg);
                } else if cfg.wheel.trigger_mode == WheelTriggerMode::HoldRelease
                    && self.stick_engaged_in_wheel
                    && !active_direction_selected
                    && !any_dpad
                {
                    // In Hold & Release mode, returning a previously tilted stick to center cancels selection,
                    // without wiping out mouse/keyboard slice hover while the controller stick sits idle.
                    let stick_mag = (stick_x * stick_x + stick_y * stick_y).sqrt();
                    if stick_mag < 0.34 {
                        self.selected_slot = None;
                        self.stick_angle_deg = None;
                        self.stick_engaged_in_wheel = false;
                    }
                }

                if self.selected_slot != prev_slot {
                    changed = true;
                    if cfg.general.enable_rumble && self.selected_slot.is_some() {
                        events.push(EngineEvent::Rumble {
                            left: 9000,
                            right: 12000,
                            duration_ms: 28,
                        });
                    }
                }

                // Confirm with A, cancel with B
                let a_pressed =
                    curr.contains(&GamepadButton::A) && !self.prev_buttons.contains(&GamepadButton::A);
                let b_pressed =
                    curr.contains(&GamepadButton::B) && !self.prev_buttons.contains(&GamepadButton::B);

                if a_pressed {
                    let chosen = self.selected_slot;
                    let cat = self.category_index;
                    if let Some(slot_index) = chosen {
                        events.extend(self.request_or_execute_slot(cfg, cat, slot_index, None));
                        self.suppress_active_buttons(&curr);
                    } else {
                        events.extend(self.close_wheel());
                        self.suppress_active_buttons(&curr);
                    }
                } else if b_pressed {
                    events.extend(self.close_wheel());
                    self.suppress_active_buttons(&curr);
                } else if changed {
                    events.push(EngineEvent::WheelChanged(self.wheel_state()));
                }
            }
            RuntimeMode::KeyboardOpen => {
                let mut kb_changed = false;

                // Determine D-Pad or Left Stick directional navigation
                let mut dr = 0i32;
                let mut dc = 0i32;
                if curr.contains(&GamepadButton::DpadUp) || snap.left_y > 0.58 {
                    dr = -1;
                } else if curr.contains(&GamepadButton::DpadDown) || snap.left_y < -0.58 {
                    dr = 1;
                }
                if curr.contains(&GamepadButton::DpadLeft) || snap.left_x < -0.58 {
                    dc = -1;
                } else if curr.contains(&GamepadButton::DpadRight) || snap.left_x > 0.58 {
                    dc = 1;
                }

                if self.keyboard.step_direction(dr, dc, now) {
                    kb_changed = true;
                    if cfg.general.enable_rumble {
                        events.push(EngineEvent::Rumble {
                            left: 6000,
                            right: 8000,
                            duration_ms: 18,
                        });
                    }
                }

                let edge = |btn: GamepadButton| curr.contains(&btn) && !self.prev_buttons.contains(&btn);

                // A = Type highlighted key
                if edge(GamepadButton::A) {
                    let out = self.keyboard.activate_selected();
                    events.push(EngineEvent::KeyboardType(out));
                    if cfg.general.enable_rumble {
                        events.push(EngineEvent::Rumble {
                            left: 11000,
                            right: 16000,
                            duration_ms: 28,
                        });
                    }
                }

                // X = Backspace (with smooth hold auto-repeat)
                if self.keyboard.step_backspace(curr.contains(&GamepadButton::X), now) {
                    events.push(EngineEvent::KeyboardType(KeyboardOutput::Hotkey(
                        "Backspace".to_string(),
                    )));
                }

                // Y = Space
                if edge(GamepadButton::Y) {
                    events.push(EngineEvent::KeyboardType(KeyboardOutput::Text(
                        " ".to_string(),
                    )));
                }

                // LT = Toggle Shift / Caps
                if edge(GamepadButton::Lt) {
                    self.keyboard.toggle_shift();
                    kb_changed = true;
                }

                // RT = Toggle Symbols / Numbers
                if edge(GamepadButton::Rt) {
                    self.keyboard.toggle_symbols();
                    kb_changed = true;
                }

                // LB / RB = Move text caret left / right
                if edge(GamepadButton::Lb) {
                    events.push(EngineEvent::KeyboardType(KeyboardOutput::Hotkey(
                        "Left".to_string(),
                    )));
                }
                if edge(GamepadButton::Rb) {
                    events.push(EngineEvent::KeyboardType(KeyboardOutput::Hotkey(
                        "Right".to_string(),
                    )));
                }

                // Start = Press Enter & close keyboard
                if edge(GamepadButton::Start) {
                    events.push(EngineEvent::KeyboardType(KeyboardOutput::Hotkey(
                        "Enter".to_string(),
                    )));
                    events.extend(self.close_keyboard());
                    self.suppress_active_buttons(&curr);
                    self.prev_buttons = curr;
                    return events;
                }

                // B or L3 = Close keyboard
                if edge(GamepadButton::B) || edge(GamepadButton::L3) {
                    events.extend(self.close_keyboard());
                    self.suppress_active_buttons(&curr);
                    self.prev_buttons = curr;
                    return events;
                }

                if kb_changed {
                    events.push(EngineEvent::KeyboardChanged(self.keyboard_state()));
                }
            }
            RuntimeMode::VolumeDialOpen => {
                let edge =
                    |btn: GamepadButton| curr.contains(&btn) && !self.prev_buttons.contains(&btn);

                // Left or Right Analog Stick smoothly controls volume 0-100% (Up/Right = louder, Down/Left = quieter)
                let right_axis = if snap.right_y.abs() >= snap.right_x.abs() {
                    snap.right_y
                } else {
                    snap.right_x
                };
                let left_axis = if snap.left_y.abs() >= snap.left_x.abs() {
                    snap.left_y
                } else {
                    snap.left_x
                };
                let axis = if left_axis.abs() > right_axis.abs() {
                    left_axis
                } else {
                    right_axis
                };
                let dead = 0.18f32;
                if axis.abs() > dead {
                    let norm = ((axis.abs() - dead) / (1.0 - dead)).clamp(0.0, 1.0);
                    let delta = axis.signum() * norm.powf(1.55) * 1.35;
                    self.volume_level = (self.volume_level + delta).clamp(0.0, 100.0);
                }

                // Bonus D-Pad Up/Right (+2%) & Down/Left (-2%) stepping
                if edge(GamepadButton::DpadUp) || edge(GamepadButton::DpadRight) {
                    self.volume_level = (self.volume_level + 2.0).clamp(0.0, 100.0);
                } else if edge(GamepadButton::DpadDown) || edge(GamepadButton::DpadLeft) {
                    self.volume_level = (self.volume_level - 2.0).clamp(0.0, 100.0);
                }

                let rounded = self.volume_level.round().clamp(0.0, 100.0) as u8;
                if rounded != self.last_applied_volume {
                    self.last_applied_volume = rounded;
                    if rounded > 0 {
                        self.volume_muted = false;
                    }
                    events.push(EngineEvent::SetVolumePercent(rounded));
                    events.push(EngineEvent::VolumeChanged(self.volume_state()));
                }

                // Y or R3 = Toggle Mute
                if edge(GamepadButton::Y) || edge(GamepadButton::R3) {
                    self.volume_muted = !self.volume_muted;
                    events.push(EngineEvent::ToggleVolumeMute);
                    events.push(EngineEvent::VolumeChanged(self.volume_state()));
                }

                // A, B, or Start = Close Volume Dial cleanly (suppressing button release leak)
                if edge(GamepadButton::A) || edge(GamepadButton::B) || edge(GamepadButton::Start) {
                    events.extend(self.close_volume_dial());
                    self.suppress_active_buttons(&curr);
                    self.prev_buttons = curr;
                    return events;
                }
            }
            RuntimeMode::Desktop => {
                // Modifiers: read from remappable button mappings (PrecisionSlow / SpeedBoost)
                let precision = cfg.bindings.mappings.iter().any(|m| {
                    m.target == BindingTarget::PrecisionSlow
                        && curr.contains(&m.button)
                        && !self.suppressed_until_release.contains(&m.button)
                });
                let boost = cfg.bindings.mappings.iter().any(|m| {
                    m.target == BindingTarget::SpeedBoost
                        && curr.contains(&m.button)
                        && !self.suppressed_until_release.contains(&m.button)
                });
                let speed_mult = if precision {
                    cfg.mouse.precision_multiplier
                } else if boost {
                    cfg.mouse.boost_multiplier
                } else {
                    1.0
                };

                // Left Stick -> Mouse cursor
                let (mx, my) = apply_stick_curve(
                    snap.left_x,
                    snap.left_y,
                    cfg.mouse.deadzone,
                    cfg.mouse.acceleration_curve,
                );
                if mx != 0.0 || my != 0.0 {
                    // XInput Y is positive UP, Windows screen Y is positive DOWN
                    self.mouse_rem_x += mx * cfg.mouse.cursor_speed * speed_mult;
                    self.mouse_rem_y += -my * cfg.mouse.cursor_speed * speed_mult;
                    let dx = self.mouse_rem_x.trunc() as i32;
                    let dy = self.mouse_rem_y.trunc() as i32;
                    self.mouse_rem_x -= dx as f32;
                    self.mouse_rem_y -= dy as f32;
                    if apply_os_mouse && (dx != 0 || dy != 0) {
                        win_input::move_mouse_relative(dx, dy);
                    }
                }

                // Right Stick -> Smooth Scroll
                let (sx, sy) =
                    apply_stick_curve(snap.right_x, snap.right_y, cfg.mouse.deadzone, 1.7);
                if sx != 0.0 || sy != 0.0 {
                    let y_dir = if cfg.mouse.invert_scroll_y { -1.0 } else { 1.0 };
                    self.scroll_rem_x += sx * cfg.mouse.scroll_speed * 2.4;
                    self.scroll_rem_y += sy * cfg.mouse.scroll_speed * 3.0 * y_dir;
                    let dsx = self.scroll_rem_x.trunc() as i32;
                    let dsy = self.scroll_rem_y.trunc() as i32;
                    self.scroll_rem_x -= dsx as f32;
                    self.scroll_rem_y -= dsy as f32;
                    if apply_os_mouse && (dsx != 0 || dsy != 0) {
                        win_input::scroll_mouse(dsx, dsy);
                    }
                }

                // Release any held hotkeys whose buttons were lifted or suppressed
                let released_btns: Vec<GamepadButton> = self
                    .held_hotkeys
                    .keys()
                    .copied()
                    .filter(|b| !curr.contains(b) || self.suppressed_until_release.contains(b))
                    .collect();
                for btn in released_btns {
                    if let Some((keys, _, _, _)) = self.held_hotkeys.remove(&btn) {
                        if !keys.is_empty() {
                            events.push(EngineEvent::SendKeysUp(keys));
                        }
                    }
                }

                // Emit authentic OS key-repeat KEY_DOWN (no KEY_UP) for held single non-modifier keys
                // like Space so Zoom Push-to-Talk ("hold Space to temporarily unmute") works identically
                // to a physical keyboard.
                for (_, (keys, repeat_down, pressed_at, last_repeat)) in self.held_hotkeys.iter_mut() {
                    if *repeat_down
                        && now.duration_since(*pressed_at) >= Duration::from_millis(250)
                        && now.duration_since(*last_repeat) >= Duration::from_millis(50)
                    {
                        *last_repeat = now;
                        events.push(EngineEvent::SendKeysDown(keys.clone()));
                    }
                }

                // Evaluate custom two-button combos (chords) BEFORE single-button mappings so
                // any occupied gamepad button can also serve as a combo modifier/chord without conflict.
                self.active_combos.retain(|id| {
                    cfg.bindings
                        .combos
                        .iter()
                        .find(|c| &c.id == id)
                        .map(|c| curr.contains(&c.modifier) && curr.contains(&c.button))
                        .unwrap_or(false)
                });
                self.deferred_combo_modifiers
                    .retain(|b, _| curr.contains(b) || self.prev_buttons.contains(b));

                for combo in &cfg.bindings.combos {
                    if combo.modifier == combo.button
                        || combo.modifier == trigger
                        || combo.button == trigger
                        || matches!(combo.target, BindingTarget::None)
                    {
                        continue;
                    }
                    let both_down = curr.contains(&combo.modifier) && curr.contains(&combo.button);
                    let fresh_edge = !self.prev_buttons.contains(&combo.button)
                        || !self.prev_buttons.contains(&combo.modifier);
                    if both_down && fresh_edge && !self.active_combos.contains(&combo.id) {
                        self.active_combos.insert(combo.id.clone());
                        self.deferred_combo_modifiers.insert(combo.modifier, true);
                        self.deferred_combo_modifiers.insert(combo.button, true);
                        self.suppressed_until_release.insert(combo.button);

                        let mod_is_passive = cfg
                            .bindings
                            .mappings
                            .iter()
                            .find(|m| m.button == combo.modifier)
                            .map(|m| {
                                matches!(
                                    m.target,
                                    BindingTarget::PrecisionSlow
                                        | BindingTarget::SpeedBoost
                                        | BindingTarget::None
                                )
                            })
                            .unwrap_or(true);
                        if !mod_is_passive {
                            self.suppressed_until_release.insert(combo.modifier);
                            if let Some((held, _, _, _)) = self.held_hotkeys.remove(&combo.modifier) {
                                if !held.is_empty() {
                                    events.push(EngineEvent::SendKeysUp(held));
                                }
                            }
                            if self.held_macro_buttons.remove(&combo.modifier) {
                                events.push(EngineEvent::StopHeldMacro(combo.modifier));
                            }
                        }

                        events.push(EngineEvent::Rumble {
                            left: 7000,
                            right: 11000,
                            duration_ms: 28,
                        });

                        match &combo.target {
                            BindingTarget::VirtualKeyboard => {
                                events.extend(self.open_keyboard(cfg));
                                self.prev_buttons = curr;
                                return events;
                            }
                            BindingTarget::VolumeDial => {
                                events.push(EngineEvent::OpenVolumeDialRequested);
                                self.prev_buttons = curr;
                                return events;
                            }
                            other => {
                                events.push(EngineEvent::RunBindingAction(other.clone()));
                            }
                        }
                    }
                }

                // Mapped desktop buttons (strictly guarded against post-overlay button leaks
                // and supporting smooth hold-to-repeat for volume/hotkeys + true physical Hold Key!)
                for mapping in &cfg.bindings.mappings {
                    if mapping.button == trigger {
                        continue;
                    }
                    if self.suppressed_until_release.contains(&mapping.button) {
                        self.button_hold_timers.remove(&mapping.button);
                        if self.held_macro_buttons.remove(&mapping.button) {
                            events.push(EngineEvent::StopHeldMacro(mapping.button));
                        }
                        continue;
                    }
                    let is_down = curr.contains(&mapping.button);
                    let was_down = self.prev_buttons.contains(&mapping.button);

                    let is_combo_modifier = cfg.bindings.combos.iter().any(|c| {
                        c.modifier == mapping.button
                            && c.modifier != c.button
                            && c.modifier != trigger
                            && c.button != trigger
                            && !matches!(c.target, BindingTarget::None)
                    });
                    if is_combo_modifier && is_deferrable_single_target(&mapping.target) {
                        if is_down && !was_down {
                            self.deferred_combo_modifiers
                                .entry(mapping.button)
                                .or_insert(false);
                        } else if !is_down && was_down {
                            let used_in_combo = self
                                .deferred_combo_modifiers
                                .remove(&mapping.button)
                                .unwrap_or(false);
                            if !used_in_combo {
                                match &mapping.target {
                                    BindingTarget::VirtualKeyboard => {
                                        events.extend(self.open_keyboard(cfg));
                                        self.prev_buttons = curr;
                                        return events;
                                    }
                                    BindingTarget::VolumeDial => {
                                        events.push(EngineEvent::OpenVolumeDialRequested);
                                        self.prev_buttons = curr;
                                        return events;
                                    }
                                    other => {
                                        events.push(EngineEvent::RunBindingAction(other.clone()));
                                    }
                                }
                            }
                        }
                        continue;
                    }

                    // Hold-to-repeat while button stays pressed
                    if is_down && was_down {
                        if is_repeatable_target(&mapping.target) {
                            if let Some((pressed_at, last_fired)) =
                                self.button_hold_timers.get_mut(&mapping.button)
                            {
                                if now.duration_since(*pressed_at) >= Duration::from_millis(260)
                                    && now.duration_since(*last_fired) >= Duration::from_millis(65)
                                {
                                    *last_fired = now;
                                    events.push(EngineEvent::RunBindingAction(
                                        mapping.target.clone(),
                                    ));
                                }
                            }
                        }
                        continue;
                    }

                    if !is_down {
                        self.button_hold_timers.remove(&mapping.button);
                    }

                    if is_down == was_down {
                        continue;
                    }
                    match &mapping.target {
                        BindingTarget::MouseLeft => {
                            if is_down {
                                self.held_mouse_left = true;
                                if apply_os_mouse {
                                    win_input::mouse_button(MouseBtn::Left, true);
                                }
                            } else if self.held_mouse_left {
                                self.held_mouse_left = false;
                                if apply_os_mouse {
                                    win_input::mouse_button(MouseBtn::Left, false);
                                }
                            }
                        }
                        BindingTarget::MouseRight => {
                            if is_down {
                                self.held_mouse_right = true;
                                if apply_os_mouse {
                                    win_input::mouse_button(MouseBtn::Right, true);
                                }
                            } else if self.held_mouse_right {
                                self.held_mouse_right = false;
                                if apply_os_mouse {
                                    win_input::mouse_button(MouseBtn::Right, false);
                                }
                            }
                        }
                        BindingTarget::MouseMiddle => {
                            if is_down {
                                self.held_mouse_middle = true;
                                if apply_os_mouse {
                                    win_input::mouse_button(MouseBtn::Middle, true);
                                }
                            } else if self.held_mouse_middle {
                                self.held_mouse_middle = false;
                                if apply_os_mouse {
                                    win_input::mouse_button(MouseBtn::Middle, false);
                                }
                            }
                        }
                        BindingTarget::PrecisionSlow | BindingTarget::SpeedBoost | BindingTarget::None => {}
                        BindingTarget::VirtualKeyboard => {
                            if is_down {
                                events.extend(self.open_keyboard(cfg));
                                self.prev_buttons = curr;
                                return events;
                            }
                        }
                        BindingTarget::VolumeDial => {
                            if is_down {
                                events.push(EngineEvent::OpenVolumeDialRequested);
                                self.prev_buttons = curr;
                                return events;
                            }
                        }
                        BindingTarget::Hotkey {
                            keys,
                            hold_key: true,
                        } => {
                            if is_down {
                                if let Ok(parsed) = win_input::parse_hotkey_chord(keys) {
                                    let (hold_keys, tap_keys) = win_input::split_hold_chord(&parsed);
                                    if !hold_keys.is_empty() {
                                        events.push(EngineEvent::SendKeysDown(hold_keys.clone()));
                                        let repeat_down = tap_keys.is_empty()
                                            && hold_keys.iter().all(|(vk, _)| !win_input::is_modifier_vk(*vk));
                                        self.held_hotkeys.insert(
                                            mapping.button,
                                            (hold_keys, repeat_down, now, now),
                                        );
                                    }
                                    if !tap_keys.is_empty() {
                                        events.push(EngineEvent::SendKeysTap(tap_keys));
                                    }
                                }
                            } else if let Some((held, _, _, _)) = self.held_hotkeys.remove(&mapping.button) {
                                if !held.is_empty() {
                                    events.push(EngineEvent::SendKeysUp(held));
                                }
                            }
                        }
                        BindingTarget::Action {
                            action:
                                action @ ActionConfig::HotkeySystem {
                                    mode: HotkeySystemMode::Macro,
                                    macro_repeat_mode: MacroRepeatMode::WhileHolding,
                                    ..
                                },
                        } => {
                            if is_down {
                                self.held_macro_buttons.insert(mapping.button);
                                events.push(EngineEvent::StartHeldMacro {
                                    button: mapping.button,
                                    action: action.clone(),
                                });
                            } else if self.held_macro_buttons.remove(&mapping.button) {
                                events.push(EngineEvent::StopHeldMacro(mapping.button));
                            }
                        }
                        target => {
                            if is_down {
                                if is_repeatable_target(target) {
                                    self.button_hold_timers.insert(mapping.button, (now, now));
                                }
                                events.push(EngineEvent::RunBindingAction(target.clone()));
                            }
                        }
                    }
                }
            }
            RuntimeMode::GamePausedManual | RuntimeMode::GamePausedAuto => {}
        }

        self.prev_buttons = curr;
        events
    }
}

#[cfg(target_os = "windows")]
fn normalize_thumb(val: i16) -> f32 {
    if val >= 0 {
        (val as f32) / 32767.0
    } else {
        (val as f32) / 32768.0
    }
}

#[cfg(target_os = "windows")]
fn decode_xinput_gamepad(index: u32, gp: &XINPUT_GAMEPAD) -> GamepadSnapshot {
    let w = gp.wButtons;
    let mut buttons = Vec::with_capacity(12);
    let check = |mask: windows::Win32::UI::Input::XboxController::XINPUT_GAMEPAD_BUTTON_FLAGS| {
        (w.0 & mask.0) != 0
    };
    if check(XINPUT_GAMEPAD_A) {
        buttons.push(GamepadButton::A);
    }
    if check(XINPUT_GAMEPAD_B) {
        buttons.push(GamepadButton::B);
    }
    if check(XINPUT_GAMEPAD_X) {
        buttons.push(GamepadButton::X);
    }
    if check(XINPUT_GAMEPAD_Y) {
        buttons.push(GamepadButton::Y);
    }
    if check(XINPUT_GAMEPAD_LEFT_SHOULDER) {
        buttons.push(GamepadButton::Lb);
    }
    if check(XINPUT_GAMEPAD_RIGHT_SHOULDER) {
        buttons.push(GamepadButton::Rb);
    }
    if check(XINPUT_GAMEPAD_START) {
        buttons.push(GamepadButton::Start);
    }
    if check(XINPUT_GAMEPAD_BACK) {
        buttons.push(GamepadButton::Back);
    }
    if check(XINPUT_GAMEPAD_LEFT_THUMB) {
        buttons.push(GamepadButton::L3);
    }
    if check(XINPUT_GAMEPAD_RIGHT_THUMB) {
        buttons.push(GamepadButton::R3);
    }
    if check(XINPUT_GAMEPAD_DPAD_UP) {
        buttons.push(GamepadButton::DpadUp);
    }
    if check(XINPUT_GAMEPAD_DPAD_DOWN) {
        buttons.push(GamepadButton::DpadDown);
    }
    if check(XINPUT_GAMEPAD_DPAD_LEFT) {
        buttons.push(GamepadButton::DpadLeft);
    }
    if check(XINPUT_GAMEPAD_DPAD_RIGHT) {
        buttons.push(GamepadButton::DpadRight);
    }

    let lt = (gp.bLeftTrigger as f32) / 255.0;
    let rt = (gp.bRightTrigger as f32) / 255.0;
    if lt > 0.35 {
        buttons.push(GamepadButton::Lt);
    }
    if rt > 0.35 {
        buttons.push(GamepadButton::Rt);
    }

    GamepadSnapshot {
        connected: true,
        controller_index: Some(index),
        left_x: normalize_thumb(gp.sThumbLX),
        left_y: normalize_thumb(gp.sThumbLY),
        right_x: normalize_thumb(gp.sThumbRX),
        right_y: normalize_thumb(gp.sThumbRY),
        lt,
        rt,
        buttons,
    }
}

#[cfg(target_os = "windows")]
pub fn poll_xinput_active(preferred: Option<u32>) -> GamepadSnapshot {
    let mut order = Vec::with_capacity(4);
    if let Some(p) = preferred {
        if p < 4 {
            order.push(p);
        }
    }
    for i in 0..4 {
        if !order.contains(&i) {
            order.push(i);
        }
    }
    for idx in order {
        let mut state = XINPUT_STATE::default();
        let res = unsafe { XInputGetState(idx, &mut state) };
        if res == 0 {
            return decode_xinput_gamepad(idx, &state.Gamepad);
        }
    }
    GamepadSnapshot::default()
}

#[cfg(not(target_os = "windows"))]
pub fn poll_xinput_active(_preferred: Option<u32>) -> GamepadSnapshot {
    GamepadSnapshot::default()
}

#[cfg(target_os = "windows")]
pub fn pulse_rumble(controller_index: u32, left: u16, right: u16, duration_ms: u64) {
    std::thread::spawn(move || {
        let vib = XINPUT_VIBRATION {
            wLeftMotorSpeed: left,
            wRightMotorSpeed: right,
        };
        unsafe {
            let _ = XInputSetState(controller_index, &vib);
        }
        std::thread::sleep(Duration::from_millis(duration_ms.min(500)));
        let stop = XINPUT_VIBRATION {
            wLeftMotorSpeed: 0,
            wRightMotorSpeed: 0,
        };
        unsafe {
            let _ = XInputSetState(controller_index, &stop);
        }
    });
}

#[cfg(not(target_os = "windows"))]
pub fn pulse_rumble(_controller_index: u32, _left: u16, _right: u16, _duration_ms: u64) {}

pub struct SharedEngineState {
    pub machine: Mutex<InputStateMachine>,
    pub latest_snapshot: Mutex<GamepadSnapshot>,
    pub telemetry_enabled: AtomicBool,
}

impl SharedEngineState {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            machine: Mutex::new(InputStateMachine::new()),
            latest_snapshot: Mutex::new(GamepadSnapshot::default()),
            telemetry_enabled: AtomicBool::new(false),
        })
    }

    pub fn status(&self) -> RuntimeStatus {
        let m = self.machine.lock().unwrap();
        let snap = self.latest_snapshot.lock().unwrap();
        RuntimeStatus {
            mode: m.mode,
            connected: snap.connected,
            controller_index: snap.controller_index,
            wheel: m.wheel_state(),
            keyboard: m.keyboard_state(),
            volume: m.volume_state(),
        }
    }
}

pub fn spawn_polling_loop<F, T>(
    config_state: Arc<Mutex<AppConfig>>,
    engine_state: Arc<SharedEngineState>,
    on_events: F,
    on_telemetry: T,
) where
    F: Fn(Vec<EngineEvent>, Option<u32>) + Send + 'static,
    T: Fn(GamepadSnapshot) + Send + 'static,
{
    std::thread::spawn(move || {
        let mut preferred_idx: Option<u32> = None;
        let mut last_fullscreen_check = Instant::now();
        let mut last_telemetry_emit = Instant::now();
        let mut was_connected = false;

        loop {
            let snap = poll_xinput_active(preferred_idx);
            preferred_idx = snap.controller_index;

            {
                let mut latest = engine_state.latest_snapshot.lock().unwrap();
                *latest = snap.clone();
            }

            let cfg = config_state.lock().unwrap().clone();
            let mut batch = Vec::new();

            if snap.connected != was_connected {
                was_connected = snap.connected;
                let msg = if snap.connected {
                    format!(
                        "Controller #{} (XInput) terhubung",
                        snap.controller_index.unwrap_or(0) + 1
                    )
                } else {
                    "Controller terputus".to_string()
                };
                let mode = engine_state.machine.lock().unwrap().mode;
                batch.push(EngineEvent::ModeChanged { mode, reason: msg });
            }

            if snap.connected {
                let mut machine = engine_state.machine.lock().unwrap();
                batch.extend(machine.process_frame(&snap, &cfg, true));
            }

            // Fullscreen auto-pause check every 600ms
            if last_fullscreen_check.elapsed() >= Duration::from_millis(600) {
                last_fullscreen_check = Instant::now();
                let fs = win_input::is_foreground_fullscreen();
                let mut machine = engine_state.machine.lock().unwrap();
                batch.extend(machine.update_auto_pause(fs, &cfg));
            }

            if !batch.is_empty() {
                on_events(batch, snap.controller_index);
            }

            if engine_state.telemetry_enabled.load(Ordering::Relaxed)
                && last_telemetry_emit.elapsed() >= Duration::from_millis(33)
            {
                last_telemetry_emit = Instant::now();
                on_telemetry(snap);
            }

            // Sleep ~8ms (120Hz) when connected, 250ms when idle/disconnected to keep CPU near 0%
            if was_connected {
                std::thread::sleep(Duration::from_millis(8));
            } else {
                std::thread::sleep(Duration::from_millis(250));
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::default_config;

    #[test]
    fn deadzone_and_curve_behavior() {
        assert_eq!(apply_stick_curve(0.10, 0.05, 0.18, 2.0), (0.0, 0.0));
        let (x, y) = apply_stick_curve(1.0, 0.0, 0.18, 2.0);
        assert!((x - 1.0).abs() < 0.001);
        assert!(y.abs() < 0.001);
        // Halfway deflection should be softer than linear due to quadratic curve
        let (hx, _) = apply_stick_curve(0.59, 0.0, 0.18, 2.0);
        assert!(hx > 0.20 && hx < 0.30);
    }

    #[test]
    fn eight_way_dpad_and_stick_mapping() {
        assert_eq!(dpad_to_slice(true, false, false, false), Some(0)); // N
        assert_eq!(dpad_to_slice(true, true, false, false), Some(1)); // NE
        assert_eq!(dpad_to_slice(false, true, false, false), Some(2)); // E
        assert_eq!(dpad_to_slice(false, false, true, false), Some(4)); // S
        assert_eq!(dpad_to_slice(true, false, false, true), Some(7)); // NW

        assert_eq!(stick_to_slice(0.0, 1.0, 0.4).map(|v| v.0), Some(0)); // N
        assert_eq!(stick_to_slice(1.0, 0.0, 0.4).map(|v| v.0), Some(2)); // E
        assert_eq!(stick_to_slice(0.0, -1.0, 0.4).map(|v| v.0), Some(4)); // S
        assert_eq!(stick_to_slice(-1.0, 0.0, 0.4).map(|v| v.0), Some(6)); // W
        assert_eq!(stick_to_slice(0.1, 0.1, 0.4), None);
    }

    #[test]
    fn toggle_mode_open_navigate_and_execute() {
        let mut cfg = default_config();
        cfg.wheel.trigger_mode = WheelTriggerMode::Toggle;
        let mut sm = InputStateMachine::new();

        // Press Start -> opens wheel
        let mut snap = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::Start],
            ..Default::default()
        };
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::WheelOpen);
        assert!(evs.iter().any(|e| matches!(e, EngineEvent::WheelChanged(w) if w.open)));

        // Release Start, press DpadRight -> selects slot 2 (East), RB -> category 1
        snap.buttons = vec![GamepadButton::DpadRight, GamepadButton::Rb];
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_slot, Some(2));
        assert_eq!(sm.category_index, 1);

        // Press A -> closes wheel and executes slot 2 of category 1
        snap.buttons = vec![GamepadButton::A];
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::Desktop);
        assert!(evs.contains(&EngineEvent::ExecuteWheelSlot {
            category_index: 1,
            slot_index: 2,
            sub_slot_index: None,
        }));
    }

    #[test]
    fn hold_release_mode_executes_on_trigger_release() {
        let mut cfg = default_config();
        cfg.wheel.trigger_mode = WheelTriggerMode::HoldRelease;
        let mut sm = InputStateMachine::new();

        // Hold Start
        let mut snap = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::Start],
            ..Default::default()
        };
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::WheelOpen);

        // Point Left Stick South (slot 4) while still holding Start
        snap.left_x = 0.0;
        snap.left_y = -0.95;
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_slot, Some(4));

        // Release Start -> executes slot 4 immediately
        snap.buttons.clear();
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::Desktop);
        assert!(evs.contains(&EngineEvent::ExecuteWheelSlot {
            category_index: 0,
            slot_index: 4,
            sub_slot_index: None,
        }));
    }

    #[test]
    fn game_mode_chord_pauses_and_resumes_cleanly() {
        let cfg = default_config();
        let mut sm = InputStateMachine::new();

        let chord_snap = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::Back, GamepadButton::Start],
            ..Default::default()
        };
        let evs = sm.process_frame(&chord_snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::GamePausedManual);
        assert!(evs.iter().any(|e| matches!(
            e,
            EngineEvent::ModeChanged {
                mode: RuntimeMode::GamePausedManual,
                ..
            }
        )));

        // Release chord
        let empty = GamepadSnapshot {
            connected: true,
            ..Default::default()
        };
        let _ = sm.process_frame(&empty, &cfg, false);

        // Pressing Start alone while paused does NOT open wheel
        let start_only = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::Start],
            ..Default::default()
        };
        let _ = sm.process_frame(&start_only, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::GamePausedManual);

        // Press chord again -> resumes Desktop
        let _ = sm.process_frame(&chord_snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::Desktop);
    }

    #[test]
    fn console_keyboard_mode_navigates_types_and_closes() {
        let cfg = default_config();
        let mut sm = InputStateMachine::new();

        // L3 opens Console Virtual Keyboard by default
        let mut snap = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::L3],
            ..Default::default()
        };
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::KeyboardOpen);
        assert!(evs
            .iter()
            .any(|e| matches!(e, EngineEvent::KeyboardChanged(k) if k.open)));

        // Release L3, move right via D-Pad, then press A to type
        snap.buttons = vec![GamepadButton::DpadRight];
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.keyboard.col, 5);

        snap.buttons = vec![GamepadButton::A];
        let evs = sm.process_frame(&snap, &cfg, false);
        assert!(evs
            .iter()
            .any(|e| matches!(e, EngineEvent::KeyboardType(KeyboardOutput::Text(_)))));

        // Press B -> closes keyboard back to Desktop without leaking MouseRight
        snap.buttons = vec![GamepadButton::B];
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::Desktop);
        assert!(!sm.held_mouse_right);

        // Releasing B on Desktop must NOT trigger a stray right-click release
        snap.buttons.clear();
        let _ = sm.process_frame(&snap, &cfg, false);
        assert!(!sm.held_mouse_right);
    }

    #[test]
    fn hold_release_centered_stick_cancels_without_executing() {
        let mut cfg = default_config();
        cfg.wheel.trigger_mode = WheelTriggerMode::HoldRelease;
        let mut sm = InputStateMachine::new();

        // Hold Start without moving stick
        let mut snap = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::Start],
            ..Default::default()
        };
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::WheelOpen);
        assert_eq!(sm.selected_slot, None);

        // Release Start while still centered -> cancels, executes NOTHING!
        snap.buttons.clear();
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::Desktop);
        assert!(!evs.iter().any(|e| matches!(e, EngineEvent::ExecuteWheelSlot { .. })));

        // Open again, move stick North (selects slot 0), then return stick to center before release -> cancels!
        snap.buttons = vec![GamepadButton::Start];
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.left_y = 0.9;
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_slot, Some(0));

        snap.left_y = 0.0;
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_slot, None);

        snap.buttons.clear();
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::Desktop);
        assert!(!evs.iter().any(|e| matches!(e, EngineEvent::ExecuteWheelSlot { .. })));
    }

    #[test]
    fn volume_dial_right_stick_adjusts_and_closes_cleanly() {
        let cfg = default_config();
        let mut sm = InputStateMachine::new();
        let _ = sm.open_volume_dial(&cfg, 40, false);
        assert_eq!(sm.mode, RuntimeMode::VolumeDialOpen);

        let mut snap = GamepadSnapshot {
            connected: true,
            right_y: 1.0, // full tilt up -> increases volume
            ..Default::default()
        };
        let evs = sm.process_frame(&snap, &cfg, false);
        assert!(evs.iter().any(|e| matches!(e, EngineEvent::SetVolumePercent(v) if *v > 40)));

        // Left Stick also adjusts volume smoothly
        let after_right = sm.last_applied_volume;
        snap.right_y = 0.0;
        snap.left_y = -1.0; // full tilt down -> decreases volume
        let evs_left = sm.process_frame(&snap, &cfg, false);
        assert!(evs_left.iter().any(|e| matches!(e, EngineEvent::SetVolumePercent(v) if *v < after_right)));

        // Press B -> closes cleanly without leaking MouseRight
        snap.left_y = 0.0;
        snap.buttons = vec![GamepadButton::B];
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::Desktop);
        assert!(!sm.held_mouse_right);
    }

    #[test]
    fn desktop_button_hold_to_repeat_fires_for_volume_triggers() {
        let mut cfg = default_config();
        for m in &mut cfg.bindings.mappings {
            if m.button == GamepadButton::Rt {
                m.target = BindingTarget::System {
                    command: SystemCommand::VolumeUp,
                };
            }
        }
        let mut sm = InputStateMachine::new();
        let snap = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::Rt],
            ..Default::default()
        };
        let t0 = Instant::now();
        // Initial press fires once
        let ev0 = sm.process_frame_at(&snap, &cfg, false, t0);
        assert_eq!(ev0.len(), 1);
        // 100ms later (before 260ms hold threshold) -> no repeat yet
        let ev1 = sm.process_frame_at(&snap, &cfg, false, t0 + Duration::from_millis(100));
        assert!(ev1.is_empty());
        // 300ms later -> auto-repeat fires!
        let ev2 = sm.process_frame_at(&snap, &cfg, false, t0 + Duration::from_millis(300));
        assert_eq!(ev2.len(), 1);
        // 70ms later -> fires again!
        let ev3 = sm.process_frame_at(&snap, &cfg, false, t0 + Duration::from_millis(370));
        assert_eq!(ev3.len(), 1);
    }

    #[test]
    fn wheel_stick_mode_supports_left_right_and_both() {
        let mut cfg = default_config();
        cfg.wheel.trigger_mode = WheelTriggerMode::Toggle;
        let mut sm = InputStateMachine::new();
        let _ = sm.open_wheel(&cfg);

        // Right-only mode: Left stick ignored, Right stick selects East (slot 2)
        cfg.wheel.stick_mode = WheelStickMode::Right;
        let mut snap = GamepadSnapshot {
            connected: true,
            left_x: -0.95,
            right_x: 0.0,
            ..Default::default()
        };
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_slot, Some(0)); // untouched by left stick

        snap.right_x = 0.95;
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_slot, Some(2)); // East from right stick

        // Left-only mode: Right stick ignored, Left stick selects West (slot 6)
        cfg.wheel.stick_mode = WheelStickMode::Left;
        snap.left_x = 0.0;
        snap.right_y = -0.95;
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_slot, Some(2)); // untouched by right stick

        snap.left_x = -0.95;
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_slot, Some(6)); // West from left stick

        // Both mode: Right stick South overrides centered Left stick
        cfg.wheel.stick_mode = WheelStickMode::Both;
        snap.left_x = 0.0;
        snap.right_x = 0.0;
        snap.right_y = -0.95;
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_slot, Some(4)); // South from right stick
    }

    #[test]
    fn custom_radial_wheel_trigger_button_rb_works_in_toggle_and_hold_modes() {
        let mut cfg = default_config();
        cfg.wheel.trigger_button = GamepadButton::Rb;
        cfg.wheel.trigger_mode = WheelTriggerMode::HoldRelease;
        let mut sm = InputStateMachine::new();

        // Hold RB -> opens wheel without running RB's desktop hotkey or switching category
        let mut snap = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::Rb],
            ..Default::default()
        };
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::WheelOpen);
        assert_eq!(sm.category_index, 0);
        assert!(!evs.iter().any(|e| matches!(e, EngineEvent::RunBindingAction(_))));

        // Tilt Right Stick North -> selects slot 0 while holding RB
        snap.right_y = 0.95;
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_slot, Some(0));

        // Release RB -> closes wheel and executes slot 0
        snap.buttons.clear();
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::Desktop);
        assert!(evs.contains(&EngineEvent::ExecuteWheelSlot {
            category_index: 0,
            slot_index: 0,
            sub_slot_index: None,
        }));
    }

    #[test]
    fn hold_release_mouse_selection_survives_centered_stick_and_tab_cycles_categories() {
        let mut cfg = default_config();
        cfg.wheel.trigger_mode = WheelTriggerMode::HoldRelease;
        let mut sm = InputStateMachine::new();
        let _ = sm.open_wheel(&cfg);
        assert_eq!(sm.selected_slot, None);

        // Simulate mouse hovering slot 2 while controller stick rests at center (0, 0)
        sm.selected_slot = Some(2);
        sm.stick_engaged_in_wheel = false;
        let idle_snap = GamepadSnapshot {
            connected: true,
            ..Default::default()
        };
        let _ = sm.process_frame(&idle_snap, &cfg, false);
        assert_eq!(sm.selected_slot, Some(2));

        // Tilting analog stick engages stick tracking, and returning to center still cancels cleanly
        let tilted = GamepadSnapshot {
            connected: true,
            right_y: -0.95,
            ..Default::default()
        };
        let _ = sm.process_frame(&tilted, &cfg, false);
        assert_eq!(sm.selected_slot, Some(4));
        assert!(sm.stick_engaged_in_wheel);

        let _ = sm.process_frame(&idle_snap, &cfg, false);
        assert_eq!(sm.selected_slot, None);
        assert!(!sm.stick_engaged_in_wheel);

        // Tab / Shift+Tab category cycling wraps cleanly across categories
        let cat_count = cfg.wheel.categories.len();
        assert!(cat_count >= 2);
        let _ = sm.cycle_wheel_category(1, &cfg);
        assert_eq!(sm.category_index, 1);
        let _ = sm.cycle_wheel_category(-1, &cfg);
        assert_eq!(sm.category_index, 0);
        let _ = sm.cycle_wheel_category(-1, &cfg);
        assert_eq!(sm.category_index, cat_count - 1);
    }

    #[test]
    fn confirm_before_run_category_prevents_accidental_launch_in_hold_release() {
        let mut cfg = default_config();
        cfg.wheel.trigger_mode = WheelTriggerMode::HoldRelease;
        cfg.wheel.categories[0].confirm_before_run = true;
        let mut sm = InputStateMachine::new();

        // Hold Start -> open wheel, tilt North (slot 0), release Start -> enters pending_confirm instead of running!
        let mut snap = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::Start],
            ..Default::default()
        };
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.left_y = 0.95;
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_slot, Some(0));

        snap.buttons.clear();
        snap.left_y = 0.0;
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::WheelOpen);
        assert_eq!(sm.pending_confirm, Some(0));
        assert!(!evs.iter().any(|e| matches!(e, EngineEvent::ExecuteWheelSlot { .. })));

        // Press B -> cancels cleanly without executing
        snap.buttons = vec![GamepadButton::B];
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::Desktop);
        assert_eq!(sm.pending_confirm, None);
        assert!(!evs.iter().any(|e| matches!(e, EngineEvent::ExecuteWheelSlot { .. })));

        // Release B, repeat flow, then press A to confirm -> executes slot 0!
        snap.buttons.clear();
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.buttons = vec![GamepadButton::Start];
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.left_y = 0.95;
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.buttons.clear();
        snap.left_y = 0.0;
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.pending_confirm, Some(0));

        snap.buttons = vec![GamepadButton::A];
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::Desktop);
        assert_eq!(sm.pending_confirm, None);
        assert!(evs.contains(&EngineEvent::ExecuteWheelSlot {
            category_index: 0,
            slot_index: 0,
            sub_slot_index: None,
        }));
    }

    #[test]
    fn hold_key_supports_zoom_space_push_to_talk_and_alt_tab_switcher() {
        let mut cfg = default_config();
        for m in &mut cfg.bindings.mappings {
            if m.button == GamepadButton::X {
                m.target = BindingTarget::Hotkey {
                    keys: "Space".to_string(),
                    hold_key: true,
                };
            } else if m.button == GamepadButton::Lb {
                m.target = BindingTarget::Hotkey {
                    keys: "Alt+Tab".to_string(),
                    hold_key: true,
                };
            }
        }
        let mut sm = InputStateMachine::new();
        let t0 = Instant::now();

        // 1) Hold X (Space) -> sends Space DOWN only (no UP), then key-repeat DOWN after 250ms, then UP on release
        let hold_x = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::X],
            ..Default::default()
        };
        let ev0 = sm.process_frame_at(&hold_x, &cfg, false, t0);
        assert!(ev0.contains(&EngineEvent::SendKeysDown(vec![(0x20, false)])));
        assert!(!ev0.iter().any(|e| matches!(e, EngineEvent::SendKeysUp(_))));

        let ev_rep = sm.process_frame_at(&hold_x, &cfg, false, t0 + Duration::from_millis(280));
        assert!(ev_rep.contains(&EngineEvent::SendKeysDown(vec![(0x20, false)])));
        assert!(!ev_rep.iter().any(|e| matches!(e, EngineEvent::SendKeysUp(_))));

        let empty = GamepadSnapshot {
            connected: true,
            ..Default::default()
        };
        let ev_rel = sm.process_frame_at(&empty, &cfg, false, t0 + Duration::from_millis(400));
        assert!(ev_rel.contains(&EngineEvent::SendKeysUp(vec![(0x20, false)])));

        // 2) Hold LB (Alt+Tab) -> holds Alt DOWN while tapping Tab once, then releases Alt on release!
        let hold_lb = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::Lb],
            ..Default::default()
        };
        let ev_lb = sm.process_frame_at(&hold_lb, &cfg, false, t0 + Duration::from_millis(500));
        assert!(ev_lb.contains(&EngineEvent::SendKeysDown(vec![(0xA4, false)])));
        assert!(ev_lb.contains(&EngineEvent::SendKeysTap(vec![(0x09, false)])));
        assert!(!ev_lb.iter().any(|e| matches!(e, EngineEvent::SendKeysUp(_))));

        // Still holding LB -> must NOT spam Tab or Alt repeats
        let ev_lb_hold = sm.process_frame_at(&hold_lb, &cfg, false, t0 + Duration::from_millis(900));
        assert!(ev_lb_hold.is_empty());

        // Release LB -> sends Alt UP!
        let ev_lb_rel = sm.process_frame_at(&empty, &cfg, false, t0 + Duration::from_millis(950));
        assert!(ev_lb_rel.contains(&EngineEvent::SendKeysUp(vec![(0xA4, false)])));
    }

    #[test]
    fn group_slot_hold_release_enters_outer_ring_navigates_and_respects_confirm() {
        let mut cfg = default_config();
        cfg.wheel.trigger_mode = WheelTriggerMode::HoldRelease;
        let p0 = cfg.presets[0].id.clone();
        let p1 = cfg.presets[1].id.clone();
        let p2 = cfg.presets[2].id.clone();
        cfg.wheel.categories[0].slots[0] = Some(crate::config::WheelSlot {
            id: "slot-group".to_string(),
            label: "Grup Kerja".to_string(),
            subtitle: "3 item".to_string(),
            icon: "FolderOpen".to_string(),
            custom_icon_data_url: None,
            preset_id: None,
            action: ActionConfig::Group {
                items: vec![p0, p1, p2],
                confirm_before_run: true,
            },
        });

        let mut sm = InputStateMachine::new();

        // 1) Hold Start, tilt North (slot 0 Group), release Start -> enters Outer Ring WITHOUT confirming!
        let mut snap = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::Start],
            ..Default::default()
        };
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.left_y = 0.95;
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.buttons.clear();
        snap.left_y = 0.0;
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::WheelOpen);
        assert_eq!(sm.active_group_slot, Some(0));
        assert_eq!(sm.selected_sub_slot, Some(0));
        assert_eq!(sm.pending_confirm, None);
        assert!(!evs.iter().any(|e| matches!(e, EngineEvent::ExecuteWheelSlot { .. })));

        // 2) Step D-Pad Right -> selects outer sub-slot 1; press B -> steps back to main wheel!
        snap.buttons = vec![GamepadButton::DpadRight];
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_sub_slot, Some(1));

        snap.buttons = vec![GamepadButton::B];
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::WheelOpen);
        assert_eq!(sm.active_group_slot, None);
        assert_eq!(sm.selected_sub_slot, None);

        // 3) Re-enter Group via A, step to sub-slot 2, press A -> enters confirm prompt (group confirm_before_run=true)
        snap.buttons.clear();
        let _ = sm.process_frame(&snap, &cfg, false);
        sm.selected_slot = Some(0);
        snap.buttons = vec![GamepadButton::A];
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.active_group_slot, Some(0));

        snap.buttons.clear();
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.buttons = vec![GamepadButton::DpadRight];
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.buttons.clear();
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.buttons = vec![GamepadButton::DpadRight];
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_sub_slot, Some(2));

        snap.buttons = vec![GamepadButton::A];
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.pending_confirm, Some(0));
        assert_eq!(sm.pending_confirm_sub, Some(2));
        assert!(!evs.iter().any(|e| matches!(e, EngineEvent::ExecuteWheelSlot { .. })));

        // 4) Press A again -> confirms and executes sub-slot 2!
        snap.buttons.clear();
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.buttons = vec![GamepadButton::A];
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::Desktop);
        assert!(evs.contains(&EngineEvent::ExecuteWheelSlot {
            category_index: 0,
            slot_index: 0,
            sub_slot_index: Some(2),
        }));
    }

    #[test]
    fn active_windows_slot_enters_outer_ring_and_selects_with_gamepad() {
        let mut cfg = default_config();
        cfg.wheel.trigger_mode = WheelTriggerMode::HoldRelease;
        cfg.wheel.categories[0].slots[0] = Some(crate::config::WheelSlot {
            id: "slot-active-win".to_string(),
            preset_id: Some("preset-active-windows".to_string()),
            label: "Active Windows".to_string(),
            subtitle: "Switch open windows".to_string(),
            icon: "LayoutGrid".to_string(),
            custom_icon_data_url: None,
            action: ActionConfig::Internal {
                command: InternalCommand::OpenActiveWindows,
            },
        });

        let mut sm = InputStateMachine::new();
        sm.active_windows_hwnds = (1001..1016).collect(); // 15 windows (full 360° circle)

        // Hold Start, tilt North to Active Windows, release Start -> enters orbital ring
        let mut snap = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::Start],
            ..Default::default()
        };
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.left_y = 0.95;
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.buttons.clear();
        snap.left_y = 0.0;
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::WheelOpen);
        assert_eq!(sm.active_group_slot, Some(0));
        assert_eq!(sm.selected_sub_slot, Some(0));
        assert!(!evs.iter().any(|e| matches!(e, EngineEvent::ExecuteWheelSlot { .. })));

        // Step D-pad Right twice -> index 2, press A -> executes immediately without confirm prompt
        snap.buttons = vec![GamepadButton::DpadRight];
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.buttons.clear();
        let _ = sm.process_frame(&snap, &cfg, false);
        snap.buttons = vec![GamepadButton::DpadRight];
        let _ = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.selected_sub_slot, Some(2));

        snap.buttons = vec![GamepadButton::A];
        let evs = sm.process_frame(&snap, &cfg, false);
        assert_eq!(sm.mode, RuntimeMode::Desktop);
        assert!(evs.contains(&EngineEvent::ExecuteWheelSlot {
            category_index: 0,
            slot_index: 0,
            sub_slot_index: Some(2),
        }));

        // Full 360° angle mapping covers all 15 slots including the far side (South = 180°)
        assert!(outer_slice_from_angle(180.0, 0, 8, 15).is_some());
    }

    #[test]
    fn auto_and_fixed_slot_counts_map_stick_and_resolve_visual_slots() {
        let mut cfg = default_config();
        // Leave only 4 filled slots at raw indices 0, 1, 4, 6 with Auto-Fit (slot_count = None)
        cfg.wheel.categories[0].slot_count = None;
        cfg.wheel.categories[0].slots[2] = None;
        cfg.wheel.categories[0].slots[3] = None;
        cfg.wheel.categories[0].slots[5] = None;
        cfg.wheel.categories[0].slots[7] = None;

        assert_eq!(cfg.wheel.categories[0].effective_slice_count(), 4);
        let expected_south_label = cfg.wheel.categories[0].slots[4].as_ref().unwrap().label.clone();
        assert_eq!(
            cfg.wheel.categories[0].resolve_visual_slot(2).unwrap().label,
            expected_south_label
        );

        // Tilt stick East (90 deg) on a 4-slice Auto wheel -> visual slice 1 (not 2!)
        let (east_slice, _) = stick_to_slice_n(0.95, 0.0, 0.42, 4).unwrap();
        assert_eq!(east_slice, 1);

        // Fixed 6 -> always 6 slices
        cfg.wheel.categories[0].slot_count = Some(6);
        assert_eq!(cfg.wheel.categories[0].effective_slice_count(), 6);
        assert!(cfg.wheel.categories[0].resolve_visual_slot(2).is_none());
    }

    #[test]
    fn while_holding_macro_emits_start_and_stop() {
        use crate::config::{MacroMouseButton, MacroStep};
        let mut cfg = default_config();
        let macro_action = ActionConfig::HotkeySystem {
            mode: HotkeySystemMode::Macro,
            keys: String::new(),
            system_command: None,
            macro_steps: vec![MacroStep::MouseClick {
                button: MacroMouseButton::Left,
                x: None,
                y: None,
            }],
            macro_delay_ms: 40,
            macro_repeat_mode: MacroRepeatMode::WhileHolding,
        };
        for m in &mut cfg.bindings.mappings {
            if m.button == GamepadButton::X {
                m.target = BindingTarget::Action {
                    action: macro_action.clone(),
                };
            }
        }
        let mut sm = InputStateMachine::new();
        let mut snap = GamepadSnapshot {
            connected: true,
            buttons: vec![GamepadButton::X],
            ..Default::default()
        };
        let ev_down = sm.process_frame(&snap, &cfg, false);
        assert!(ev_down.iter().any(|e| matches!(
            e,
            EngineEvent::StartHeldMacro {
                button: GamepadButton::X,
                ..
            }
        )));

        snap.buttons.clear();
        let ev_up = sm.process_frame(&snap, &cfg, false);
        assert!(ev_up
            .iter()
            .any(|e| matches!(e, EngineEvent::StopHeldMacro(GamepadButton::X))));
    }

    #[test]
    fn button_combos_preempt_occupied_buttons_and_preserve_single_tap() {
        use crate::config::ButtonCombo;
        let mut cfg = default_config();
        // Default: RB = TaskView, X = BrowserBack, LT = PrecisionSlow, RT = SpeedBoost
        cfg.bindings.combos = vec![
            ButtonCombo {
                id: "combo-rb-x".to_string(),
                modifier: GamepadButton::Rb,
                button: GamepadButton::X,
                target: BindingTarget::System {
                    command: SystemCommand::ShowDesktop,
                },
            },
            ButtonCombo {
                id: "combo-lt-rt".to_string(),
                modifier: GamepadButton::Lt,
                button: GamepadButton::Rt,
                target: BindingTarget::Hotkey {
                    keys: "Win+Shift+S".to_string(),
                    hold_key: false,
                },
            },
        ];

        let mut sm = InputStateMachine::new();

        // 1) Quick tap of RB alone -> defers on press, fires TaskView cleanly on release!
        let ev_rb_down = sm.process_frame(
            &GamepadSnapshot {
                connected: true,
                buttons: vec![GamepadButton::Rb],
                ..Default::default()
            },
            &cfg,
            false,
        );
        assert!(ev_rb_down.is_empty());

        let ev_rb_up = sm.process_frame(
            &GamepadSnapshot {
                connected: true,
                buttons: vec![],
                ..Default::default()
            },
            &cfg,
            false,
        );
        assert!(ev_rb_up.iter().any(|e| matches!(
            e,
            EngineEvent::RunBindingAction(BindingTarget::System {
                command: SystemCommand::TaskView
            })
        )));

        // 2) Hold RB then press X -> fires ShowDesktop combo, never fires TaskView or BrowserBack!
        let _ = sm.process_frame(
            &GamepadSnapshot {
                connected: true,
                buttons: vec![GamepadButton::Rb],
                ..Default::default()
            },
            &cfg,
            false,
        );
        let ev_combo = sm.process_frame(
            &GamepadSnapshot {
                connected: true,
                buttons: vec![GamepadButton::Rb, GamepadButton::X],
                ..Default::default()
            },
            &cfg,
            false,
        );
        assert!(ev_combo.iter().any(|e| matches!(
            e,
            EngineEvent::RunBindingAction(BindingTarget::System {
                command: SystemCommand::ShowDesktop
            })
        )));
        assert!(!ev_combo.iter().any(|e| matches!(
            e,
            EngineEvent::RunBindingAction(BindingTarget::System {
                command: SystemCommand::BrowserBack | SystemCommand::TaskView
            })
        )));

        // Releasing X while still holding RB, then pressing X again triggers the combo a 2nd time!
        let _ = sm.process_frame(
            &GamepadSnapshot {
                connected: true,
                buttons: vec![GamepadButton::Rb],
                ..Default::default()
            },
            &cfg,
            false,
        );
        let ev_combo_again = sm.process_frame(
            &GamepadSnapshot {
                connected: true,
                buttons: vec![GamepadButton::Rb, GamepadButton::X],
                ..Default::default()
            },
            &cfg,
            false,
        );
        assert!(ev_combo_again.iter().any(|e| matches!(
            e,
            EngineEvent::RunBindingAction(BindingTarget::System {
                command: SystemCommand::ShowDesktop
            })
        )));

        // Releasing both RB and X must NOT leak TaskView or BrowserBack!
        let ev_release_all = sm.process_frame(
            &GamepadSnapshot {
                connected: true,
                buttons: vec![],
                ..Default::default()
            },
            &cfg,
            false,
        );
        assert!(!ev_release_all.iter().any(|e| matches!(
            e,
            EngineEvent::RunBindingAction(_)
        )));

        // 3) Simultaneous LT + RT chord fires Win+Shift+S immediately
        let ev_lt_rt = sm.process_frame(
            &GamepadSnapshot {
                connected: true,
                buttons: vec![GamepadButton::Lt, GamepadButton::Rt],
                ..Default::default()
            },
            &cfg,
            false,
        );
        assert!(ev_lt_rt.iter().any(|e| matches!(
            e,
            EngineEvent::RunBindingAction(BindingTarget::Hotkey { keys, .. }) if keys == "Win+Shift+S"
        )));
    }
}
