//! Run with scripts/docker-test.mjs. Pins come from the three containers,
//! independently of the SSH transport. Only the first port is published.
use super::*;
use crate::{
    platform::credentials::Credentials,
    ssh::{
        self,
        forward::{Kind, Spec},
    },
    storage::profiles::{uid, Auth, Edit, Library},
};
use russh::ChannelMsg;
use std::{env, sync::Mutex};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    time::timeout,
};

#[tokio::test]
#[ignore = "needs the isolated Compose fixture"]
async fn docker_stack() {
    timeout(Duration::from_secs(50), exercise()).await.unwrap();
}
async fn exercise() {
    let dir = tempfile::tempdir().unwrap();
    let lib = Library(dir.path().join("profiles.json"));
    let store = Arc::new(Mutex::new(Credentials::new(dir.path().join("vault"))));
    let mut route = vec![];
    let first = env::var("SHELLCRAFT_TEST_PORT")
        .unwrap()
        .parse::<u16>()
        .unwrap();
    for (alias, port, hash) in [
        ("entry", first, "SHELLCRAFT_TEST_HASH"),
        ("middle", 2223, "SC_NEXT_HASH"),
        ("target", 2224, "SC_END_HASH"),
    ] {
        let mut p = ssh::config::parse(
            &format!("Host {alias}\n HostName 127.0.0.1\n Port {port}\n User ops"),
            "ops",
        )
        .remove(0);
        p.auth = Auth::Key;
        p.identity_file = env::var("SHELLCRAFT_TEST_KEY").unwrap();
        lib.pin(&p.endpoint(), Some(&env::var(hash).unwrap()))
            .unwrap();
        route.push(p)
    }
    let mut end = route.pop().unwrap();
    end.proxy_jump = "entry,middle".into();
    lib.apply(&store, Edit::Import { profiles: route }).unwrap();
    let c = ssh::connect(lib, store, end, None, None).await.unwrap();
    eprintln!("Two ProxyJump hops authenticated");
    let (mut term, mut text) = crate::pty::shell(&c, 90, 27).await.unwrap();
    term.data_bytes(b"printf '\\123\\103\\117\\113\\n'\r".to_vec())
        .await
        .unwrap();
    while !text.windows(4).any(|v| v == b"SCOK") {
        if let ChannelMsg::Data { data } = term.wait().await.expect("PTY ended") {
            text.extend_from_slice(&data)
        }
    }
    assert!(crate::monitor::docker_sample(&c).await);
    let remote = acquire(&c).await.unwrap();
    let s = &remote.s;
    let home = list(s, "~".into()).await.unwrap().path;
    let name = format!("shellcraft-{}", uid());
    let path = format!("{home}/{name}");
    let h = create(s, &path).await.unwrap();
    let bytes = "中文\r\n\0".as_bytes().repeat(1500);
    s.write(&h, 0, bytes.clone()).await.unwrap();
    s.close(h).await.unwrap();
    assert!(list(s, home.clone())
        .await
        .unwrap()
        .entries
        .iter()
        .any(|e| e.name == name));
    let h = s
        .open(&path, OpenFlags::READ, FileAttributes::default())
        .await
        .unwrap()
        .handle;
    let actual = block(s, &h, 0, bytes.len()).await.unwrap();
    s.close(h).await.unwrap();
    s.remove(&path).await.unwrap();
    let h = create(s, &path).await.unwrap();
    s.write(&h, 0, b"old\r\n".to_vec()).await.unwrap();
    s.close(h).await.unwrap();
    let base = posix(&home).unwrap();
    for mode in [0o000, 0o600, 0o200, 0o640] {
        change(
            s,
            &base,
            Change::Chmod {
                name: name.clone(),
                mode,
            },
        )
        .await
        .unwrap();
        let attrs = s.lstat(&path).await.unwrap().attrs;
        assert_eq!(attrs.permissions.unwrap() & 0o777, mode);
        if mode & 0o400 == 0 {
            assert!(matches!(
                s.open(&path, OpenFlags::READ, FileAttributes::empty()).await,
                Err(Error::Status(st)) if st.status_code == StatusCode::PermissionDenied
            ));
        }
    }
    eprintln!("Owner recovered permissions after 0000 and 0200");
    let (doc, old) = editor::read(&remote, &path).await.unwrap();
    assert_eq!(
        editor::save(&remote, &path, "new\n", "stale")
            .await
            .unwrap_err(),
        "FILE_CHANGED"
    );
    editor::save(&remote, &path, "new\n", &doc.revision)
        .await
        .unwrap();
    let (now, meta) = editor::read(&remote, &path).await.unwrap();
    assert_eq!(now.text, "new\n");
    assert_eq!(
        (meta.uid, meta.gid, meta.permissions),
        (old.uid, old.gid, old.permissions)
    );
    assert_eq!(meta.permissions.unwrap() & 0o777, 0o640);
    s.remove(path).await.unwrap();
    eprintln!("Atomic edit, conflict rejection and permissions passed");
    assert_eq!(actual, bytes);
    eprintln!("PTY, /proc metrics, SFTP round trip passed");
    for kind in [Kind::Local, Kind::Dynamic] {
        let row = c
            .tunnels
            .start(
                &c,
                Spec {
                    kind,
                    host: "127.0.0.1".into(),
                    port: 0,
                    target_port: 2224,
                },
            )
            .await
            .unwrap();
        let addr = ("127.0.0.1", row.spec.port);
        let mut sock = TcpStream::connect(addr).await.unwrap();
        if kind == Kind::Dynamic {
            sock.write_all(&[5, 1, 0, 5, 1, 0, 1, 127, 0, 0, 1, 8, 176])
                .await
                .unwrap();
            let mut ack = [0; 12];
            sock.read_exact(&mut ack).await.unwrap();
            assert_eq!(ack[..4], [5, 0, 5, 0]);
        }
        let mut greeting = [0; 4];
        sock.read_exact(&mut greeting).await.unwrap();
        assert_eq!(&greeting, b"SSH-");
        assert_eq!(c.tunnels.list().len(), 1);
        c.tunnels.stop(&c, &row.id).await.unwrap();
        let mut buf = Vec::new();
        let _ = sock.read_to_end(&mut buf).await;
        assert!(TcpStream::connect(addr).await.is_err());
        let again = c.tunnels.start(&c, row.spec).await.unwrap();
        c.tunnels.stop(&c, &again.id).await.unwrap();
        eprintln!("{kind:?} forwarded, stopped and rebound");
    }
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let row = c
        .tunnels
        .start(
            &c,
            Spec {
                kind: Kind::Remote,
                port: 32225,
                host: "127.0.0.1".into(),
                target_port: listener.local_addr().unwrap().port(),
            },
        )
        .await
        .unwrap();
    let mut ch = c
        .handle
        .channel_open_direct_tcpip("127.0.0.1", 32225, "127.0.0.1", 0)
        .await
        .unwrap()
        .into_stream();
    let (mut client, _) = listener.accept().await.unwrap();
    client.write_all(b"loop").await.unwrap();
    let mut response = [0; 4];
    ch.read_exact(&mut response).await.unwrap();
    assert_eq!(&response, b"loop");
    ch.write_all(b"back").await.unwrap();
    client.read_exact(&mut response).await.unwrap();
    assert_eq!(&response, b"back");
    c.tunnels.stop(&c, &row.id).await.unwrap();
    assert!(c.tunnels.list().is_empty());
    assert!(c
        .handle
        .channel_open_direct_tcpip("127.0.0.1", 32225, "127.0.0.1", 0)
        .await
        .is_err());
    eprintln!("Remote forward bidirectional and stopped");
}
