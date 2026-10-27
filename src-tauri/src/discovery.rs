//! Finds eria-ui-server on the LAN: it advertises `_eria-ui._tcp` over mDNS,
//! with its ERIA network in the TXT key `net` (none: the default network).
//! The address can always be typed instead.

use serde::Serialize;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

const SERVICE_TYPE: &str = "_eria-ui._tcp.local.";

#[derive(Clone, Serialize)]
pub struct Found {
    pub name: String,
    pub url: String,
    /// The server's ERIA network, proposed as its name when added.
    pub network: Option<String>,
}

#[derive(Default)]
pub struct Discovery {
    found: Mutex<BTreeMap<String, Found>>,
}

impl Discovery {
    pub fn list(&self) -> Vec<Found> {
        self.found.lock().unwrap().values().cloned().collect()
    }

    /// Browses in the background for the whole life of the app.
    pub fn start(self: &Arc<Self>, app: AppHandle) {
        let daemon = match mdns_sd::ServiceDaemon::new() {
            Ok(d) => d,
            Err(e) => return log::warn!("mDNS unavailable, the address must be typed: {e}"),
        };
        let events = match daemon.browse(SERVICE_TYPE) {
            Ok(rx) => rx,
            Err(e) => return log::warn!("mDNS browse failed: {e}"),
        };
        let this = self.clone();
        std::thread::spawn(move || {
            let _daemon = daemon; // keeps browsing while this thread lives
            while let Ok(event) = events.recv() {
                let changed = match event {
                    mdns_sd::ServiceEvent::ServiceResolved(info) => {
                        let Some(ip) = info.get_addresses_v4().into_iter().next() else {
                            continue;
                        };
                        let name = info
                            .get_fullname()
                            .trim_end_matches(SERVICE_TYPE)
                            .trim_end_matches('.')
                            .to_string();
                        let url = format!("http://{ip}:{}", info.get_port());
                        let network = info.get_property_val_str("net").map(String::from);
                        this.found.lock().unwrap().insert(
                            info.get_fullname().to_string(),
                            Found { name, url, network },
                        );
                        true
                    }
                    mdns_sd::ServiceEvent::ServiceRemoved(_, fullname) => {
                        this.found.lock().unwrap().remove(&fullname).is_some()
                    }
                    _ => false,
                };
                if changed {
                    let _ = app.emit("eria://servers", this.list());
                }
            }
        });
    }
}
