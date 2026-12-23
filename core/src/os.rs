//! The few things that differ between systems without being about the desktop. Only Unix so far.
use std::env;
use std::ffi::CString;
use std::fs::{self, File, OpenOptions};
use std::io::Read;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};

/// The folder in `var`, or else this one in your home folder.
pub fn dir(var: &str, fallback: &str) -> Result<PathBuf, String> {
    match env::var_os(var).filter(|v| !v.is_empty()) {
        Some(v) => Ok(v.into()),
        None => Ok(Path::new(&env::var_os("HOME").ok_or("HOME is not set")?).join(fallback)),
    }
}

/// A file that Headrise keeps between runs.
pub fn kept(name: &str) -> Result<PathBuf, String> {
    Ok(dir("XDG_STATE_HOME", ".local/state")?
        .join("headrise")
        .join(name))
}

/// Creates a file that only you can read, unless it is there already.
pub fn private_file(path: &Path) -> Result<(), String> {
    OpenOptions::new()
        .append(true)
        .create(true)
        .mode(0o600)
        .open(path)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// A path the way C libraries take it.
pub fn c_path(path: &Path) -> Result<CString, String> {
    CString::new(path.as_os_str().as_bytes()).map_err(|e| e.to_string())
}

/// This many random bytes, written as hexadecimal.
pub fn random(bytes: usize) -> Result<String, String> {
    let mut raw = vec![0; bytes];
    File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(&mut raw))
        .map_err(|e| e.to_string())?;
    Ok(raw.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn host_name() -> String {
    let name = fs::read_to_string("/proc/sys/kernel/hostname").unwrap_or_default();
    name.trim().to_string()
}
