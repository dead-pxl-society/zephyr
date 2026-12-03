use iroh::PublicKey;
use surrealdb::{Surreal, engine::local::Db};
use tauri::{Emitter, Manager};
use tokio::sync::Mutex;

use crate::{
    db::model::{
        Controller,
        contact_sync::{ContactEntry, ContactSyncController, ContactSyncState},
        family::FamilyController,
        peer::{NewPeer, Peer, PeerController, PeerKind, PeerPatch, TrustLevel},
    },
    error::Result,
    family::roster::SignedRoster,
    state::AppState,
    util::peer_cache::refresh_nearby,
};

/// Local edits, gossip and direct syncs race on read-merge-write.
static STORE_LOCK: Mutex<()> = Mutex::const_new(());

fn is_tracked(peer: &Peer) -> bool {
    peer.kind != PeerKind::Device
        && (peer.kind == PeerKind::Contact || peer.trust_level == TrustLevel::Blocked)
}

#[derive(Clone, Debug, PartialEq)]
pub struct PeerState {
    pub kind: PeerKind,
    pub trust_level: TrustLevel,
    pub alias: Option<String>,
}

impl PeerState {
    fn of(peer: &Peer) -> Self {
        Self {
            kind: peer.kind.clone(),
            trust_level: peer.trust_level.clone(),
            alias: peer.alias.clone(),
        }
    }
}

/// Skips our own id and family devices: the roster owns device rows.
pub fn desired_state(
    entry: &ContactEntry,
    self_id: PublicKey,
    roster: Option<&SignedRoster>,
    local: Option<&PeerState>,
) -> Option<PeerState> {
    if entry.endpoint_id == self_id || roster.is_some_and(|r| r.contains(&entry.endpoint_id)) {
        return None;
    }

    let kind = match local.map(|l| &l.kind) {
        Some(PeerKind::Device) => return None,
        Some(_) if entry.contact => PeerKind::Contact,
        Some(PeerKind::Contact) => PeerKind::Stranger,
        Some(kind) => kind.clone(),
        None if entry.contact => PeerKind::Contact,
        None if entry.trust_level == TrustLevel::Blocked => PeerKind::Stranger,
        None => return None,
    };

    let desired = PeerState {
        kind,
        trust_level: entry.trust_level.clone(),
        alias: entry.alias.clone(),
    };

    (local != Some(&desired)).then_some(desired)
}

/// Errors are only logged: the local change already happened.
pub async fn record_local_change(state: &AppState, peer: &Peer) {
    if peer.kind == PeerKind::Device {
        return;
    }

    let Ok(node) = state.node() else { return };

    let entry = {
        let _guard = STORE_LOCK.lock().await;

        let mut store = match ContactSyncController::state(state.db()).await {
            Ok(store) => store,
            Err(e) => {
                tracing::warn!("[contacts] failed to load store: {e}");
                return;
            }
        };

        if store
            .get(&peer.endpoint_id)
            .is_some_and(|e| e.matches(peer))
        {
            return;
        }

        let entry = store.record(peer, node.endpoint_id());
        if let Err(e) = ContactSyncController::set_state(state.db(), &store).await {
            tracing::warn!("[contacts] failed to persist store: {e}");
            return;
        }
        entry
    };

    if let Some(runtime) = state.family_runtime() {
        runtime.broadcast_contacts(&[entry]).await;
    }
}

/// Stamps with `updated_at`, so later edits on any device win.
pub async fn bootstrap(db: &Surreal<Db>, self_id: PublicKey) -> Result<()> {
    let _guard = STORE_LOCK.lock().await;

    let mut store = ContactSyncController::state(db).await?;
    let mut peers = PeerController::get_by_kind(db, PeerKind::Contact).await?;
    peers.extend(PeerController::get_blocked(db).await?);

    let missing: Vec<ContactEntry> = peers
        .iter()
        .filter(|p| is_tracked(p) && store.get(&p.endpoint_id).is_none())
        .map(|p| ContactEntry {
            endpoint_id: p.endpoint_id,
            contact: p.kind == PeerKind::Contact,
            trust_level: p.trust_level.clone(),
            alias: p.alias.clone(),
            name: p.name.clone(),
            platform: p.platform.clone(),
            ticket: p.ticket.clone(),
            stamp: p.updated_at.timestamp_millis().max(0) as u64,
            author: self_id,
        })
        .collect();

    if store.merge(&missing).is_empty() {
        return Ok(());
    }

    ContactSyncController::set_state(db, &store).await
}

pub async fn local_entries(db: &Surreal<Db>) -> Result<Vec<ContactEntry>> {
    Ok(ContactSyncController::state(db).await?.entries)
}

#[derive(Debug, Default)]
pub struct Applied {
    pub changed: bool,
    pub blocked: Vec<PublicKey>,
}

pub async fn apply_remote(
    db: &Surreal<Db>,
    self_id: PublicKey,
    incoming: &[ContactEntry],
) -> Result<Applied> {
    let _guard = STORE_LOCK.lock().await;

    let mut store: ContactSyncState = ContactSyncController::state(db).await?;
    let won = store.merge(incoming);
    if won.is_empty() {
        return Ok(Applied::default());
    }
    ContactSyncController::set_state(db, &store).await?;

    let roster = FamilyController::get_one(db)
        .await?
        .and_then(|row| row.signed_roster().ok());

    let mut applied = Applied::default();
    for entry in won {
        match apply_entry(db, self_id, roster.as_ref(), &entry).await {
            Ok(true) => {
                applied.changed = true;
                if entry.trust_level == TrustLevel::Blocked {
                    applied.blocked.push(entry.endpoint_id);
                }
            }
            Ok(false) => {}
            Err(e) => tracing::warn!("[contacts] failed to apply {}: {e}", entry.endpoint_id),
        }
    }

    Ok(applied)
}

async fn apply_entry(
    db: &Surreal<Db>,
    self_id: PublicKey,
    roster: Option<&SignedRoster>,
    entry: &ContactEntry,
) -> Result<bool> {
    let local = PeerController::get_by_endpoint_id(db, entry.endpoint_id).await?;
    let Some(desired) = desired_state(
        entry,
        self_id,
        roster,
        local.as_ref().map(PeerState::of).as_ref(),
    ) else {
        return Ok(false);
    };

    let peer = match local {
        Some(peer) => {
            let patch = PeerPatch {
                kind: Some(desired.kind),
                trust_level: Some(desired.trust_level),
                ..Default::default()
            };
            PeerController::update(db, &peer.id.to_string(), &patch).await?
        }
        None => {
            let new_peer = NewPeer {
                endpoint_id: entry.endpoint_id,
                ticket: entry.ticket.clone(),
                name: entry.name.clone(),
                platform: entry.platform.clone(),
                kind: Some(desired.kind),
                trust_level: Some(desired.trust_level),
                created_at: None,
                updated_at: None,
                last_seen: None,
            };
            PeerController::create(db, &new_peer).await?
        }
    };

    if peer.alias != desired.alias {
        PeerController::set_alias(db, &peer, desired.alias).await?;
    }

    Ok(true)
}

pub async fn on_applied(app: &tauri::AppHandle, applied: Applied) {
    if !applied.changed {
        return;
    }

    let state = app.state::<AppState>();
    for endpoint_id in applied.blocked {
        state.peer_cache().expire(endpoint_id);
        if let Ok(node) = state.node() {
            node.disconnect(endpoint_id).await;
        }
    }

    refresh_nearby(app).await;
    let _ = app.emit("contacts_updated", ());
}

#[cfg(test)]
mod tests {
    use iroh::SecretKey;
    use iroh_tickets::endpoint::EndpointTicket;

    use super::*;
    use crate::{
        family::roster::{RosterDoc, RosterMember},
        util::device::Platform,
    };

    fn entry(endpoint: PublicKey, contact: bool, trust_level: TrustLevel) -> ContactEntry {
        ContactEntry {
            endpoint_id: endpoint,
            contact,
            trust_level,
            alias: None,
            name: None,
            platform: None,
            ticket: EndpointTicket::from(iroh::EndpointAddr::from(endpoint)),
            stamp: 1,
            author: SecretKey::generate().public(),
        }
    }

    fn state(kind: PeerKind, trust_level: TrustLevel) -> PeerState {
        PeerState {
            kind,
            trust_level,
            alias: None,
        }
    }

    fn roster(members: &[&SecretKey]) -> SignedRoster {
        let doc = RosterDoc {
            version: 0,
            family_id: [1; 32],
            epoch: 1,
            members: members
                .iter()
                .map(|k| RosterMember {
                    endpoint_id: k.public(),
                    name: "dev".to_string(),
                    platform: Platform::Macos,
                    ticket: EndpointTicket::from(iroh::EndpointAddr::from(k.public())),
                })
                .collect(),
            author: members[0].public(),
            issued_at_ms: 0,
        };
        SignedRoster::sign(doc, members[0]).unwrap()
    }

    #[test]
    fn never_adds_ourselves() {
        let me = SecretKey::generate().public();
        let e = entry(me, true, TrustLevel::Trusted);
        assert_eq!(desired_state(&e, me, None, None), None);
    }

    #[test]
    fn never_touches_family_devices() {
        let me = SecretKey::generate();
        let laptop = SecretKey::generate();
        let r = roster(&[&me, &laptop]);

        let e = entry(laptop.public(), false, TrustLevel::Blocked);
        assert_eq!(desired_state(&e, me.public(), Some(&r), None), None);

        let other = SecretKey::generate().public();
        let e = entry(other, false, TrustLevel::Untrusted);
        let local = state(PeerKind::Device, TrustLevel::Trusted);
        assert_eq!(desired_state(&e, me.public(), None, Some(&local)), None);
    }

    #[test]
    fn existing_contact_is_not_duplicated_or_rewritten() {
        let me = SecretKey::generate().public();
        let x = SecretKey::generate().public();
        let e = entry(x, true, TrustLevel::Untrusted);
        let local = state(PeerKind::Contact, TrustLevel::Untrusted);
        assert_eq!(desired_state(&e, me, None, Some(&local)), None);
    }

    #[test]
    fn new_contact_and_new_block_create_rows() {
        let me = SecretKey::generate().public();
        let x = SecretKey::generate().public();

        let e = entry(x, true, TrustLevel::Trusted);
        assert_eq!(
            desired_state(&e, me, None, None),
            Some(state(PeerKind::Contact, TrustLevel::Trusted))
        );

        let e = entry(x, false, TrustLevel::Blocked);
        assert_eq!(
            desired_state(&e, me, None, None),
            Some(state(PeerKind::Stranger, TrustLevel::Blocked))
        );
    }

    #[test]
    fn tombstone_for_unknown_peer_creates_nothing() {
        let me = SecretKey::generate().public();
        let x = SecretKey::generate().public();
        let mut e = entry(x, false, TrustLevel::Untrusted);
        e.alias = Some("Ada".to_string());
        assert_eq!(desired_state(&e, me, None, None), None);
    }

    #[test]
    fn removal_demotes_contact_to_stranger() {
        let me = SecretKey::generate().public();
        let x = SecretKey::generate().public();
        let e = entry(x, false, TrustLevel::Untrusted);
        let local = state(PeerKind::Contact, TrustLevel::Untrusted);
        assert_eq!(
            desired_state(&e, me, None, Some(&local)),
            Some(state(PeerKind::Stranger, TrustLevel::Untrusted))
        );
    }

    #[test]
    fn block_keeps_kind_and_trust_follows_entry() {
        let me = SecretKey::generate().public();
        let x = SecretKey::generate().public();
        let local = state(PeerKind::Contact, TrustLevel::Untrusted);

        let e = entry(x, true, TrustLevel::Blocked);
        assert_eq!(
            desired_state(&e, me, None, Some(&local)),
            Some(state(PeerKind::Contact, TrustLevel::Blocked))
        );

        let e = entry(x, true, TrustLevel::Trusted);
        assert_eq!(
            desired_state(&e, me, None, Some(&local)),
            Some(state(PeerKind::Contact, TrustLevel::Trusted))
        );
    }

    #[test]
    fn alias_is_set_and_cleared() {
        let me = SecretKey::generate().public();
        let x = SecretKey::generate().public();
        let plain = state(PeerKind::Contact, TrustLevel::Untrusted);
        let aliased = PeerState {
            alias: Some("Ada".to_string()),
            ..plain.clone()
        };

        let mut e = entry(x, true, TrustLevel::Untrusted);
        e.alias = Some("Ada".to_string());
        assert_eq!(
            desired_state(&e, me, None, Some(&plain)),
            Some(aliased.clone())
        );
        assert_eq!(desired_state(&e, me, None, Some(&aliased)), None);

        e.alias = None;
        assert_eq!(desired_state(&e, me, None, Some(&aliased)), Some(plain));
    }
}
