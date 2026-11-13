//! The internal TLS authority (AUTH-DESIGN §1.1): the relays and auth show
//! certificates signed by the coordinator's deployment key, carrying a fixed role
//! name. The app trusts only the deployment roots built into it, and checks
//! the role name, never the address it connected to.

use rustls::client::WebPkiServerVerifier;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::crypto::CryptoProvider;
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, RootCertStore, SignatureScheme};
use std::sync::Arc;

/// Roots of the house (eria-coordinator tls-root): the active deployment key and
/// its cold spare. The test root is accepted by development builds only
/// (build.rs refuses a release build without the real roots).
const ROOTS: &str = include_str!("../keys/roots.pem");
const TEST_ROOTS: &str = include_str!("../keys/test-roots.pem");

pub const ROLE_RELAY: &str = "relais-interieur";
/// The outer eria-ui-server, reached from the VPN (AUTH-DESIGN §2.3).
pub const ROLE_RELAY_OUT: &str = "relais-exterieur";
pub const ROLE_AUTH: &str = "auth";
pub const ROLE_COORDINATOR: &str = "coordinateur";

/// The house's root certificates (the test one in development builds only).
fn root_certs() -> Vec<CertificateDer<'static>> {
    let mut pem = ROOTS.to_string();
    if cfg!(debug_assertions) {
        pem.push_str(TEST_ROOTS);
    }
    CertificateDer::pem_slice_iter(pem.as_bytes()).flatten().collect()
}

/// The deployment keys: the Ed25519 keys of the house's roots, which sign
/// the app's release descriptors (AUTH-DESIGN §3.4). A root is self-signed:
/// its one SubjectPublicKeyInfo is its key, whose Ed25519 encoding is fixed.
pub fn deployment_keys() -> Vec<[u8; 32]> {
    const ED25519_SPKI: [u8; 12] = [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00];
    root_certs()
        .iter()
        .filter_map(|der| {
            let at = der.windows(ED25519_SPKI.len()).position(|w| w == ED25519_SPKI)? + ED25519_SPKI.len();
            der.get(at..at + 32)?.try_into().ok()
        })
        .collect()
}

fn roots() -> RootCertStore {
    let mut store = RootCertStore::empty();
    for cert in root_certs() {
        if let Err(e) = store.add(cert) {
            log::warn!("deployment root refused: {e}");
        }
    }
    store
}

fn provider() -> Arc<CryptoProvider> {
    Arc::new(rustls::crypto::ring::default_provider())
}

/// A TLS 1.3 client that accepts a certificate of the house for `role` only.
pub fn client_config(role: &str) -> Result<Arc<ClientConfig>, String> {
    client_config_for(&[role])
}

/// The same, for any of `roles` (the inner and the outer eria-ui-server).
pub fn client_config_for(roles: &[&str]) -> Result<Arc<ClientConfig>, String> {
    let inner = WebPkiServerVerifier::builder_with_provider(Arc::new(roots()), provider())
        .build()
        .map_err(|e| format!("no deployment root: {e}"))?;
    let role = roles
        .iter()
        .map(|r| ServerName::try_from(r.to_string()).map_err(|e| e.to_string()))
        .collect::<Result<Vec<_>, _>>()?;
    let config = ClientConfig::builder_with_provider(provider())
        .with_protocol_versions(&[&rustls::version::TLS13])
        .map_err(|e| e.to_string())?
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(RoleVerifier { inner, role }))
        .with_no_client_auth();
    Ok(Arc::new(config))
}

/// Checks the chain against the house's roots and the role name, whatever
/// address (an IP on the LAN) the connection was opened to.
#[derive(Debug)]
struct RoleVerifier {
    inner: Arc<WebPkiServerVerifier>,
    role: Vec<ServerName<'static>>,
}

impl ServerCertVerifier for RoleVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        ocsp_response: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        let mut result = Err(rustls::Error::General("no role".into()));
        for role in &self.role {
            result = self.inner.verify_server_cert(end_entity, intermediates, role, ocsp_response, now);
            if result.is_ok() {
                break;
            }
        }
        result
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls12_signature(message, cert, dss)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls13_signature(message, cert, dss)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.inner.supported_verify_schemes()
    }
}
