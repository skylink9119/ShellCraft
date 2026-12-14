use super::*;
use futures_util::{stream, StreamExt, TryStreamExt};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::Mutex as StdMutex,
    time::Instant,
};
use tauri::{AppHandle, Emitter};
use tokio::{
    fs,
    io::{AsyncReadExt, AsyncWriteExt},
    sync::Semaphore,
};
use tokio_util::sync::CancellationToken;

const CANCELLED: &str = "CANCELLED";
const LOCAL: &str = "LOCAL_FILE";
const WINDOW: usize = 8;
type Keys = (String, String);
pub struct Queue {
    slots: Semaphore,
    flags: StdMutex<HashMap<Keys, CancellationToken>>,
}
impl Default for Queue {
    fn default() -> Self {
        Self {
            slots: Semaphore::new(2),
            flags: StdMutex::default(),
        }
    }
}
impl Queue {
    pub async fn cancel_session(&self, id: &str) {
        self.request_stop(id);
        // Leave the SFTP stream available briefly for closing handles and removing .part files.
        for _ in 0..50 {
            if !self
                .flags
                .lock()
                .unwrap_or_else(|poison| poison.into_inner())
                .keys()
                .any(|(session, _)| session == id)
            {
                return;
            }
            tokio::time::sleep(Duration::from_millis(40)).await;
        }
    }
    fn request_stop(&self, id: &str) {
        for ((session, _), stop) in self
            .flags
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .iter()
        {
            if session == id {
                stop.cancel()
            }
        }
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    session_id: String,
    transfer_id: String,
    upload: bool,
    remote: String,
    local: PathBuf,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress<'a> {
    session_id: &'a str,
    transfer_id: &'a str,
    bytes: u64,
    total: u64,
    bytes_per_sec: f64,
}

struct Meter<'a> {
    app: &'a AppHandle,
    job: &'a Job,
    stop: &'a CancellationToken,
    start: Instant,
    last: Instant,
    done: u64,
    total: u64,
}
impl Meter<'_> {
    fn check(&self) -> Result<()> {
        if self.stop.is_cancelled() {
            Err(CANCELLED)
        } else {
            Ok(())
        }
    }
    fn report(&mut self, n: u64) -> Result<()> {
        self.check()?;
        self.done += n;
        if n == 0 || self.done == self.total || self.last.elapsed().as_millis() >= 160 {
            self.last = Instant::now();
            let p = Progress {
                session_id: &self.job.session_id,
                transfer_id: &self.job.transfer_id,
                bytes: self.done,
                total: self.total,
                bytes_per_sec: self.done as f64 / self.start.elapsed().as_secs_f64().max(0.001),
            };
            let _ = self.app.emit_to("main", "sftp:progress", p);
        }
        Ok(())
    }
}
fn download_name(remote: &str) -> Result<&str> {
    let name = remote.rsplit('/').next().ok_or(INVALID)?;
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    // Never interpret a remote name as an absolute path, drive, stream or device.
    if name.is_empty()
        || name.ends_with(['.', ' '])
        || name.contains(['\\', '/', ':', '?', '*', '<', '>', '|', '"'])
        || name.chars().any(char::is_control)
        || matches!(
            stem.as_str(),
            "CON" | "PRN" | "NUL" | "AUX" | "CONIN$" | "CONOUT$"
        )
        || ["COM", "LPT"].iter().any(|prefix| {
            stem.strip_prefix(prefix)
                .is_some_and(|n| n.chars().count() == 1 && n.chars().all(char::is_numeric))
        })
    {
        return Err(INVALID);
    }
    Ok(name)
}
async fn open_upload(local: &Path) -> Result<(fs::File, std::fs::Metadata)> {
    let mut opts = fs::OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    opts.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    #[cfg(windows)]
    opts.custom_flags(0x00200000); // FILE_FLAG_OPEN_REPARSE_POINT
    let file = opts.open(local).await.map_err(|_| LOCAL)?;
    let meta = file.metadata().await.map_err(|_| LOCAL)?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return Err(LOCAL);
        }
    }
    if !meta.is_file() {
        return Err(LOCAL);
    }
    Ok((file, meta))
}
#[cfg(unix)]
#[tokio::test]
async fn refuses_local_upload_symlink() {
    let dir = tempfile::tempdir().unwrap();
    let target = dir.path().join("target");
    let link = dir.path().join("link");
    std::fs::write(&target, b"x").unwrap();
    std::os::unix::fs::symlink(&target, &link).unwrap();
    assert!(open_upload(&target).await.is_ok());
    assert_eq!(open_upload(&link).await.unwrap_err(), LOCAL);
}
async fn upload(r: &Remote, dir: &RemotePath, local: &Path, m: &mut Meter<'_>) -> Result<()> {
    let name = local.file_name().and_then(|v| v.to_str()).ok_or(LOCAL)?;
    let path = leaf(dir, name)?;
    let (mut file, meta) = open_upload(local).await?;
    m.total = meta.len();
    m.report(0)?;
    let s = &r.s;
    vacant(s, &path).await?;
    let temp = editor::temporary(&path)?;
    let h = create(s, &temp).await?;
    let result = async {
        let copied: Result<()> = async {
            while m.done < m.total {
                let mut batch = Vec::new();
                let mut at = m.done;
                while at < m.total && batch.len() < WINDOW {
                    m.check()?;
                    let len = (m.total - at).min(CHUNK as u64) as usize;
                    let mut bytes = vec![0; len];
                    file.read_exact(&mut bytes).await.map_err(|_| LOCAL)?;
                    batch.push((at, bytes));
                    at += len as u64;
                }
                stream::iter(batch)
                    .map(|(offset, data)| s.write(&h, offset, data))
                    .buffered(WINDOW)
                    .map_err(error)
                    .try_for_each(|_| async { Ok(()) })
                    .await?;
                m.report(at - m.done)?;
            }
            let latest = file.metadata().await.map_err(|_| LOCAL)?;
            if latest.len() != meta.len()
                || latest.modified().ok() != meta.modified().ok()
                || s.fstat(&h).await.map_err(error)?.attrs.size != Some(m.total)
            {
                return Err("FILE_CHANGED");
            }
            Ok(())
        }
        .await;
        let closed = s.close(&h).await.map_err(error);
        copied?;
        closed?;
        let _guard = r.edits.lock().await;
        vacant(s, &path).await?;
        m.check()?;
        s.rename(&temp, &path).await.map_err(error)?;
        Ok(())
    }
    .await;
    if result.is_err() {
        let _ = s.remove(temp).await;
    }
    result
}
async fn download(r: &Remote, path: &str, dir: &Path, m: &mut Meter<'_>) -> Result<()> {
    let name = download_name(path)?;
    let target = dir.join(name);
    if fs::try_exists(&target).await.map_err(|_| LOCAL)? {
        return Err(EXISTS);
    }
    let s = &r.s;
    let info = s.lstat(path).await.map_err(error)?.attrs;
    if kind(&info) != "file" {
        return Err(INVALID);
    }
    m.total = info.size.ok_or(READ)?;
    m.report(0)?;
    let folder = dir.to_owned();
    let tmp = tokio::task::spawn_blocking(move || tempfile::NamedTempFile::new_in(folder))
        .await
        .map_err(|_| LOCAL)?
        .map_err(|_| LOCAL)?;
    let (file, temp) = tmp.into_parts();
    let mut out = fs::File::from_std(file);
    let h = s
        .open(path, OpenFlags::READ, FileAttributes::empty())
        .await
        .map_err(error)?
        .handle;
    let result = async {
        verify_open(s, path, &h, &info).await?;
        let total = m.total;
        let mut chunks = stream::iter((0..total).step_by(CHUNK))
            .map(|offset| block(s, &h, offset, (total - offset).min(CHUNK as u64) as usize))
            .buffered(WINDOW);
        while let Some(bytes) = chunks.try_next().await? {
            m.check()?;
            out.write_all(&bytes).await.map_err(|_| LOCAL)?;
            m.report(bytes.len() as u64)?;
        }
        verify_open(s, path, &h, &info).await?;
        if m.done != total {
            return Err("FILE_CHANGED");
        }
        out.flush().await.map_err(|_| LOCAL)?;
        out.sync_all().await.map_err(|_| LOCAL)?;
        Ok(())
    }
    .await;
    let _ = s.close(h).await;
    drop(out);
    result?;
    m.check()?;
    tokio::task::spawn_blocking(move || temp.persist_noclobber(target))
        .await
        .map_err(|_| LOCAL)?
        .map_err(|e| {
            if e.error.kind() == std::io::ErrorKind::AlreadyExists {
                EXISTS
            } else {
                LOCAL
            }
        })?;
    Ok(())
}

#[tauri::command]
pub async fn transfer_start(
    app: AppHandle,
    connections: State<'_, Connections>,
    queue: State<'_, Queue>,
    job: Job,
) -> Result<()> {
    if !job.local.is_absolute() {
        return Err(LOCAL);
    }
    let key = (job.session_id.clone(), job.transfer_id.clone());
    let flag = CancellationToken::new();
    {
        let mut flags = queue
            .flags
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        if flags.len() >= 512 || flags.contains_key(&key) {
            return Err("BUSY");
        }
        flags.insert(key.clone(), flag.clone());
    }
    let result = async {
        let _slot = tokio::select! {
            _= flag.cancelled()=>return Err(CANCELLED),
            slot=queue.slots.acquire()=>slot.map_err(|_|CANCELLED)?,
        };
        let now = Instant::now();
        let mut meter = Meter {
            app: &app,
            job: &job,
            stop: &flag,
            start: now,
            last: now,
            done: 0,
            total: 0,
        };
        meter.check()?;
        let c = conn(&connections, &job.session_id)?;
        let r = acquire(&c).await?;
        let remote = posix(&job.remote)?;
        meter.check()?;
        let outcome = if job.upload {
            upload(&r, &remote, &job.local, &mut meter).await
        } else {
            download(&r, remote.as_str(), &job.local, &mut meter).await
        };
        finish(&c, &r, outcome).await
    }
    .await;
    queue
        .flags
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .remove(&key);
    result
}
#[tauri::command]
pub fn transfer_cancel(queue: State<'_, Queue>, session_id: String, transfer_id: String) {
    if let Some(flag) = queue
        .flags
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .get(&(session_id, transfer_id))
    {
        flag.cancel()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn safe_cross_platform_names() {
        for name in [
            "/root/CON.txt",
            "/tmp/lPt4",
            "/x/../..",
            "/tmp/a:b",
            "/tmp/name.",
            "/tmp/evil\\x",
            "/tmp/com¹.conf",
        ] {
            assert!(download_name(name).is_err())
        }
        assert_eq!(download_name("/tmp/配置 a.conf"), Ok("配置 a.conf"));
        assert_eq!(download_name("/tmp/.env"), Ok(".env"));
    }
}
