use std::{
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};

use iroh::EndpointAddr;
use tauri::{Emitter, Manager};
use tokio::sync::mpsc;

use crate::{
    error::Result,
    events::{PeerDiscoveryEvent, PeerDiscoveryType},
    net::proto::identity::IdentityMessage,
    state::AppState,
};

pub(crate) async fn exchange_identity(
    app: tauri::AppHandle,
    remote_addr: EndpointAddr,
) -> Result<()> {
    let state = app.state::<AppState>();
    let identity = state.node()?.identity.clone();

    identity.exchange(remote_addr.id).await?;

    Ok(())
}

/// The UI saves the name as the user types; wait for the typing to stop.
const NAME_PUSH_DELAY: Duration = Duration::from_secs(3);
static NAME_PUSH_GENERATION: AtomicU64 = AtomicU64::new(0);

pub(crate) fn schedule_name_push(app: &tauri::AppHandle) {
    let generation = NAME_PUSH_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();

    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(NAME_PUSH_DELAY).await;
        if NAME_PUSH_GENERATION.load(Ordering::SeqCst) != generation {
            return;
        }

        let state = app.state::<AppState>();
        if let Some(runtime) = state.family_runtime() {
            runtime.announce_name().await;
        }

        let Ok(node) = state.node() else { return };
        let peer_cache = state.peer_cache();
        for peer in peer_cache.list() {
            if peer_cache.is_blocked(peer.endpoint_id).await {
                continue;
            }

            let identity = node.identity.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = identity.exchange(peer.endpoint_id).await {
                    tracing::warn!("[identity] name push to {} failed: {e}", peer.endpoint_id);
                }
            });
        }
    });
}

pub(crate) async fn handle_identity_protocol(
    app: tauri::AppHandle,
    mut receiver: mpsc::Receiver<IdentityMessage>,
) -> Result<()> {
    let state = app.state::<AppState>();

    let peer_cache = state.peer_cache();
    while let Some(msg) = receiver.recv().await {
        match msg {
            IdentityMessage::RemoteUser { user, endpoint_id } => {
                let ephemeral = match peer_cache.enrich(endpoint_id, user).await {
                    Ok(Some(ephemeral)) => ephemeral,
                    Ok(None) => continue,
                    Err(e) => {
                        tracing::warn!("[identity] failed to enrich peer {endpoint_id}: {e}");
                        continue;
                    }
                };

                let event = PeerDiscoveryEvent {
                    event_type: PeerDiscoveryType::Enriched,
                    peer: ephemeral,
                    last_seen: None,
                };
                let _ = app.emit("peer_discovery", event);
            }
        }
    }

    Ok(())
}
