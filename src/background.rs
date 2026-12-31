//! `headrise background`: your week on the desktop, above the wallpaper and below the windows. The plugin
//! draws it from a small file in the runtime folder.
use crate::{app, json, omarchy};
use headrise_core::anki;
use headrise_core::history::History;
use std::process::Command;

/// Brings the file up to date.
pub fn refresh(history: &History) -> Result<bool, String> {
    let on = history.background()?;
    if on {
        if let Err(e) = history.anki(&anki::collections()) {
            eprintln!("could not read Anki: {e}");
        }
    }
    let app = app::address().is_some();
    let week = if on { Some(history.week(app)?) } else { None };
    omarchy::show_week(&json::week(week.as_ref(), app))?;
    Ok(on)
}

pub fn run(word: &str) -> Result<(), String> {
    let history = History::open()?;
    match word {
        "on" | "off" => history.set_background(word == "on")?,
        "refresh" => {}
        // Brings what you just noted in the browser. Waits until it is there.
        "fetch" => {
            let _ = Command::new("systemctl")
                .args(["--user", "--quiet", "start", "headrise-sync.service"])
                .output();
        }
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
    if word == "on" || word == "off" {
        println!("The background is {}.", if on { "on" } else { "off" });
    }
    Ok(())
}
