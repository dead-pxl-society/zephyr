use dashmap::{DashMap, mapref::entry::Entry};
use iroh_blobs::{Hash, api::TempTag};

use crate::error::{Error, Result};

pub struct ParcelCache {
    parcels: DashMap<usize, TempTag>,
}

impl ParcelCache {
    pub fn new() -> Self {
        Self {
            parcels: DashMap::new(),
        }
    }

    pub fn add(&self, id: usize, tag: TempTag) -> Option<TempTag> {
        self.parcels.insert(id, tag)
    }

    pub fn hash(&self, id: usize) -> Option<Hash> {
        self.parcels.get(&id).map(|tag| tag.hash())
    }

    /// Replaces the tag only if the parcel still points at `expected`, so a
    /// concurrent update cannot silently discard another one.
    pub fn swap(&self, id: usize, expected: Hash, tag: TempTag) -> Result<()> {
        match self.parcels.entry(id) {
            Entry::Occupied(mut entry) if entry.get().hash() == expected => {
                drop(entry.insert(tag));
                Ok(())
            }
            Entry::Occupied(_) => Err(Error::ParcelChanged),
            Entry::Vacant(_) => Err(Error::ParcelNotFound),
        }
    }

    pub fn delete(&self, id: usize) {
        let removed_entry = self.parcels.remove(&id);
        if let Some((_k, tag)) = removed_entry {
            drop(tag);
        }
    }

    pub fn delete_all(&self) {
        self.parcels.clear();
    }
}
