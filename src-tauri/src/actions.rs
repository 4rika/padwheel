use crate::config::{
    ActionConfig, AppConfig, HotkeySystemMode, InternalCommand, MacroStep, RoutineStep,
};
use crate::web_runner;
use crate::win_input;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HudToastPayload {
    pub id: String,
    pub title: String,
    pub message: String,
    pub kind: String, // "info" | "success" | "warning" | "error"
}

pub enum InternalDispatch {
    None,
    Command(InternalCommand),
}

pub fn split_args(raw: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    for ch in raw.chars() {
        match ch {
            '"' => in_quotes = !in_quotes,
            c if c.is_whitespace() && !in_quotes => {
                if !current.is_empty() {
                    args.push(std::mem::take(&mut current));
                }
            }
            c => current.push(c),
        }
    }
    if !current.is_empty() {
        args.push(current);
    }
    args
}

/// Flattens a multi-action Routine into concrete preset actions while preventing infinite cycles.
pub fn resolve_routine_steps(
    steps: &[RoutineStep],
    cfg: &AppConfig,
    depth: u8,
    out: &mut Vec<(String, ActionConfig, u64)>,
) {
    if depth > 3 {
        return;
    }
    for step in steps {
        let Some(preset) = cfg.presets.iter().find(|p| p.id == step.preset_id) else {
            continue;
        };
        match &preset.action {
            ActionConfig::Routine { steps: nested } => {
                resolve_routine_steps(nested, cfg, depth + 1, out);
            }
            other => {
                out.push((
                    preset.label.clone(),
                    other.clone(),
                    step.delay_ms.clamp(0, 15_000),
                ));
            }
        }
    }
}

/// Sleeps in 25ms chunks while checking cancellation flag and Escape emergency abort.
/// Returns `true` if cancelled.
pub async fn cancellable_sleep(ms: u64, cancel: Option<&Arc<AtomicBool>>) -> bool {
    let mut remaining = ms;
    while remaining > 0 {
        if cancel.map(|c| c.load(Ordering::Relaxed)).unwrap_or(false)
            || win_input::is_escape_pressed()
        {
            return true;
        }
        let chunk = remaining.min(25);
        tokio::time::sleep(std::time::Duration::from_millis(chunk)).await;
        remaining -= chunk;
    }
    cancel.map(|c| c.load(Ordering::Relaxed)).unwrap_or(false) || win_input::is_escape_pressed()
}

/// Executes one pass of a Visual Macro (`macro_steps`), falling back to legacy semicolon-separated `keys`.
pub async fn execute_macro_pass<F>(
    steps: &[MacroStep],
    keys_fallback: &str,
    default_delay_ms: u64,
    cfg: &AppConfig,
    on_toast: &F,
    cancel: Option<&Arc<AtomicBool>>,
    depth: u8,
) -> Result<(), String>
where
    F: Fn(&str, &str, &str),
{
    if depth > 3 {
        return Ok(());
    }
    if steps.is_empty() {
        let trimmed = keys_fallback.trim();
        if trimmed.is_empty() {
            return Err("Langkah macro masih kosong".to_string());
        }
        return win_input::send_macro(trimmed);
    }

    let std_delay = default_delay_ms.clamp(0, 5_000);
    for (idx, step) in steps.iter().enumerate() {
        if cancel.map(|c| c.load(Ordering::Relaxed)).unwrap_or(false)
            || win_input::is_escape_pressed()
        {
            return Ok(());
        }
        match step {
            MacroStep::Key { keys } => {
                if !keys.trim().is_empty() {
                    win_input::send_hotkey(keys)?;
                }
            }
            MacroStep::MouseClick { button, x, y } => {
                win_input::send_mouse_click_at(*button, *x, *y);
            }
            MacroStep::Text { value } => {
                win_input::send_unicode_text(value);
            }
            MacroStep::Delay { ms } => {
                if cancellable_sleep((*ms).clamp(0, 30_000), cancel).await {
                    return Ok(());
                }
                continue;
            }
            MacroStep::System { command } => {
                win_input::run_system_command(*command)?;
            }
            MacroStep::Preset { preset_id } => {
                if let Some(preset) = cfg.presets.iter().find(|p| p.id == *preset_id) {
                    let _ = Box::pin(execute_single_action_depth(
                        &preset.action,
                        cfg,
                        on_toast,
                        depth + 1,
                    ))
                    .await?;
                }
            }
        }
        if idx + 1 < steps.len() && std_delay > 0 {
            if cancellable_sleep(std_delay, cancel).await {
                return Ok(());
            }
        }
    }
    Ok(())
}

async fn execute_single_action<F>(
    action: &ActionConfig,
    cfg: &AppConfig,
    on_toast: &F,
) -> Result<InternalDispatch, String>
where
    F: Fn(&str, &str, &str),
{
    execute_single_action_depth(action, cfg, on_toast, 0).await
}

async fn execute_single_action_depth<F>(
    action: &ActionConfig,
    cfg: &AppConfig,
    on_toast: &F,
    depth: u8,
) -> Result<InternalDispatch, String>
where
    F: Fn(&str, &str, &str),
{
    match action {
        ActionConfig::OpenUrl {
            url,
            use_dedicated_chrome,
        } => {
            let trimmed = url.trim();
            if trimmed.is_empty() {
                return Err("URL kosong".to_string());
            }
            if *use_dedicated_chrome {
                web_runner::run_web_flow(
                    &cfg.general.chrome_path,
                    cfg.general.chrome_debug_port,
                    trimmed,
                    true,
                    &[],
                    |msg| on_toast("Buka URL", &msg, "info"),
                )
                .await?;
            } else {
                #[cfg(target_os = "windows")]
                {
                    let mut cmd = Command::new("cmd");
                    cmd.args(["/C", "start", "", trimmed])
                        .creation_flags(CREATE_NO_WINDOW);
                    cmd.spawn()
                        .map_err(|e| format!("Gagal membuka URL '{trimmed}': {e}"))?;
                }
            }
            Ok(InternalDispatch::None)
        }
        ActionConfig::OpenFolder { path } => {
            let trimmed = path.trim();
            if trimmed.is_empty() {
                return Err("Lokasi folder masih kosong".to_string());
            }
            if !Path::new(trimmed).exists() {
                return Err(format!("Folder tidak ditemukan: {trimmed}"));
            }
            #[cfg(target_os = "windows")]
            {
                let mut cmd = Command::new("explorer.exe");
                cmd.arg(trimmed);
                cmd.spawn()
                    .map_err(|e| format!("Gagal membuka folder '{trimmed}': {e}"))?;
            }
            Ok(InternalDispatch::None)
        }
        ActionConfig::RunAppScript {
            path,
            args,
            working_dir,
            hide_console,
        } => {
            let target = path.trim().trim_matches('"');
            if target.is_empty() {
                return Err("Path aplikasi / skrip kosong".to_string());
            }
            let extra_args = split_args(args);
            let ext = Path::new(target)
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();

            let is_direct_exec =
                matches!(ext.as_str(), "" | "exe" | "com" | "bat" | "cmd" | "ps1" | "py" | "pyw");
            let is_shell_launch = !is_direct_exec
                || Path::new(target).is_dir()
                || target.contains("://")
                || target.ends_with(':');
            let mut cmd = if is_shell_launch {
                let mut c = Command::new("cmd");
                c.args(["/C", "start", "", target]);
                c
            } else {
                match ext.as_str() {
                    "py" | "pyw" => {
                        let mut c = Command::new("python");
                        c.arg(target);
                        c.args(&extra_args);
                        c
                    }
                    "ps1" => {
                        let mut c = Command::new("powershell");
                        c.args(["-ExecutionPolicy", "Bypass", "-File", target]);
                        c.args(&extra_args);
                        c
                    }
                    "bat" | "cmd" => {
                        let mut c = Command::new("cmd");
                        c.args(["/C", target]);
                        c.args(&extra_args);
                        c
                    }
                    _ => {
                        let mut c = Command::new(target);
                        c.args(&extra_args);
                        c
                    }
                }
            };

            let effective_dir = if !working_dir.trim().is_empty() {
                Some(working_dir.trim().to_string())
            } else {
                Path::new(target)
                    .parent()
                    .filter(|p| !p.as_os_str().is_empty() && p.exists())
                    .map(|p| p.to_string_lossy().to_string())
            };

            if !is_shell_launch {
                if let Some(dir) = effective_dir.as_deref() {
                    cmd.current_dir(dir);
                }
            }

            #[cfg(target_os = "windows")]
            if *hide_console || is_shell_launch {
                cmd.creation_flags(CREATE_NO_WINDOW);
            }

            if let Err(e) = cmd.spawn() {
                // OS error 740 (ERROR_ELEVATION_REQUIRED): app manifest requests Administrator;
                // launch via ShellExecuteW("runas") so Windows shows the standard UAC prompt.
                #[cfg(target_os = "windows")]
                if e.raw_os_error() == Some(740) {
                    win_input::shell_execute_elevated(target, args, effective_dir.as_deref())?;
                    return Ok(InternalDispatch::None);
                }
                return Err(format!("Gagal menjalankan '{target}': {e}"));
            }
            Ok(InternalDispatch::None)
        }
        ActionConfig::HotkeySystem {
            mode,
            keys,
            system_command,
            macro_steps,
            macro_delay_ms,
            ..
        } => {
            // Brief yield so overlay finishes hiding and focus returns to target app
            tokio::time::sleep(std::time::Duration::from_millis(60)).await;
            match mode {
                HotkeySystemMode::Hotkey => win_input::send_hotkey(keys)?,
                HotkeySystemMode::Macro => {
                    execute_macro_pass(macro_steps, keys, *macro_delay_ms, cfg, on_toast, None, depth)
                        .await?;
                }
                HotkeySystemMode::System => {
                    let sc = system_command
                        .ok_or_else(|| "Perintah sistem belum dipilih".to_string())?;
                    win_input::run_system_command(sc)?;
                }
            }
            Ok(InternalDispatch::None)
        }
        ActionConfig::WebFlow {
            start_url,
            reuse_window,
            auto_login,
            steps,
        } => {
            web_runner::run_web_flow_with_login(
                &cfg.general.chrome_path,
                cfg.general.chrome_debug_port,
                start_url,
                *reuse_window,
                auto_login.as_ref(),
                steps,
                |msg| on_toast("Web Flow", &msg, "info"),
            )
            .await?;
            Ok(InternalDispatch::None)
        }
        ActionConfig::Routine { .. } | ActionConfig::Group { .. } => Ok(InternalDispatch::None),
        ActionConfig::Internal { command } => Ok(InternalDispatch::Command(*command)),
    }
}

pub async fn execute_action<F>(
    action: &ActionConfig,
    cfg: &AppConfig,
    on_toast: F,
) -> Result<InternalDispatch, String>
where
    F: Fn(&str, &str, &str),
{
    if let ActionConfig::Routine { steps } = action {
        let mut resolved = Vec::new();
        resolve_routine_steps(steps, cfg, 0, &mut resolved);
        if resolved.is_empty() {
            return Err("Belum ada langkah preset yang valid pada Rangkaian Preset".to_string());
        }
        let mut last_dispatch = InternalDispatch::None;
        for (idx, (_label, sub_action, delay_ms)) in resolved.iter().enumerate() {
            let res = execute_single_action(sub_action, cfg, &on_toast).await?;
            if matches!(res, InternalDispatch::Command(_)) {
                last_dispatch = res;
            }
            if idx + 1 < resolved.len() && *delay_ms > 0 {
                tokio::time::sleep(std::time::Duration::from_millis(*delay_ms)).await;
            }
        }
        return Ok(last_dispatch);
    }
    execute_single_action(action, cfg, &on_toast).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::default_config;

    #[test]
    fn split_args_handles_quoted_paths() {
        let parsed = split_args("--flag \"C:\\My Folder\\file.txt\" --fast");
        assert_eq!(parsed, vec!["--flag", "C:\\My Folder\\file.txt", "--fast"]);
    }

    #[test]
    fn resolve_routine_steps_expands_presets_and_guards_cycles() {
        let mut cfg = default_config();
        assert!(cfg.presets.len() >= 2);
        let p0 = cfg.presets[0].id.clone();
        let p1 = cfg.presets[1].id.clone();

        let steps = vec![
            RoutineStep {
                preset_id: p0.clone(),
                delay_ms: 350,
            },
            RoutineStep {
                preset_id: p1.clone(),
                delay_ms: 250,
            },
            RoutineStep {
                preset_id: "missing-id".to_string(),
                delay_ms: 100,
            },
        ];
        let mut out = Vec::new();
        resolve_routine_steps(&steps, &cfg, 0, &mut out);
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].2, 350);
        assert_eq!(out[1].2, 250);

        // Self-referential routine must terminate safely without infinite recursion
        cfg.presets.push(crate::config::ActionPreset {
            id: "loop-a".to_string(),
            label: "Loop".to_string(),
            subtitle: String::new(),
            icon: "Zap".to_string(),
            custom_icon_data_url: None,
            group: "shortcuts".to_string(),
            action: ActionConfig::Routine {
                steps: vec![RoutineStep {
                    preset_id: "loop-a".to_string(),
                    delay_ms: 100,
                }],
            },
        });
        let mut loop_out = Vec::new();
        resolve_routine_steps(
            &[RoutineStep {
                preset_id: "loop-a".to_string(),
                delay_ms: 100,
            }],
            &cfg,
            0,
            &mut loop_out,
        );
        assert!(loop_out.is_empty());
    }

    #[test]
    fn empty_macro_pass_returns_descriptive_error() {
        let cfg = default_config();
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        let res = rt.block_on(execute_macro_pass(&[], "   ", 50, &cfg, &|_, _, _| {}, None, 0));
        assert!(res.is_err());
    }
}
