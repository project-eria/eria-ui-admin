//! The identity key of this terminal for one server (AUTH-DESIGN §1.1, §1.2).
//! Computers: software Ed25519 in the system keychain (decided 2026-10-30).
//! iPhone: P-256 in the Secure Enclave, never extractable, usable while the
//! phone is unlocked; the iOS simulator has no Secure Enclave, its key is a
//! software one in its keychain.

#[cfg(not(target_os = "ios"))]
pub use computer::Identity;
#[cfg(target_os = "ios")]
pub use iphone::Identity;

#[cfg(not(target_os = "ios"))]
mod computer {
    use crate::auth::kid;
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD;
    use ed25519_dalek::{Signer, SigningKey};
    use serde_json::{Value, json};

    const KEYCHAIN_SERVICE: &str = "eria";

    pub struct Identity {
        key: SigningKey,
    }

    impl Identity {
        fn entry(server: &str) -> Result<keyring::Entry, String> {
            keyring::Entry::new(KEYCHAIN_SERVICE, &format!("identity:{server}"))
                .map_err(|e| e.to_string())
        }

        pub fn load(server: &str) -> Option<Identity> {
            let seed = Self::entry(server).ok()?.get_password().ok()?;
            let bytes: [u8; 32] = hex(&seed)?.try_into().ok()?;
            Some(Identity {
                key: SigningKey::from_bytes(&bytes),
            })
        }

        /// A new key, replacing the previous one: enrolling again binds a new key.
        pub fn create(server: &str) -> Result<Identity, String> {
            let mut seed = [0u8; 32];
            getrandom::fill(&mut seed).map_err(|e| e.to_string())?;
            let text: String = seed.iter().map(|b| format!("{b:02x}")).collect();
            Self::entry(server)?
                .set_password(&text)
                .map_err(|e| format!("keychain: {e}"))?;
            Ok(Identity {
                key: SigningKey::from_bytes(&seed),
            })
        }

        pub fn forget(server: &str) {
            if let Ok(entry) = Self::entry(server) {
                let _ = entry.delete_credential();
            }
        }

        fn public(&self) -> [u8; 32] {
            self.key.verifying_key().to_bytes()
        }

        pub fn kid(&self) -> String {
            kid("ed25519", &self.public())
        }

        pub fn key_in(&self) -> Value {
            json!({"alg": "ed25519", "key": STANDARD.encode(self.public())})
        }

        pub fn sign(&self, msg: &[u8]) -> Vec<u8> {
            self.key.sign(msg).to_bytes().to_vec()
        }
    }

    fn hex(s: &str) -> Option<Vec<u8>> {
        let s = s.trim();
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok())
            .collect()
    }

    #[cfg(test)]
    #[test]
    fn hex_seed() {
        assert_eq!(hex("00ff10"), Some(vec![0, 255, 16]));
        assert_eq!(hex("0g"), None);
    }
}

#[cfg(target_os = "ios")]
mod iphone {
    use crate::auth::kid;
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD;
    use security_framework::access_control::{ProtectionMode, SecAccessControl};
    use security_framework::item::{
        ItemClass, ItemSearchOptions, KeyClass, Location, Reference, SearchResult,
    };
    #[cfg(not(target_abi = "sim"))]
    use security_framework::key::Token;
    use security_framework::key::{Algorithm, GenerateKeyOptions, KeyType, SecKey};
    use serde_json::{Value, json};

    /// kSecAccessControlPrivateKeyUsage: the key signs, nothing else.
    const PRIVATE_KEY_USAGE: usize = 1 << 30;

    pub struct Identity {
        key: SecKey,
        public: Vec<u8>, // 0x04 ‖ X ‖ Y
    }

    fn label(server: &str) -> String {
        format!("eria.identity.{server}")
    }

    impl Identity {
        fn from_key(key: SecKey) -> Option<Identity> {
            let public = key.public_key()?.external_representation()?.to_vec();
            (public.len() == 65).then_some(Identity { key, public })
        }

        pub fn load(server: &str) -> Option<Identity> {
            let found = ItemSearchOptions::new()
                .class(ItemClass::key())
                .key_class(KeyClass::private())
                .label(&label(server))
                .load_refs(true)
                .search()
                .ok()?;
            found.into_iter().find_map(|r| match r {
                SearchResult::Ref(Reference::Key(key)) => Self::from_key(key),
                _ => None,
            })
        }

        /// A new key, replacing the previous one: enrolling again binds a new key.
        pub fn create(server: &str) -> Result<Identity, String> {
            Self::forget(server);
            let access = SecAccessControl::create_with_protection(
                Some(ProtectionMode::AccessibleWhenUnlockedThisDeviceOnly),
                PRIVATE_KEY_USAGE,
            )
            .map_err(|e| format!("keychain: {e}"))?;
            let mut options = GenerateKeyOptions::default();
            options
                .set_key_type(KeyType::ec_sec_prime_random())
                .set_size_in_bits(256)
                .set_label(label(server))
                .set_location(Location::DataProtectionKeychain)
                .set_access_control(access);
            // The simulator has no Secure Enclave.
            #[cfg(not(target_abi = "sim"))]
            options.set_token(Token::SecureEnclave);
            let key = SecKey::new(&options).map_err(|e| format!("secure enclave: {e}"))?;
            Self::from_key(key).ok_or_else(|| "secure enclave: no public key".into())
        }

        pub fn forget(server: &str) {
            let _ = ItemSearchOptions::new()
                .class(ItemClass::key())
                .key_class(KeyClass::private())
                .label(&label(server))
                .delete();
        }

        pub fn kid(&self) -> String {
            kid("p256", &self.public)
        }

        pub fn key_in(&self) -> Value {
            json!({"alg": "p256", "key": STANDARD.encode(&self.public)})
        }

        /// r ‖ s over SHA-256(msg); empty when the enclave refuses (phone
        /// locked), which auth then refuses too.
        pub fn sign(&self, msg: &[u8]) -> Vec<u8> {
            self.key
                .create_signature(Algorithm::ECDSASignatureMessageX962SHA256, msg)
                .ok()
                .and_then(|der| p256::ecdsa::Signature::from_der(&der).ok())
                .map(|sig| sig.to_bytes().to_vec())
                .unwrap_or_default()
        }
    }
}
