use serde::Serialize;
use std::io;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Availability {
    Reachable,
    Unconfigured,
    Unavailable,
}

#[cfg(unix)]
pub async fn connect() -> io::Result<tokio::net::UnixStream> {
    let socket = std::env::var_os("SSH_AUTH_SOCK")
        .filter(|v| !v.is_empty())
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "SSH_AUTH_SOCK"))?;
    tokio::net::UnixStream::connect(socket).await
}

#[cfg(windows)]
pub async fn connect() -> io::Result<tokio::net::windows::named_pipe::NamedPipeClient> {
    for attempt in 0..=5 {
        match tokio::net::windows::named_pipe::ClientOptions::new()
            .open(r"\\.\pipe\openssh-ssh-agent")
        {
            Err(e) if e.raw_os_error() == Some(231) && attempt < 5 => {
                tokio::time::sleep(std::time::Duration::from_millis(10 << attempt)).await
            }
            result => return result,
        }
    }
    Err(io::ErrorKind::TimedOut.into())
}

// Test transport availability only. Never enumerate identities on startup.
pub async fn status() -> Availability {
    #[cfg(unix)]
    if std::env::var_os("SSH_AUTH_SOCK").is_none_or(|s| s.is_empty()) {
        return Availability::Unconfigured;
    }
    match tokio::time::timeout(std::time::Duration::from_millis(750), connect()).await {
        Ok(Ok(_)) => Availability::Reachable,
        _ => Availability::Unavailable,
    }
}

#[tokio::test]
#[ignore = "requires a running native SSH agent"]
async fn native_agent_connection() {
    assert_eq!(status().await, Availability::Reachable);
}
