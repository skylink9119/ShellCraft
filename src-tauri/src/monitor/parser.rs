use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Default)]
pub(super) struct Counters {
    cpu: Option<(u64, u64)>,
    traffic: BTreeMap<String, (u64, u64)>,
}

#[derive(Clone, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Mount {
    path: String,
    total_bytes: u64,
    used_bytes: u64,
    percent: u32,
}
#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    host: Option<String>,
    kernel: Option<String>,
    os: Option<String>,
    uptime: Option<String>,
    uptime_sec: Option<u64>,
    load: Option<[f64; 3]>,
    cpu_pct: Option<f64>,
    rx_bps: Option<f64>,
    tx_bps: Option<f64>,
    mem_total_bytes: Option<u64>,
    mem_used_bytes: Option<u64>,
    swap_total_bytes: Option<u64>,
    swap_used_bytes: Option<u64>,
    mounts: Vec<Mount>,
}

fn cpu(line: &str) -> Option<(u64, u64)> {
    let mut it = line.split_whitespace();
    if it.next()? != "cpu" {
        return None;
    }
    // guest and guest_nice are already included in user and nice.
    let fields = it
        .take(8)
        .map(str::parse::<u64>)
        .collect::<Result<Vec<_>, _>>()
        .ok()?;
    let total = fields.iter().try_fold(0u64, |v, n| v.checked_add(*n))?;
    let idle = fields
        .get(3)?
        .checked_add(fields.get(4).copied().unwrap_or(0))?;
    Some((total, idle))
}
fn traffic(line: &str) -> Option<(String, (u64, u64))> {
    let (name, values) = line.rsplit_once(':')?;
    let name = name.trim();
    if name == "lo" || name.is_empty() {
        return None;
    }
    let mut it = values.split_whitespace();
    Some((
        name.into(),
        (it.next()?.parse().ok()?, it.nth(7)?.parse().ok()?),
    ))
}
fn mount(line: &str) -> Option<Mount> {
    let (numbers, path) = line.split_once("% ")?;
    let mut items = numbers.split_whitespace().rev();
    let percent = items.next()?.parse().ok()?;
    let _available = items.next()?.parse::<i64>().ok()?;
    let used_bytes = items.next()?.parse::<u64>().ok()?.checked_mul(1024)?;
    let total_bytes = items.next()?.parse::<u64>().ok()?.checked_mul(1024)?;
    let path = path.trim_start();
    if total_bytes == 0 || !path.starts_with('/') {
        return None;
    }
    Some(Mount {
        path: path.into(),
        used_bytes,
        total_bytes,
        percent,
    })
}
fn memory(s: &mut Stats, m: &BTreeMap<&str, u64>) {
    if let Some(&total) = m.get("MemTotal").filter(|v| **v > 0) {
        let available = m.get("MemAvailable").copied().or_else(|| {
            Some(
                m.get("MemFree")?
                    .saturating_add(*m.get("Buffers")?)
                    .saturating_add(*m.get("Cached")?)
                    .saturating_add(*m.get("SReclaimable").unwrap_or(&0))
                    .saturating_sub(*m.get("Shmem").unwrap_or(&0)),
            )
        });
        if let Some(free) = available {
            s.mem_total_bytes = Some(total);
            s.mem_used_bytes = Some(total.saturating_sub(free));
        }
    }
    if let (Some(&total), Some(&free)) = (m.get("SwapTotal"), m.get("SwapFree")) {
        s.swap_total_bytes = Some(total);
        s.swap_used_bytes = Some(total.saturating_sub(free));
    }
}
fn load(line: &str) -> Option<[f64; 3]> {
    let mut it = line.split_whitespace();
    let mut next = || {
        it.next()?
            .parse::<f64>()
            .ok()
            .filter(|n| n.is_finite() && *n >= 0.)
    };
    Some([next()?, next()?, next()?])
}

pub(super) fn parse(text: &str, previous: &Counters, seconds: f64) -> (Stats, Counters) {
    let mut now = Counters::default();
    let mut s = Stats::default();
    let mut mem = BTreeMap::new();
    let mut section = "";
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if line.starts_with('@') {
            section = line;
            continue;
        }
        match section {
            "@host" => s.host = Some(line.into()),
            "@kernel" => s.kernel = Some(line.into()),
            "@os" => {
                s.os = line
                    .strip_prefix("PRETTY_NAME=")
                    .map(|v| v.trim_matches('"').into())
            }
            "@seconds" => s.uptime_sec = line.split(['.', ' ']).next().and_then(|v| v.parse().ok()),
            "@uptime" => s.uptime = Some(line.into()),
            "@cpu" => now.cpu = cpu(line),
            "@mem" => {
                if let Some((name, value)) = line.split_once(':') {
                    let mut words = value.split_whitespace();
                    if let (Some(bytes), Some("kB")) = (
                        words
                            .next()
                            .and_then(|v| v.parse::<u64>().ok())
                            .and_then(|v| v.checked_mul(1024)),
                        words.next(),
                    ) {
                        mem.insert(name, bytes);
                    }
                }
            }
            "@net" => {
                if let Some((key, v)) = traffic(line) {
                    now.traffic.insert(key, v);
                }
            }
            "@load" => s.load = load(line),
            "@mounts" => {
                if let Some(m) = mount(line) {
                    s.mounts.push(m)
                }
            }
            _ => {}
        }
    }
    memory(&mut s, &mem);
    if let (Some((t, i)), Some((pt, pi))) = (now.cpu, previous.cpu) {
        if t > pt && i >= pi && i - pi <= t - pt {
            s.cpu_pct = Some(100. * ((t - pt) - (i - pi)) as f64 / (t - pt) as f64)
        }
    }
    if seconds > 0. {
        for (name, (rx, tx)) in &now.traffic {
            if let Some((before_rx, before_tx)) = previous.traffic.get(name) {
                if rx >= before_rx && tx >= before_tx {
                    *s.rx_bps.get_or_insert(0.) += (rx - before_rx) as f64 / seconds;
                    *s.tx_bps.get_or_insert(0.) += (tx - before_tx) as f64 / seconds;
                }
            }
        }
    }
    (s, now)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn aggregate_intervals_and_mounts() {
        let data="@cpu\ncpu 100 1 10 200 9 7 5 2 10 8\n@net\nlo: 100 0 0 0 0 0 0 0 100\neth0: 10 0 0 0 0 0 0 0 20\n@mounts\n/dev/mapper/disk  1024  256 768 25% /my disk\n@load\n0.25 1.2 1.4 1/100 21\n@seconds\n123.46 220.10\n@mem\nMemTotal: 100 kB\nMemAvailable: 64 kB\nSwapTotal: 2 kB\nSwapFree: 1 kB";
        let (first, c) = parse(data, &Counters::default(), 0.);
        assert_eq!(first.cpu_pct, None);
        assert_eq!(first.rx_bps, None);
        assert_eq!(first.mounts[0].path, "/my disk");
        assert_eq!(first.mounts[0].used_bytes, 256 * 1024);
        assert_eq!(first.mem_used_bytes, Some(36 * 1024));
        assert_eq!(first.swap_used_bytes, Some(1024));
        assert_eq!(first.load, Some([0.25, 1.2, 1.4]));
        assert_eq!(first.uptime_sec, Some(123));
        let (second,_)=parse("@cpu\ncpu 110 1 10 228 11 7 5 2 20 8\n@net\nlo: 500 0 0 0 0 0 0 0 500\neth0: 110 0 0 0 0 0 0 0 60\neth1: 888 0 0 0 0 0 0 0 444",&c,2.);
        assert_eq!(second.cpu_pct, Some(25.));
        assert_eq!(second.rx_bps, Some(50.));
        assert_eq!(second.tx_bps, Some(20.));
    }
    #[test]
    fn partial_data_and_counter_resets() {
        let (s,c)=parse("@cpu\ncpu 100 200 300 400\n@mem\nMemTotal: 8 kB\nMemFree: 1 kB\nBuffers: 1 kB\nCached: 3 kB\n@net\nw: 10 0 0 0 0 0 0 0 20",&Counters::default(),0.);
        assert_eq!(s.mem_used_bytes, Some(3072));
        let (s,_)=parse("@load\nNaN 1 2\n@cpu\ncpu 3 4 5 6\n@net\nw: 9 0 0 0 0 0 0 0 19\n@mounts\nbad\n@mem\nMemTotal: 18446744073709551615 kB",&c,1.);
        assert!(
            s.cpu_pct.is_none()
                && s.tx_bps.is_none()
                && s.load.is_none()
                && s.mem_total_bytes.is_none()
                && s.mounts.is_empty()
        );
    }
}
