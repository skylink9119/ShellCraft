use crate::storage::profiles::{Auth, Profile, Result};
use std::{collections::BTreeMap, path::PathBuf};

pub fn local_key(path: &str) -> Result<PathBuf> {
    if let Some(rest) = path.strip_prefix("~/").or_else(|| path.strip_prefix("~\\")) {
        return Ok(dirs::home_dir().ok_or("IO")?.join(rest));
    }
    let p = PathBuf::from(path);
    if !p.is_absolute() {
        return Err("KEY_PATH".into());
    }
    Ok(p)
}

fn expand(template: &str, host: &str, alias: &str, user: &str) -> String {
    let mut chars = template.chars();
    let mut out = String::new();
    while let Some(c) = chars.next() {
        if c != '%' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('h') => out.push_str(host),
            Some('n') => out.push_str(alias),
            Some('r') => out.push_str(user),
            Some('d') => out.push('~'),
            Some('%') | None => out.push('%'),
            Some(other) => {
                out.push('%');
                out.push(other)
            }
        }
    }
    out
}
fn tokens(line: &str) -> Vec<String> {
    let mut equal = false;
    let mut quote = None;
    let mut buf = String::new();
    let mut out = Vec::new();
    let mut chars = line.trim().chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\\' && matches!(chars.peek(), Some(' ' | '#' | '"' | '\'')) {
            buf.push(chars.next().unwrap());
            continue;
        }
        if Some(c) == quote {
            quote = None;
            continue;
        }
        if quote.is_none() {
            match c {
                '#' if buf.is_empty() => break,
                '"' | '\'' => {
                    quote = Some(c);
                    continue;
                }
                x if x.is_whitespace()
                    || (x == '='
                        && !equal
                        && (out.is_empty() || (out.len() == 1 && buf.is_empty()))) =>
                {
                    equal |= x == '=';
                    if !buf.is_empty() {
                        out.push(std::mem::take(&mut buf))
                    }
                    continue;
                }
                _ => (),
            }
        }
        buf.push(c)
    }
    if !buf.is_empty() {
        out.push(buf)
    }
    out
}
fn wildcard(pattern: &str, name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    let b = name.as_bytes();
    let mut m = vec![false; b.len() + 1];
    m[0] = true;
    for c in pattern.to_ascii_lowercase().bytes() {
        if c == b'*' {
            for i in 1..m.len() {
                m[i] |= m[i - 1]
            }
        } else {
            for i in (1..m.len()).rev() {
                m[i] = m[i - 1] && (c == b'?' || c == b[i - 1])
            }
            m[0] = false
        }
    }
    m[b.len()]
}
fn matches_block(patterns: &[String], name: &str) -> bool {
    let mut ok = false;
    for p in patterns {
        if let Some(ex) = p.strip_prefix('!') {
            if wildcard(ex, name) {
                return false;
            }
        } else if wildcard(p, name) {
            ok = true
        }
    }
    ok
}

pub fn parse(input: &str, local_user: &str) -> Vec<Profile> {
    let mut hosts = Vec::new();
    let mut sections = vec![(vec!["*".to_owned()], BTreeMap::<String, String>::new())];
    for line in input.lines() {
        let args = tokens(line);
        if args.len() < 2 {
            continue;
        }
        let field = args[0].to_ascii_lowercase();
        match field.as_str() {
            "host" => {
                for alias in &args[1..] {
                    if !alias.contains(['*', '?', '!']) && !hosts.contains(alias) {
                        hosts.push(alias.clone());
                    }
                }
                sections.push((args[1..].to_vec(), BTreeMap::new()))
            }
            "match" => sections.push((vec![], BTreeMap::new())),
            "hostname"
            | "user"
            | "port"
            | "identityfile"
            | "proxyjump"
            | "serveraliveinterval"
            | "proxycommand" => {
                sections
                    .last_mut()
                    .unwrap()
                    .1
                    .entry(field)
                    .or_insert_with(|| args[1].clone());
            }
            _ => (),
        }
    }
    let mut result = Vec::new();
    for alias in hosts {
        let mut map = BTreeMap::new();
        for (patterns, values) in &sections {
            if matches_block(patterns, &alias) {
                for (k, v) in values {
                    map.entry(k.as_str()).or_insert(v.as_str());
                }
            }
        }
        let read = |name: &str| map.get(name).copied().unwrap_or_default();
        let host = if read("hostname").is_empty() {
            alias.clone()
        } else {
            expand(read("hostname"), &alias, &alias, local_user)
        };
        let user = if read("user").is_empty() {
            local_user.to_string()
        } else {
            read("user").to_string()
        };
        let port = match read("port") {
            "" => 22,
            s => match s.parse::<u16>() {
                Ok(n) if n > 0 => n,
                _ => continue,
            },
        };
        let mut key = expand(read("identityfile"), &host, &alias, &user);
        if key.eq_ignore_ascii_case("none") {
            key.clear()
        }
        let mut jump = read("proxyjump").to_owned();
        if jump.eq_ignore_ascii_case("none") {
            jump.clear()
        }
        if !read("proxycommand").is_empty() && !read("proxycommand").eq_ignore_ascii_case("none") {
            jump = "ProxyCommand (unsupported)".into()
        }
        let p = Profile {
            id: String::new(),
            name: alias,
            group: "OpenSSH".into(),
            color: "#69e3bc".into(),
            host,
            port,
            user,
            auth: if key.is_empty() {
                Auth::Agent
            } else {
                Auth::Key
            },
            identity_file: key,
            proxy_jump: jump,
            keep_alive: read("serveraliveinterval").parse().unwrap_or(30),
            favorite: false,
            has_secret: false,
            last_used: 0,
            forward_agent: false,
        };
        if p.check().is_ok() {
            result.push(p)
        }
    }
    result
}
#[tauri::command]
pub async fn ssh_import() -> Result<Vec<Profile>> {
    tauri::async_runtime::spawn_blocking(|| {
        let path = crate::platform::ssh_config(&dirs::home_dir().ok_or("IO")?);
        let data = std::fs::read_to_string(path).map_err(|_| "CONFIG_READ")?;
        let user =
            std::env::var(if cfg!(windows) { "USERNAME" } else { "USER" }).unwrap_or_default();
        Ok(parse(&data, &user))
    })
    .await
    .map_err(|_| "IO")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn multi_host_defaults_patterns_and_negation() {
        let input = r#"
 Host app1 app2
   HostName=%h.internal
   USER deploy
   IdentityFile "~/.ssh/id test" # comment
   ProxyJump jump1,jump2
 Host app? !app2
   Port 2201
 Host *
   User fallback
   Port 2200
 "#;
        let items = parse(input, "local");
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].port, 2201);
        assert_eq!(items[1].port, 2200);
        assert_eq!(items[0].user, "deploy");
        assert_eq!(items[1].host, "app2.internal");
        assert_eq!(items[0].identity_file, "~/.ssh/id test");
        assert_eq!(items[0].proxy_jump, "jump1,jump2");
    }
    #[test]
    fn windows_crlf_match_and_no_implicit_proxy() {
        let items=parse("Host app\r\n IdentityFile C:\\Users\\a\\key\r\nMatch all\r\n Port 42\r\nHost b\r\n ProxyCommand something\r\nHost invalid\r\nPort 0","me");
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].port, 22);
        assert_eq!(items[0].identity_file, r"C:\Users\a\key");
        assert!(!items[1].proxy_jump.is_empty());
        assert_eq!(items[1].user, "me");
    }
}

#[test]
fn equals_and_escapes() {
    for line in [
        "IdentityFile ~/.ssh/id=prod",
        "IdentityFile=~/.ssh/id=prod",
        "IdentityFile = ~/.ssh/id=prod",
    ] {
        assert_eq!(tokens(line)[1], "~/.ssh/id=prod")
    }
    assert_eq!(expand("%%h-%h-%r", "%r", "", "bob"), "%h-%r-bob");
}
