pub mod agent;
pub mod credentials;
pub mod window;

use std::path::{Path, PathBuf};

pub fn ssh_config(home: &Path) -> PathBuf {
    home.join(".ssh").join("config")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn config_is_relative_to_native_home() {
        let home = Path::new(if cfg!(windows) {
            r"C:\Users\Alex"
        } else {
            "/home/alex"
        });
        assert_eq!(
            ssh_config(home).strip_prefix(home).unwrap(),
            Path::new(".ssh/config")
        );
    }
}
