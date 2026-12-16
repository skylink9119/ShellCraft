use crate::{platform::credentials::Backend, Store};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, File},
    io::Write,
    path::PathBuf,
    time::SystemTime,
};
use tauri::State;
use uuid::Uuid;
use zeroize::Zeroizing;
pub type Result<T> = std::result::Result<T, String>;
pub fn uid() -> String {
    Uuid::new_v4().to_string()
}

#[derive(Clone, Serialize, Deserialize, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Auth {
    Password,
    Key,
    Agent,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub group: String,
    pub color: String,
    pub favorite: bool,
    pub host: String,
    pub port: u16,
    pub user: String,
    pub auth: Auth,
    pub identity_file: String,
    pub proxy_jump: String,
    pub keep_alive: u16,
    pub forward_agent: bool,
    pub last_used: u64,
    pub has_secret: bool,
}
fn valid_group(path: &str) -> bool {
    path.is_empty()
        || (path.split('/').count() <= 16
            && path.split('/').all(|p| {
                !p.trim().is_empty()
                    && p.len() <= 128
                    && !matches!(p, "." | "..")
                    && !p.contains(char::is_control)
            }))
}
fn canonical(host: &str, port: u16) -> String {
    let host = host.trim_end_matches('.');
    let host = host
        .parse::<std::net::IpAddr>()
        .map(|ip| ip.to_string())
        .unwrap_or_else(|_| host.to_lowercase());
    format!("[{host}]:{port}")
}
fn normalize_endpoint(endpoint: &str) -> String {
    endpoint
        .strip_prefix('[')
        .and_then(|v| v.rsplit_once("]:"))
        .and_then(|(h, p)| p.parse().ok().map(|port| canonical(h, port)))
        .unwrap_or_else(|| endpoint.to_owned())
}
impl Profile {
    pub fn check(&self) -> Result<()> {
        if self.host.is_empty()
            || self.host.len() > 255
            || self.host.contains(char::is_control)
            || self.host.trim_end_matches('.').is_empty()
            || self.host.contains(['[', ']', '|', '@', '/', '\\'])
            || self.host.contains(char::is_whitespace)
            || self.port == 0
            || self.user.trim().is_empty()
            || self.user.contains(char::is_control)
            || self.name.trim().is_empty()
            || !valid_group(&self.group)
            || self.name.contains(char::is_control)
            || self.name.len() > 256
            || (self.auth == Auth::Key && self.identity_file.is_empty())
        {
            return Err("INVALID_PROFILE".into());
        }
        Ok(())
    }
    pub fn endpoint(&self) -> String {
        canonical(&self.host, self.port)
    }
    fn same_auth(&self, b: &Self) -> bool {
        self.host == b.host
            && self.port == b.port
            && self.user == b.user
            && self.auth == b.auth
            && self.identity_file == b.identity_file
            && self.proxy_jump == b.proxy_jump
    }
}
#[derive(Clone, Serialize, Deserialize)]
struct Ref {
    id: String,
    backend: Backend,
}
#[derive(Default, Serialize, Deserialize)]
pub struct Book {
    pub profiles: Vec<Profile>,
    groups: BTreeSet<String>,
    #[serde(default)]
    secrets: BTreeMap<String, Ref>,
    #[serde(default)]
    retired: Vec<Ref>,
    pub pins: BTreeMap<String, String>,
}
#[derive(Serialize)]
pub struct View {
    profiles: Vec<Profile>,
    groups: BTreeSet<String>,
    pins: BTreeMap<String, String>,
}
impl Book {
    fn normalize_pins(&mut self) {
        let mut grouped: BTreeMap<String, Vec<(String, String)>> = BTreeMap::new();
        for (endpoint, pin) in std::mem::take(&mut self.pins) {
            grouped
                .entry(normalize_endpoint(&endpoint))
                .or_default()
                .push((endpoint, pin));
        }
        for (key, entries) in grouped {
            let first = &entries[0].1;
            if entries.iter().all(|(_, pin)| pin == first) {
                self.pins.insert(key, first.clone());
            } else {
                // Keep conflicting raw entries visible so users can inspect and forget them in the UI.
                self.pins.extend(entries);
            }
        }
    }
    fn view(&self) -> View {
        View {
            profiles: self.profiles.clone(),
            groups: self.groups.clone(),
            pins: self.pins.clone(),
        }
    }
    fn ensure_group(&mut self, path: &str) {
        let mut part = String::new();
        if !path.is_empty() {
            for name in path.split('/') {
                if !part.is_empty() {
                    part.push('/')
                }
                part.push_str(name);
                self.groups.insert(part.clone());
            }
        }
    }
    fn group(&mut self, old: &str, new: &str) -> Result<()> {
        if !valid_group(new)
            || (old.is_empty() && new.is_empty())
            || (!old.is_empty() && !self.groups.contains(old))
            || self.groups.contains(new)
            || (!old.is_empty() && new.starts_with(&format!("{old}/")))
        {
            return Err("INVALID_GROUP".into());
        }
        if !old.is_empty() {
            let descendant = |s: &str| s == old || s.starts_with(&format!("{old}/"));
            if new.is_empty()
                && (self.profiles.iter().any(|p| descendant(&p.group))
                    || self.groups.iter().any(|p| p != old && descendant(p)))
            {
                return Err("NOT_EMPTY".into());
            }
            let paths = self
                .groups
                .iter()
                .filter(|p| descendant(p))
                .cloned()
                .collect::<Vec<_>>();
            for path in paths {
                self.groups.remove(&path);
                if !new.is_empty() {
                    let next = path.replacen(old, new, 1);
                    if !valid_group(&next) {
                        return Err("INVALID_GROUP".into());
                    }
                    self.groups.insert(next);
                }
            }
            for p in &mut self.profiles {
                if descendant(&p.group) {
                    p.group = p.group.replacen(old, new, 1)
                }
            }
        }
        self.ensure_group(new);
        Ok(())
    }
}
#[derive(Clone)]
pub struct Library(pub PathBuf);
impl Library {
    fn locked<T>(&self, change: bool, f: impl FnOnce(&mut Book) -> Result<T>) -> Result<T> {
        let dir = self.0.parent().ok_or("IO")?;
        fs::create_dir_all(dir).map_err(|_| "IO")?;
        let lock = File::options()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(self.0.with_extension("lock"))
            .map_err(|_| "IO")?;
        fs2::FileExt::lock_exclusive(&lock).map_err(|_| "BUSY")?;
        let mut book = match File::open(&self.0) {
            Ok(file) => serde_json::from_reader(file).map_err(|_| "INVALID_BOOK")?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Book::default(),
            Err(_) => return Err("IO".into()),
        };
        book.normalize_pins();
        let value = f(&mut book)?;
        if change {
            let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|_| "IO")?;
            tmp.write_all(&serde_json::to_vec_pretty(&book).map_err(|_| "IO")?)
                .map_err(|_| "IO")?;
            tmp.as_file().sync_all().map_err(|_| "IO")?;
            tmp.persist(&self.0).map_err(|_| "IO")?;
        }
        Ok(value)
    }
    pub(crate) fn jump_profiles(&self) -> Result<Vec<Profile>> {
        self.locked(false, |book| Ok(std::mem::take(&mut book.profiles)))
    }
    pub fn pin(&self, endpoint: &str, confirm: Option<&str>) -> Result<Option<String>> {
        self.locked(confirm.is_some(), |book| {
            let target = normalize_endpoint(endpoint);
            let matching: BTreeSet<&str> = book
                .pins
                .iter()
                .filter(|(k, _)| normalize_endpoint(k) == target)
                .map(|(_, v)| v.as_str())
                .collect();
            if matching.len() > 1 {
                return Err("PIN_CONFLICT".into());
            }
            let prior = matching.into_iter().next().map(str::to_owned);
            if let Some(next) = confirm {
                if prior.as_deref().is_some_and(|p| p != next) {
                    return Err("HOST_CHANGED".into());
                }
                book.pins.insert(target, next.to_owned());
                return Ok(Some(next.to_owned()));
            }
            Ok(prior)
        })
    }
    pub fn recent(&self, id: &str) -> Result<()> {
        self.locked(true, |book| {
            if let Some(p) = book.profiles.iter_mut().find(|p| p.id == id) {
                p.last_used = SystemTime::now()
                    .duration_since(SystemTime::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs();
            }
            Ok(())
        })
    }
    pub fn secret(&self, store: &Store, p: &Profile) -> Result<Zeroizing<String>> {
        let saved = self.locked(false, |book| {
            let saved = book
                .profiles
                .iter()
                .find(|v| v.id == p.id)
                .ok_or("NOT_FOUND")?;
            if !saved.same_auth(p) {
                return Err("SECRET_TARGET".into());
            }
            book.secrets
                .get(&p.id)
                .cloned()
                .ok_or_else(|| "MISSING_SECRET".to_owned())
        })?;
        let bytes = store
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .get(saved.backend, &saved.id)
            .map_err(credential_error)?
            .ok_or("MISSING_SECRET")?;
        Ok(Zeroizing::new(
            std::str::from_utf8(&bytes)
                .map_err(|_| "MISSING_SECRET")?
                .to_owned(),
        ))
    }
}
fn credential_error(e: crate::storage::vault::Failure) -> String {
    serde_json::to_value(e)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or("IO".into())
}
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Edit {
    List,
    Group {
        old: String,
        new: String,
    },
    Favorite {
        id: String,
    },
    Delete {
        id: String,
    },
    Forget {
        endpoint: String,
    },
    Save {
        profile: Profile,
        secret: Option<String>,
        clear: bool,
    },
    Import {
        profiles: Vec<Profile>,
    },
}
impl Library {
    pub fn apply(&self, store: &Store, edit: Edit) -> Result<View> {
        let mut added = None;
        let mut removed = None;
        let changing = !matches!(edit, Edit::List);
        let result = self.locked(changing, |book| {
            match edit {
                Edit::List => {}
                Edit::Group { old, new } => book.group(old.trim(), new.trim())?,
                Edit::Forget { endpoint } => {
                    book.pins.remove(&endpoint);
                    // Return the same keys that the following operation will see.
                    book.normalize_pins();
                }
                Edit::Favorite { id } => {
                    let p = book
                        .profiles
                        .iter_mut()
                        .find(|v| v.id == id)
                        .ok_or("NOT_FOUND")?;
                    p.favorite = !p.favorite;
                }
                Edit::Delete { id } => {
                    book.profiles.retain(|p| p.id != id);
                    removed = book.secrets.remove(&id);
                }
                Edit::Import { profiles } => {
                    for mut p in profiles {
                        p.check()?;
                        if book.profiles.iter().any(|v| {
                            v.name == p.name
                                && v.host == p.host
                                && v.port == p.port
                                && v.user == p.user
                        }) {
                            continue;
                        }
                        p.id = uid();
                        p.has_secret = false;
                        p.last_used = 0;
                        p.forward_agent = false;
                        book.ensure_group(&p.group);
                        book.profiles.push(p);
                    }
                }
                Edit::Save {
                    profile: mut p,
                    secret,
                    clear,
                } => {
                    let secret = secret.map(Zeroizing::new);
                    p.check()?;
                    if p.id.is_empty() {
                        p.id = uid();
                        p.last_used = 0
                    } else {
                        let old = book
                            .profiles
                            .iter()
                            .find(|v| v.id == p.id)
                            .ok_or("NOT_FOUND")?;
                        p.last_used = old.last_used;
                        if !old.same_auth(&p) && old.has_secret && !clear && secret.is_none() {
                            return Err("SECRET_TARGET".into());
                        }
                    }
                    if clear || p.auth == Auth::Agent || secret.is_some() {
                        removed = book.secrets.remove(&p.id);
                    }
                    if let Some(s) = secret.filter(|s| !s.is_empty() && p.auth != Auth::Agent) {
                        let id = format!("ssh-{}", uid());
                        let backend = store
                            .lock()
                            .unwrap_or_else(|poison| poison.into_inner())
                            .insert(&id, s.as_bytes())
                            .map_err(credential_error)?;
                        let r = Ref { id, backend };
                        added = Some(r.clone());
                        book.secrets.insert(p.id.clone(), r);
                    }
                    p.has_secret = book.secrets.contains_key(&p.id);
                    book.ensure_group(&p.group);
                    book.profiles.retain(|v| v.id != p.id);
                    book.profiles.push(p);
                }
            }
            // Retain a cleanup reference through interruption or a locked keychain.
            if let Some(r) = removed {
                if r.backend == Backend::Vault
                    && store
                        .lock()
                        .unwrap_or_else(|poison| poison.into_inner())
                        .state()
                        .map_err(credential_error)?
                        != crate::platform::credentials::VaultState::Unlocked
                {
                    return Err("LOCKED".into());
                }
                book.retired.push(r);
            }
            Ok((book.view(), !book.retired.is_empty()))
        });
        if result.is_err() {
            if let Some(r) = added {
                store
                    .lock()
                    .unwrap_or_else(|poison| poison.into_inner())
                    .remove(r.backend, &r.id)
                    .map_err(|_| "SECRET_CLEANUP")?;
            }
        }
        let (view, pending) = result?;
        if changing && pending {
            let done = self.locked(true, |book| {
                let keychain = store.lock().unwrap_or_else(|poison| poison.into_inner());
                book.retired
                    .retain(|r| keychain.remove(r.backend, &r.id).is_err());
                Ok(book.retired.is_empty())
            })?;
            if !done {
                return Err("SECRET_CLEANUP".into());
            }
        }
        Ok(view)
    }
}
#[tauri::command]
pub async fn profiles(
    lib: State<'_, Library>,
    state: State<'_, Store>,
    edit: Edit,
) -> Result<View> {
    let lib = lib.inner().clone();
    let store = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || lib.apply(&store, edit))
        .await
        .map_err(|_| "IO")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn import_and_update_keep_ids_and_no_duplicates() {
        let temp = tempfile::tempdir().unwrap();
        let db = Library(temp.path().join("sessions.json"));
        let store = Store::new(std::sync::Mutex::new(
            crate::platform::credentials::Credentials::new(temp.path().join("vault")),
        ));
        let profiles = crate::ssh::config::parse("Host a b", "dev");
        for _ in 0..2 {
            db.apply(
                &store,
                Edit::Import {
                    profiles: profiles.clone(),
                },
            )
            .unwrap();
        }
        let book = db.apply(&store, Edit::List).unwrap();
        assert_eq!(book.profiles.len(), 2);
        let mut profile = book.profiles[0].clone();
        let id = profile.id.clone();
        profile.name = "new".into();
        profile.group = "other/sub".into();
        db.apply(
            &store,
            Edit::Save {
                profile,
                secret: None,
                clear: true,
            },
        )
        .unwrap();
        db.recent(&id).unwrap();
        let changed = db.apply(&store, Edit::Favorite { id: id.clone() }).unwrap();
        let item = changed.profiles.iter().find(|p| p.id == id).unwrap();
        assert!(item.last_used > 0 && item.favorite && item.name == "new");
        assert!(changed.groups.contains("other/sub"));
        assert_eq!(
            db.apply(&store, Edit::Delete { id })
                .unwrap()
                .profiles
                .len(),
            1
        );
    }
    #[test]
    fn saved_secret_cannot_follow_a_different_destination() {
        use crate::storage::vault::Vault;
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("vault");
        let db = Library(temp.path().join("sessions.json"));
        let password = "integration master test";
        let vault = Vault::open(&file, password, true).unwrap();
        vault
            .update("integration", Some(b"credential-value"))
            .unwrap();
        drop(vault);
        let store = Store::new(std::sync::Mutex::new(
            crate::platform::credentials::Credentials::new(file),
        ));
        let mut profile = crate::ssh::config::parse("Host demo", "dev").remove(0);
        profile.id = uid();
        profile.auth = Auth::Password;
        profile.has_secret = true;
        db.locked(true, |book| {
            book.profiles.push(profile.clone());
            book.secrets.insert(
                profile.id.clone(),
                Ref {
                    id: "integration".into(),
                    backend: Backend::Vault,
                },
            );
            Ok(())
        })
        .unwrap();
        let delete = || Edit::Delete {
            id: profile.id.clone(),
        };
        assert!(matches!(db.apply(&store,delete()),Err(e) if e=="LOCKED"));
        store
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .unlock(password, false)
            .unwrap();
        assert_eq!(
            db.secret(&store, &profile).unwrap().as_str(),
            "credential-value"
        );
        assert!(!std::fs::read_to_string(&db.0)
            .unwrap()
            .contains("credential-value"));
        let mut tampered = profile.clone();
        tampered.host = "different".into();
        assert_eq!(db.secret(&store, &tampered).unwrap_err(), "SECRET_TARGET");
        db.apply(&store, delete()).unwrap();
        assert!(store
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .get(Backend::Vault, "integration")
            .unwrap()
            .is_none());
    }
    #[test]
    fn groups_are_hierarchical_and_atomic() {
        let temp = tempfile::tempdir().unwrap();
        let db = Library(temp.path().join("profiles.json"));
        db.locked(true, |b| b.group("", "ops/prod/eu")).unwrap();
        assert!(db.locked(true, |b| b.group("ops", "")).is_err());
        db.locked(true, |b| b.group("ops/prod", "test/dev"))
            .unwrap();
        let names = db.locked(false, |b| Ok(b.groups.clone())).unwrap();
        assert!(names.contains("test/dev/eu") && !names.contains("ops/prod"));
        db.pin("[localhost]:22", Some("first")).unwrap();
        assert!(db.pin("[localhost]:22", Some("changed")).is_err());
        assert_eq!(
            db.pin("[localhost]:22", None).unwrap().as_deref(),
            Some("first")
        );
    }
}

#[cfg(test)]
mod native_tests {
    use super::*;
    #[test]
    #[ignore = "uses one disposable OS keyring entry, then removes it"]
    fn native_credential_round_trip() {
        let temp = tempfile::tempdir().unwrap();
        let db = Library(temp.path().join("profiles.json"));
        let store = Store::new(std::sync::Mutex::new(
            crate::platform::credentials::Credentials::new(temp.path().join("vault")),
        ));
        let mut profile = crate::ssh::config::parse("Host local-entry", "temporary").remove(0);
        profile.auth = Auth::Password;
        let token = uid();
        let view = db
            .apply(
                &store,
                Edit::Save {
                    profile,
                    clear: true,
                    secret: Some(token.clone()),
                },
            )
            .unwrap();
        let saved = &view.profiles[0];
        let secret = db.secret(&store, saved);
        let json = std::fs::read_to_string(&db.0).unwrap();
        let exported = serde_json::to_string(&view).unwrap();
        db.apply(
            &store,
            Edit::Delete {
                id: saved.id.clone(),
            },
        )
        .unwrap();
        assert!(saved.has_secret);
        assert!(secret.is_ok_and(|value| *value == token));
        assert!(!json.contains(&token) && !exported.contains(&token));
        assert!(db
            .locked(false, |book| Ok(
                book.retired.is_empty() && book.secrets.is_empty()
            ))
            .unwrap());
    }
}

#[test]
fn normalized_endpoints() {
    assert_eq!(canonical("AbC.", 22), "[abc]:22");
    assert_eq!(canonical("0:0:0:0:0:0:0:1", 22), canonical("::1", 22));
}

#[test]
fn legacy_pin_migration_preserves_trust() {
    let dir = tempfile::tempdir().unwrap();
    let db = Library(dir.path().join("test.json"));
    db.locked(true, |book| {
        book.pins
            .insert("[Example.]:22".to_owned(), "original".to_owned());
        Ok(())
    })
    .unwrap();
    assert_eq!(
        db.pin("[example]:22", None).unwrap().as_deref(),
        Some("original")
    );
    assert!(db.pin("[example]:22", Some("unexpected")).is_err());
    let mut p = crate::ssh::config::parse("Host loop", "tester").remove(0);
    p.host = "[::1]".into();
    assert!(p.check().is_err());
}

#[test]
fn conflicting_legacy_pins_block_connect_but_allow_forget() {
    let dir = tempfile::tempdir().unwrap();
    let db = Library(dir.path().join("conflict.json"));
    let store = Store::new(std::sync::Mutex::new(
        crate::platform::credentials::Credentials::new(dir.path().join("vault")),
    ));
    db.locked(true, |book| {
        book.pins
            .insert("[Example.]:22".to_owned(), "hash-a".to_owned());
        book.pins
            .insert("[example]:22".to_owned(), "hash-b".to_owned());
        Ok(())
    })
    .unwrap();
    let listed = db.apply(&store, Edit::List).unwrap();
    assert_eq!(listed.pins.len(), 2);
    assert_eq!(listed.pins["[Example.]:22"], "hash-a");
    assert_eq!(listed.pins["[example]:22"], "hash-b");
    // Explicit confirmation must not bypass a legacy conflict.
    assert_eq!(
        db.pin("[EXAMPLE]:22", Some("hash-a")).unwrap_err(),
        "PIN_CONFLICT"
    );
    assert_eq!(db.pin("[example]:23", None).unwrap(), None);
    assert_eq!(db.pin("[example]:22", None).unwrap_err(), "PIN_CONFLICT");
    db.apply(
        &store,
        Edit::Forget {
            endpoint: "[Example.]:22".into(),
        },
    )
    .unwrap();
    assert_eq!(
        db.pin("[example]:22", None).unwrap().as_deref(),
        Some("hash-b")
    );
    // Removing the canonical entry first must also leave a usable UI key.
    db.locked(true, |book| {
        book.pins.insert("[EXAMPLE.]:22".into(), "hash-c".into());
        Ok(())
    })
    .unwrap();
    let forget = || {
        db.apply(
            &store,
            Edit::Forget {
                endpoint: "[example]:22".into(),
            },
        )
        .unwrap()
    };
    assert_eq!(forget().pins["[example]:22"], "hash-c");
    assert!(forget().pins.is_empty());
}
