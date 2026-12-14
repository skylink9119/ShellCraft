pub mod config;
pub mod forward;
mod jump;
use crate::{
    platform::agent,
    storage::profiles::{uid, Auth, Library, Profile, Result},
    Store,
};
use russh::{
    client,
    keys::{
        agent::{client::AgentClient, AgentSessionBinding},
        HashAlg, PrivateKeyWithHashAlg, PublicKeyOrCertificate,
    },
    Channel, Disconnect,
};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{Emitter, Manager, State};
use tokio::time::timeout;
use zeroize::Zeroizing;

type Shared<T> = Arc<Mutex<T>>;
pub struct Client {
    tunnels: forward::Hub,
    expected: Option<String>,
    seen: Shared<Option<String>>,
    // Set only after authentication and an explicit forwarding opt-in.
    forwarding: Shared<Option<AgentSessionBinding>>,
}
impl client::Handler for Client {
    type Error = russh::Error;
    async fn check_server_key(
        &mut self,
        key: &PublicKeyOrCertificate,
    ) -> std::result::Result<bool, Self::Error> {
        let actual = key.public_key().fingerprint(HashAlg::Sha256).to_string();
        let ok = self.expected.as_ref() == Some(&actual);
        *self
            .seen
            .lock()
            .unwrap_or_else(|poison| poison.into_inner()) = Some(actual);
        Ok(ok)
    }
    async fn server_channel_open_forwarded_tcpip(
        &mut self,
        channel: Channel<client::Msg>,
        address: &str,
        port: u32,
        _origin: &str,
        _source_port: u32,
        reply: client::ChannelOpenHandle,
        _session: &mut client::Session,
    ) -> std::result::Result<(), Self::Error> {
        self.tunnels.incoming(address, port, channel, reply);
        Ok(())
    }
    async fn server_channel_open_agent_forward(
        &mut self,
        channel: Channel<client::Msg>,
        reply: client::ChannelOpenHandle,
        _session: &mut client::Session,
    ) -> std::result::Result<(), Self::Error> {
        let Some(binding) = self
            .forwarding
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .clone()
        else {
            return Ok(());
        };
        tokio::spawn(async move {
            let Ok(stream) = agent::connect().await else {
                return;
            };
            let mut local = AgentClient::connect(stream);
            if !matches!(
                timeout(Duration::from_secs(4), local.bind_session(&binding, true)).await,
                Ok(Ok(()))
            ) {
                return;
            }
            reply.accept().await;
            let _ =
                tokio::io::copy_bidirectional(&mut local.into_inner(), &mut channel.into_stream())
                    .await;
        });
        Ok(())
    }
}
pub struct Connection {
    pub(crate) sftp: tokio::sync::Mutex<Option<Arc<crate::sftp::Remote>>>,
    pub(crate) pending_process: Mutex<Option<crate::monitor::Pending>>,
    pub handle: Arc<client::Handle<Client>>,
    pub tunnels: forward::Hub,
    hops: Vec<Connection>,
    pub forward_agent: bool,
    pub agent_confirmed: tokio::sync::Mutex<bool>,
}
#[derive(Clone, Default)]
pub struct Connections(pub Shared<HashMap<String, Arc<Connection>>>);

async fn close_handle(h: &client::Handle<Client>) {
    if !h.is_closed() {
        let _ = timeout(
            Duration::from_secs(2),
            h.disconnect(Disconnect::ByApplication, "Closing", "en"),
        )
        .await;
    }
}
impl Connection {
    async fn close_route(&self) {
        close_handle(&self.handle).await;
        for hop in self.hops.iter().rev() {
            close_handle(&hop.handle).await
        }
    }
}
impl Drop for Connection {
    fn drop(&mut self) {
        self.tunnels.cancel_all();
        if let Ok(rt) = tokio::runtime::Handle::try_current() {
            let h = self.handle.clone();
            let hops = std::mem::take(&mut self.hops);
            rt.spawn(async move {
                close_handle(&h).await;
                for hop in hops.into_iter().rev() {
                    close_handle(&hop.handle).await
                }
            });
        }
    }
}

async fn disk<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| "IO")?
}
pub async fn connect(
    lib: Library,
    store: Store,
    p: Profile,
    secret: Option<String>,
    trust: Option<String>,
) -> Result<Connection> {
    let secret = secret.map(Zeroizing::new);
    p.check()?;
    let mut hops: Vec<Connection> = Vec::new();
    if !p.proxy_jump.is_empty() {
        let catalog = lib.clone();
        let route = jump::route(&p, &disk(move || catalog.jump_profiles()).await?)?;
        for hop in route {
            let c = open(
                lib.clone(),
                store.clone(),
                hop,
                None,
                trust.as_deref(),
                hops.last(),
                true,
            )
            .await
            .map_err(|e| {
                if e == "MISSING_SECRET" {
                    "JUMP_SECRET".to_owned()
                } else {
                    e
                }
            })?;
            hops.push(c);
        }
    }
    let mut target = open(lib, store, p, secret, trust.as_deref(), hops.last(), false).await?;
    target.hops = hops;
    Ok(target)
}
async fn open(
    lib: Library,
    store: Store,
    p: Profile,
    secret: Option<Zeroizing<String>>,
    confirmation: Option<&str>,
    via: Option<&Connection>,
    jump: bool,
) -> Result<Connection> {
    let endpoint = p.endpoint();
    let (catalog, key) = (lib.clone(), endpoint.clone());
    let prior = disk(move || catalog.pin(&key, None)).await?;
    let trust = confirmation.and_then(|v| match v.split_once('|') {
        Some((hash, addr)) if addr == endpoint => Some(hash.to_owned()),
        None if !jump => Some(v.to_owned()),
        _ => None,
    });
    let expected = prior.clone().or(trust.clone());
    let tunnels = forward::Hub::default();
    let seen = Shared::default();
    let forwarding = Shared::default();
    let handler = Client {
        tunnels: tunnels.clone(),
        expected: expected.clone(),
        seen: seen.clone(),
        forwarding: forwarding.clone(),
    };
    let cfg = client::Config {
        keepalive_interval: (p.keep_alive != 0).then(|| Duration::from_secs(p.keep_alive.into())),
        keepalive_max: 3,
        nodelay: true,
        ..Default::default()
    };
    let connected = if let Some(parent) = via {
        let ch = parent
            .handle
            .channel_open_direct_tcpip(&p.host, p.port.into(), "127.0.0.1", 0)
            .await
            .map_err(|_| "JUMP_REFUSED")?;
        client::connect_stream(Arc::new(cfg), ch.into_stream(), handler).await
    } else {
        client::connect(Arc::new(cfg), (p.host.as_str(), p.port), handler).await
    };
    let mut handle = match connected {
        Ok(h) => h,
        Err(_) => {
            let actual = seen
                .lock()
                .unwrap_or_else(|poison| poison.into_inner())
                .clone();
            let label = if jump || via.is_some() {
                format!("|{endpoint}")
            } else {
                String::new()
            };
            return Err(match actual {
                Some(hash) if expected.is_none() => format!("UNTRUSTED|{hash}{label}"),
                Some(hash) if expected.as_ref() != Some(&hash) => {
                    format!("HOST_CHANGED|{hash}{label}")
                }
                _ => "CONNECT_FAILED".to_owned(),
            });
        }
    };
    if prior.is_none() {
        let catalog = lib.clone();
        disk(move || catalog.pin(&endpoint, trust.as_deref())).await?;
    }
    let auth = p.clone();
    let credential = tauri::async_runtime::spawn_blocking(move || -> Result<_> {
        let password = match secret {
            Some(s) => s,
            None if auth.has_secret => lib.secret(&store, &auth)?,
            None => Zeroizing::new(String::new()),
        };
        let key = if auth.auth == Auth::Key {
            let path = config::local_key(&auth.identity_file)?;
            let meta = std::fs::metadata(&path).map_err(|_| "KEY_PATH")?;
            if !meta.is_file() || meta.len() > 1024 * 1024 {
                return Err("KEY_PATH".into());
            }
            let text = Zeroizing::new(std::fs::read_to_string(path).map_err(|_| "KEY_PATH")?);
            Some(
                russh::keys::decode_secret_key(
                    &text,
                    (!password.is_empty()).then_some(password.as_str()),
                )
                .map_err(|_| "KEY_DECODE")?,
            )
        } else {
            None
        };
        Ok((password, key))
    })
    .await
    .map_err(|_| "IO")??;
    let (password, key) = credential;
    let authenticated = match p.auth {
        Auth::Password => {
            if password.is_empty() {
                return Err("MISSING_SECRET".into());
            }
            handle
                .authenticate_password(&p.user, password.as_str())
                .await
                .map_err(|_| "AUTH_FAILED")?
                .success()
        }
        Auth::Key => {
            let hash = handle
                .best_supported_rsa_hash()
                .await
                .map_err(|_| "AUTH_FAILED")?
                .flatten();
            handle
                .authenticate_publickey(
                    &p.user,
                    PrivateKeyWithHashAlg::new(Arc::new(key.ok_or("KEY_DECODE")?), hash),
                )
                .await
                .map_err(|_| "AUTH_FAILED")?
                .success()
        }
        Auth::Agent => {
            let mut local =
                AgentClient::connect(agent::connect().await.map_err(|_| "AGENT_UNAVAILABLE")?);
            if let Some(binding) = handle.agent_session_binding() {
                let _ = local.bind_session(binding, false).await;
            }
            let keys = local
                .request_identities()
                .await
                .map_err(|_| "AGENT_UNAVAILABLE")?;
            if keys.is_empty() {
                return Err("AGENT_EMPTY".into());
            }
            let hash = handle
                .best_supported_rsa_hash()
                .await
                .map_err(|_| "AUTH_FAILED")?
                .flatten();
            let mut success = false;
            for id in keys {
                if handle
                    .authenticate_publickey_with(
                        &p.user,
                        id.public_key().into_owned(),
                        hash,
                        &mut local,
                    )
                    .await
                    .is_ok_and(|r| r.success())
                {
                    success = true;
                    break;
                }
            }
            success
        }
    };
    if !authenticated {
        return Err("AUTH_FAILED".into());
    }
    if p.forward_agent {
        let binding = handle.agent_session_binding().ok_or("AGENT_UNAVAILABLE")?;
        let mut local =
            AgentClient::connect(agent::connect().await.map_err(|_| "AGENT_UNAVAILABLE")?);
        local
            .bind_session(binding, true)
            .await
            .map_err(|_| "AGENT_BIND")?;
        *forwarding
            .lock()
            .unwrap_or_else(|poison| poison.into_inner()) = Some(binding.clone());
    }
    Ok(Connection {
        sftp: tokio::sync::Mutex::default(),
        pending_process: Mutex::default(),
        handle: Arc::new(handle),
        tunnels,
        hops: vec![],
        forward_agent: p.forward_agent,
        agent_confirmed: tokio::sync::Mutex::new(false),
    })
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    profile: Profile,
    secret: Option<String>,
    trust: Option<String>,
    test_only: bool,
}
#[tauri::command]
pub async fn ssh_connect(
    app: tauri::AppHandle,
    lib: State<'_, Library>,
    state: State<'_, Store>,
    connections: State<'_, Connections>,
    request: Request,
) -> Result<String> {
    let profile = request.profile;
    let id = profile.id.clone();
    let connection = timeout(
        Duration::from_secs(35),
        connect(
            lib.inner().clone(),
            state.inner().clone(),
            profile,
            request.secret,
            request.trust,
        ),
    )
    .await
    .map_err(|_| "TIMEOUT")??;
    if request.test_only {
        connection.close_route().await;
        return Ok(String::new());
    }
    let session = uid();
    if !id.is_empty() {
        let catalog = lib.inner().clone();
        let _ = disk(move || catalog.recent(&id)).await;
    }
    connections
        .0
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .insert(session.clone(), Arc::new(connection));
    crate::monitor::start(app.clone(), connections.inner().clone(), session.clone());
    let id = session.clone();
    let pool = connections.inner().clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_millis(750)).await;
            let Some(c) = pool
                .0
                .lock()
                .unwrap_or_else(|poison| poison.into_inner())
                .get(&id)
                .cloned()
            else {
                return;
            };
            if c.handle.is_closed() || c.hops.iter().any(|h| h.handle.is_closed()) {
                let _ = app.emit_to("main", "ssh:closed", &id);
                let _ =
                    ssh_disconnect(app.state(), app.state(), app.state(), app.state(), id).await;
                break;
            }
        }
    });
    Ok(session)
}
#[tauri::command]
pub async fn ssh_disconnect(
    ai: State<'_, crate::ai::Hub>,
    transfers: State<'_, crate::sftp::transfer::Queue>,
    connections: State<'_, Connections>,
    panes: State<'_, crate::pty::Panes>,
    session_id: String,
) -> Result<()> {
    let connection = connections
        .0
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .remove(&session_id);
    if let Some(c) = &connection {
        c.tunnels.cancel_all();
    }
    ai.clear(&session_id);
    transfers.cancel_session(&session_id).await;
    panes.close_session(&session_id);
    if let Some(c) = connection {
        c.close_route().await;
    }
    Ok(())
}
