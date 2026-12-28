use keyring::Entry;

const SERVICE_NAME: &str = "PadWheel.Vault";

pub fn set_secret(key: &str, secret: &str) -> Result<(), String> {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return Err("Nama kunci kredensial tidak boleh kosong".to_string());
    }
    let entry = Entry::new(SERVICE_NAME, trimmed)
        .map_err(|e| format!("Gagal mengakses Windows Credential Manager: {e}"))?;
    entry
        .set_password(secret)
        .map_err(|e| format!("Gagal menyimpan kredensial '{trimmed}': {e}"))
}

pub fn get_secret(key: &str) -> Result<String, String> {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return Err("Nama kunci kredensial kosong".to_string());
    }
    let entry = Entry::new(SERVICE_NAME, trimmed)
        .map_err(|e| format!("Gagal mengakses Windows Credential Manager: {e}"))?;
    entry
        .get_password()
        .map_err(|e| format!("Kredensial '{trimmed}' tidak ditemukan di Brankas Windows: {e}"))
}

pub fn delete_secret(key: &str) -> Result<(), String> {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    let entry = Entry::new(SERVICE_NAME, trimmed)
        .map_err(|e| format!("Gagal mengakses Windows Credential Manager: {e}"))?;
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Gagal menghapus kredensial '{trimmed}': {e}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_credential_manager_roundtrip() {
        let test_key = "padwheel_automated_unit_test_key";
        let test_val = "s3cr3t-P@dWheel-test!";
        set_secret(test_key, test_val).expect("store secret");
        let fetched = get_secret(test_key).expect("fetch secret");
        assert_eq!(fetched, test_val);
        delete_secret(test_key).expect("cleanup secret");
        assert!(get_secret(test_key).is_err());
    }
}
