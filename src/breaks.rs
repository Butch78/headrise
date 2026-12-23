//! Decides when to send for a stretch break. Stretch Buddies, a separate plugin, leads the stretch.
use crate::monitor::dir;
use std::fs;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::Duration;

const BUDDY: &str = "io.github.talhacaglar.stretch-buddies";
/// Claude must have been working this long, so quick prompts never bring a break.
const CLAUDE_FOR: u64 = 15;
/// A start older than this was probably never followed by a stop.
const CLAUDE_STALE: u64 = 60 * 60;
/// At least this long between breaks.
const APART: u64 = 20 * 60;
/// This many slouches within this time also bring one.
const SLOUCHES: usize = 3;
const SLOUCH_SPAN: u64 = 60 * 60;
/// Wait this long after a break that could not be shown.
const RETRY: u64 = 60;
const STRETCH_LIMIT: Duration = Duration::from_secs(10 * 60);

/// Times are seconds on the monitor's own clock.
#[derive(Default)]
pub struct Breaks {
    not_before: u64,
    slouches: Vec<u64>,
}

impl Breaks {
    pub fn new(now: u64) -> Self {
        Self {
            not_before: now + APART,
            slouches: Vec::new(),
        }
    }

    pub fn slouched(&mut self, now: u64) {
        self.slouches.push(now);
    }

    /// `claude` is how long Claude has been working, if it is.
    pub fn due(&self, now: u64, claude: Option<u64>) -> bool {
        let recent = self
            .slouches
            .iter()
            .filter(|t| now - **t < SLOUCH_SPAN)
            .count();
        now >= self.not_before
            && (recent >= SLOUCHES
                || claude.is_some_and(|s| (CLAUDE_FOR..CLAUDE_STALE).contains(&s)))
    }

    pub fn taken(&mut self, now: u64) {
        *self = Self::new(now);
    }

    pub fn missed(&mut self, now: u64) {
        self.not_before = now + RETRY;
    }
}

fn claude_path() -> Result<PathBuf, String> {
    Ok(dir("XDG_RUNTIME_DIR", ".cache")?.join("headrise.claude"))
}

/// Called by Claude Code's hooks. Never fails: a hook that fails can hold up a prompt.
pub fn claude(working: bool) {
    if let Ok(path) = claude_path() {
        let _ = if working {
            fs::write(path, "")
        } else {
            fs::remove_file(path)
        };
    }
}

/// How long Claude has been working on the latest prompt.
pub fn claude_for() -> Option<u64> {
    let started = fs::metadata(claude_path().ok()?).ok()?.modified().ok()?;
    Some(started.elapsed().ok()?.as_secs())
}

fn buddy() -> Option<(String, Duration)> {
    let path = dir("XDG_RUNTIME_DIR", ".cache")
        .ok()?
        .join("stretch-buddies.json");
    let age = fs::metadata(&path)
        .ok()?
        .modified()
        .ok()?
        .elapsed()
        .unwrap_or_default();
    let said = fs::read_to_string(path).ok()?;
    Some((said.split_whitespace().collect(), age))
}

/// True while a buddy leads a stretch, whoever asked for it. An old note is not believed, or a
/// crash during a stretch would end the checks for good.
pub fn stretching() -> bool {
    buddy().is_some_and(|(s, age)| s.contains("\"phase\":\"exercising\"") && age < STRETCH_LIMIT)
}

/// Sends for the buddy. False if it is not installed, paused or already here.
pub fn visit() -> bool {
    let ready = buddy().is_some_and(|(s, _)| {
        s.contains("\"phase\":\"waiting\"") && !s.contains("\"paused\":true")
    });
    ready
        && Command::new("omarchy-shell")
            .args(["-q", BUDDY, "visit"])
            .stdout(Stdio::null())
            .status()
            .is_ok_and(|s| s.success())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_brings_a_break_only_after_a_while() {
        let b = Breaks::new(0);
        assert!(!b.due(60, Some(30)), "too soon after starting");
        assert!(!b.due(APART, None));
        assert!(!b.due(APART, Some(5)), "quick prompt");
        assert!(b.due(APART, Some(15)));
        assert!(!b.due(APART, Some(CLAUDE_STALE)), "left over from a crash");
    }

    #[test]
    fn repeated_slouching_brings_one_too() {
        let mut b = Breaks::new(0);
        b.slouched(100);
        b.slouched(2000);
        assert!(!b.due(2100, None));
        b.slouched(2200);
        assert!(b.due(2300, None));
        assert!(
            !b.due(100 + SLOUCH_SPAN, None),
            "the first one is too long ago"
        );
    }

    #[test]
    fn breaks_are_spaced_out() {
        let mut b = Breaks::new(0);
        b.missed(APART);
        assert!(!b.due(APART + 30, Some(60)));
        assert!(b.due(APART + RETRY, Some(60)));
        b.taken(2000);
        assert!(!b.due(2000 + APART - 1, Some(60)));
        assert!(b.due(2000 + APART, Some(60)));
    }
}
