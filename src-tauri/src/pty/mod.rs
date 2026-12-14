use crate::{
    ssh::{Connection, Connections},
    storage::profiles::{uid, Result},
};
use russh::{client::Msg, ChannelMsg};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{
    ipc::{Channel, InvokeResponseBody},
    State,
};
use tokio::{
    sync::{mpsc, Semaphore},
    time::timeout,
};

type Shell = russh::Channel<Msg>;
enum Input {
    Data(Vec<u8>),
    Resize(u32, u32),
}
#[derive(Clone)]
struct Endpoint {
    session: String,
    input: mpsc::Sender<Input>,
    credit: Arc<Semaphore>,
}
#[derive(Default, Clone)]
pub struct Panes(Arc<Mutex<HashMap<String, Endpoint>>>);
impl Panes {
    pub(crate) fn has_session(&self, id: &str) -> bool {
        self.0
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .values()
            .any(|pane| pane.session == id)
    }
    pub fn close_session(&self, id: &str) {
        self.0
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .retain(|_, v| v.session != id)
    }
    fn get(&self, id: &str) -> Result<Endpoint> {
        self.0
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .get(id)
            .cloned()
            .ok_or("CLOSED".into())
    }
}

async fn accepted(channel: &mut Shell, early: &mut Vec<u8>) -> Result<()> {
    loop {
        match channel.wait().await {
            Some(ChannelMsg::Success) => return Ok(()),
            Some(ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. })
                if early.len() + data.len() <= 1024 * 1024 =>
            {
                early.extend_from_slice(&data)
            }
            Some(ChannelMsg::Failure) => return Err("CHANNEL_REJECTED".into()),
            None
            | Some(
                ChannelMsg::Close
                | ChannelMsg::Eof
                | ChannelMsg::Data { .. }
                | ChannelMsg::ExtendedData { .. },
            ) => return Err("PTY_REFUSED".into()),
            _ => (),
        }
    }
}

pub async fn shell(connection: &Connection, cols: u32, rows: u32) -> Result<(Shell, Vec<u8>)> {
    let mut channel = connection
        .handle
        .channel_open_session()
        .await
        .map_err(|_| "CLOSED")?;
    let mut early = vec![];
    channel
        .request_pty(true, "xterm-256color", cols, rows, 0, 0, &[])
        .await
        .map_err(|_| "PTY_REFUSED")?;
    accepted(&mut channel, &mut early)
        .await
        .map_err(|_| "PTY_REFUSED")?;
    // Request on every session. OpenSSH can reject duplicates after it has
    // installed a connection-wide socket. Never ignore a first refusal.
    let mut confirmed = if connection.forward_agent {
        Some(connection.agent_confirmed.lock().await)
    } else {
        None
    };
    if let Some(previous) = &confirmed {
        channel
            .agent_forward(true)
            .await
            .map_err(|_| "AGENT_REFUSED")?;
        match accepted(&mut channel, &mut early).await {
            Ok(()) => (),
            Err(e) if e == "CHANNEL_REJECTED" && **previous => (),
            Err(_) => return Err("AGENT_REFUSED".into()),
        }
    }
    channel
        .request_shell(true)
        .await
        .map_err(|_| "PTY_REFUSED")?;
    accepted(&mut channel, &mut early)
        .await
        .map_err(|_| "PTY_REFUSED")?;
    if let Some(v) = confirmed.as_mut() {
        **v = true
    }
    Ok((channel, early))
}

const WINDOW: usize = 2 * 1024 * 1024;
async fn pump(
    channel: Shell,
    early: Vec<u8>,
    output: Channel,
    mut input: mpsc::Receiver<Input>,
    credit: Arc<Semaphore>,
) {
    let (mut rx, tx) = channel.split();
    let read = async {
        for chunk in early.chunks(65536) {
            if output
                .send(InvokeResponseBody::Raw(chunk.to_vec()))
                .is_err()
            {
                return;
            }
        }
        while let Some(msg) = rx.wait().await {
            match msg {
                ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. } => {
                    for block in data.chunks(65536) {
                        let Ok(permit) = credit.acquire_many(block.len() as u32).await else {
                            return;
                        };
                        permit.forget();
                        if output
                            .send(InvokeResponseBody::Raw(block.to_vec()))
                            .is_err()
                        {
                            return;
                        }
                    }
                }
                ChannelMsg::Eof | ChannelMsg::Close => break,
                _ => (),
            }
        }
    };
    let write = async {
        while let Some(msg) = input.recv().await {
            let result = match msg {
                Input::Data(bytes) => tx.data_bytes(bytes).await,
                Input::Resize(cols, rows) => tx.window_change(cols, rows, 0, 0).await,
            };
            if result.is_err() {
                break;
            }
        }
    };
    tokio::select! {_=read=>(),_=write=>()}
    let _ = output.send(InvokeResponseBody::Raw(Vec::new()));
    let _ = tx.close().await;
}
#[tauri::command]
pub async fn pty_open(
    connections: State<'_, Connections>,
    panes: State<'_, Panes>,
    session_id: String,
    output: Channel,
    cols: u16,
    rows: u16,
) -> Result<String> {
    let connection = connections
        .0
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .get(&session_id)
        .cloned()
        .ok_or("CLOSED")?;
    let (channel, early) = timeout(
        Duration::from_secs(15),
        shell(&connection, cols.max(2).into(), rows.max(1).into()),
    )
    .await
    .map_err(|_| "TIMEOUT")??;
    let (input, receiver) = mpsc::channel(64);
    let id = uid();
    let credit = Arc::new(Semaphore::new(WINDOW - early.len()));
    let pool = panes.inner().clone();
    let pane_id = id.clone();
    {
        let sessions = connections
            .0
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        if !sessions.contains_key(&session_id) {
            return Err("CLOSED".into());
        }
        pool.0
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .insert(
                id.clone(),
                Endpoint {
                    session: session_id,
                    input,
                    credit: credit.clone(),
                },
            );
    }
    tokio::spawn(async move {
        pump(channel, early, output, receiver, credit).await;
        pool.0
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .remove(&pane_id);
    });
    Ok(id)
}
#[tauri::command]
pub async fn pty_write(panes: State<'_, Panes>, request: tauri::ipc::Request<'_>) -> Result<()> {
    let pane_id = request
        .headers()
        .get("x-pane-id")
        .and_then(|v| v.to_str().ok())
        .ok_or("CLOSED")?
        .to_owned();
    let tauri::ipc::InvokeBody::Raw(raw) = request.body() else {
        return Err("INPUT_LIMIT".into());
    };
    if raw.len() > 65536 {
        return Err("INPUT_LIMIT".into());
    }
    panes
        .get(&pane_id)?
        .input
        .send(Input::Data(raw.clone()))
        .await
        .map_err(|_| "CLOSED".into())
}
#[tauri::command]
pub async fn pty_resize(
    panes: State<'_, Panes>,
    pane_id: String,
    cols: u16,
    rows: u16,
) -> Result<()> {
    panes
        .get(&pane_id)?
        .input
        .send(Input::Resize(cols.max(2).into(), rows.max(1).into()))
        .await
        .map_err(|_| "CLOSED".into())
}
#[tauri::command]
pub fn pty_ack(panes: State<'_, Panes>, pane_id: String, bytes: u32) {
    if let Ok(endpoint) = panes.get(&pane_id) {
        let credit = endpoint.credit;
        credit.add_permits((bytes as usize).min(WINDOW.saturating_sub(credit.available_permits())));
    }
}
#[tauri::command]
pub fn pty_close(panes: State<'_, Panes>, pane_id: String) {
    panes
        .0
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .remove(&pane_id);
}
