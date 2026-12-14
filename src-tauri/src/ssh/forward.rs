//! SSH TCP forwards are scoped to an authenticated transport. Each listener
//! and every accepted stream share the rule's cancellation token.
use super::{Client, Connection, Connections};
use crate::storage::profiles::{uid, Result};
use russh::{client, Channel};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    net::Ipv6Addr,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::State;
use tokio::{
    io::{self, AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::Semaphore,
    time::timeout,
};
use tokio_util::sync::CancellationToken;

const LOOP: &str = "127.0.0.1";
const LIMIT: Duration = Duration::from_secs(12);
type Handle = Arc<client::Handle<Client>>;
#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Local,
    Remote,
    Dynamic,
}
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Spec {
    pub kind: Kind,
    pub port: u16,
    pub host: String,
    pub target_port: u16,
}
#[derive(Clone, Serialize)]
pub struct Row {
    pub id: String,
    #[serde(flatten)]
    pub spec: Spec,
}
#[derive(Clone)]
struct Rule {
    row: Row,
    token: CancellationToken,
    capacity: Arc<Semaphore>,
    released: CancellationToken,
}
#[derive(Default)]
struct Registry {
    gate: tokio::sync::Mutex<()>,
    pending: Mutex<std::collections::BTreeSet<u16>>,
    active: Mutex<BTreeMap<String, Rule>>,
    closed: CancellationToken,
}
#[derive(Clone, Default)]
pub struct Hub(Arc<Registry>);

fn valid(host: &str) -> bool {
    !host.is_empty()
        && host.len() <= 253
        && (host.parse::<Ipv6Addr>().is_ok()
            || host
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-._".contains(&b)))
}
impl Hub {
    pub fn list(&self) -> Vec<Row> {
        self.0
            .active
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .values()
            .map(|v| v.row.clone())
            .collect()
    }
    pub(super) fn cancel_all(&self) {
        self.0.closed.cancel();
        self.0
            .active
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .clear();
    }
    pub async fn start(&self, c: &Connection, mut spec: Spec) -> Result<Row> {
        let _guard = self.0.gate.lock().await;
        if self.0.closed.is_cancelled() || c.handle.is_closed() {
            return Err("CLOSED".into());
        }
        if self.list().len() >= 32 {
            return Err("FORWARD_LIMIT".into());
        }
        if spec.kind == Kind::Dynamic {
            spec.host.clear();
            spec.target_port = 0
        } else if !valid(&spec.host) || spec.target_port == 0 {
            return Err("FORWARD_TARGET".into());
        }
        let listener = if spec.kind == Kind::Remote {
            if spec.port == 0 {
                return Err("FORWARD_TARGET".into());
            }
            if self
                .0
                .pending
                .lock()
                .unwrap_or_else(|poison| poison.into_inner())
                .contains(&spec.port)
                || self
                    .list()
                    .iter()
                    .any(|r| r.spec.kind == Kind::Remote && r.spec.port == spec.port)
            {
                return Err("FORWARD_BUSY".into());
            }
            match timeout(LIMIT, c.handle.tcpip_forward(LOOP, spec.port.into())).await {
                Ok(Ok(_)) => (),
                Ok(Err(_)) => return Err("FORWARD_REFUSED".into()),
                Err(_) => {
                    // An SSH global request already written may finish late.
                    // Queue cancellation before allowing another start for the port.
                    self.revoke(
                        spec.port,
                        c.handle.cancel_tcpip_forward(LOOP, spec.port.into()),
                    )
                    .await?;
                    return Err("TIMEOUT".into());
                }
            }
            None
        } else {
            let l = TcpListener::bind((LOOP, spec.port))
                .await
                .map_err(|_| "FORWARD_BUSY")?;
            spec.port = l.local_addr().map_err(|_| "FORWARD_BUSY")?.port();
            Some(l)
        };
        let row = Row { id: uid(), spec };
        let rule = Rule {
            row: row.clone(),
            token: self.0.closed.child_token(),
            capacity: Arc::new(Semaphore::new(64)),
            released: CancellationToken::new(),
        };
        {
            let mut map = self
                .0
                .active
                .lock()
                .unwrap_or_else(|poison| poison.into_inner());
            if rule.token.is_cancelled() {
                return Err("CLOSED".into());
            }
            map.insert(row.id.clone(), rule.clone());
        }
        if let Some(l) = listener {
            let h = c.handle.clone();
            let registry = self.clone();
            tokio::spawn(async move {
                loop {
                    let incoming =
                        tokio::select! {biased; _=rule.token.cancelled()=>break, v=l.accept()=>v};
                    let Ok((socket, addr)) = incoming else { break };
                    let Ok(slot) = rule.capacity.clone().try_acquire_owned() else {
                        continue;
                    };
                    let token = rule.token.clone();
                    let spec = rule.row.spec.clone();
                    let h = h.clone();
                    tokio::spawn(async move {
                        let _slot = slot;
                        tokio::select! {biased; _=token.cancelled()=>(),_=local(socket,h,spec,addr.port())=>()}
                    });
                }
                drop(l);
                rule.released.cancel();
                rule.token.cancel();
                registry
                    .0
                    .active
                    .lock()
                    .unwrap_or_else(|poison| poison.into_inner())
                    .remove(&rule.row.id);
            });
        }
        Ok(row)
    }
    pub async fn stop(&self, c: &Connection, id: &str) -> Result<()> {
        let _guard = self.0.gate.lock().await;
        let Some(rule) = self.detach(id) else {
            return Ok(());
        };
        if rule.row.spec.kind == Kind::Remote {
            let port = rule.row.spec.port;
            self.revoke(port, c.handle.cancel_tcpip_forward(LOOP, port.into()))
                .await?;
        } else {
            rule.released.cancelled().await;
        }
        Ok(())
    }
    fn detach(&self, id: &str) -> Option<Rule> {
        let rule = self
            .0
            .active
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .remove(id)?;
        rule.token.cancel();
        Some(rule)
    }
    async fn revoke<E>(
        &self,
        port: u16,
        request: impl std::future::Future<Output = std::result::Result<(), E>>,
    ) -> Result<()> {
        // Until acknowledgement even a dropped future must leave this port quarantined.
        self.0
            .pending
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .insert(port);
        if !matches!(timeout(LIMIT, request).await, Ok(Ok(()))) {
            return Err("FORWARD_STOP".into());
        }
        self.0
            .pending
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .remove(&port);
        Ok(())
    }
    pub(super) fn incoming(
        &self,
        address: &str,
        port: u32,
        channel: Channel<client::Msg>,
        reply: client::ChannelOpenHandle,
    ) {
        if address != LOOP {
            return;
        }
        let active = self
            .0
            .active
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        let Some(rule) = active
            .values()
            .find(|rule| {
                rule.row.spec.kind == Kind::Remote && u32::from(rule.row.spec.port) == port
            })
            .cloned()
        else {
            return;
        };
        let Ok(slot) = rule.capacity.try_acquire_owned() else {
            return;
        };
        tokio::spawn(async move {
            let _slot = slot;
            let spec = rule.row.spec;
            let bridge = async {
                let Ok(Ok(mut socket)) = timeout(
                    LIMIT,
                    TcpStream::connect((spec.host.as_str(), spec.target_port)),
                )
                .await
                else {
                    return;
                };
                reply.accept().await;
                let _ = io::copy_bidirectional(&mut socket, &mut channel.into_stream()).await;
            };
            tokio::select! {biased; _=rule.token.cancelled()=>(),_=bridge=>()}
        });
    }
}
async fn response(socket: &mut TcpStream, code: u8) -> io::Result<()> {
    socket.write_all(&[5, code, 0, 1, 0, 0, 0, 0, 0, 0]).await
}
async fn socks(socket: &mut TcpStream) -> io::Result<(String, u16)> {
    let invalid = || io::Error::from(io::ErrorKind::InvalidData);
    if socket.read_u8().await? != 5 {
        return Err(invalid());
    }
    let mut methods = vec![0; socket.read_u8().await? as usize];
    socket.read_exact(&mut methods).await?;
    if !methods.contains(&0) {
        socket.write_all(&[5, 255]).await?;
        return Err(invalid());
    }
    socket.write_all(&[5, 0]).await?;
    let mut head = [0; 4];
    socket.read_exact(&mut head).await?;
    if head[..3] != [5, 1, 0] {
        response(socket, 7).await?;
        return Err(invalid());
    }
    let host = match head[3] {
        1 => std::net::Ipv4Addr::from(socket.read_u32().await?).to_string(),
        4 => Ipv6Addr::from(socket.read_u128().await?).to_string(),
        3 => {
            let mut b = vec![0; socket.read_u8().await? as usize];
            socket.read_exact(&mut b).await?;
            String::from_utf8(b).map_err(|_| invalid())?
        }
        _ => {
            response(socket, 8).await?;
            return Err(invalid());
        }
    };
    let port = socket.read_u16().await?;
    if !valid(&host) || port == 0 {
        response(socket, 4).await?;
        return Err(invalid());
    }
    Ok((host, port))
}
async fn local(mut socket: TcpStream, h: Handle, spec: Spec, source: u16) -> io::Result<()> {
    let dynamic = spec.kind == Kind::Dynamic;
    let (host, port) = if dynamic {
        timeout(LIMIT, socks(&mut socket)).await??
    } else {
        (spec.host, spec.target_port)
    };
    let Ok(Ok(ch)) = timeout(
        LIMIT,
        h.channel_open_direct_tcpip(host, port.into(), LOOP, source.into()),
    )
    .await
    else {
        if dynamic {
            response(&mut socket, 5).await?
        }
        return Ok(());
    };
    if dynamic {
        response(&mut socket, 0).await?
    }
    io::copy_bidirectional(&mut socket, &mut ch.into_stream()).await?;
    Ok(())
}
fn find(pool: &Connections, id: &str) -> Result<Arc<Connection>> {
    pool.0
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .get(id)
        .cloned()
        .ok_or("CLOSED".into())
}
#[tauri::command]
pub async fn forward_start(
    connections: State<'_, Connections>,
    session_id: String,
    spec: Spec,
) -> Result<Row> {
    let c = find(&connections, &session_id)?;
    c.tunnels.start(&c, spec).await
}
#[tauri::command]
pub async fn forward_stop(
    connections: State<'_, Connections>,
    session_id: String,
    forward_id: String,
) -> Result<()> {
    let c = find(&connections, &session_id)?;
    c.tunnels.stop(&c, &forward_id).await
}
#[tauri::command]
pub fn forward_list(connections: State<'_, Connections>, session_id: String) -> Result<Vec<Row>> {
    Ok(find(&connections, &session_id)?.tunnels.list())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn socks_only_accepts_tcp_connect() {
        let l = TcpListener::bind((LOOP, 0)).await.unwrap();
        for (request, success) in [
            (vec![5, 1, 0, 3, 2, b'd', b'b', 0, 80], true),
            (vec![5, 3, 0, 1], false),
            (vec![5, 1, 0, 1, 127, 0, 0, 1, 0, 0], false),
        ] {
            let mut s = TcpStream::connect(l.local_addr().unwrap()).await.unwrap();
            let (mut peer, _) = l.accept().await.unwrap();
            s.write_all(&[5, 1, 0]).await.unwrap();
            s.write_all(&request).await.unwrap();
            let result = socks(&mut peer).await;
            assert_eq!(result.is_ok(), success);
            if let Ok(target) = result {
                assert_eq!(target, ("db".into(), 80))
            }
        }
    }
}

#[tokio::test]
async fn refused_stop_blocks_existing_and_new_bridges() {
    let hub = Hub::default();
    let token = hub.0.closed.child_token();
    let spec = Spec {
        kind: Kind::Remote,
        port: 9900,
        host: LOOP.into(),
        target_port: 22,
    };
    hub.0
        .active
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .insert(
            "r".into(),
            Rule {
                row: Row {
                    id: "r".into(),
                    spec,
                },
                token: token.clone(),
                capacity: Arc::new(Semaphore::new(1)),
                released: CancellationToken::new(),
            },
        );
    let rule = hub.detach("r").unwrap();
    assert_eq!(
        hub.revoke(rule.row.spec.port, async { Err(()) })
            .await
            .unwrap_err(),
        "FORWARD_STOP"
    );
    assert!(token.is_cancelled() && hub.list().is_empty());
    assert!(hub
        .0
        .pending
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .contains(&9900));
}
