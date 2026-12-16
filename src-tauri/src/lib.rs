mod ai;
mod monitor;
pub mod platform;
pub mod pty;
pub mod sftp;
pub mod ssh;
pub mod storage;

use platform::credentials::{Backend, Credentials, VaultState};
use serde::Serialize;
use std::sync::{Arc, Mutex};
use storage::vault::Failure;
use tauri::{Manager, State};
use zeroize::Zeroizing;

type Store = Arc<Mutex<Credentials>>;
type Result<T> = std::result::Result<T, Failure>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Environment {
    os: &'static str,
    arch: &'static str,
    version: &'static str,
    ssh_config: Option<String>,
    config_exists: Option<bool>,
    agent: platform::agent::Availability,
    vault: VaultState,
}

async fn with_store<T: Send + 'static>(
    state: State<'_, Store>,
    f: impl FnOnce(&mut Credentials) -> Result<T> + Send + 'static,
) -> Result<T> {
    let store = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = store.lock().unwrap_or_else(|poison| poison.into_inner());
        f(&mut guard)
    })
    .await
    .map_err(|_| Failure::Internal)?
}

#[tauri::command]
async fn environment(state: State<'_, Store>) -> Result<Environment> {
    let config = dirs::home_dir().map(|home| platform::ssh_config(&home));
    Ok(Environment {
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        version: env!("CARGO_PKG_VERSION"),
        config_exists: config.as_ref().and_then(|p| match p.metadata() {
            Ok(m) => Some(m.is_file()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Some(false),
            Err(_) => None,
        }),
        ssh_config: config.map(|p| p.to_string_lossy().into_owned()),
        agent: platform::agent::status().await,
        vault: with_store(state, |s| s.state()).await?,
    })
}

#[tauri::command]
async fn credential_probe(state: State<'_, Store>) -> Result<Backend> {
    with_store(state, |s| s.probe()).await
}

#[tauri::command]
async fn vault_unlock(
    state: State<'_, Store>,
    password: String,
    create: bool,
) -> Result<VaultState> {
    if !cfg!(target_os = "linux") {
        return Err(Failure::NativeUnavailable);
    }
    let password = Zeroizing::new(password);
    with_store(state, move |s| {
        s.unlock(&password, create)?;
        s.state()
    })
    .await
}

#[tauri::command]
async fn vault_lock(state: State<'_, Store>) -> Result<VaultState> {
    if !cfg!(target_os = "linux") {
        return Err(Failure::NativeUnavailable);
    }
    with_store(state, |s| {
        s.lock();
        s.state()
    })
    .await
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(ai::Hub::default())
        .manage(ssh::Connections::default())
        .manage(sftp::transfer::Queue::default())
        .manage(pty::Panes::default())
        .setup(|app| {
            app.manage(ai::config::Catalog(
                app.path().app_local_data_dir()?.join("providers.v1.json"),
            ));
            app.manage(storage::profiles::Library(
                app.path().app_local_data_dir()?.join("profiles.v1.json"),
            ));
            let path = app.path().app_local_data_dir()?.join("vault.v1.json");
            app.manage(Arc::new(Mutex::new(Credentials::new(path))));
            platform::window::open(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            environment,
            ai::config::ai_config,
            ai::ai_start,
            ai::ai_cancel,
            ai::ai_reset,
            ai::guard::ai_review,
            credential_probe,
            vault_unlock,
            vault_lock,
            storage::profiles::profiles,
            ssh::config::ssh_import,
            ssh::ssh_connect,
            ssh::ssh_disconnect,
            ssh::forward::forward_start,
            ssh::forward::forward_stop,
            ssh::forward::forward_list,
            monitor::process_list,
            monitor::process_prepare,
            monitor::process_signal,
            sftp::sftp_list,
            sftp::sftp_resolve,
            sftp::sftp_modify,
            sftp::editor::file_read,
            sftp::editor::file_save,
            sftp::transfer::transfer_start,
            sftp::transfer::transfer_cancel,
            pty::pty_open,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_ack,
            pty::pty_close
        ])
        .run(tauri::generate_context!())
        .expect("ShellCraft startup failed");
}
