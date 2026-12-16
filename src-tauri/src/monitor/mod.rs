mod parser;
use crate::ssh::{Connection, Connections};
use parser::{Counters, Stats};
use russh::ChannelMsg;
use serde::Serialize;
use std::{
    sync::Arc,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::time::{timeout, MissedTickBehavior};

type Result<T> = std::result::Result<T, &'static str>;
const UNAVAILABLE: &str = "MONITOR_UNAVAILABLE";
const STALE: &str = "PROCESS_CHANGED";
const SAMPLE: &str = include_str!("sample.sh");
const TIMEOUT: Duration = Duration::from_secs(5);

// No PTY, forwarding, environment requests or stdin shared with interactive channels.
async fn exec(c: &Connection, script: &str) -> Result<String> {
    let mut ch = timeout(TIMEOUT, c.handle.channel_open_session())
        .await
        .map_err(|_| UNAVAILABLE)?
        .map_err(|_| UNAVAILABLE)?;
    let response = timeout(TIMEOUT, async {
        let script = script.replace("\r\n", "\n");
        ch.exec(true, b"sh -s".as_slice())
            .await
            .map_err(|_| UNAVAILABLE)?;
        ch.data_bytes((script + "\n").into_bytes())
            .await
            .map_err(|_| UNAVAILABLE)?;
        ch.eof().await.map_err(|_| UNAVAILABLE)?;
        let mut out = Vec::new();
        let mut success = false;
        while let Some(message) = ch.wait().await {
            match message {
                ChannelMsg::Data { data } => {
                    if out.len() + data.len() > 1024 * 1024 {
                        return Err(UNAVAILABLE);
                    }
                    out.extend_from_slice(&data);
                }
                ChannelMsg::ExitStatus { exit_status: 42 } => return Err(STALE),
                ChannelMsg::ExitStatus { exit_status } => success = exit_status == 0,
                ChannelMsg::Failure | ChannelMsg::ExitSignal { .. } => return Err(UNAVAILABLE),
                ChannelMsg::Close => break,
                _ => {}
            }
        }
        if success {
            Ok(String::from_utf8_lossy(&out).into_owned())
        } else {
            Err(UNAVAILABLE)
        }
    })
    .await;
    let _ = timeout(Duration::from_secs(1), ch.close()).await;
    response.map_err(|_| UNAVAILABLE)?
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Sample {
    session_id: String,
    seq: u64,
    at_ms: u64,
    stats: Option<Stats>,
}

fn lookup(connections: &Connections, id: &str) -> Result<Arc<Connection>> {
    connections
        .0
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .get(id)
        .cloned()
        .ok_or(UNAVAILABLE)
}

pub fn start(app: AppHandle, connections: Connections, id: String) {
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(2));
        interval.set_missed_tick_behavior(MissedTickBehavior::Skip);
        let mut last = Instant::now();
        let mut counters = Counters::default();
        let mut seq = 0;
        // Give the interactive shell priority on hosts with a low MaxSessions.
        let mut failures = 0u32;
        interval.tick().await;
        loop {
            interval.tick().await;
            let Ok(c) = lookup(&connections, &id) else {
                break;
            };
            if c.handle.is_closed() {
                break;
            }
            if !app.state::<crate::pty::Panes>().has_session(&id) {
                counters = Counters::default();
                continue;
            }
            let data = exec(&c, SAMPLE).await;
            if lookup(&connections, &id).is_err() {
                break;
            }
            let now = Instant::now();
            let stats = match data {
                Ok(text) if text.lines().any(|l| l == "@unsupported") => break,
                Ok(text) if text.lines().any(|l| l == "@end") => {
                    let (s, next) = parser::parse(&text, &counters, (now - last).as_secs_f64());
                    counters = next;
                    last = now;
                    Some(s)
                }
                _ => None,
            };
            if stats.is_none() {
                failures = (failures + 1).min(5);
                interval.reset_after(Duration::from_secs((2u64 << failures).min(60)));
            } else {
                failures = 0;
            }
            seq += 1;
            let event = Sample {
                session_id: id.clone(),
                seq,
                at_ms: SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis() as u64,
                stats,
            };
            if app.emit_to("main", "monitor:sample", event).is_err() {
                break;
            }
        }
    });
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Process {
    pid: u32,
    user: String,
    cpu: f64,
    mem: f64,
    rss_kb: u64,
    name: String,
}
fn process(line: &str) -> Option<Process> {
    let mut f = line.split_whitespace();
    let pid = f.next()?.parse::<u32>().ok()?;
    let user = f.next()?.to_owned();
    let cpu = f.next()?.parse::<f64>().ok()?;
    let mem = f.next()?.parse::<f64>().ok()?;
    let rss_kb = f.next()?.parse().ok()?;
    let name = f.collect::<Vec<_>>().join(" ");
    if name.is_empty() || !cpu.is_finite() || !mem.is_finite() {
        return None;
    }
    Some(Process {
        pid,
        user,
        cpu,
        mem,
        rss_kb,
        name,
    })
}

#[tauri::command]
pub async fn process_list(
    connections: State<'_, Connections>,
    session_id: String,
) -> Result<Vec<Process>> {
    let c = lookup(&connections, &session_id)?;
    let out = exec(
        &c,
        "[ \"$(uname -s)\" = Linux ] && LC_ALL=C ps -eo pid=,user=,pcpu=,pmem=,rss=,comm=",
    )
    .await?;
    let rows: Vec<_> = out.lines().filter_map(process).collect();
    if rows.is_empty() {
        Err(UNAVAILABLE)
    } else {
        Ok(rows)
    }
}

pub(crate) struct Pending {
    token: String,
    pid: u32,
    start: u64,
    created: Instant,
}
#[derive(Serialize)]
pub struct Confirmation {
    token: String,
    name: String,
}

fn identity(s: &str, pid: u32) -> Option<(&str, u64)> {
    let (name, fields) = s
        .trim()
        .strip_prefix(&format!("{pid} ("))?
        .rsplit_once(") ")?;
    // /proc/PID/stat field 22, counting from field 3 (state).
    let start = fields.split_whitespace().nth(19)?.parse().ok()?;
    Some((name, start))
}

#[tauri::command]
pub async fn process_prepare(
    connections: State<'_, Connections>,
    session_id: String,
    pid: u32,
) -> Result<Confirmation> {
    if !(2..=4_194_304).contains(&pid) {
        return Err(STALE);
    }
    let c = lookup(&connections, &session_id)?;
    let out = exec(&c, &format!("cat /proc/{pid}/stat"))
        .await
        .map_err(|_| STALE)?;
    let (name, start) = identity(&out, pid).ok_or(STALE)?;
    let token = uuid::Uuid::new_v4().to_string();
    let mut pending = c.pending_process.lock().unwrap_or_else(|p| p.into_inner());
    *pending = Some(Pending {
        token: token.clone(),
        pid,
        start,
        created: Instant::now(),
    });
    Ok(Confirmation {
        token,
        name: name.to_owned(),
    })
}

#[tauri::command]
pub async fn process_signal(
    connections: State<'_, Connections>,
    session_id: String,
    token: String,
) -> Result<()> {
    let c = lookup(&connections, &session_id)?;
    let p = c
        .pending_process
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .take()
        .filter(|p| p.token == token && p.created.elapsed() < Duration::from_secs(30))
        .ok_or(STALE)?;
    // Both substitutions are integers read and validated in Rust. No shell text from the UI.
    let cmd = SIGNAL
        .replace("@PID@", &p.pid.to_string())
        .replace("@START@", &p.start.to_string());
    exec(&c, &cmd)
        .await
        .map(|_| ())
        .map_err(|e| if e == STALE { STALE } else { "PROCESS_DENIED" })
}
const SIGNAL: &str = r#"set -f
IFS= read -r stat < /proc/@PID@/stat || exit 42
rest=${stat##*) }
set -- $rest
[ "${20}" = "@START@" ] || exit 42
kill -TERM @PID@"#;

#[cfg(test)]
pub(crate) async fn docker_sample(c: &Connection) -> bool {
    let text = exec(c, SAMPLE).await.unwrap();
    let (stats, _) = parser::parse(&text, &Counters::default(), 2.0);
    let obj = serde_json::to_value(stats).unwrap();
    text.lines().any(|l| l == "@end")
        && obj["memTotalBytes"].as_u64().unwrap_or(0) > 0
        && obj["kernel"].is_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stat_identity_and_spaces() {
        let stat = "32 (worker ) one) S 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 87654 23";
        assert_eq!(identity(stat, 32), Some(("worker ) one", 87654)));
        assert_eq!(identity(stat, 33), None);
        assert_eq!(identity("2 (gone) R 3", 2), None);
        let p = process(" 32 root 5.1 0.2 1024 worker one").unwrap();
        assert_eq!(p.name, "worker one");
        assert_eq!(p.rss_kb, 1024);
        assert!(process("32 root inf 3 4 proc").is_none());
    }
}
