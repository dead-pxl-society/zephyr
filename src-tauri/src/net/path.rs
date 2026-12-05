//! A connection can have several open paths, but it sends data on only one selected path at a time.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

use iroh::{
    TransportAddr,
    endpoint::{Connection, PathEvent},
    protocol::{AcceptError, ProtocolHandler},
};
use iroh_blobs::BlobsProtocol;
use n0_future::StreamExt;
use serde::{Deserialize, Serialize};
use surrealdb::types::SurrealValue;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, SurrealValue)]
#[serde(rename_all = "lowercase")]
#[surreal(untagged, rename_all = "lowercase")]
pub enum PathKind {
    Direct,
    Relay,
    // A custom transport: match its `CustomAddr::id()` in `from_addr`.
    // Bluetooth,
    /// A custom transport with no variant of its own.
    Custom,
}

impl PathKind {
    pub fn from_addr(addr: &TransportAddr) -> Option<Self> {
        match addr {
            TransportAddr::Ip(_) => Some(Self::Direct),
            TransportAddr::Relay(_) => Some(Self::Relay),
            // TransportAddr::Custom(addr) if addr.id() == BLUETOOTH_TRANSPORT_ID => {
            //     Some(Self::Bluetooth)
            // }
            TransportAddr::Custom(_) => Some(Self::Custom),
            _ => None,
        }
    }
}

pub fn selected_kind(conn: &Connection) -> Option<PathKind> {
    conn.paths()
        .iter()
        .find(|path| path.is_selected())
        .and_then(|path| PathKind::from_addr(path.remote_addr()))
}

/// Selected kinds in order, without repeats in a row. The last one is current.
#[derive(Debug, Default, Clone)]
pub struct PathHistory {
    selected: Vec<PathKind>,
}

impl PathHistory {
    pub fn record(&mut self, kind: Option<PathKind>) {
        if let Some(kind) = kind
            && self.selected.last() != Some(&kind)
        {
            self.selected.push(kind);
        }
    }

    /// `resnapshot` runs only after dropped events (`Lagged`).
    pub fn apply(&mut self, event: PathEvent, resnapshot: impl FnOnce() -> Option<PathKind>) {
        match event {
            PathEvent::Selected { remote_addr, .. } => {
                self.record(PathKind::from_addr(&remote_addr))
            }
            PathEvent::Lagged { .. } => self.record(resnapshot()),
            _ => {}
        }
    }

    pub fn current(&self) -> Option<PathKind> {
        self.selected.last().copied()
    }

    /// A pooled connection can carry several transfers, so each one counts from its own mark.
    pub fn mark(&self) -> usize {
        self.selected.len().saturating_sub(1)
    }

    pub fn used_since(&self, mark: usize) -> Vec<PathKind> {
        let mut used = Vec::new();
        for kind in self.selected.iter().skip(mark) {
            if !used.contains(kind) {
                used.push(*kind);
            }
        }
        used
    }
}

/// Keyed by `stable_id`, which iroh-blobs also uses as `connection_id`.
#[derive(Debug, Clone, Default)]
pub struct ConnectionPaths(Arc<Mutex<HashMap<u64, PathHistory>>>);

impl ConnectionPaths {
    pub fn current(&self, connection_id: u64) -> Option<PathKind> {
        self.0.lock().unwrap().get(&connection_id)?.current()
    }

    pub fn mark(&self, connection_id: u64) -> Option<usize> {
        Some(self.0.lock().unwrap().get(&connection_id)?.mark())
    }

    pub fn used_since(&self, connection_id: u64, mark: usize) -> Option<Vec<PathKind>> {
        Some(self.0.lock().unwrap().get(&connection_id)?.used_since(mark))
    }

    /// Holds only a weak handle, so it never keeps the connection open.
    fn watch(&self, conn: &Connection) {
        let id = conn.stable_id() as u64;
        // Subscribe first, so no change is lost before the snapshot.
        let mut events = conn.path_events();
        let weak = conn.weak_handle();

        self.0
            .lock()
            .unwrap()
            .entry(id)
            .or_default()
            .record(selected_kind(conn));

        let paths = self.clone();
        tokio::spawn(async move {
            while let Some(event) = events.next().await {
                let resnapshot = || weak.upgrade().and_then(|conn| selected_kind(&conn));
                if let Some(history) = paths.0.lock().unwrap().get_mut(&id) {
                    history.apply(event, resnapshot);
                }
            }
            paths.0.lock().unwrap().remove(&id);
        });
    }
}

/// Provider events carry only a connection id, so the paths are recorded at accept.
#[derive(Debug, Clone)]
pub struct ObservedBlobs {
    inner: BlobsProtocol,
    paths: ConnectionPaths,
}

impl ObservedBlobs {
    pub fn new(inner: BlobsProtocol, paths: ConnectionPaths) -> Self {
        Self { inner, paths }
    }
}

impl ProtocolHandler for ObservedBlobs {
    async fn accept(&self, connection: Connection) -> Result<(), AcceptError> {
        self.paths.watch(&connection);
        self.inner.accept(connection).await
    }

    async fn shutdown(&self) {
        self.inner.shutdown().await
    }
}

#[cfg(test)]
mod tests {
    use super::{PathHistory, PathKind::*};

    #[test]
    fn collapses_repeats_and_ignores_unknown() {
        let mut history = PathHistory::default();
        history.record(Some(Relay));
        history.record(Some(Relay));
        history.record(None);
        history.record(Some(Direct));

        assert_eq!(history.current(), Some(Direct));
        assert_eq!(history.used_since(0), vec![Relay, Direct]);
    }

    #[test]
    fn lists_each_kind_once_in_order_of_first_use() {
        let mut history = PathHistory::default();
        for kind in [Relay, Direct, Relay, Direct] {
            history.record(Some(kind));
        }

        assert_eq!(history.used_since(0), vec![Relay, Direct]);
    }

    #[test]
    fn mark_includes_the_path_current_at_the_mark() {
        let mut history = PathHistory::default();
        history.record(Some(Relay));
        history.record(Some(Direct));

        let mark = history.mark();
        assert_eq!(history.used_since(mark), vec![Direct]);

        history.record(Some(Relay));
        assert_eq!(history.used_since(mark), vec![Direct, Relay]);
    }

    #[test]
    fn empty_history_has_no_paths() {
        let history = PathHistory::default();

        assert_eq!(history.current(), None);
        assert!(history.used_since(history.mark()).is_empty());
    }
}
