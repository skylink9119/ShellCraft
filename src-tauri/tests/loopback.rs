//! Opt-in. The isolated local SSH server must be set up by the test operator.
use russh::{ChannelMsg, Disconnect};
use shellcraft_lib::{
    platform::credentials::Credentials,
    pty,
    ssh::{self, config::parse},
    storage::profiles::{Auth, Library},
};
use std::{
    env,
    sync::{Arc, Mutex},
    time::Duration,
};

#[tokio::test]
#[ignore = "requires an isolated loopback SSH server with a known host fingerprint"]
async fn loopback() {
    let tmp = tempfile::tempdir().unwrap();
    let db = Library(tmp.path().join("book.json"));
    let store = Arc::new(Mutex::new(Credentials::new(tmp.path().join("vault"))));
    let port = env::var("SHELLCRAFT_TEST_PORT").unwrap();
    let user = env::var("SHELLCRAFT_TEST_USER").unwrap();
    let hash = env::var("SHELLCRAFT_TEST_HASH").unwrap();
    let mut p = parse(
        &format!("Host loopback\n HostName 127.0.0.1\n Port {port}"),
        &user,
    )
    .remove(0);
    p.auth = match env::var("SHELLCRAFT_TEST_AUTH").unwrap().as_str() {
        "key" => {
            p.identity_file = env::var("SHELLCRAFT_TEST_KEY").unwrap();
            Auth::Key
        }
        "password" => Auth::Password,
        "agent" => Auth::Agent,
        _ => panic!("unknown type"),
    };
    p.forward_agent = env::var_os("SHELLCRAFT_TEST_FORWARD").is_some();
    tokio::time::timeout(Duration::from_secs(25), async {
        let run = |trust| {
            ssh::connect(
                db.clone(),
                store.clone(),
                p.clone(),
                env::var("SHELLCRAFT_TEST_SECRET").ok(),
                trust,
            )
        };
        assert_eq!(run(None).await.err().unwrap(), format!("UNTRUSTED|{hash}"));
        assert_eq!(
            run(Some("different".into())).await.err().unwrap(),
            format!("HOST_CHANGED|{hash}")
        );
        let c = run(Some(hash.clone())).await.unwrap();
        let (mut ch, _) = pty::shell(&c, 80, 24).await.unwrap();
        let (mut second, _) = pty::shell(&c, 99, 29).await.unwrap();
        ch.window_change(115, 39, 0, 0).await.unwrap();
        async fn verify(
            channel: &mut russh::Channel<russh::client::Msg>,
            dims: &str,
            forward: bool,
        ) {
            let command = if forward {
                "stty size; ssh-add -l; printf '\\123\\103\\117\\113\\n'\r"
            } else {
                "stty size; printf '\\123\\103\\117\\113\\n'\r"
            };
            channel.data(command.as_bytes()).await.unwrap();
            let mut output = Vec::new();
            while let Some(msg) = channel.wait().await {
                if let ChannelMsg::Data { data } = msg {
                    output.extend_from_slice(&data);
                    if output.windows(4).any(|w| w == b"SCOK") {
                        break;
                    }
                }
            }
            let out = String::from_utf8_lossy(&output);
            assert!(out.contains("SCOK") && out.contains(dims));
            if forward {
                assert!(out.contains("SHA256:"))
            }
            channel.close().await.unwrap();
        }
        verify(&mut ch, "39 115", p.forward_agent).await;
        verify(&mut second, "29 99", p.forward_agent).await;
        c.handle
            .disconnect(Disconnect::ByApplication, "done", "en")
            .await
            .unwrap();
        assert!(run(None).await.is_ok());
    })
    .await
    .unwrap();
}
