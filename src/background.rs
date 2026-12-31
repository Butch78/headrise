//! `headrise background`: your week on the desktop, above the wallpaper and below the windows. The plugin
//! draws it from a small file in the runtime folder.
use crate::{json, omarchy};
use headrise_core::history::History;
use std::process::Command;

/// Brings the file up to date.
pub fn refresh(history: &History) -> Result<bool, String> {
    let on = history.background()?;
    let week = if on { Some(history.week()?) } else { None };
    omarchy::show_week(&json::week(week.as_ref()))?;
    Ok(on)
}

pub fn run(word: &str) -> Result<(), String> {
    let history = History::open()?;
    match word {
        "on" | "off" => history.set_background(word == "on")?,
        "refresh" => {}
        _ => return Err("say headrise background on, off or refresh".into()),
    }
    let on = refresh(&history)?;
    if word == "on" {
        // Fetches your plans right away. Does nothing without a calendar.
        let _ = Command::new("systemctl")
            .args(["--user", "--quiet", "start", "--no-block"])
            .arg("headrise-calendar.service")
            .output();
    }
    if word != "refresh" {
        println!("The background is {}.", if on { "on" } else { "off" });
    }
    Ok(())
}
