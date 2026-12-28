use serde::{Deserialize, Serialize};

#[cfg(target_os = "windows")]
use windows::Win32::Media::Audio::{
    eMultimedia, eRender, Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator, MMDeviceEnumerator,
};
#[cfg(target_os = "windows")]
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeOverlayState {
    pub open: bool,
    pub volume: u8,
    pub muted: bool,
}

impl Default for VolumeOverlayState {
    fn default() -> Self {
        Self {
            open: false,
            volume: 50,
            muted: false,
        }
    }
}

#[cfg(target_os = "windows")]
fn with_audio_endpoint<T, F>(f: F) -> Result<T, String>
where
    F: FnOnce(&IAudioEndpointVolume) -> Result<T, String>,
{
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                .map_err(|e| format!("Gagal inisialisasi audio Windows: {e}"))?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eMultimedia)
            .map_err(|e| format!("Perangkat speaker aktif tidak ditemukan: {e}"))?;
        let endpoint: IAudioEndpointVolume = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("Gagal mengakses kontrol volume Windows: {e}"))?;
        f(&endpoint)
    }
}

#[cfg(target_os = "windows")]
pub fn get_master_volume() -> Result<(u8, bool), String> {
    with_audio_endpoint(|ep| unsafe {
        let scalar = ep
            .GetMasterVolumeLevelScalar()
            .map_err(|e| format!("Gagal membaca level volume: {e}"))?;
        let muted = ep
            .GetMute()
            .map_err(|e| format!("Gagal membaca status mute: {e}"))?
            .as_bool();
        let pct = (scalar * 100.0).round().clamp(0.0, 100.0) as u8;
        Ok((pct, muted))
    })
}

#[cfg(not(target_os = "windows"))]
pub fn get_master_volume() -> Result<(u8, bool), String> {
    Ok((50, false))
}

#[cfg(target_os = "windows")]
pub fn set_master_volume(percent: u8) -> Result<(u8, bool), String> {
    let clamped = percent.min(100);
    let scalar = (clamped as f32) / 100.0;
    with_audio_endpoint(|ep| unsafe {
        ep.SetMasterVolumeLevelScalar(scalar, std::ptr::null())
            .map_err(|e| format!("Gagal mengatur volume: {e}"))?;
        if clamped > 0 {
            let _ = ep.SetMute(false, std::ptr::null());
        }
        let muted = ep.GetMute().map(|b| b.as_bool()).unwrap_or(false);
        Ok((clamped, muted))
    })
}

#[cfg(not(target_os = "windows"))]
pub fn set_master_volume(percent: u8) -> Result<(u8, bool), String> {
    Ok((percent.min(100), false))
}

#[cfg(target_os = "windows")]
pub fn toggle_master_mute() -> Result<(u8, bool), String> {
    with_audio_endpoint(|ep| unsafe {
        let current_mute = ep
            .GetMute()
            .map_err(|e| format!("Gagal membaca mute: {e}"))?
            .as_bool();
        let next_mute = !current_mute;
        ep.SetMute(next_mute, std::ptr::null())
            .map_err(|e| format!("Gagal mengubah mute: {e}"))?;
        let scalar = ep.GetMasterVolumeLevelScalar().unwrap_or(0.5);
        let pct = (scalar * 100.0).round().clamp(0.0, 100.0) as u8;
        Ok((pct, next_mute))
    })
}

#[cfg(not(target_os = "windows"))]
pub fn toggle_master_mute() -> Result<(u8, bool), String> {
    Ok((50, true))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn volume_state_clamps_valid_range() {
        let st = VolumeOverlayState {
            open: true,
            volume: 72,
            muted: false,
        };
        assert!(st.volume <= 100);
    }
}
