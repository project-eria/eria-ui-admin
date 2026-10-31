//! The keys of this terminal for one server (AUTH-DESIGN §1.1, §1.2).
//! Identity key — computers: software Ed25519 in the system keychain
//! (decided 2026-10-30); iPhone: P-256 in the Secure Enclave, never
//! extractable, usable while the phone is unlocked (a software key in the
//! simulator, which has no Secure Enclave).
//! Bio key — iPhone only: P-256 in the Secure Enclave, each use behind Face
//! ID or Touch ID (biometry alone, the device code never opens it), void as
//! soon as a face or a finger is added or removed (G35).

#[cfg(not(target_os = "ios"))]
pub use computer::{Bio, Identity};
#[cfg(target_os = "ios")]
pub use iphone::{Bio, Identity};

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

    /// A computer has no bio key: biometric sessions and validations are
    /// a phone's.
    pub struct Bio;

    impl Bio {
        pub fn load(_server: &str) -> Option<Bio> {
            None
        }
        pub fn create(_server: &str) -> Result<Bio, String> {
            Err("no biometric key on a computer".into())
        }
        pub fn forget(_server: &str) {}
        pub fn kid(&self) -> String {
            String::new()
        }
        pub fn key_in(&self) -> Value {
            Value::Null
        }
        pub fn sign(&self, _msg: &[u8], _reason: &str) -> Result<Vec<u8>, String> {
            Err("no biometric key on a computer".into())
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
    use core_foundation::base::{CFType, CFTypeRef, TCFType};
    use objc2::rc::Retained;
    use objc2_foundation::NSString;
    use block2::RcBlock;
    use objc2::runtime::Bool;
    use objc2_foundation::NSError;
    use objc2_local_authentication::{LAContext, LAPolicy};
    use serde_json::{Value, json};
    use std::ops::Deref;

    /// kSecAccessControlPrivateKeyUsage: the key signs, nothing else.
    const PRIVATE_KEY_USAGE: usize = 1 << 30;
    /// kSecAccessControlBiometryCurrentSet: each use behind the enrolled
    /// faces or fingers, void once they change.
    #[cfg_attr(target_abi = "sim", allow(dead_code))]
    const BIOMETRY_CURRENT_SET: usize = 1 << 3;

    /// A P-256 key of the Secure Enclave, found by its label.
    pub struct EnclaveKey {
        key: SecKey,
        public: Vec<u8>, // 0x04 ‖ X ‖ Y
    }

    impl EnclaveKey {
        fn from_key(key: SecKey) -> Option<EnclaveKey> {
            let public = key.public_key()?.external_representation()?.to_vec();
            (public.len() == 65).then_some(EnclaveKey { key, public })
        }

        fn load(label: &str) -> Option<EnclaveKey> {
            Self::load_with(label, None)
        }

        /// The key, its uses authenticated with ctx (the Face ID prompt's text).
        fn load_with(label: &str, ctx: Option<CFType>) -> Option<EnclaveKey> {
            let found = ItemSearchOptions::new()
                .class(ItemClass::key())
                .key_class(KeyClass::private())
                .label(label)
                .load_refs(true)
                .local_authentication_context(ctx)
                .search()
                .ok()?;
            found.into_iter().find_map(|r| match r {
                SearchResult::Ref(Reference::Key(key)) => Self::from_key(key),
                _ => None,
            })
        }

        /// A new key, replacing the previous one of that label.
        fn create(label: &str, protection: ProtectionMode, flags: usize) -> Result<EnclaveKey, String> {
            Self::forget(label);
            let access = SecAccessControl::create_with_protection(Some(protection), flags)
                .map_err(|e| format!("keychain: {e}"))?;
            let mut options = GenerateKeyOptions::default();
            options
                .set_key_type(KeyType::ec_sec_prime_random())
                .set_size_in_bits(256)
                .set_label(label)
                .set_location(Location::DataProtectionKeychain)
                .set_access_control(access);
            // The simulator has no Secure Enclave.
            #[cfg(not(target_abi = "sim"))]
            options.set_token(Token::SecureEnclave);
            let key = SecKey::new(&options).map_err(|e| format!("secure enclave: {e}"))?;
            Self::from_key(key).ok_or_else(|| "secure enclave: no public key".into())
        }

        fn forget(label: &str) {
            let _ = ItemSearchOptions::new()
                .class(ItemClass::key())
                .key_class(KeyClass::private())
                .label(label)
                .delete();
        }

        pub fn kid(&self) -> String {
            kid("p256", &self.public)
        }

        pub fn key_in(&self) -> Value {
            json!({"alg": "p256", "key": STANDARD.encode(&self.public)})
        }

        /// r ‖ s over SHA-256(msg).
        fn try_sign(&self, msg: &[u8]) -> Result<Vec<u8>, String> {
            let der = self
                .key
                .create_signature(Algorithm::ECDSASignatureMessageX962SHA256, msg)
                .map_err(|e| e.to_string())?;
            let sig = p256::ecdsa::Signature::from_der(&der).map_err(|e| e.to_string())?;
            Ok(sig.to_bytes().to_vec())
        }
    }

    pub struct Identity(EnclaveKey);

    impl Deref for Identity {
        type Target = EnclaveKey;
        fn deref(&self) -> &EnclaveKey {
            &self.0
        }
    }

    impl Identity {
        fn label(server: &str) -> String {
            format!("eria.identity.{server}")
        }

        pub fn load(server: &str) -> Option<Identity> {
            EnclaveKey::load(&Self::label(server)).map(Identity)
        }

        /// A new key, replacing the previous one: enrolling again binds a new key.
        pub fn create(server: &str) -> Result<Identity, String> {
            let protection = ProtectionMode::AccessibleWhenUnlockedThisDeviceOnly;
            EnclaveKey::create(&Self::label(server), protection, PRIVATE_KEY_USAGE).map(Identity)
        }

        pub fn forget(server: &str) {
            EnclaveKey::forget(&Self::label(server));
        }

        /// Empty when the enclave refuses (phone locked), which auth then refuses too.
        pub fn sign(&self, msg: &[u8]) -> Vec<u8> {
            self.0.try_sign(msg).unwrap_or_default()
        }
    }

    pub struct Bio(EnclaveKey, String);

    impl Deref for Bio {
        type Target = EnclaveKey;
        fn deref(&self) -> &EnclaveKey {
            &self.0
        }
    }

    impl Bio {
        fn label(server: &str) -> String {
            format!("eria.bio.{server}")
        }

        /// None when there is none, or when the enrolled faces or fingers
        /// changed (the key is then void, §1.2 « nouvelle clé biométrique »).
        pub fn load(server: &str) -> Option<Bio> {
            let label = Self::label(server);
            EnclaveKey::load(&label).map(|k| Bio(k, label))
        }

        /// Fails without Face ID or Touch ID set up: the phone stays an
        /// ordinary terminal. Needs a device passcode, as biometry does.
        pub fn create(server: &str) -> Result<Bio, String> {
            #[cfg(target_abi = "sim")]
            return Err(format!("no biometric key in the simulator ({server})"));
            #[cfg(not(target_abi = "sim"))]
            {
                let label = Self::label(server);
                EnclaveKey::create(
                    &label,
                    ProtectionMode::AccessibleWhenPasscodeSetThisDeviceOnly,
                    PRIVATE_KEY_USAGE | BIOMETRY_CURRENT_SET,
                )
                .map(|k| Bio(k, label))
            }
        }

        pub fn forget(server: &str) {
            EnclaveKey::forget(&Self::label(server));
        }

        /// Shows iOS's Face ID or Touch ID prompt with `reason` (what is
        /// signed, written by the Rust side, never by the interface) and
        /// blocks until it is answered; refused or cancelled, an error.
        ///
        /// The prompt is asked for explicitly, then the context is
        /// invalidated: iOS keeps the key's reference within the process,
        /// and a key used once with an evaluated context signed again
        /// without any prompt (seen on 2026-10-31).
        pub fn sign(&self, msg: &[u8], reason: &str) -> Result<Vec<u8>, String> {
            // SAFETY: a fresh LAContext, only used on this thread and by its
            // reply block; an Objective-C object is a CFTypeRef (toll-free).
            let ctx = unsafe { LAContext::new() };
            let (tx, rx) = std::sync::mpsc::channel();
            let reply = RcBlock::new(move |ok: Bool, _err: *mut NSError| {
                let _ = tx.send(ok.as_bool());
            });
            unsafe {
                ctx.evaluatePolicy_localizedReason_reply(
                    LAPolicy::DeviceOwnerAuthenticationWithBiometrics,
                    &NSString::from_str(reason),
                    &reply,
                )
            };
            let passed = rx.recv().unwrap_or(false);
            let signed = if passed {
                let cf = unsafe { CFType::wrap_under_get_rule(Retained::as_ptr(&ctx) as CFTypeRef) };
                EnclaveKey::load_with(&self.1, Some(cf))
                    .ok_or_else(|| "the biometric key is gone".to_string())
                    .and_then(|key| key.try_sign(msg))
            } else {
                Err("Face ID refused or cancelled".into())
            };
            unsafe { ctx.invalidate() };
            signed
        }
    }
}
