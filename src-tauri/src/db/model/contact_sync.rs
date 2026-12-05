use std::cmp::Ordering;

use iroh::PublicKey;
use iroh_tickets::endpoint::EndpointTicket;
use serde::{Deserialize, Serialize};
use surrealdb::{
    Surreal,
    engine::local::Db,
    types::{Datetime, SurrealValue},
};
use surrealitos::{SurrealId, extract_id};

use crate::{
    db::model::peer::{Peer, PeerKind, TrustLevel},
    error::{Error, Result},
    family::gossip::next_stamp,
    util::device::Platform,
};

/// Entries with `contact: false` are kept as tombstones, so a removed contact
/// does not return from another device.
#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct ContactEntry {
    pub endpoint_id: PublicKey,
    pub contact: bool,
    pub trust_level: TrustLevel,
    pub alias: Option<String>,
    /// Used only to create a missing row.
    pub name: Option<String>,
    pub platform: Option<Platform>,
    pub ticket: EndpointTicket,
    pub stamp: u64,
    pub author: PublicKey,
}

impl ContactEntry {
    pub fn supersedes(&self, other: &ContactEntry) -> bool {
        match self.stamp.cmp(&other.stamp) {
            Ordering::Greater => true,
            Ordering::Less => false,
            Ordering::Equal => self.author.as_bytes() < other.author.as_bytes(),
        }
    }

    pub fn matches(&self, peer: &Peer) -> bool {
        self.contact == (peer.kind == PeerKind::Contact)
            && self.trust_level == peer.trust_level
            && self.alias == peer.alias
    }
}

#[derive(Clone, Debug, Default)]
pub struct ContactSyncState {
    pub entries: Vec<ContactEntry>,
}

impl ContactSyncState {
    pub fn get(&self, endpoint_id: &PublicKey) -> Option<&ContactEntry> {
        self.entries.iter().find(|e| &e.endpoint_id == endpoint_id)
    }

    pub fn max_stamp(&self) -> Option<u64> {
        self.entries.iter().map(|e| e.stamp).max()
    }

    pub fn record(&mut self, peer: &Peer, author: PublicKey) -> ContactEntry {
        let entry = ContactEntry {
            endpoint_id: peer.endpoint_id,
            contact: peer.kind == PeerKind::Contact,
            trust_level: peer.trust_level.clone(),
            alias: peer.alias.clone(),
            name: peer.name.clone(),
            platform: peer.platform.clone(),
            ticket: peer.ticket.clone(),
            stamp: next_stamp(self.max_stamp()),
            author,
        };

        self.merge(std::slice::from_ref(&entry));
        entry
    }

    /// Returns the entries that won.
    pub fn merge(&mut self, incoming: &[ContactEntry]) -> Vec<ContactEntry> {
        let mut changed = Vec::new();

        for entry in incoming {
            match self
                .entries
                .iter_mut()
                .find(|e| e.endpoint_id == entry.endpoint_id)
            {
                Some(local) => {
                    if entry.supersedes(local) {
                        *local = entry.clone();
                        changed.push(entry.clone());
                    }
                }
                None => {
                    self.entries.push(entry.clone());
                    changed.push(entry.clone());
                }
            }
        }

        changed
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, SurrealValue)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct ContactSync {
    pub id: SurrealId,
    pub created_at: Datetime,
    pub updated_at: Datetime,

    /// Hex postcard, so entries need no SurrealDB schema.
    #[serde(default)]
    #[surreal(default)]
    pub entries: String,
}

impl ContactSync {
    pub fn state(&self) -> ContactSyncState {
        ContactSyncState {
            entries: decode(&self.entries),
        }
    }
}

fn encode(state: &ContactSyncState) -> Result<String> {
    Ok(hex::encode(postcard::to_stdvec(&state.entries)?))
}

fn decode(stored: &str) -> Vec<ContactEntry> {
    hex::decode(stored)
        .ok()
        .and_then(|bytes| postcard::from_bytes(&bytes).ok())
        .unwrap_or_default()
}

#[derive(Clone, Debug, Serialize, SurrealValue)]
struct ContactSyncContent {
    entries: String,
    created_at: Datetime,
    updated_at: Datetime,
}

#[derive(Clone, Debug, Serialize, SurrealValue)]
struct ContactSyncMerge {
    entries: String,
    updated_at: Datetime,
}

pub struct ContactSyncController;

impl ContactSyncController {
    pub async fn get_one(db: &Surreal<Db>) -> Result<Option<ContactSync>> {
        let mut results = db.query("SELECT * FROM contact_sync LIMIT 1").await?;
        let row: Option<ContactSync> = results.take(0)?;
        Ok(row)
    }

    pub async fn state(db: &Surreal<Db>) -> Result<ContactSyncState> {
        Ok(Self::get_one(db)
            .await?
            .map(|row| row.state())
            .unwrap_or_default())
    }

    pub async fn set_state(db: &Surreal<Db>, state: &ContactSyncState) -> Result<()> {
        let entries = encode(state)?;

        match Self::get_one(db).await? {
            Some(row) => {
                let merge = ContactSyncMerge {
                    entries,
                    updated_at: Datetime::default(),
                };
                let updated: Option<ContactSync> = db
                    .update((
                        "contact_sync",
                        extract_id(&row.id.to_string(), "contact_sync"),
                    ))
                    .merge(merge)
                    .await?;
                updated.ok_or(Error::StoreData("contact_sync".to_string()))?;
            }
            None => {
                let content = ContactSyncContent {
                    entries,
                    created_at: Datetime::default(),
                    updated_at: Datetime::default(),
                };
                let created: Option<ContactSync> =
                    db.create("contact_sync").content(content).await?;
                created.ok_or(Error::StoreData("contact_sync".to_string()))?;
            }
        }

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use iroh::SecretKey;

    use super::*;

    fn entry(endpoint: &SecretKey, contact: bool, stamp: u64, author: &SecretKey) -> ContactEntry {
        let endpoint_id = endpoint.public();
        ContactEntry {
            endpoint_id,
            contact,
            trust_level: TrustLevel::Untrusted,
            alias: None,
            name: None,
            platform: None,
            ticket: EndpointTicket::from(iroh::EndpointAddr::from(endpoint_id)),
            stamp,
            author: author.public(),
        }
    }

    #[test]
    fn one_entry_per_endpoint() {
        let x = SecretKey::generate();
        let a = SecretKey::generate();
        let b = SecretKey::generate();
        let mut state = ContactSyncState::default();

        state.merge(&[entry(&x, true, 1, &a)]);
        state.merge(&[entry(&x, true, 2, &b)]);

        assert_eq!(state.entries.len(), 1);
        assert_eq!(state.entries[0].stamp, 2);
    }

    #[test]
    fn newer_stamp_wins_and_older_is_ignored() {
        let x = SecretKey::generate();
        let a = SecretKey::generate();
        let mut state = ContactSyncState::default();

        state.merge(&[entry(&x, true, 5, &a)]);
        assert!(state.merge(&[entry(&x, false, 4, &a)]).is_empty());
        assert!(state.get(&x.public()).unwrap().contact);

        assert_eq!(state.merge(&[entry(&x, false, 6, &a)]).len(), 1);
        assert!(!state.get(&x.public()).unwrap().contact);
    }

    #[test]
    fn tombstone_loses_to_later_re_add() {
        let x = SecretKey::generate();
        let a = SecretKey::generate();
        let mut state = ContactSyncState::default();

        state.merge(&[entry(&x, false, 10, &a)]);
        state.merge(&[entry(&x, true, 11, &a)]);
        assert!(state.get(&x.public()).unwrap().contact);
    }

    #[test]
    fn equal_stamps_converge_on_both_sides() {
        let x = SecretKey::generate();
        let a = SecretKey::generate();
        let b = SecretKey::generate();
        let ea = entry(&x, true, 7, &a);
        let eb = entry(&x, false, 7, &b);

        let mut left = ContactSyncState::default();
        left.merge(std::slice::from_ref(&ea));
        left.merge(std::slice::from_ref(&eb));

        let mut right = ContactSyncState::default();
        right.merge(&[eb]);
        right.merge(&[ea]);

        assert_eq!(left.entries, right.entries);
    }

    #[test]
    fn merge_is_idempotent() {
        let x = SecretKey::generate();
        let a = SecretKey::generate();
        let mut state = ContactSyncState::default();
        let e = entry(&x, true, 3, &a);

        assert_eq!(state.merge(std::slice::from_ref(&e)).len(), 1);
        assert!(state.merge(&[e]).is_empty());
    }

    #[test]
    fn stored_form_roundtrips() {
        let x = SecretKey::generate();
        let a = SecretKey::generate();
        let mut state = ContactSyncState::default();
        state.merge(&[entry(&x, true, 3, &a)]);

        assert_eq!(decode(&encode(&state).unwrap()), state.entries);
    }
}
