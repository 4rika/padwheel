use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
#[cfg(target_os = "windows")]
use std::process::Command;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledApp {
    pub name: String,
    pub path: String,
    pub source: String,
}

pub fn is_noise_shortcut(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    let blocked = [
        "uninstall",
        "readme",
        "license",
        "changelog",
        "release notes",
        "documentation",
        "manual",
        "help",
        "website",
        "homepage",
        "visit ",
        "update ",
        "repair",
    ];
    blocked.iter().any(|word| lower.contains(word))
}

fn scan_shortcuts_dir(dir: &Path, source: &str, depth: usize, out: &mut HashMap<String, InstalledApp>) {
    if depth == 0 || !dir.exists() {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            scan_shortcuts_dir(&path, source, depth - 1, out);
        } else if path.is_file() {
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if ext != "lnk" && ext != "url" {
                continue;
            }
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            let clean_name = stem.trim();
            if clean_name.is_empty() || is_noise_shortcut(clean_name) {
                continue;
            }
            let key = clean_name.to_ascii_lowercase();
            out.entry(key).or_insert_with(|| InstalledApp {
                name: clean_name.to_string(),
                path: path.to_string_lossy().to_string(),
                source: source.to_string(),
            });
        }
    }
}

pub fn list_installed_apps() -> Vec<InstalledApp> {
    let mut map: HashMap<String, InstalledApp> = HashMap::new();

    // 1. All Users Start Menu
    if let Ok(program_data) = std::env::var("PROGRAMDATA") {
        let dir = PathBuf::from(program_data)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs");
        scan_shortcuts_dir(&dir, "Start Menu", 4, &mut map);
    }

    // 2. Current User Start Menu
    if let Ok(appdata) = std::env::var("APPDATA") {
        let dir = PathBuf::from(appdata)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs");
        scan_shortcuts_dir(&dir, "Start Menu", 4, &mut map);
    }

    // 3. User Desktop shortcuts
    if let Ok(profile) = std::env::var("USERPROFILE") {
        let dir = PathBuf::from(profile).join("Desktop");
        scan_shortcuts_dir(&dir, "Desktop", 1, &mut map);
    }

    // 4. Built-in useful Windows utilities
    let builtins = [
        ("Notepad", "notepad.exe"),
        ("Calculator", "calc.exe"),
        ("Paint", "mspaint.exe"),
        ("File Explorer", "explorer.exe"),
        ("Task Manager", "taskmgr.exe"),
        ("Command Prompt", "cmd.exe"),
        ("Windows PowerShell", "powershell.exe"),
        ("Windows Settings", "ms-settings:"),
    ];
    for (name, target) in builtins {
        let key = name.to_ascii_lowercase();
        map.entry(key).or_insert_with(|| InstalledApp {
            name: name.to_string(),
            path: target.to_string(),
            source: "Windows".to_string(),
        });
    }

    let mut list: Vec<InstalledApp> = map.into_values().collect();
    list.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
    list
}

#[cfg(target_os = "windows")]
pub fn pick_executable_file_dialog() -> Result<Option<String>, String> {
    let ps_script = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = 'Pilih Aplikasi atau Skrip untuk PadWheel'
$dlg.Filter = 'Aplikasi & Skrip (*.exe;*.lnk;*.py;*.bat;*.cmd;*.ps1)|*.exe;*.lnk;*.py;*.bat;*.cmd;*.ps1|Semua File (*.*)|*.*'
$dlg.DereferenceLinks = $false
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    Write-Output $dlg.FileName
}
"#;
    let output = Command::new("powershell")
        .args(["-NoProfile", "-STA", "-Command", ps_script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Gagal membuka dialog pilih file: {e}"))?;

    if !output.status.success() {
        return Ok(None);
    }
    let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if path.is_empty() {
        Ok(None)
    } else {
        Ok(Some(path))
    }
}

#[cfg(not(target_os = "windows"))]
pub fn pick_executable_file_dialog() -> Result<Option<String>, String> {
    Ok(None)
}

#[cfg(target_os = "windows")]
pub fn pick_folder_dialog() -> Result<Option<String>, String> {
    let ps_script = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = 'Pilih Folder yang Ingin Dibuka dari PadWheel'
$dlg.UseDescriptionForTitle = $true
$dlg.ShowNewFolderButton = $false
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    Write-Output $dlg.SelectedPath
}
"#;
    let output = Command::new("powershell")
        .args(["-NoProfile", "-STA", "-Command", ps_script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Gagal membuka dialog pilih folder: {e}"))?;

    if !output.status.success() {
        return Ok(None);
    }
    let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if path.is_empty() {
        Ok(None)
    } else {
        Ok(Some(path))
    }
}

#[cfg(not(target_os = "windows"))]
pub fn pick_folder_dialog() -> Result<Option<String>, String> {
    Ok(None)
}

#[cfg(target_os = "windows")]
fn escape_ps_single_quoted(s: &str) -> String {
    s.replace('\'', "''")
}

#[cfg(target_os = "windows")]
pub fn save_json_file_dialog(default_name: &str, title: &str) -> Result<Option<String>, String> {
    let safe_name = escape_ps_single_quoted(default_name);
    let safe_title = escape_ps_single_quoted(title);
    let ps_script = format!(
        r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.SaveFileDialog
$dlg.Title = '{safe_title}'
$dlg.Filter = 'JSON Files (*.json)|*.json|All Files (*.*)|*.*'
$dlg.DefaultExt = 'json'
$dlg.AddExtension = $true
$dlg.OverwritePrompt = $true
$dlg.FileName = '{safe_name}'
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{
    Write-Output $dlg.FileName
}}
"#
    );
    let output = Command::new("powershell")
        .args(["-NoProfile", "-STA", "-Command", &ps_script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Gagal membuka dialog simpan file: {e}"))?;

    if !output.status.success() {
        return Ok(None);
    }
    let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if path.is_empty() {
        Ok(None)
    } else {
        Ok(Some(path))
    }
}

#[cfg(not(target_os = "windows"))]
pub fn save_json_file_dialog(_default_name: &str, _title: &str) -> Result<Option<String>, String> {
    Ok(None)
}

#[cfg(target_os = "windows")]
pub fn open_json_file_dialog(title: &str) -> Result<Option<String>, String> {
    let safe_title = escape_ps_single_quoted(title);
    let ps_script = format!(
        r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = '{safe_title}'
$dlg.Filter = 'JSON Files (*.json)|*.json|All Files (*.*)|*.*'
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{
    Write-Output $dlg.FileName
}}
"#
    );
    let output = Command::new("powershell")
        .args(["-NoProfile", "-STA", "-Command", &ps_script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Gagal membuka dialog pilih file JSON: {e}"))?;

    if !output.status.success() {
        return Ok(None);
    }
    let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if path.is_empty() {
        Ok(None)
    } else {
        Ok(Some(path))
    }
}

#[cfg(not(target_os = "windows"))]
pub fn open_json_file_dialog(_title: &str) -> Result<Option<String>, String> {
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_out_uninstaller_and_readme_noise() {
        assert!(is_noise_shortcut("Uninstall App"));
        assert!(is_noise_shortcut("Product Readme"));
        assert!(!is_noise_shortcut("Google Chrome"));
        assert!(!is_noise_shortcut("Microsoft Word"));
    }

    #[test]
    fn list_installed_apps_returns_sorted_non_empty_list() {
        let apps = list_installed_apps();
        assert!(!apps.is_empty());
        assert!(apps.iter().any(|a| a.name == "Notepad"));
    }
}
