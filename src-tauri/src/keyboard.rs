use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum KeyboardLayer {
    Lower,
    Upper,
    Symbols,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyboardOverlayState {
    pub open: bool,
    pub row: usize,
    pub col: usize,
    pub layer: KeyboardLayer,
    pub caps_lock: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KeyboardOutput {
    Text(String),
    Hotkey(String),
    Close,
}

pub const QUICK_CHIPS: [&str; 5] = [".com", "@gmail.com", "https://", "Paste", "Pilih Semua"];

pub const LOWER_ROWS: [[&str; 10]; 4] = [
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
    ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
    ["a", "s", "d", "f", "g", "h", "j", "k", "l", ";"],
    ["z", "x", "c", "v", "b", "n", "m", ",", ".", "/"],
];

pub const UPPER_ROWS: [[&str; 10]; 4] = [
    ["!", "@", "#", "$", "%", "^", "&", "*", "(", ")"],
    ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    ["A", "S", "D", "F", "G", "H", "J", "K", "L", ":"],
    ["Z", "X", "C", "V", "B", "N", "M", "<", ">", "?"],
];

pub const SYMBOL_ROWS: [[&str; 10]; 4] = [
    ["~", "`", "|", "\\", "[", "]", "{", "}", "-", "="],
    ["!", "@", "#", "$", "%", "^", "&", "*", "_", "+"],
    ["(", ")", "\"", "'", ":", ";", ",", ".", "?", "/"],
    ["@", "www.", ".co.id", ".go.id", ".com", ".org", " ", "Tab", "Esc", "Enter"],
];

const TOTAL_ROWS: usize = 5; // Row 0 = quick chips (5 cols), Rows 1..=4 = 10 cols each

pub fn row_len(row: usize) -> usize {
    if row == 0 {
        QUICK_CHIPS.len()
    } else {
        10
    }
}

pub fn key_at(layer: KeyboardLayer, row: usize, col: usize) -> &'static str {
    if row == 0 {
        return QUICK_CHIPS[col.min(QUICK_CHIPS.len() - 1)];
    }
    let r = (row - 1).min(3);
    let c = col.min(9);
    match layer {
        KeyboardLayer::Lower => LOWER_ROWS[r][c],
        KeyboardLayer::Upper => UPPER_ROWS[r][c],
        KeyboardLayer::Symbols => SYMBOL_ROWS[r][c],
    }
}

pub fn resolve_key_output(layer: KeyboardLayer, row: usize, col: usize) -> KeyboardOutput {
    let key = key_at(layer, row, col);
    if row == 0 {
        return match key {
            "Paste" => KeyboardOutput::Hotkey("Ctrl+V".to_string()),
            "Pilih Semua" => KeyboardOutput::Hotkey("Ctrl+A".to_string()),
            other => KeyboardOutput::Text(other.to_string()),
        };
    }
    match key {
        "Tab" => KeyboardOutput::Hotkey("Tab".to_string()),
        "Esc" => KeyboardOutput::Hotkey("Esc".to_string()),
        "Enter" => KeyboardOutput::Hotkey("Enter".to_string()),
        other => KeyboardOutput::Text(other.to_string()),
    }
}

/// Manages console-style D-Pad cursor & auto-repeat state for the Virtual Keyboard.
pub struct VirtualKeyboardController {
    pub row: usize,
    pub col: usize,
    pub layer: KeyboardLayer,
    pub caps_lock: bool,
    hold_dir: Option<(i32, i32)>,
    hold_started: Option<Instant>,
    last_repeat: Option<Instant>,
    backspace_started: Option<Instant>,
    last_backspace: Option<Instant>,
}

impl VirtualKeyboardController {
    pub fn new() -> Self {
        Self {
            row: 2, // 'a'..'l' middle row, 'g' center
            col: 4,
            layer: KeyboardLayer::Lower,
            caps_lock: false,
            hold_dir: None,
            hold_started: None,
            last_repeat: None,
            backspace_started: None,
            last_backspace: None,
        }
    }

    pub fn snapshot(&self, open: bool) -> KeyboardOverlayState {
        KeyboardOverlayState {
            open,
            row: self.row,
            col: self.col,
            layer: self.layer,
            caps_lock: self.caps_lock,
        }
    }

    pub fn reset_holds(&mut self) {
        self.hold_dir = None;
        self.hold_started = None;
        self.last_repeat = None;
        self.backspace_started = None;
        self.last_backspace = None;
    }

    pub fn move_cursor(&mut self, dr: i32, dc: i32) {
        if dr != 0 {
            let prev_len = row_len(self.row);
            let next_row = ((self.row as i32 + dr).rem_euclid(TOTAL_ROWS as i32)) as usize;
            let next_len = row_len(next_row);
            // Proportionally map column when moving between 5-chip row 0 and 10-key rows 1..4
            if prev_len != next_len {
                self.col = ((self.col * next_len) / prev_len).min(next_len - 1);
            }
            self.row = next_row;
        }
        if dc != 0 {
            let len = row_len(self.row) as i32;
            self.col = ((self.col as i32 + dc).rem_euclid(len)) as usize;
        }
    }

    /// Steps directional auto-repeat; returns true if the cursor moved on this tick.
    pub fn step_direction(&mut self, dr: i32, dc: i32, now: Instant) -> bool {
        if dr == 0 && dc == 0 {
            self.hold_dir = None;
            self.hold_started = None;
            self.last_repeat = None;
            return false;
        }
        let dir = (dr, dc);
        if self.hold_dir != Some(dir) {
            self.hold_dir = Some(dir);
            self.hold_started = Some(now);
            self.last_repeat = Some(now);
            self.move_cursor(dr, dc);
            return true;
        }
        if let (Some(started), Some(last)) = (self.hold_started, self.last_repeat) {
            if now.duration_since(started) >= Duration::from_millis(300)
                && now.duration_since(last) >= Duration::from_millis(75)
            {
                self.last_repeat = Some(now);
                self.move_cursor(dr, dc);
                return true;
            }
        }
        false
    }

    /// Steps Backspace (X button) auto-repeat; returns true when a backspace should fire.
    pub fn step_backspace(&mut self, held: bool, now: Instant) -> bool {
        if !held {
            self.backspace_started = None;
            self.last_backspace = None;
            return false;
        }
        if self.backspace_started.is_none() {
            self.backspace_started = Some(now);
            self.last_backspace = Some(now);
            return true;
        }
        if let (Some(started), Some(last)) = (self.backspace_started, self.last_backspace) {
            if now.duration_since(started) >= Duration::from_millis(320)
                && now.duration_since(last) >= Duration::from_millis(70)
            {
                self.last_backspace = Some(now);
                return true;
            }
        }
        false
    }

    pub fn toggle_shift(&mut self) {
        self.layer = match self.layer {
            KeyboardLayer::Lower => {
                self.caps_lock = true;
                KeyboardLayer::Upper
            }
            KeyboardLayer::Upper | KeyboardLayer::Symbols => {
                self.caps_lock = false;
                KeyboardLayer::Lower
            }
        };
    }

    pub fn toggle_symbols(&mut self) {
        self.caps_lock = false;
        self.layer = match self.layer {
            KeyboardLayer::Symbols => KeyboardLayer::Lower,
            _ => KeyboardLayer::Symbols,
        };
    }

    pub fn activate_selected(&mut self) -> KeyboardOutput {
        resolve_key_output(self.layer, self.row, self.col)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cursor_navigation_wraps_and_maps_chip_row() {
        let mut kb = VirtualKeyboardController::new();
        kb.row = 1;
        kb.col = 8; // '9'
        kb.move_cursor(-1, 0); // moves to row 0 (5 quick chips)
        assert_eq!(kb.row, 0);
        assert_eq!(kb.col, 4); // proportional index 4 ("Pilih Semua")
        assert_eq!(kb.activate_selected(), KeyboardOutput::Hotkey("Ctrl+A".to_string()));

        // Wrap horizontally on row 0
        kb.move_cursor(0, 1);
        assert_eq!(kb.col, 0);
        assert_eq!(kb.activate_selected(), KeyboardOutput::Text(".com".to_string()));
    }

    #[test]
    fn shift_and_symbol_layers_output_expected_keys() {
        let mut kb = VirtualKeyboardController::new();
        kb.row = 3;
        kb.col = 0; // 'a'
        assert_eq!(kb.activate_selected(), KeyboardOutput::Text("a".to_string()));
        kb.toggle_shift();
        assert_eq!(kb.activate_selected(), KeyboardOutput::Text("A".to_string()));
        kb.toggle_symbols();
        assert_eq!(kb.activate_selected(), KeyboardOutput::Text("(".to_string()));
    }
}
