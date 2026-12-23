//! Decides when a stretch break is due, and shows it. The card is a small Quickshell program
//! (stretch/shell.qml) that closes itself when the break is over.
use crate::assets;
use crate::glow::{quickshell, Window};
use crate::monitor::{dir, screen};
use std::fs;
use std::path::PathBuf;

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

/// The card on the screen. Taken down when dropped.
#[derive(Default)]
pub struct Stretch {
    card: Window,
}

impl Stretch {
    /// True from the invitation until the card is gone.
    pub fn running(&mut self) -> bool {
        self.card.running()
    }

    /// `now` skips the invitation.
    pub fn start(&mut self, now: bool) -> Result<(), String> {
        if self.running() {
            return Ok(());
        }
        let mut command = quickshell(&assets::stretch());
        command.env("HEADRISE_NOW", if now { "1" } else { "0" });
        command.env("HEADRISE_SCREEN", screen().unwrap_or_default());
        self.card.open(command)
    }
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
