//! Absolute remote paths only. Never pass these through std::path, even on Unix.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RemotePath(String);

#[derive(Debug, Eq, PartialEq)]
pub enum PathError {
    NotAbsolute,
    InvalidCharacter,
    InvalidChild,
}

impl RemotePath {
    pub fn new(raw: &str) -> Result<Self, PathError> {
        if !raw.starts_with('/') {
            return Err(PathError::NotAbsolute);
        }
        if raw.contains(['\0', '\\']) {
            return Err(PathError::InvalidCharacter);
        }
        let mut parts = Vec::new();
        for part in raw.split('/') {
            match part {
                "" | "." => (),
                ".." => {
                    parts.pop();
                }
                x => parts.push(x),
            }
        }
        Ok(Self(format!("/{}", parts.join("/"))))
    }
    pub fn resolve(&self, path: &str) -> Result<Self, PathError> {
        if path.starts_with('/') {
            Self::new(path)
        } else {
            Self::new(&format!("{}/{path}", self.0))
        }
    }
    pub fn child(&self, name: &str) -> Result<Self, PathError> {
        if matches!(name, "" | "." | "..") || name.contains('/') {
            return Err(PathError::InvalidChild);
        }
        self.resolve(name)
    }
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn normalize_without_escaping_root() {
        let root = RemotePath::new("///../.././").unwrap();
        assert_eq!(root.as_str(), "/");
        let app = root.resolve("var//www/app/../").unwrap();
        assert_eq!(app.child("测试 1").unwrap().as_str(), "/var/www/测试 1");
        assert_eq!(app.resolve("/").unwrap(), root);
        assert_eq!(app.resolve("../lib").unwrap().as_str(), "/var/lib");
    }
    #[test]
    fn rejects_windows_separators_and_unsafe_leaf_names() {
        assert!(RemotePath::new(r"C:\temp").is_err());
        let path = RemotePath::new("/tmp").unwrap();
        for name in ["", ".", "..", "../other", r"a\b", "a\0b"] {
            assert!(path.child(name).is_err());
        }
        assert!(!path.child("file.txt").unwrap().as_str().contains('\\'));
    }
}
