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
/// A slouch that goes on counts again each time this long has passed.
const SLOUCH_AGAIN: u64 = 5 * 60;
/// And so does this long at the desk, however you sit.
const AT_DESK: u64 = 30 * 60;
/// Being gone this long was a break in itself.
const GONE: u64 = 5 * 60;
/// Wait this long after a break that could not be shown.
const RETRY: u64 = 60;

/// Times are seconds on the monitor's own clock.
#[derive(Default)]
pub struct Breaks {
    not_before: u64,
    slouches: Vec<u64>,
    /// When the slouch going on now was last counted.
    counted: Option<u64>,
    /// When you sat down, and when you were last there.
    desk: Option<(u64, u64)>,
}

impl Breaks {
    pub fn new(now: u64) -> Self {
        Self {
            not_before: now + APART,
            ..Self::default()
        }
    }

    /// After every look. `there` means at the desk, `state` is the monitor's verdict.
    pub fn looked(&mut self, now: u64, there: bool, state: &str) {
        if there {
            let since = match self.desk {
                Some((since, last)) if now - last < GONE => since,
                _ => now,
            };
            self.desk = Some((since, now));
        }
        match state {
            "slipped" => {
                if self.counted.is_none_or(|t| now - t >= SLOUCH_AGAIN) {
                    self.slouches.push(now);
                    self.counted = Some(now);
                }
            }
            // Not sure yet, so the slouch is not over either.
            "checking" => {}
            _ => self.counted = None,
        }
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
                || self
                    .desk
                    .is_some_and(|(since, last)| last - since >= AT_DESK)
                || claude.is_some_and(|s| (CLAUDE_FOR..CLAUDE_STALE).contains(&s)))
    }

    /// When the next one comes if you stay at the desk. Claude or slouching can bring it sooner.
    pub fn next(&self, now: u64) -> Option<u64> {
        let (since, last) = self.desk?;
        if now - last >= GONE {
            return None;
        }
        let at = if self.due(self.not_before.max(now), None) {
            now
        } else {
            since + AT_DESK
        };
        Some(at.max(self.not_before))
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
        let program = std::env::current_exe().map_err(|e| e.to_string())?;
        command.env("HEADRISE_PROGRAM", program);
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
        for t in [100, 2000] {
            b.looked(t, false, "slipped");
            b.looked(t + 60, false, "good");
        }
        assert!(!b.due(2100, None));
        b.looked(2200, false, "slipped");
        assert!(b.due(2300, None));
        assert!(
            !b.due(100 + SLOUCH_SPAN, None),
            "the first one is too long ago"
        );
    }

    #[test]
    fn one_long_slouch_counts_more_than_once() {
        let mut b = Breaks::new(0);
        for t in (1200..1800).step_by(60) {
            b.looked(t, false, if t == 1320 { "checking" } else { "slipped" });
            assert!(!b.due(t, None), "too early at {t}");
        }
        b.looked(1800, false, "slipped");
        assert!(b.due(1800, None));
        b.looked(1800, true, "slipped");
        assert_eq!(b.next(1800), Some(1800), "sooner than the half hour");
    }

    #[test]
    fn half_an_hour_at_the_desk_brings_one() {
        let sit = |b: &mut Breaks, from: u64, to: u64| {
            for t in (from..=to).step_by(60) {
                b.looked(t, true, "good");
            }
        };
        let mut b = Breaks::new(0);
        sit(&mut b, 0, AT_DESK - 60);
        assert!(!b.due(AT_DESK - 60, None));
        sit(&mut b, AT_DESK, AT_DESK);
        assert!(b.due(AT_DESK, None));
        assert_eq!(b.next(AT_DESK), Some(AT_DESK));

        let mut b = Breaks::new(0);
        sit(&mut b, 0, 1200);
        assert_eq!(b.next(1200), Some(AT_DESK));
        assert_eq!(b.next(1200 + GONE), None);
        sit(&mut b, 1200 + GONE, 1200 + GONE + 600);
        assert!(!b.due(1200 + GONE + 600, None), "went for a walk");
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
