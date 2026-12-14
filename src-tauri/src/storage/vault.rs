//! Single-writer vault. The v1 format fixes the KDF parameters, so an untrusted
//! file cannot choose the memory cost. No decrypted temporary files are created.
use aes_gcm::{
    aead::{Aead, Payload},
    Aes256Gcm, KeyInit, Nonce,
};
use argon2::{Algorithm, Argon2, Params, Version};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
};
use zeroize::Zeroizing;

type Key = Zeroizing<[u8; 32]>;
#[derive(Default, Serialize, Deserialize)]
#[serde(transparent)]
struct Entries(BTreeMap<String, Vec<u8>>);
impl Drop for Entries {
    fn drop(&mut self) {
        use zeroize::Zeroize;
        for (_, mut value) in std::mem::take(&mut self.0) {
            value.zeroize();
        }
    }
}
const MAX_FILE: usize = 16 * 1024 * 1024;
const DOMAIN: &[u8] = b"dev.shellcraft.desktop/vault/v1";
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Failure {
    Io,
    Busy,
    Locked,
    InvalidVault,
    Authentication,
    WeakPassword,
    AlreadyExists,
    NativeUnavailable,
    Internal,
}
type Result<T> = std::result::Result<T, Failure>;
impl From<std::io::Error> for Failure {
    fn from(_: std::io::Error) -> Self {
        Self::Io
    }
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    version: u8,
    salt: [u8; 16],
    nonce: [u8; 12],
    ciphertext: Vec<u8>,
}

pub struct Vault {
    file: PathBuf,
    _guard: File,
    key: Key,
    salt: [u8; 16],
}

fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).map_err(|_| Failure::Internal)?;
    Ok(bytes)
}

impl Vault {
    pub fn open(file: &Path, password: &str, create: bool) -> Result<Self> {
        let parent = file.parent().ok_or(Failure::Io)?;
        fs::create_dir_all(parent)?;
        let guard = File::options()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(file.with_extension("lock"))?;
        fs2::FileExt::try_lock_exclusive(&guard).map_err(|_| Failure::Busy)?;
        let salt = if create {
            if file.try_exists()? {
                return Err(Failure::AlreadyExists);
            }
            if password.chars().count() < 12 {
                return Err(Failure::WeakPassword);
            }
            random()?
        } else {
            Self::read(file)?.salt
        };
        let params = Params::new(64 * 1024, 3, 1, Some(32)).map_err(|_| Failure::Internal)?;
        let mut key = Zeroizing::new([0u8; 32]);
        Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
            .hash_password_into(password.as_bytes(), &salt, key.as_mut())
            .map_err(|_| Failure::Internal)?;
        let vault = Self {
            file: file.to_owned(),
            _guard: guard,
            key,
            salt,
        };
        if create {
            vault.commit(&Entries::default(), true)?;
        } else {
            vault.load()?;
        }
        Ok(vault)
    }
    fn read(file: &Path) -> Result<Envelope> {
        let mut bytes = Vec::new();
        File::open(file)?
            .take((MAX_FILE + 1) as u64)
            .read_to_end(&mut bytes)?;
        if bytes.len() > MAX_FILE {
            return Err(Failure::InvalidVault);
        }
        let envelope: Envelope =
            serde_json::from_slice(&bytes).map_err(|_| Failure::InvalidVault)?;
        if !matches!(envelope.version, 1 | 2) {
            return Err(Failure::InvalidVault);
        }
        Ok(envelope)
    }
    fn aad(&self, version: u8) -> Vec<u8> {
        if version == 1 {
            return DOMAIN.to_vec();
        }
        [
            b"dev.shellcraft.desktop/vault/".as_slice(),
            &[version],
            &self.salt,
        ]
        .concat()
    }
    fn cipher(&self) -> Aes256Gcm {
        Aes256Gcm::new((&*self.key).into())
    }
    fn load(&self) -> Result<Entries> {
        let data = Self::read(&self.file)?;
        if data.salt != self.salt {
            return Err(Failure::InvalidVault);
        }
        let plain = Zeroizing::new(
            self.cipher()
                .decrypt(
                    &Nonce::from(data.nonce),
                    Payload {
                        msg: &data.ciphertext,
                        aad: &self.aad(data.version),
                    },
                )
                .map_err(|_| Failure::Authentication)?,
        );
        serde_json::from_slice(&plain).map_err(|_| Failure::InvalidVault)
    }
    fn commit(&self, entries: &Entries, create: bool) -> Result<()> {
        let nonce = random()?;
        let plain = Zeroizing::new(serde_json::to_vec(entries).map_err(|_| Failure::Internal)?);
        let ciphertext = self
            .cipher()
            .encrypt(
                &Nonce::from(nonce),
                Payload {
                    msg: &plain,
                    aad: &self.aad(2),
                },
            )
            .map_err(|_| Failure::Internal)?;
        let data = Envelope {
            version: 2,
            nonce,
            salt: self.salt,
            ciphertext,
        };
        let mut tmp = tempfile::NamedTempFile::new_in(self.file.parent().ok_or(Failure::Io)?)?;
        let encoded = serde_json::to_vec(&data).map_err(|_| Failure::Internal)?;
        if encoded.len() > MAX_FILE {
            return Err(Failure::InvalidVault);
        }
        tmp.write_all(&encoded)?;
        tmp.as_file().sync_all()?;
        if create {
            tmp.persist_noclobber(&self.file)
        } else {
            tmp.persist(&self.file)
        }
        .map_err(|_| Failure::Io)?;
        Ok(())
    }
    pub fn get(&self, id: &str) -> Result<Option<Zeroizing<Vec<u8>>>> {
        Ok(self.load()?.0.remove(id).map(Zeroizing::new))
    }
    pub fn update(&self, id: &str, value: Option<&[u8]>) -> Result<()> {
        let mut entries = self.load()?;
        let _old = entries.0.remove(id).map(Zeroizing::new);
        if let Some(v) = value {
            entries.0.insert(id.to_owned(), v.to_vec());
        }
        self.commit(&entries, false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn size_cap_and_legacy_aad() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("vault");
        File::create(&path)
            .unwrap()
            .set_len((MAX_FILE + 1) as u64)
            .unwrap();
        assert!(matches!(Vault::read(&path), Err(Failure::InvalidVault)));
        let path = dir.path().join("compat");
        let v = Vault::open(&path, MASTER, true).unwrap();
        let nonce = random().unwrap();
        let legacy = Envelope {
            version: 1,
            salt: v.salt,
            nonce,
            ciphertext: v
                .cipher()
                .encrypt(
                    &Nonce::from(nonce),
                    Payload {
                        msg: b"{}",
                        aad: DOMAIN,
                    },
                )
                .unwrap(),
        };
        fs::write(&path, serde_json::to_vec(&legacy).unwrap()).unwrap();
        assert!(v.get("key").unwrap().is_none());
        v.update("key", Some(b"abc")).unwrap();
        assert_eq!(Vault::read(&path).unwrap().version, 2);
    }
    const MASTER: &str = "test-only master phrase";
    #[test]
    fn round_trip_lock_rotation_and_tamper() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("vault.json");
        assert!(matches!(
            Vault::open(&file, "short", true),
            Err(Failure::WeakPassword)
        ));
        {
            let v = Vault::open(&file, MASTER, true).unwrap();
            assert!(matches!(
                Vault::open(&file, MASTER, false),
                Err(Failure::Busy)
            ));
            v.update("ssh-key-id", Some(b"test-value")).unwrap();
            let original = fs::read_to_string(&file).unwrap();
            for text in ["test-value", "ssh-key-id", MASTER] {
                assert!(!original.contains(text));
            }
            let before = Vault::read(&file).unwrap();
            v.update("ssh-key-id", Some(b"test-value")).unwrap();
            assert_ne!(before.nonce, Vault::read(&file).unwrap().nonce);
        }
        assert!(matches!(
            Vault::open(&file, MASTER, true),
            Err(Failure::AlreadyExists)
        ));
        assert!(matches!(
            Vault::open(&file, "wrong", false),
            Err(Failure::Authentication)
        ));
        let v = Vault::open(&file, MASTER, false).unwrap();
        assert_eq!(&**v.get("ssh-key-id").unwrap().unwrap(), b"test-value");
        v.update("ssh-key-id", None).unwrap();
        assert!(v.get("ssh-key-id").unwrap().is_none());
        let mut data = Vault::read(&file).unwrap();
        data.ciphertext[0] ^= 1;
        fs::write(&file, serde_json::to_vec(&data).unwrap()).unwrap();
        assert_eq!(v.get("ssh-key-id").unwrap_err(), Failure::Authentication);
    }
}
