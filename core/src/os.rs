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

/// What C calls a broken-down time.
#[repr(C)]
struct Clock {
    second: i32,
    minute: i32,
    hour: i32,
    day: i32,
    month: i32,
    year: i32,
    weekday: i32,
    yearday: i32,
    summer: i32,
    ahead: i64,
    zone: *const std::ffi::c_char,
}

extern "C" {
    fn tzset();
    fn mktime(clock: *mut Clock) -> i64;
    fn localtime_r(at: *const i64, clock: *mut Clock) -> *mut Clock;
}

const START: Clock = Clock {
    second: 0,
    minute: 0,
    hour: 0,
    day: 1,
    month: 0,
    year: 70,
    weekday: 0,
    yearday: 0,
    summer: -1,
    ahead: 0,
    zone: std::ptr::null(),
};

/// Minutes that local time is ahead of UTC at some moment, in minutes since 1970.
pub fn ahead_at(utc: i64) -> i64 {
    let mut clock = START;
    // SAFETY: both point to values that live through the call.
    unsafe { localtime_r(&(utc * 60), &mut clock) };
    clock.ahead / 60
}

/// Turns a time on the clocks of another zone into minutes since 1970 in UTC. None for a zone that this
/// computer does not know.
pub fn from_zone(zone: &str, [year, month, day, hour, minute]: [i64; 5]) -> Option<i64> {
    static ONE_AT_A_TIME: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let plain = |c: char| c.is_ascii_alphanumeric() || "/_+-".contains(c);
    let known = !zone.is_empty()
        && !zone.starts_with('/')
        && zone.chars().all(plain)
        && Path::new("/usr/share/zoneinfo").join(zone).is_file();
    if !known {
        return None;
    }
    let mut clock = Clock {
        minute: minute as i32,
        hour: hour as i32,
        day: day as i32,
        month: month as i32 - 1,
        year: year as i32 - 1900,
        ..START
    };
    let _turn = ONE_AT_A_TIME.lock().ok()?;
    let before = std::env::var_os("TZ");
    std::env::set_var("TZ", zone);
    // SAFETY: `clock` lives through the call.
    let at = unsafe {
        tzset();
        mktime(&mut clock)
    };
    match before {
        Some(zone) => std::env::set_var("TZ", zone),
        None => std::env::remove_var("TZ"),
    }
    // SAFETY: only reads the environment, which is back as it was.
    unsafe { tzset() };
    Some(at.div_euclid(60))
}
