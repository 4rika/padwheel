use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpPreview {
    pub code: String,
    pub remaining_secs: u64,
    pub period: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedTotpSecret {
    pub secret_bytes: Vec<u8>,
    pub digits: u32,
    pub period: u64,
}

/// Decodes a Base32 string (RFC 4648, case-insensitive, ignoring whitespace, dashes, and padding).
pub fn decode_base32(input: &str) -> Result<Vec<u8>, String> {
    let mut cleaned = String::with_capacity(input.len());
    for ch in input.chars() {
        if ch.is_ascii_whitespace() || ch == '-' || ch == '=' {
            continue;
        }
        cleaned.push(ch.to_ascii_uppercase());
    }
    if cleaned.is_empty() {
        return Err("Secret Key OTP masih kosong".to_string());
    }

    let mut out = Vec::with_capacity((cleaned.len() * 5) / 8);
    let mut buffer: u32 = 0;
    let mut bits_left: u32 = 0;

    for ch in cleaned.chars() {
        let val: u32 = match ch {
            'A'..='Z' => (ch as u32) - ('A' as u32),
            '2'..='7' => (ch as u32) - ('2' as u32) + 26,
            _ => {
                return Err(format!(
                    "Secret Key OTP tidak valid (karakter '{ch}' bukan Base32 A-Z / 2-7)"
                ));
            }
        };
        buffer = (buffer << 5) | val;
        bits_left += 5;
        if bits_left >= 8 {
            bits_left -= 8;
            out.push(((buffer >> bits_left) & 0xFF) as u8);
        }
    }

    if out.is_empty() {
        return Err("Secret Key OTP terlalu pendek".to_string());
    }
    Ok(out)
}

/// Parses either a raw Base32 secret key (e.g. `JBSWY3DPEHPK3PXP`) or an
/// `otpauth://totp/...` URI exported from an Authenticator QR code.
pub fn parse_totp_secret(raw: &str) -> Result<ParsedTotpSecret, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Secret Key OTP masih kosong".to_string());
    }

    let mut secret_str = trimmed.to_string();
    let mut digits: u32 = 6;
    let mut period: u64 = 30;

    if trimmed.to_ascii_lowercase().starts_with("otpauth://") {
        let query = trimmed
            .split_once('?')
            .map(|(_, q)| q)
            .ok_or_else(|| "Format otpauth:// tidak memiliki parameter secret".to_string())?;
        let mut found_secret: Option<String> = None;
        for pair in query.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                let decoded_v = urlencoding::decode(v)
                    .map(|c| c.into_owned())
                    .unwrap_or_else(|_| v.to_string());
                match k.to_ascii_lowercase().as_str() {
                    "secret" => found_secret = Some(decoded_v),
                    "digits" => {
                        if let Ok(d) = decoded_v.parse::<u32>() {
                            if (6..=8).contains(&d) {
                                digits = d;
                            }
                        }
                    }
                    "period" => {
                        if let Ok(p) = decoded_v.parse::<u64>() {
                            if (10..=120).contains(&p) {
                                period = p;
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        secret_str = found_secret
            .ok_or_else(|| "Parameter 'secret=' tidak ditemukan pada otpauth:// URI".to_string())?;
    }

    let secret_bytes = decode_base32(&secret_str)?;
    Ok(ParsedTotpSecret {
        secret_bytes,
        digits,
        period,
    })
}

/// Pure-Rust SHA-1 (FIPS 180-4) for RFC 6238 TOTP HMAC-SHA1.
fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h0: u32 = 0x67452301;
    let mut h1: u32 = 0xEFCDAB89;
    let mut h2: u32 = 0x98BADCFE;
    let mut h3: u32 = 0x10325476;
    let mut h4: u32 = 0xC3D2E1F0;

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut msg = Vec::with_capacity(data.len() + 72);
    msg.extend_from_slice(data);
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0x00);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }

        let (mut a, mut b, mut c, mut d, mut e) = (h0, h1, h2, h3, h4);
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A827999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDCu32),
                _ => (b ^ c ^ d, 0xCA62C1D6u32),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }

        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }

    let mut out = [0u8; 20];
    out[0..4].copy_from_slice(&h0.to_be_bytes());
    out[4..8].copy_from_slice(&h1.to_be_bytes());
    out[8..12].copy_from_slice(&h2.to_be_bytes());
    out[12..16].copy_from_slice(&h3.to_be_bytes());
    out[16..20].copy_from_slice(&h4.to_be_bytes());
    out
}

fn hmac_sha1(key: &[u8], message: &[u8]) -> [u8; 20] {
    let mut block_key = [0u8; 64];
    if key.len() > 64 {
        let hashed = sha1(key);
        block_key[..20].copy_from_slice(&hashed);
    } else {
        block_key[..key.len()].copy_from_slice(key);
    }

    let mut ipad = Vec::with_capacity(64 + message.len());
    for b in block_key {
        ipad.push(b ^ 0x36);
    }
    ipad.extend_from_slice(message);
    let inner = sha1(&ipad);

    let mut opad = Vec::with_capacity(64 + 20);
    for b in block_key {
        opad.push(b ^ 0x5C);
    }
    opad.extend_from_slice(&inner);
    sha1(&opad)
}

pub fn generate_totp_at(raw_secret: &str, unix_secs: u64) -> Result<TotpPreview, String> {
    let parsed = parse_totp_secret(raw_secret)?;
    let counter = unix_secs / parsed.period;
    let hash = hmac_sha1(&parsed.secret_bytes, &counter.to_be_bytes());
    let offset = (hash[19] & 0x0F) as usize;
    let binary: u32 = (((hash[offset] & 0x7F) as u32) << 24)
        | ((hash[offset + 1] as u32) << 16)
        | ((hash[offset + 2] as u32) << 8)
        | (hash[offset + 3] as u32);
    let modulo = 10u32.pow(parsed.digits);
    let code_num = binary % modulo;
    let code = format!("{:0width$}", code_num, width = parsed.digits as usize);
    let remaining_secs = parsed.period - (unix_secs % parsed.period);
    Ok(TotpPreview {
        code,
        remaining_secs,
        period: parsed.period,
    })
}

pub fn generate_totp_now(raw_secret: &str) -> Result<TotpPreview, String> {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| format!("Jam sistem tidak valid: {e}"))?
        .as_secs();
    generate_totp_at(raw_secret, secs)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rfc6238_sha1_test_vectors_match_exactly() {
        // RFC 6238 Appendix B secret: "12345678901234567890" -> Base32:
        let secret_b32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
        // Expected 6-digit truncations of RFC 6238 8-digit vectors:
        // t=59         -> 94287082 -> 287082
        // t=1111111109 -> 07081804 -> 081804
        // t=1234567890 -> 89005924 -> 005924
        // t=2000000000 -> 69279037 -> 279037
        assert_eq!(generate_totp_at(secret_b32, 59).unwrap().code, "287082");
        assert_eq!(
            generate_totp_at(secret_b32, 1_111_111_109).unwrap().code,
            "081804"
        );
        assert_eq!(
            generate_totp_at(secret_b32, 1_234_567_890).unwrap().code,
            "005924"
        );
        assert_eq!(
            generate_totp_at(secret_b32, 2_000_000_000).unwrap().code,
            "279037"
        );
    }

    #[test]
    fn parses_spaced_lowercase_and_otpauth_uri() {
        let spaced = "gezd gnbv-gy3t qojq gezd gnbv gy3t qojq";
        assert_eq!(generate_totp_at(spaced, 59).unwrap().code, "287082");

        let uri = "otpauth://totp/SSO:ari@example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=SSO&digits=8&period=30";
        let res = generate_totp_at(uri, 59).unwrap();
        assert_eq!(res.code, "94287082");
        assert_eq!(res.remaining_secs, 1);
    }

    #[test]
    fn rejects_invalid_base32_characters() {
        assert!(generate_totp_at("INVALID!@#", 59).is_err());
        assert!(generate_totp_at("", 59).is_err());
    }
}
