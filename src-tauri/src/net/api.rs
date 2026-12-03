use std::path::{Path, PathBuf};

use iroh::{EndpointAddr, EndpointId};
use iroh_blobs::ticket::BlobTicket;
use iroh_tickets::endpoint::EndpointTicket;
use tauri::{Emitter, Manager};
use tokio::sync::mpsc;

use crate::{
    error::{Error, Result},
    net::proto::share::{PeerInfo, ShareInfo},
    net::util::canonicalized_path_to_string,
    sharing::{handle_parcel_add, handle_parcel_remove, handle_selected_files},
    state::AppState,
    transfer::{handle_export_events, handle_get_progress},
    util::{
        file::{FileEntry, calculate_selection_hash},
        parcel::{Parcel, map_files_to_parcel},
    },
    window::show_window,
};

pub async fn download_inner(
    ticket: BlobTicket,
    peer: Option<PeerInfo>,
    state: &AppState,
    app: &tauri::AppHandle,
) -> Result<u64> {
    let node = state.node()?;

    let download_dir = app.path().download_dir()?;
    let temp_dir = app.path().temp_dir()?;

    let (progress_tx, progress_rx) = mpsc::unbounded_channel();
    let (export_tx, export_rx) = mpsc::unbounded_channel();

    let transfer_id = node
        .receive(ticket, &download_dir, temp_dir, progress_tx, export_tx)
        .await?;

    tauri::async_runtime::spawn(handle_get_progress(app.clone(), peer, progress_rx, false));
    tauri::async_runtime::spawn(handle_export_events(app.clone(), export_rx));

    Ok(transfer_id)
}

#[tauri::command]
pub async fn download(
    ticket: BlobTicket,
    peer: Option<PeerInfo>,
    state: tauri::State<'_, AppState>,
    app: tauri::AppHandle,
) -> Result<u64> {
    download_inner(ticket, peer, state.inner(), &app).await
}

#[tauri::command]
pub async fn import(
    files: Vec<String>,
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<Parcel> {
    let paths: Vec<PathBuf> = files.iter().map(PathBuf::from).collect();
    let parcel = Parcel::new_with_files(files);

    let file_hash = calculate_selection_hash(paths.iter().map(PathBuf::as_path));
    state.set_last_selection_hash(file_hash);

    handle_selected_files(paths, &app, &parcel);

    Ok(parcel)
}

#[tauri::command]
pub async fn add_parcel_files(
    parcel: Parcel,
    files: Vec<String>,
    app: tauri::AppHandle,
) -> Result<Parcel> {
    let mut entries = parcel.files.clone().unwrap_or_default();
    entries.retain(|entry| !files.contains(&entry.path));
    entries.extend(map_files_to_parcel(files.clone()));

    let pending = pending_parcel(parcel, entries);
    let paths = files.iter().map(PathBuf::from).collect();
    handle_parcel_add(paths, &app, &pending);

    Ok(pending)
}

/// `files` takes the paths of the parcel's top-level files, as in
/// `Parcel::files`.
#[tauri::command]
pub async fn remove_parcel_files(
    parcel: Parcel,
    files: Vec<String>,
    app: tauri::AppHandle,
) -> Result<Parcel> {
    let names = files
        .iter()
        .map(|path| {
            let name = Path::new(path)
                .file_name()
                .ok_or_else(|| Error::InvalidPath(path.clone()))?;
            canonicalized_path_to_string(name, true)
        })
        .collect::<Result<Vec<_>>>()?;

    let mut entries = parcel.files.clone().unwrap_or_default();
    entries.retain(|entry| !files.contains(&entry.path));

    let pending = pending_parcel(parcel, entries);
    handle_parcel_remove(names, &app, &pending);

    Ok(pending)
}

fn pending_parcel(parcel: Parcel, files: Vec<FileEntry>) -> Parcel {
    Parcel {
        total_files: Some(files.len()),
        files: Some(files),
        size: None,
        ticket: None,
        hash: None,
        ..parcel
    }
}

#[tauri::command]
pub async fn push(
    endpoint_id: EndpointId,
    info: ShareInfo,
    state: tauri::State<'_, AppState>,
) -> Result<usize> {
    let node = state.node()?;

    let cache = state.peer_cache();
    let peer = cache
        .get(endpoint_id)
        .and_then(|p| p.addr)
        .unwrap_or_else(|| EndpointAddr::from(endpoint_id));

    let request_id = node.share.share(info, node.router.endpoint(), peer).await?;

    Ok(request_id)
}

#[tauri::command]
pub async fn answer_share_request(
    request_id: usize,
    accepted: bool,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let (_, tx) = state
        .share_requests()
        .remove(&request_id)
        .ok_or(Error::ShareRequestExpired)?;

    tx.send(accepted).map_err(|_| Error::ShareRequestExpired)
}

#[tauri::command]
pub async fn cancel_share_request(
    request_id: usize,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    state.node()?.share.cancel(request_id);

    Ok(())
}

#[tauri::command]
pub fn open_parcel_in_share_window(
    parcel: Parcel,
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    if state.parcel_cache().hash(parcel.id).is_none() {
        return Err(Error::ParcelNotFound);
    }

    let window = app
        .get_webview_window("share")
        .ok_or_else(|| Error::NoWindowWithLabel("share".to_string()))?;

    app.emit_to("share", "share:open_parcel", &parcel)?;
    show_window(&window);

    Ok(())
}

#[tauri::command]
pub fn delete_imported_tag(parcel_id: usize, state: tauri::State<'_, AppState>) {
    let parcel_cache = state.parcel_cache();
    parcel_cache.delete(parcel_id);
}

#[tauri::command]
pub async fn endpoint_ticket(state: tauri::State<'_, AppState>) -> Result<EndpointTicket> {
    let node = state.node()?;

    Ok(EndpointTicket::new(node.router.endpoint().addr()))
}
