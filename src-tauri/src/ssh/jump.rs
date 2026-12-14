//! Resolve aliases before opening any sockets. No shell, config commands or
//! fallback to a direct connection when a hop cannot be resolved.
use crate::storage::profiles::{Auth, Profile, Result};
use std::collections::HashSet;

fn resolve(raw: &str, saved: &[Profile]) -> Result<Profile> {
    let text = raw.trim();
    if text.is_empty() || text.contains(char::is_control) || text.starts_with("ProxyCommand") {
        return Err("JUMP_FORMAT".into());
    }
    let exact: Vec<_> = saved.iter().filter(|p| p.name == text).collect();
    if let [one] = exact.as_slice() {
        return Ok((*one).clone());
    }
    if !exact.is_empty() {
        return Err("JUMP_AMBIGUOUS".into());
    }
    let (user, address) = text
        .split_once('@')
        .map_or((None, text), |(u, h)| (Some(u), h));
    let (host, port) = if let Some(s) = address.strip_prefix('[') {
        let (ip, suffix) = s.split_once(']').ok_or("JUMP_FORMAT")?;
        ip.parse::<std::net::Ipv6Addr>()
            .map_err(|_| "JUMP_FORMAT")?;
        (
            ip,
            if suffix.is_empty() {
                None
            } else {
                Some(suffix.strip_prefix(':').ok_or("JUMP_FORMAT")?)
            },
        )
    } else {
        address
            .split_once(':')
            .map_or((address, None), |(h, p)| (h, Some(p)))
    };
    let port = port
        .map(str::parse::<u16>)
        .transpose()
        .map_err(|_| "JUMP_FORMAT")?;
    if port == Some(0)
        || text.contains(char::is_whitespace)
        || host.is_empty()
        || host.contains(['@', '/', '\\', '|', '[', ']'])
        || user == Some("")
    {
        return Err("JUMP_FORMAT".into());
    }
    let candidates: Vec<_> = saved
        .iter()
        .filter(|p| {
            (p.name == host || p.host.eq_ignore_ascii_case(host))
                && user.is_none_or(|u| p.user == u)
                && port.is_none_or(|n| p.port == n)
        })
        .collect();
    match candidates.as_slice() {
        [p] => Ok((*p).clone()),
        [] if saved.iter().any(|p| p.name == host) => Err("JUMP_MISSING".into()),
        [] => Ok(Profile {
            name: text.into(),
            host: host.into(),
            port: port.unwrap_or(22),
            user: user.ok_or("JUMP_MISSING")?.into(),
            auth: Auth::Agent,
            id: String::new(),
            group: String::new(),
            color: String::new(),
            identity_file: String::new(),
            has_secret: false,
            keep_alive: 30,
            forward_agent: false,
            proxy_jump: String::new(),
            favorite: false,
            last_used: 0,
        }),
        _ => Err("JUMP_AMBIGUOUS".into()),
    }
}
pub(super) fn route(target: &Profile, saved: &[Profile]) -> Result<Vec<Profile>> {
    fn visit(
        p: &Profile,
        saved: &[Profile],
        seen: &mut HashSet<String>,
        path: &mut Vec<Profile>,
    ) -> Result<()> {
        p.check()?;
        if !seen.insert(p.endpoint()) || seen.len() > 9 {
            return Err("JUMP_CYCLE".into());
        }
        if !p.proxy_jump.is_empty() {
            for name in p.proxy_jump.split(',') {
                let mut hop = resolve(name, saved)?;
                hop.forward_agent = false;
                visit(&hop, saved, seen, path)?;
                path.push(hop)
            }
        }
        Ok(())
    }
    let mut out = Vec::new();
    visit(target, saved, &mut HashSet::new(), &mut out)?;
    Ok(out)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn aliases_nested_routes_and_cycles() {
        let mut a = resolve("ops@[::1]:2022", &[]).unwrap();
        a.name = "edge".into();
        a.forward_agent = true;
        let mut b = resolve("dev@internal", &[]).unwrap();
        b.name = "second".into();
        b.proxy_jump = "edge".into();
        let mut dest = resolve("dev@target", &[]).unwrap();
        dest.proxy_jump = "second".into();
        let via = route(&dest, &[a.clone(), b.clone()]).unwrap();
        assert_eq!(via.len(), 2);
        assert_eq!(via[0].endpoint(), "[::1]:2022");
        assert!(!via[0].forward_agent);
        dest.proxy_jump = "edge,second".into();
        assert_eq!(route(&dest, &[a.clone(), b]).unwrap_err(), "JUMP_CYCLE");
        assert_eq!(
            resolve("edge", &[a.clone(), a]).unwrap_err(),
            "JUMP_AMBIGUOUS"
        );
    }
    #[test]
    fn rejects_unknown_and_unsafe_syntax() {
        for s in [
            "missing",
            "user@host:0",
            "ProxyCommand (unsupported)",
            "x@host:9:9",
            "user@bad host",
            "a@@b",
            "",
        ] {
            assert!(resolve(s, &[]).is_err(), "{s}");
        }
    }
}
