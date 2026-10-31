//! The admin's YubiKey, in PIV mode (AUTH-DESIGN §3.5): slot 9c, ECDSA
//! P-256, PIN then touch for each signature. It signs SHA-256(message), the
//! digest computed here; the signature is turned from DER into r ‖ s.
//! Errors the interface explains are codes: `yubikey:absent`,
//! `yubikey:pin:<tries left>`, `yubikey:blocked`, `yubikey:timeout`.

#[cfg(mobile)]
pub fn sign(_pin: &str, _msg: &[u8], _touch: impl FnOnce()) -> Result<Vec<u8>, String> {
    Err("no YubiKey on a phone".into())
}

#[cfg(desktop)]
pub use pcsc_key::sign;

#[cfg(desktop)]
mod pcsc_key {
    use sha2::{Digest, Sha256};

    const SELECT_PIV: [u8; 10] = [0x00, 0xA4, 0x04, 0x00, 0x05, 0xA0, 0x00, 0x00, 0x03, 0x08];

    const ABSENT: &str = "yubikey:absent";

    /// Signs msg with the key of slot 9c, after checking the PIV PIN; `touch` is
    /// called once the PIN is accepted, when the key starts blinking. Blocks
    /// until the key is touched (15 s at most).
    pub fn sign(pin: &str, msg: &[u8], touch: impl FnOnce()) -> Result<Vec<u8>, String> {
        let ctx = pcsc::Context::establish(pcsc::Scope::User).map_err(|_| ABSENT)?;
        let readers = ctx.list_readers_owned().map_err(|_| ABSENT)?;
        let reader = readers
            .iter()
            .find(|r| r.to_string_lossy().contains("Yubi"))
            .or(readers.first())
            .ok_or(ABSENT)?;
        let card = ctx
            .connect(reader, pcsc::ShareMode::Shared, pcsc::Protocols::ANY)
            .map_err(|_| ABSENT)?;
        send(&card, &SELECT_PIV).map_err(|_| ABSENT)?;

        // VERIFY: the PIN, padded with 0xFF to 8 bytes.
        if pin.is_empty() || pin.len() > 8 {
            return Err("the PIV PIN has 6 to 8 characters".into());
        }
        let mut verify = vec![0x00, 0x20, 0x00, 0x80, 0x08];
        verify.extend(pin.bytes());
        verify.resize(13, 0xFF);
        match send(&card, &verify) {
            Ok(_) => {}
            Err(Status(0x6983)) => return Err("yubikey:blocked".into()),
            Err(Status(sw)) if sw & 0xFFF0 == 0x63C0 => {
                return Err(format!("yubikey:pin:{}", sw & 0x0F));
            }
            Err(e) => return Err(e.into()),
        }
        touch();

        // GENERAL AUTHENTICATE, ECC P-256 (0x11), slot 9c: sign the digest.
        let digest = Sha256::digest(msg);
        let mut auth = vec![
            0x00, 0x87, 0x11, 0x9C, 0x26, 0x7C, 0x24, 0x82, 0x00, 0x81, 0x20,
        ];
        auth.extend_from_slice(&digest);
        auth.push(0x00);
        // Not touched in time: "security status not satisfied".
        // ponytail: 6982 as read in Yubico's docs, check it on the key.
        let resp = send(&card, &auth).map_err(|e| match e {
            Status(0x6982) => "yubikey:timeout".to_string(),
            e => e.into(),
        })?;
        let der = tlv(&resp, 0x7C)
            .and_then(|inner| tlv(inner, 0x82))
            .ok_or("unexpected YubiKey answer")?;
        let sig =
            p256::ecdsa::Signature::from_der(der).map_err(|_| "unreadable YubiKey signature")?;
        Ok(sig.to_bytes().to_vec())
    }

    /// A status word other than 9000.
    #[derive(Debug)]
    struct Status(u16);

    impl From<Status> for String {
        fn from(s: Status) -> String {
            format!("YubiKey refused ({:04X})", s.0)
        }
    }

    /// Sends an APDU and gathers the chained answer (61xx: GET RESPONSE).
    fn send(card: &pcsc::Card, apdu: &[u8]) -> Result<Vec<u8>, Status> {
        let mut out = vec![];
        let mut buf = [0u8; pcsc::MAX_BUFFER_SIZE_EXTENDED];
        let mut cmd = apdu.to_vec();
        loop {
            let resp = card.transmit(&cmd, &mut buf).map_err(|_| Status(0))?;
            let (data, sw) = resp.split_at(resp.len().saturating_sub(2));
            out.extend_from_slice(data);
            match sw {
                [0x90, 0x00] => return Ok(out),
                [0x61, n] => cmd = vec![0x00, 0xC0, 0x00, 0x00, *n],
                [a, b] => return Err(Status(u16::from_be_bytes([*a, *b]))),
                _ => return Err(Status(0)),
            }
        }
    }

    /// The value of the first `tag` in a BER-TLV list.
    pub(super) fn tlv(data: &[u8], tag: u8) -> Option<&[u8]> {
        let mut i = 0;
        while i + 1 < data.len() {
            let t = data[i];
            let (len, head) = match data[i + 1] {
                n if n < 0x80 => (n as usize, 2),
                0x81 => (*data.get(i + 2)? as usize, 3),
                0x82 => (
                    u16::from_be_bytes([*data.get(i + 2)?, *data.get(i + 3)?]) as usize,
                    4,
                ),
                _ => return None,
            };
            let value = data.get(i + head..i + head + len)?;
            if t == tag {
                return Some(value);
            }
            i += head + len;
        }
        None
    }
}

#[cfg(all(test, desktop))]
mod tests {
    use super::pcsc_key::tlv;

    #[test]
    fn reads_the_signature_out_of_its_template() {
        // 7C 06 82 04 30 02 01 01
        let resp = [0x7C, 0x06, 0x82, 0x04, 0x30, 0x02, 0x01, 0x01];
        let inner = tlv(&resp, 0x7C).unwrap();
        assert_eq!(tlv(inner, 0x82), Some(&[0x30, 0x02, 0x01, 0x01][..]));
        assert_eq!(tlv(&resp, 0x82), None);
    }
}
