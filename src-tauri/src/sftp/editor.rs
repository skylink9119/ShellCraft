use super::text::Endings;
use super::*;
use futures_util::{stream, StreamExt, TryStreamExt};
use russh_sftp::protocol::Packet;
use sha2::{Digest, Sha256};

const LIMIT: usize = 5 * 1024 * 1024;
const CONFLICT: &str = "FILE_CHANGED";
const FORMAT: &str = "FILE_FORMAT";

#[derive(Serialize)]
pub struct Document {
    pub(super) text: String,
    pub(super) revision: String,
    endings: &'static str,
    bom: bool,
    atomic: bool,
}
fn revision(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn decode(bytes: &[u8], atomic: bool) -> Result<Document> {
    if bytes.len() >= LIMIT {
        return Err("FILE_LIMIT");
    }
    let content = std::str::from_utf8(bytes).map_err(|_| FORMAT)?;
    if content.contains('\0') {
        return Err(FORMAT);
    }
    let (eol, text) =
        Endings::decode(content.strip_prefix('\u{feff}').unwrap_or(content)).map_err(|_| FORMAT)?;
    Ok(Document {
        text,
        revision: revision(bytes),
        endings: if eol == Endings::Crlf { "CRLF" } else { "LF" },
        bom: content.starts_with('\u{feff}'),
        atomic,
    })
}
fn encode(original: &Document, text: &str) -> Result<Vec<u8>> {
    let end = if original.endings == "CRLF" {
        Endings::Crlf
    } else {
        Endings::Lf
    };
    if text.len() >= LIMIT {
        return Err("FILE_LIMIT");
    }
    if text.contains('\0') {
        return Err(FORMAT);
    }
    let mut bytes = if original.bom {
        vec![0xef, 0xbb, 0xbf]
    } else {
        Vec::new()
    };
    bytes.extend(end.encode(text).map_err(|_| FORMAT)?.as_bytes());
    if bytes.len() >= LIMIT {
        return Err("FILE_LIMIT");
    }
    Ok(bytes)
}
pub(super) async fn read(remote: &Remote, path: &str) -> Result<(Document, FileAttributes)> {
    let s = &remote.s;
    let a = s.lstat(path).await.map_err(error)?.attrs;
    if kind(&a) != "file" {
        return Err(FORMAT);
    }
    let size = a.size.ok_or(FORMAT)?;
    if size >= LIMIT as u64 {
        return Err("FILE_LIMIT");
    }
    let h = s
        .open(path, OpenFlags::READ, FileAttributes::empty())
        .await
        .map_err(error)?
        .handle;
    let size = size as usize;
    let result = async {
        verify_open(s, path, &h, &a).await?;
        let mut data = Vec::with_capacity(size);
        let mut blocks = stream::iter((0..size).step_by(CHUNK))
            .map(|i| block(s, &h, i as u64, CHUNK.min(size - i)))
            .buffered(8);
        while let Some(bytes) = blocks.try_next().await? {
            data.extend(bytes)
        }
        verify_open(s, path, &h, &a).await?;
        Ok((decode(&data, remote.atomic)?, a))
    }
    .await;
    let _ = s.close(h).await;
    result
}

pub(super) fn temporary(path: &str) -> Result<String> {
    let (parent, _) = path.rsplit_once('/').ok_or(INVALID)?;
    leaf(
        &posix(if parent.is_empty() { "/" } else { parent })?,
        &format!(".shellcraft-{}.part", uuid::Uuid::new_v4()),
    )
}

async fn replace(s: &RawSftpSession, from: &str, to: &str) -> Result<()> {
    // OpenSSH extension payload consists of two length-prefixed SFTP strings.
    let mut buf = Vec::new();
    for p in [from, to] {
        buf.extend((p.len() as u32).to_be_bytes());
        buf.extend(p.as_bytes())
    }
    match s.extended(ATOMIC, buf).await.map_err(error)? {
        Packet::Status(st) if st.status_code == StatusCode::Ok => Ok(()),
        Packet::Status(st) => Err(error(Error::Status(st))),
        _ => Err(READ),
    }
}
fn ownership(old: &FileAttributes, new: &FileAttributes) -> Result<()> {
    if old.uid.is_none() || old.gid.is_none() || old.uid != new.uid || old.gid != new.gid {
        return Err("FILE_OWNER");
    }
    if old.permissions != new.permissions {
        return Err("SFTP_DENIED");
    }
    Ok(())
}
fn unchanged(
    expected: &str,
    latest: &Document,
    old: &FileAttributes,
    meta: &FileAttributes,
) -> Result<()> {
    if latest.revision != expected || !same(old, meta) {
        return Err(CONFLICT);
    }
    Ok(())
}
pub(super) async fn save(
    remote: &Remote,
    path: &str,
    text: &str,
    expected: &str,
) -> Result<String> {
    let _lock = remote.edits.lock().await;
    if !remote.atomic {
        return Err("ATOMIC_REQUIRED");
    }
    let (doc, old) = read(remote, path).await?;
    if doc.revision != expected {
        return Err(CONFLICT);
    }
    let bytes = encode(&doc, text)?;
    let temp = temporary(path)?;
    let s = &remote.s;
    let mode = old.permissions.ok_or(FORMAT)?;
    ownership(&old, &old)?;
    if mode & 0o7000 != 0 {
        return Err("SPECIAL_FILE");
    }
    let h = create(s, &temp).await?;
    let result = async {
        let written = async {
            stream::iter((0..bytes.len()).step_by(CHUNK))
                .map(|i| s.write(&h, i as u64, bytes[i..bytes.len().min(i + CHUNK)].to_vec()))
                .buffered(8)
                .map_err(error)
                .try_for_each(|_| async { Ok(()) })
                .await?;
            let tmp = s.fstat(&h).await.map_err(error)?.attrs;
            if tmp.size != Some(bytes.len() as u64) {
                return Err(READ);
            }
            if tmp.uid != old.uid || tmp.gid != old.gid {
                let ownership = FileAttributes {
                    uid: old.uid,
                    gid: old.gid,
                    ..FileAttributes::empty()
                };
                s.fsetstat(&h, ownership).await.map_err(|e| match e {
                    Error::Status(_) => "FILE_OWNER",
                    other => error(other),
                })?;
            }
            s.fsetstat(&h, attrs(mode & 0o777)).await.map_err(error)?;
            let saved = s.fstat(&h).await.map_err(error)?.attrs;
            ownership(&old, &saved)?;
            verify_open(s, &temp, &h, &saved).await
        }
        .await;
        let closed = s.close(&h).await.map_err(error);
        written?;
        closed?;
        let (latest, meta) = read(remote, path).await?;
        unchanged(expected, &latest, &old, &meta)?;
        replace(s, &temp, path).await?;
        Ok(revision(&bytes))
    }
    .await;
    if result.is_err() {
        let _ = s.remove(temp).await;
    }
    result
}
#[tauri::command]
pub async fn file_read(
    connections: State<'_, Connections>,
    session_id: String,
    path: String,
) -> Result<Document> {
    let c = conn(&connections, &session_id)?;
    let remote = acquire(&c).await?;
    finish(
        &c,
        &remote,
        read(&remote, posix(&path)?.as_str()).await.map(|v| v.0),
    )
    .await
}
#[tauri::command]
pub async fn file_save(
    connections: State<'_, Connections>,
    session_id: String,
    path: String,
    text: String,
    revision: String,
) -> Result<String> {
    let c = conn(&connections, &session_id)?;
    let remote = acquire(&c).await?;
    finish(
        &c,
        &remote,
        save(&remote, posix(&path)?.as_str(), &text, &revision).await,
    )
    .await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn permissions_and_conflicts() {
        let mut old = attrs(0o100644);
        old.uid = Some(11);
        old.gid = Some(5);
        let doc = decode(b"text", true).unwrap();
        assert_eq!(encode(&doc, &"x".repeat(LIMIT)), Err("FILE_LIMIT"));
        assert_eq!(unchanged("stale", &doc, &old, &old), Err(CONFLICT));
        let mut tmp = old.clone();
        tmp.uid = Some(12);
        assert_eq!(ownership(&old, &tmp), Err("FILE_OWNER"));
        tmp.uid = old.uid;
        tmp.permissions = Some(0o100600);
        assert_eq!(ownership(&old, &tmp), Err("SFTP_DENIED"));
        assert_eq!(unchanged(&doc.revision, &doc, &old, &tmp), Err(CONFLICT));
    }
    #[test]
    fn byte_roundtrip() {
        for raw in [
            b"\xef\xbb\xbfx\r\ny\r\n".as_slice(),
            b"x\n\n",
            b"",
            b"no newline",
        ] {
            let doc = decode(raw, true).unwrap();
            assert_eq!(encode(&doc, &doc.text).unwrap(), raw);
            assert_ne!(doc.revision, revision(b"changed"));
        }
        for raw in [b"a\0b".as_slice(), b"a\r\nb\n", b"\xff"] {
            assert!(decode(raw, true).is_err())
        }
        assert!(decode(&vec![0; LIMIT], true).is_err());
    }
}
