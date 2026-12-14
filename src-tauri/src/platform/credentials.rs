//! Only Rust consumers receive secret bytes. Persist the returned backend with
//! each opaque credential ID. Never silently migrate existing credentials.
use crate::storage::vault::{Failure, Vault};
use keyring::{Entry, Error};
use serde::Serialize;
use std::path::PathBuf;
use zeroize::Zeroizing;

const SERVICE: &str = "dev.shellcraft.desktop";
type Result<T> = std::result::Result<T, Failure>;

#[derive(serde::Deserialize, Serialize, Debug, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub enum Backend {
    Native,
    Vault,
}
#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum VaultState {
    Absent,
    Locked,
    Unlocked,
}

pub struct Credentials {
    file: PathBuf,
    unlocked: Option<Vault>,
}
fn entry(id: &str) -> keyring::Result<Entry> {
    Entry::new(SERVICE, id)
}
fn native_read(id: &str) -> Result<Option<Zeroizing<Vec<u8>>>> {
    match entry(id).and_then(|e| e.get_secret()) {
        Ok(v) => Ok(Some(Zeroizing::new(v))),
        Err(Error::NoEntry) => Ok(None),
        Err(_) => Err(Failure::NativeUnavailable),
    }
}
fn preferred(linux: bool, available: bool) -> Result<Backend> {
    match (linux, available) {
        (_, true) => Ok(Backend::Native),
        (true, false) => Ok(Backend::Vault),
        _ => Err(Failure::NativeUnavailable),
    }
}
impl Credentials {
    pub fn new(file: PathBuf) -> Self {
        Self {
            file,
            unlocked: None,
        }
    }
    pub fn state(&self) -> Result<VaultState> {
        Ok(if self.unlocked.is_some() {
            VaultState::Unlocked
        } else if self.file.try_exists()? {
            VaultState::Locked
        } else {
            VaultState::Absent
        })
    }
    pub fn probe(&self) -> Result<Backend> {
        preferred(
            cfg!(target_os = "linux"),
            native_read("shellcraft.probe.v1").is_ok(),
        )
    }
    pub fn unlock(&mut self, password: &str, create: bool) -> Result<()> {
        if self.unlocked.is_some() {
            return Err(Failure::Busy);
        }
        self.unlocked = Some(Vault::open(&self.file, password, create)?);
        Ok(())
    }
    pub fn lock(&mut self) {
        self.unlocked = None;
    }
    fn vault(&self) -> Result<&Vault> {
        self.unlocked.as_ref().ok_or(Failure::Locked)
    }
    pub fn get(&self, backend: Backend, id: &str) -> Result<Option<Zeroizing<Vec<u8>>>> {
        match backend {
            Backend::Native => native_read(id),
            Backend::Vault => self.vault()?.get(id),
        }
    }
    pub fn insert(&self, id: &str, value: &[u8]) -> Result<Backend> {
        match entry(id).and_then(|e| e.set_secret(value)) {
            Ok(()) => Ok(Backend::Native),
            Err(Error::NoStorageAccess(_) | Error::PlatformFailure(_))
                if cfg!(target_os = "linux") =>
            {
                self.vault()?.update(id, Some(value))?;
                Ok(Backend::Vault)
            }
            Err(_) => Err(Failure::NativeUnavailable),
        }
    }
    pub fn remove(&self, backend: Backend, id: &str) -> Result<()> {
        match backend {
            Backend::Native => match entry(id).and_then(|e| e.delete_credential()) {
                Ok(()) | Err(Error::NoEntry) => Ok(()),
                Err(_) => Err(Failure::NativeUnavailable),
            },
            Backend::Vault => self.vault()?.update(id, None),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn linux_fallback_never_becomes_plaintext() {
        assert_eq!(preferred(true, true), Ok(Backend::Native));
        assert_eq!(preferred(true, false), Ok(Backend::Vault));
        assert_eq!(preferred(false, false), Err(Failure::NativeUnavailable));
        let dir = tempfile::tempdir().unwrap();
        let store = Credentials::new(dir.path().join("vault.json"));
        assert_eq!(
            store.get(Backend::Vault, "key").unwrap_err(),
            Failure::Locked
        );
        assert_eq!(store.state(), Ok(VaultState::Absent));
    }
}
