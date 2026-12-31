//! Headrise on Omarchy: Quickshell draws, Hyprland knows the screen, and the bar icon talks to the
//! monitor through two small files in the runtime folder, which is emptied at logout.
use crate::glow::{quickshell, stopping, Glow, Window};
use crate::{assets, json};
use headrise_core::anki;
use headrise_core::desktop::{Desktop, Order, Show, Status};
use headrise_core::os::dir;
use std::path::PathBuf;
use std::process::Command;
use std::{env, fs, process};

/// The words for each order, on the command line and from the bar icon.
const ORDERS: [(&str, Order); 19] = [
    ("pause", Order::Pause),
    ("resume", Order::Resume),
    ("learn-work", Order::LearnSitting),
    ("learn-standing", Order::LearnStanding),
    ("save-now", Order::SaveSitting),
    ("save-standing", Order::SaveStanding),
    ("stretch", Order::Stretch),
    ("look-away", Order::LookAway),
    ("eyes-on", Order::EyesOn),
    ("eyes-off", Order::EyesOff),
    ("walk", Order::Walk),
    ("walk-later", Order::WalkLater),
    ("walk-skip", Order::WalkSkip),
    ("walks-on", Order::WalksOn),
    ("walks-off", Order::WalksOff),
    ("german", Order::German),
    ("german-later", Order::GermanLater),
    ("german-on", Order::GermanOn),
    ("german-off", Order::GermanOff),
];

fn meant(word: &str) -> Option<Order> {
    let found = ORDERS.iter().find(|(name, _)| *name == word)?;
    Some(found.1)
}

pub fn is_order(word: &str) -> bool {
    meant(word).is_some()
}

fn runtime(name: &str) -> Result<PathBuf, String> {
    Ok(dir("XDG_RUNTIME_DIR", ".cache")?.join(name))
}

fn status_path() -> Result<PathBuf, String> {
    runtime("headrise.json")
}

fn order_path() -> Result<PathBuf, String> {
    runtime("headrise.order")
}

/// Replaces a file in one step, so a reader never sees half of it.
fn put(path: &PathBuf, text: &str) -> Result<(), String> {
    let new = path.with_extension("new");
    fs::write(&new, text)
        .and_then(|()| fs::rename(&new, path))
        .map_err(|e| format!("{}: {e}", path.display()))
}

/// For the plugin, which draws it on the background.
pub fn show_week(text: &str) -> Result<(), String> {
    put(&runtime("headrise-week.json")?, text)
}

/// The process id of a monitor that is running now.
pub fn running() -> Option<u32> {
    let status = fs::read_to_string(status_path().ok()?).ok()?;
    let pid: u32 = status
        .split("\"pid\":")
        .nth(1)?
        .split([',', '}'])
        .next()?
        .parse()
        .ok()?;
    let name = fs::read_to_string(format!("/proc/{pid}/comm")).ok()?;
    (name.trim() == "headrise" && pid != process::id()).then_some(pid)
}

/// Passes an order from the command line or the bar icon to the running monitor.
pub fn order(word: &str) -> Result<(), String> {
    running().ok_or("the monitor is not running")?;
    put(&order_path()?, word)
}

/// Called by Claude Code's hooks. Never fails: a hook that fails can hold up a prompt.
pub fn claude(working: bool) {
    if let Ok(path) = runtime("headrise.claude") {
        let _ = if working {
            fs::write(path, "")
        } else {
            fs::remove_file(path)
        };
    }
}

fn hyprctl(what: &str) -> Option<String> {
    let out = Command::new("hyprctl").args([what, "-j"]).output().ok()?;
    Some(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// The name of the screen in use.
pub fn screen() -> Option<String> {
    let text = hyprctl("activeworkspace")?;
    let name = text.split("\"monitor\": \"").nth(1)?.split('"').next()?;
    Some(name.to_string())
}

/// Goes to Anki, or starts it. The user's service manager does that, since what the monitor starts itself
/// has no internet either, and Anki needs it to sync.
pub fn open_anki() -> Result<(), String> {
    let windows = hyprctl("clients").unwrap_or_default().to_lowercase();
    let mut command = if windows.contains("\"class\": \"anki\"") {
        let mut focus = Command::new("omarchy-launch-or-focus");
        focus.arg("^anki$");
        focus
    } else {
        let mut start = Command::new("systemd-run");
        start.args(["--user", "--quiet", "--collect", "--"]);
        start.args(["uwsm-app", "--", "anki"]);
        start
    };
    let done = command.status().is_ok_and(|s| s.success());
    done.then_some(()).ok_or("Anki did not open".into())
}

/// The glow and the card are taken down when this is dropped.
#[derive(Default)]
pub struct Omarchy {
    glow: Glow,
    card: Window,
}

impl Desktop for Omarchy {
    fn stopping(&self) -> bool {
        stopping()
    }

    fn order_waiting(&self) -> bool {
        order_path().is_ok_and(|p| p.exists())
    }

    fn take_order(&mut self) -> Result<Option<Order>, String> {
        let path = order_path()?;
        let Ok(word) = fs::read_to_string(&path) else {
            return Ok(None);
        };
        let _ = fs::remove_file(&path);
        Ok(meant(word.trim()))
    }

    fn report(&mut self, status: &Status) -> Result<(), String> {
        put(&status_path()?, &json::status(status))
    }

    fn glow(&mut self, on: bool) -> Result<(), String> {
        self.glow.set(on)
    }

    /// The card is a small Quickshell program (stretch/shell.qml) that closes itself when it is done.
    fn show_card(&mut self, card: Show) -> Result<(), String> {
        let mut command = quickshell(&assets::stretch());
        let flag = |on: bool| if on { "1" } else { "0" };
        command.env("HEADRISE_NOW", flag(card == Show::Now));
        command.env("HEADRISE_EYES", flag(card == Show::Eyes));
        if let Show::Walk(minutes) = card {
            command.env("HEADRISE_WALK", minutes.to_string());
        }
        if let Show::German(invite) = card {
            command.env("HEADRISE_GERMAN", if invite { "invite" } else { "now" });
            command.env("HEADRISE_ANKI", flag(!anki::collections().is_empty()));
        }
        command.env("HEADRISE_SCREEN", screen().unwrap_or_default());
        let program = env::current_exe().map_err(|e| e.to_string())?;
        command.env("HEADRISE_PROGRAM", program);
        self.card.open(command)
    }

    fn card_showing(&mut self) -> bool {
        self.card.running()
    }

    fn announce(&self, title: &str, text: &str) {
        let sent = Command::new("omarchy")
            .args(["notification", "send", "--app-name", "Headrise"])
            .args(["-t", "8000", title, text])
            .status();
        if !sent.is_ok_and(|s| s.success()) {
            eprintln!("could not show a notification");
        }
    }

    fn fullscreen(&self) -> bool {
        // 1 is only maximised; 2 and 3 are real full screen.
        hyprctl("activewindow").is_some_and(|text| {
            ["\"fullscreen\": 2", "\"fullscreen\": 3"]
                .iter()
                .any(|s| text.contains(s))
        })
    }

    fn agent_working(&self) -> Option<u64> {
        let path = runtime("headrise.claude").ok()?;
        let started = fs::metadata(path).ok()?.modified().ok()?;
        Some(started.elapsed().ok()?.as_secs())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_order_has_one_word() {
        for (n, (word, order)) in ORDERS.iter().enumerate() {
            assert_eq!(meant(word), Some(*order));
            assert!(ORDERS[..n].iter().all(|(_, o)| o != order), "{word}");
        }
        assert_eq!(meant("something else"), None);
    }
}
