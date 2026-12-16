use super::{guard::contains_secret, Result};
use crate::{platform::credentials::Backend, storage::profiles::uid, Store};
use reqwest::Url;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::Write,
    path::PathBuf,
};
use tauri::State;
use zeroize::Zeroizing;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Openai,
    Anthropic,
    Gemini,
    Ollama,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Spec {
    pub id: String,
    pub name: String,
    pub kind: Kind,
    pub base_url: String,
    pub model: String,
    pub temperature: f64,
    pub system: String,
    #[serde(default)]
    pub system_proxy: bool,
}
#[derive(Clone, Serialize, Deserialize)]
struct Key {
    id: String,
    backend: Backend,
}
#[derive(Clone, Serialize, Deserialize)]
struct Record {
    spec: Spec,
    key: Option<Key>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Public {
    #[serde(flatten)]
    spec: Spec,
    has_key: bool,
}
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Edit {
    List,
    Save {
        spec: Spec,
        key: Option<String>,
        clear: bool,
    },
    Delete {
        id: String,
    },
}
#[derive(Clone)]
pub struct Catalog(pub PathBuf);

const INVALID: &str = "AI_CONFIG";
impl Spec {
    pub fn url(&self) -> Result<Url> {
        let u = Url::parse(&self.base_url).map_err(|_| INVALID)?;
        let local = matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        if u.host_str().is_none()
            || u.query().is_some()
            || u.fragment().is_some()
            || !u.username().is_empty()
            || u.password().is_some()
            || !(u.scheme() == "https" || u.scheme() == "http" && local)
            || self.base_url.contains(['\\', '@'])
            || self.base_url.chars().any(char::is_whitespace)
            || !(0.0..=2.0).contains(&self.temperature)
            || self.kind == Kind::Anthropic && self.temperature > 1.0
            || self.name.trim().is_empty()
            || self.name.len() > 200
            || self.model.is_empty()
            || self.model.len() > 180
            || self.system.len() > 8192
            || self.base_url.len() > 1024
            || !self
                .model
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "-_.:/@".contains(c))
            || self.model.contains("..")
        {
            return Err(INVALID);
        }
        let short_model = self.model.starts_with("sk-")
            && self.model.len() <= 28
            && !self.model.starts_with("sk-proj-")
            && !self.model.starts_with("sk-ant-")
            && self
                .model
                .bytes()
                .all(|v| v.is_ascii_alphanumeric() || b"-_.".contains(&v));
        if (!short_model && contains_secret(&self.model))
            || [&self.name, &self.base_url, &self.system]
                .into_iter()
                .any(|s| contains_secret(s))
        {
            return Err("AI_SECRET");
        }
        let base = self.base_url.trim_end_matches('/');
        let suffix = match self.kind {
            Kind::Openai => "/chat/completions".to_owned(),
            Kind::Anthropic => "/messages".to_owned(),
            Kind::Gemini => format!(
                "/models/{}:streamGenerateContent?alt=sse",
                self.model.trim_start_matches("models/")
            ),
            Kind::Ollama => "/api/chat".to_owned(),
        };
        Url::parse(&format!("{base}{suffix}")).map_err(|_| INVALID)
    }
    fn prefix(&self) -> String {
        let hash = Sha256::digest(format!("{:?}|{}|{}", self.kind, self.base_url, self.id));
        format!("ai-{hash:x}-")
    }
}
fn vault(e: crate::storage::vault::Failure) -> &'static str {
    use crate::storage::vault::Failure::*;
    match e {
        Locked => "LOCKED",
        NativeUnavailable => "NATIVE_UNAVAILABLE",
        _ => "IO",
    }
}
#[derive(Default, Serialize, Deserialize)]
struct Records {
    rows: Vec<Record>,
    #[serde(default)]
    retired: Vec<Key>,
}
#[derive(Deserialize)]
#[serde(untagged)]
enum Disk {
    Current(Records),
    Legacy(Vec<Record>),
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
    providers: Vec<Public>,
    saved_id: Option<String>,
    cleanup_pending: bool,
}
impl Catalog {
    fn read(&self) -> Result<Records> {
        match File::open(&self.0) {
            Ok(f) => serde_json::from_reader(f)
                .map(|d| match d {
                    Disk::Current(v) => v,
                    Disk::Legacy(rows) => Records {
                        rows,
                        ..Default::default()
                    },
                })
                .map_err(|_| INVALID),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Records::default()),
            Err(_) => Err("IO"),
        }
    }
    fn write(&self, rows: &Records) -> Result<()> {
        let mut tmp =
            tempfile::NamedTempFile::new_in(self.0.parent().ok_or("IO")?).map_err(|_| "IO")?;
        tmp.write_all(&serde_json::to_vec_pretty(rows).map_err(|_| "IO")?)
            .map_err(|_| "IO")?;
        tmp.as_file().sync_all().map_err(|_| "IO")?;
        tmp.persist(&self.0).map_err(|_| "IO")?;
        Ok(())
    }
    fn lock_file(&self) -> Result<File> {
        fs::create_dir_all(self.0.parent().ok_or("IO")?).map_err(|_| "IO")?;
        let lock = File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .read(true)
            .open(self.0.with_extension("lock"))
            .map_err(|_| "IO")?;
        fs2::FileExt::lock_exclusive(&lock).map_err(|_| "BUSY")?;
        Ok(lock)
    }
    fn edit(&self, store: &Store, edit: Edit) -> Result<Reply> {
        let _lock = self.lock_file()?;
        let mut data = self.read()?;
        let rows = &mut data.rows;
        let mut saved_id = None;
        let check = |key: &Option<Key>| -> Result<()> {
            use crate::platform::credentials::VaultState;
            if key.as_ref().is_some_and(|k| k.backend == Backend::Vault)
                && store
                    .lock()
                    .unwrap_or_else(|poison| poison.into_inner())
                    .state()
                    .map_err(vault)?
                    != VaultState::Unlocked
            {
                return Err("LOCKED");
            }
            Ok(())
        };
        let mut retired = None;
        let mut created = None;
        let write = !matches!(edit, Edit::List);
        match edit {
            Edit::List => {}
            Edit::Delete { id } => {
                let i = rows.iter().position(|r| r.spec.id == id).ok_or(INVALID)?;
                retired = rows.remove(i).key;
                check(&retired)?;
            }
            Edit::Save {
                mut spec,
                key,
                clear,
            } => {
                let key = key.map(Zeroizing::new);
                spec.url()?;
                let mut index = rows.len();
                let old = if spec.id.is_empty() {
                    spec.id = uid();
                    None
                } else {
                    let i = rows
                        .iter()
                        .position(|r| r.spec.id == spec.id)
                        .ok_or(INVALID)?;
                    index = i;
                    rows.remove(i).key
                };
                let saved = if let Some(value) = key {
                    if value.is_empty()
                        || value.len() > 4096
                        || !value.bytes().all(|v| v.is_ascii_graphic())
                    {
                        return Err(INVALID);
                    }
                    check(&old)?;
                    let id = spec.prefix() + &uid();
                    let backend = store
                        .lock()
                        .unwrap_or_else(|poison| poison.into_inner())
                        .insert(&id, value.as_bytes())
                        .map_err(vault)?;
                    created = Some(Key { id, backend });
                    retired = old;
                    created.clone()
                } else if clear {
                    check(&old)?;
                    retired = old;
                    None
                } else {
                    if old
                        .as_ref()
                        .is_some_and(|k| !k.id.starts_with(&spec.prefix()))
                    {
                        return Err("AI_REKEY");
                    }
                    old
                };
                saved_id = Some(spec.id.clone());
                rows.insert(index, Record { spec, key: saved });
            }
        }
        let remove = |k: &Key| -> Result<()> {
            if !k.id.starts_with("ai-") {
                return Err(INVALID);
            }
            store
                .lock()
                .unwrap_or_else(|poison| poison.into_inner())
                .remove(k.backend, &k.id)
                .map_err(vault)
        };
        if write {
            data.retired.extend(retired);
            if let Err(e) = self.write(&data) {
                if let Some(k) = created {
                    let _ = remove(&k);
                }
                return Err(e);
            }
        }
        let before = data.retired.len();
        data.retired.retain(|k| {
            data.rows
                .iter()
                .any(|r| r.key.as_ref().is_some_and(|active| active.id == k.id))
                || remove(k).is_err()
        });
        if before != data.retired.len() {
            self.write(&data)?;
        }
        Ok(Reply {
            saved_id,
            cleanup_pending: !data.retired.is_empty(),
            providers: data
                .rows
                .into_iter()
                .map(|r| Public {
                    spec: r.spec,
                    has_key: r.key.is_some(),
                })
                .collect(),
        })
    }
    pub async fn resolve(
        self,
        store: Store,
        id: String,
    ) -> Result<(Spec, Option<Zeroizing<String>>)> {
        tauri::async_runtime::spawn_blocking(move || {
            let _lock = self.lock_file()?;
            let item = self
                .read()?
                .rows
                .into_iter()
                .find(|r| r.spec.id == id)
                .ok_or(INVALID)?;
            item.spec.url()?;
            let key = if let Some(k) = item.key {
                if !k.id.starts_with(&item.spec.prefix()) {
                    return Err("AI_REKEY");
                }
                let bytes = store
                    .lock()
                    .unwrap_or_else(|poison| poison.into_inner())
                    .get(k.backend, &k.id)
                    .map_err(vault)?
                    .ok_or("MISSING_SECRET")?;
                Some(Zeroizing::new(
                    std::str::from_utf8(&bytes).map_err(|_| INVALID)?.to_owned(),
                ))
            } else {
                None
            };
            Ok((item.spec, key))
        })
        .await
        .map_err(|_| "IO")?
    }
}
#[tauri::command]
pub async fn ai_config(
    state: State<'_, Store>,
    catalog: State<'_, Catalog>,
    edit: Edit,
) -> Result<Reply> {
    let (store, catalog) = (state.inner().clone(), catalog.inner().clone());
    tauri::async_runtime::spawn_blocking(move || catalog.edit(&store, edit))
        .await
        .map_err(|_| "IO")?
}
#[cfg(test)]
pub(super) fn sample(kind: Kind) -> Spec {
    Spec {
        id: String::new(),
        name: "local".into(),
        kind,
        base_url: "http://localhost:11434".into(),
        model: "qwen2.5:0.5b".into(),
        temperature: 0.2,
        system: String::new(),
        system_proxy: false,
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn target_binding_and_urls() {
        let mut s = sample(Kind::Ollama);
        assert_eq!(s.url().unwrap().path(), "/api/chat");
        let prefix = s.prefix();
        for u in [
            "file:///tmp/x",
            "https://host/path?key=a",
            "https://name:key@host",
            "http://example.org",
            "https://host/#key",
        ] {
            s.base_url = u.into();
            assert!(s.url().is_err())
        }
        s.base_url = "https://other.example/api".into();
        assert_ne!(s.prefix(), prefix);
        s.system = "不要输出 password=xxx 或 pwd: /var".into();
        s.model = "sk-local-chat-model".into();
        assert!(s.url().is_ok());
        s.system = "Bearer secret".into();
        assert!(s.url().is_err())
    }

    #[tokio::test]
    async fn encrypted_key_stays_bound_and_private() {
        use crate::{platform::credentials::Credentials, storage::vault::Vault};
        use std::sync::{Arc, Mutex};
        let dir = tempfile::tempdir().unwrap();
        let catalog = Catalog(dir.path().join("providers.json"));
        let file = dir.path().join("vault.json");
        let mut spec = sample(Kind::Openai);
        spec.id = uid();
        let id = spec.prefix() + &uid();
        let password = uid();
        let secret = uid();
        Vault::open(&file, &password, true)
            .unwrap()
            .update(&id, Some(secret.as_bytes()))
            .unwrap();
        let store = Arc::new(Mutex::new(Credentials::new(file.clone())));
        fs::write(
            &catalog.0,
            serde_json::to_vec(&[Record {
                spec: spec.clone(),
                key: Some(Key {
                    id: id.clone(),
                    backend: Backend::Vault,
                }),
            }])
            .unwrap(),
        )
        .unwrap();
        assert!(matches!(
            catalog
                .clone()
                .resolve(store.clone(), spec.id.clone())
                .await,
            Err("LOCKED")
        ));
        assert!(matches!(
            catalog.edit(
                &store,
                Edit::Delete {
                    id: spec.id.clone()
                }
            ),
            Err("LOCKED")
        ));
        let mut data = catalog.read().unwrap();
        data.retired.push(Key {
            id: "ai-retry-test".into(),
            backend: Backend::Vault,
        });
        catalog.write(&data).unwrap();
        assert!(catalog.edit(&store, Edit::List).unwrap().cleanup_pending);
        store
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .unlock(&password, false)
            .unwrap();
        let rows = catalog.edit(&store, Edit::List).unwrap();
        assert!(!rows.cleanup_pending);
        assert!(rows.providers[0].has_key);
        let payload = serde_json::to_string(&rows).unwrap();
        assert!(!payload.contains(&id));
        for text in [
            payload,
            fs::read_to_string(file).unwrap(),
            fs::read_to_string(&catalog.0).unwrap(),
        ] {
            assert!(!text.contains(&secret));
        }
        let (_, value) = catalog
            .clone()
            .resolve(store.clone(), spec.id.clone())
            .await
            .unwrap();
        assert_eq!(value.unwrap().as_str(), secret);
        spec.base_url = "https://other.example/v1".into();
        assert!(matches!(
            catalog.edit(
                &store,
                Edit::Save {
                    spec: spec.clone(),
                    key: None,
                    clear: false
                }
            ),
            Err("AI_REKEY")
        ));
        assert!(catalog
            .edit(&store, Edit::Delete { id: spec.id })
            .unwrap()
            .providers
            .is_empty());
        assert!(store
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .get(Backend::Vault, &id)
            .unwrap()
            .is_none());
    }
}
