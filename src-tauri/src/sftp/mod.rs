pub mod editor;
pub mod path;
pub mod text;
pub mod transfer;
use crate::ssh::{Connection, Connections};
use path::RemotePath;
use russh_sftp::{
    client::{error::Error, RawSftpSession},
    protocol::{FileAttributes, OpenFlags, StatusCode},
};
use serde::{Deserialize, Serialize};
use std::{sync::Arc, time::Duration};
use tauri::State;
use tokio::sync::Mutex;

type Result<T> = std::result::Result<T, &'static str>;
const INVALID: &str = "REMOTE_PATH";
const READ: &str = "SFTP_IO";
const EXISTS: &str = "TARGET_EXISTS";
const CHUNK: usize = 32768;
const ATOMIC: &str = "posix-rename@openssh.com";

pub(crate) struct Remote {
    s: RawSftpSession,
    atomic: bool,
    edits: Mutex<()>,
}
fn error(e: Error) -> &'static str {
    match e {
        Error::Status(s) if s.status_code == StatusCode::PermissionDenied => "SFTP_DENIED",
        Error::Status(s) if s.status_code == StatusCode::NoSuchFile => "SFTP_MISSING",
        Error::Timeout => "TIMEOUT",
        _ => READ,
    }
}
fn posix(raw: &str) -> Result<RemotePath> {
    if raw.chars().any(char::is_control) || raw.contains('\u{fffd}') {
        return Err(INVALID);
    }
    RemotePath::new(raw).map_err(|_| INVALID)
}
fn leaf(parent: &RemotePath, name: &str) -> Result<String> {
    let path = parent.child(name).map_err(|_| INVALID)?;
    Ok(posix(path.as_str())?.as_str().into())
}
fn conn(pool: &Connections, id: &str) -> Result<Arc<Connection>> {
    pool.0
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .get(id)
        .cloned()
        .ok_or("CLOSED")
}
async fn acquire(c: &Connection) -> Result<Arc<Remote>> {
    let mut cache = c.sftp.lock().await;
    if let Some(remote) = cache.as_ref() {
        return Ok(remote.clone());
    }
    let remote = tokio::time::timeout(Duration::from_secs(15), async {
        let mut ch = c.handle.channel_open_session().await.map_err(|_| READ)?;
        ch.request_subsystem(true, "sftp").await.map_err(|_| READ)?;
        loop {
            match ch.wait().await {
                Some(russh::ChannelMsg::Success) => break,
                Some(russh::ChannelMsg::WindowAdjusted { .. }) => continue,
                _ => return Err("SFTP_UNAVAILABLE"),
            }
        }
        let s = RawSftpSession::new(ch.into_stream());
        let v = s.init().await.map_err(error)?;
        Ok(Arc::new(Remote {
            s,
            atomic: v.extensions.get(ATOMIC).is_some_and(|x| x == "1"),
            edits: Mutex::new(()),
        }))
    })
    .await
    .map_err(|_| "TIMEOUT")??;
    *cache = Some(remote.clone());
    Ok(remote)
}

fn kind(a: &FileAttributes) -> &'static str {
    match a.permissions.unwrap_or_default() & 0o170000 {
        0o100000 => "file",
        0o040000 => "dir",
        0o120000 => "link",
        _ => "other",
    }
}
fn attrs(mode: u32) -> FileAttributes {
    FileAttributes {
        permissions: Some(mode),
        ..FileAttributes::empty()
    }
}
fn same(a: &FileAttributes, b: &FileAttributes) -> bool {
    a.size == b.size
        && a.mtime == b.mtime
        && a.permissions == b.permissions
        && a.uid == b.uid
        && a.gid == b.gid
}
async fn verify_open(s: &RawSftpSession, p: &str, h: &str, a: &FileAttributes) -> Result<()> {
    if !same(a, &s.fstat(h).await.map_err(error)?.attrs)
        || !same(a, &s.lstat(p).await.map_err(error)?.attrs)
    {
        return Err("FILE_CHANGED");
    }
    Ok(())
}
#[tauri::command]
pub async fn sftp_resolve(
    connections: State<'_, Connections>,
    session_id: String,
    path: String,
) -> Result<Entry> {
    let c = conn(&connections, &session_id)?;
    let remote = acquire(&c).await?;
    let result = async {
        let s = &remote.s;
        let path = s
            .realpath(posix(&path)?.as_str())
            .await
            .map_err(error)?
            .files
            .into_iter()
            .next()
            .ok_or(INVALID)?
            .filename;
        let path = posix(&path)?.as_str().to_owned();
        let a = s.lstat(&path).await.map_err(error)?.attrs;
        if !matches!(kind(&a), "file" | "dir") {
            return Err(INVALID);
        }
        Ok(Entry {
            name: path.rsplit('/').next().ok_or(INVALID)?.into(),
            path,
            kind: kind(&a),
            size: a.size,
            modified: a.mtime,
            mode: a.permissions.map(|m| m & 0o7777),
        })
    }
    .await;
    finish(&c, &remote, result).await
}
async fn vacant(s: &RawSftpSession, path: &str) -> Result<()> {
    match s.lstat(path).await {
        Err(Error::Status(status)) if status.status_code == StatusCode::NoSuchFile => Ok(()),
        Ok(_) => Err(EXISTS),
        Err(e) => Err(error(e)),
    }
}
async fn create(s: &RawSftpSession, path: &str) -> Result<String> {
    s.open(
        path,
        OpenFlags::CREATE | OpenFlags::EXCLUDE | OpenFlags::WRITE,
        attrs(0o600),
    )
    .await
    .map(|h| h.handle)
    .map_err(error)
}
async fn block(s: &RawSftpSession, handle: &str, offset: u64, n: usize) -> Result<Vec<u8>> {
    let mut bytes = Vec::with_capacity(n);
    while bytes.len() < n {
        let part = s
            .read(
                handle,
                offset + bytes.len() as u64,
                (n - bytes.len()) as u32,
            )
            .await
            .map_err(error)?
            .data;
        if part.is_empty() || part.len() > n - bytes.len() {
            return Err(READ);
        }
        bytes.extend(part);
    }
    Ok(bytes)
}
#[derive(Serialize)]
pub struct Entry {
    name: String,
    path: String,
    kind: &'static str,
    size: Option<u64>,
    modified: Option<u32>,
    mode: Option<u32>,
}
#[derive(Serialize)]
pub struct Listing {
    path: String,
    entries: Vec<Entry>,
    skipped: usize,
}
async fn list(s: &RawSftpSession, path: String) -> Result<Listing> {
    let input = if path.is_empty() || path == "~" {
        ".".into()
    } else {
        posix(&path)?.as_str().to_owned()
    };
    let dir = s
        .realpath(input)
        .await
        .map_err(error)?
        .files
        .into_iter()
        .next()
        .ok_or(INVALID)?
        .filename;
    let base = posix(&dir)?;
    let h = s.opendir(base.as_str()).await.map_err(error)?.handle;
    let result = async {
        let mut entries = Vec::new();
        let mut skipped = 0;
        let mut size = 0;
        loop {
            let data = match s.readdir(&h).await {
                Ok(v) => v,
                Err(Error::Status(st)) if st.status_code == StatusCode::Eof => break,
                Err(e) => return Err(error(e)),
            };
            if data.files.is_empty() {
                break;
            }
            for f in data.files {
                let name = f.filename;
                if name == "." || name == ".." {
                    continue;
                }
                size += name.len() + dir.len() + 128;
                if size > 16 * 1024 * 1024 || entries.len() >= 50000 {
                    return Err("DIRECTORY_LIMIT");
                }
                let Ok(path) = leaf(&base, &name) else {
                    skipped += 1;
                    continue;
                };
                let a = f.attrs;
                entries.push(Entry {
                    name,
                    path,
                    kind: kind(&a),
                    size: a.size,
                    modified: a.mtime,
                    mode: a.permissions.map(|m| m & 0o7777),
                })
            }
        }
        Ok(Listing {
            path: base.as_str().into(),
            entries,
            skipped,
        })
    }
    .await;
    let _ = s.close(h).await;
    result
}
#[tauri::command]
pub async fn sftp_list(
    connections: State<'_, Connections>,
    session_id: String,
    path: String,
) -> Result<Listing> {
    let c = conn(&connections, &session_id)?;
    let remote = acquire(&c).await?;
    let result = list(&remote.s, path).await;
    finish(&c, &remote, result).await
}
async fn finish<T>(c: &Connection, remote: &Arc<Remote>, result: Result<T>) -> Result<T> {
    if matches!(result, Err(READ | "TIMEOUT")) {
        let mut cached = c.sftp.lock().await;
        if cached.as_ref().is_some_and(|v| Arc::ptr_eq(v, remote)) {
            *cached = None
        }
    }
    result
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Change {
    Mkdir { name: String },
    Touch { name: String },
    Rename { name: String, to: String },
    Chmod { name: String, mode: u32 },
    Delete { name: String, confirmed: String },
}
async fn change(s: &RawSftpSession, base: &RemotePath, op: Change) -> Result<()> {
    match op {
        Change::Mkdir { name } => {
            s.mkdir(leaf(base, &name)?, attrs(0o755))
                .await
                .map_err(error)?;
        }
        Change::Touch { name } => {
            let p = leaf(base, &name)?;
            vacant(s, &p).await?;
            let h = create(s, &p).await?;
            s.close(h).await.map_err(error)?;
        }
        Change::Rename { name, to } => {
            let from = leaf(base, &name)?;
            let dest = leaf(base, &to)?;
            vacant(s, &dest).await?;
            s.rename(from, dest).await.map_err(error)?;
        }
        Change::Chmod { name, mode } => {
            let p = leaf(base, &name)?;
            let a = s.lstat(&p).await.map_err(error)?.attrs;
            if mode > 0o777 || !matches!(kind(&a), "dir" | "file") {
                return Err(INVALID);
            }
            let change = attrs(mode | (a.permissions.unwrap_or(0) & 0o7000));
            if kind(&a) == "file" {
                match s.open(&p, OpenFlags::READ, FileAttributes::empty()).await {
                    Ok(opened) => {
                        let h = opened.handle;
                        let result: Result<()> = async {
                            verify_open(s, &p, &h, &a).await?;
                            s.fsetstat(&h, change).await.map_err(error)?;
                            Ok(())
                        }
                        .await;
                        let _ = s.close(h).await;
                        result?;
                    }
                    Err(Error::Status(st)) if st.status_code == StatusCode::PermissionDenied => {
                        // A file owner can chmod a non-readable (e.g. 0000/0200) file without opening it.
                        if !same(&a, &s.lstat(&p).await.map_err(error)?.attrs) {
                            return Err("FILE_CHANGED");
                        }
                        s.setstat(p, change).await.map_err(error)?;
                    }
                    Err(e) => return Err(error(e)),
                }
            } else {
                if !same(&a, &s.lstat(&p).await.map_err(error)?.attrs) {
                    return Err("FILE_CHANGED");
                }
                s.setstat(p, change).await.map_err(error)?;
            }
        }
        Change::Delete { name, confirmed } => {
            let p = leaf(base, &name)?;
            if p != confirmed {
                return Err(INVALID);
            }
            if kind(&s.lstat(&p).await.map_err(error)?.attrs) == "dir" {
                s.rmdir(p).await.map_err(error)?;
            } else {
                s.remove(p).await.map_err(error)?;
            }
        }
    }
    Ok(())
}
#[tauri::command]
pub async fn sftp_modify(
    connections: State<'_, Connections>,
    session_id: String,
    path: String,
    change_request: Change,
) -> Result<()> {
    let c = conn(&connections, &session_id)?;
    let remote = acquire(&c).await?;
    let _lock = remote.edits.lock().await;
    finish(
        &c,
        &remote,
        change(&remote.s, &posix(&path)?, change_request).await,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn special_names_and_link_types() {
        let root = posix("/").unwrap();
        for name in ["..", "a/b", "bad\n", "a\\b", ""] {
            assert_eq!(leaf(&root, name), Err(INVALID));
        }
        assert_eq!(leaf(&root, "a'b").unwrap(), "/a'b");
        assert_eq!(kind(&attrs(0o120777)), "link");
        assert_eq!(kind(&attrs(0o100640)), "file");
    }
}

#[cfg(test)]
mod docker;
