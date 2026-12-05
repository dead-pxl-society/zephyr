use std::{collections::BTreeMap, sync::Arc};

use iroh_blobs::{
    protocol::ChunkRangesSeq,
    provider::events::{ProviderMessage, RequestUpdate},
};
use n0_future::{FuturesUnordered, StreamExt};
use tauri::Emitter;
use tokio::sync::mpsc;

use crate::{
    error::Result,
    events::{BlobConnectionEvent, SendEventType, SendProgressEvent},
    net::{
        export::{
            ExportEvent, ExportEventType, GetEventType, GetProgressEvent, PerConnectionProgress,
        },
        path::ConnectionPaths,
        proto::share::PeerInfo,
    },
    notifications::set_transfer_progress,
    util::throttle::{PROGRESS_INTERVAL, ProgressThrottle},
};

async fn per_request_progress(
    app: tauri::AppHandle,
    connection_id: u64,
    request_id: u64,
    connections: Arc<std::sync::Mutex<BTreeMap<u64, PerConnectionProgress>>>,
    mut rx: irpc::channel::mpsc::Receiver<RequestUpdate>,
    report: bool,
    paths: ConnectionPaths,
) {
    let endpoint_id = if let Some(connection) = connections.lock().unwrap().get_mut(&connection_id)
    {
        connection.requests.insert(request_id, ());
        connection.endpoint_id.clone()
    } else {
        println!("got request for unknown connection {connection_id}");
        return;
    };

    let mut throttle = ProgressThrottle::new(PROGRESS_INTERVAL);
    let mut path_mark = None;

    while let Ok(Some(msg)) = rx.recv().await {
        match msg {
            RequestUpdate::Started(msg) => {
                path_mark = paths.mark(connection_id);
                let event = SendProgressEvent {
                    event_type: SendEventType::Started,
                    connection_id,
                    request_id,
                    endpoint_id: endpoint_id.clone(),
                    size: Some(msg.size),
                    progress: None,
                    network_path: paths.current(connection_id),
                    network_paths: None,
                };
                if report {
                    let _ = app.emit("send_progress", &event);
                }
            }
            RequestUpdate::Progress(msg) => {
                if !throttle.ready(()) {
                    continue;
                }
                let event = SendProgressEvent {
                    event_type: SendEventType::Progress,
                    connection_id,
                    request_id,
                    endpoint_id: endpoint_id.clone(),
                    size: None,
                    progress: Some(msg.end_offset),
                    network_path: paths.current(connection_id),
                    network_paths: None,
                };
                if report {
                    let _ = app.emit("send_progress", &event);
                }
            }
            RequestUpdate::Completed(_) => {
                let event = SendProgressEvent {
                    event_type: SendEventType::Completed,
                    connection_id,
                    request_id,
                    endpoint_id: endpoint_id.clone(),
                    size: None,
                    progress: None,
                    network_path: paths.current(connection_id),
                    network_paths: path_mark.and_then(|mark| paths.used_since(connection_id, mark)),
                };
                if report {
                    let _ = app.emit("send_progress", &event);
                }

                connections
                    .lock()
                    .unwrap()
                    .get_mut(&connection_id)
                    .map(|c| c.requests.remove(&request_id));
            }
            RequestUpdate::Aborted(_) => {
                let event = SendProgressEvent {
                    event_type: SendEventType::Aborted,
                    connection_id,
                    request_id,
                    endpoint_id: endpoint_id.clone(),
                    size: None,
                    progress: None,
                    network_path: None,
                    network_paths: None,
                };
                if report {
                    let _ = app.emit("send_progress", &event);
                }
                connections
                    .lock()
                    .unwrap()
                    .get_mut(&connection_id)
                    .map(|c| c.requests.remove(&request_id));
            }
        }
    }

    // Clean up on finish
    connections
        .lock()
        .unwrap()
        .get_mut(&connection_id)
        .map(|c| c.requests.remove(&request_id));
}

pub(crate) async fn handle_provider_progress(
    app: tauri::AppHandle,
    mut recv: mpsc::Receiver<ProviderMessage>,
    paths: ConnectionPaths,
) -> Result<()> {
    let connections = Arc::new(std::sync::Mutex::new(
        BTreeMap::<u64, PerConnectionProgress>::new(),
    ));
    let mut tasks = FuturesUnordered::new();

    loop {
        tokio::select! {
            biased;
            item = recv.recv() => {
                let Some(item) = item else { break };

                match item {
                    ProviderMessage::ClientConnectedNotify(msg) => {
                        let endpoint_id = msg.endpoint_id
                            .map(|id| id.fmt_short().to_string())
                            .unwrap_or_else(|| "?".into());
                        let connection_id = msg.connection_id;

                        let event = BlobConnectionEvent {
                            endpoint_id: endpoint_id.clone(),
                            connection_id,
                            connected: true,
                        };

                        connections.lock().unwrap().insert(
                            connection_id,
                            PerConnectionProgress {
                                requests: BTreeMap::new(),
                                endpoint_id: endpoint_id.clone(),
                            },
                        );

                        let _ = app.emit("blobs_connection", &event);
                    }
                    ProviderMessage::ConnectionClosed(msg) => {
                        if let Some(connection) = connections.lock().unwrap().remove(&msg.connection_id) {
                            let event = BlobConnectionEvent {
                                endpoint_id: connection.endpoint_id,
                                connection_id: msg.connection_id,
                                connected: false,
                            };
                            let _ = app.emit("blobs_connection", &event);
                        }
                    }
                    ProviderMessage::GetRequestReceivedNotify(msg) => {
                        let request_id = msg.request_id;
                        let connection_id = msg.connection_id;
                        let connections = connections.clone();
                        let app = app.clone();

                        let is_size_probe = msg.request.ranges == ChunkRangesSeq::verified_child_sizes();

                        tasks.push(per_request_progress(app, connection_id, request_id, connections, msg.rx, !is_size_probe, paths.clone()));
                    }
                    _ => {}
                }
            }
            Some(_) = tasks.next(), if !tasks.is_empty() => {}
        }
    }

    Ok(())
}

pub(crate) async fn handle_get_progress(
    app: tauri::AppHandle,
    peer: Option<PeerInfo>,
    mut receiver: mpsc::UnboundedReceiver<GetProgressEvent>,
    chime_on_start: bool,
) -> Result<()> {
    let mut throttle = ProgressThrottle::new(PROGRESS_INTERVAL);
    let mut total_size = None;
    let mut last_percent = None;

    while let Some(mut msg) = receiver.recv().await {
        if msg.event_type == GetEventType::Progress && !throttle.ready(()) {
            continue;
        }

        let announces = matches!(
            msg.event_type,
            GetEventType::Connecting | GetEventType::Started
        );
        if announces && peer.is_some() {
            msg.from = peer.clone();
        }

        if msg.event_type == GetEventType::Started {
            total_size = msg.total_size;
            if chime_on_start {
                let _ = app.emit("sound:play", "loading");
            }
        }

        if msg.event_type == GetEventType::Progress
            && let (Some(offset), Some(total)) = (msg.progress, total_size.filter(|t| *t > 0))
        {
            // Progress can tick far more often than a notification can usefully change.
            let percent = offset.min(total).saturating_mul(100) / total;
            if last_percent != Some(percent) {
                last_percent = Some(percent);
                set_transfer_progress(&app, msg.transfer_id, percent as f64 / 100.0).await;
            }
        }

        let _ = app.emit("get_progress", &msg);
    }

    Ok(())
}

pub(crate) async fn handle_export_events(
    app: tauri::AppHandle,
    mut receiver: mpsc::UnboundedReceiver<ExportEvent>,
) -> Result<()> {
    let mut throttle = ProgressThrottle::new(PROGRESS_INTERVAL);

    while let Some(msg) = receiver.recv().await {
        match msg.event_type {
            ExportEventType::Progress => {
                if !throttle.ready(msg.name.clone()) {
                    continue;
                }
            }
            ExportEventType::Done | ExportEventType::Error => throttle.forget(&msg.name),
            _ => {}
        }
        let _ = app.emit("export_event", &msg);
    }

    Ok(())
}
