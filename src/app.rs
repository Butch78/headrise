//! `headrise open`: the app in your browser, on the page and the day where something can be noted.
use headrise_core::os::dir;
use std::fs;
use std::process::Command;

/// Pages of the app, by the habit that they are about.
const PAGES: [(&str, &str); 5] = [
    ("gym", "/training"),
    ("protein", "/food"),
    ("steps", "/health"),
    ("german", "/german"),
    ("reading", "/reading"),
];

/// Where your app is, if you have set it up. The file also has a secret, which is left alone.
pub fn address() -> Option<String> {
    let path = dir("XDG_CONFIG_HOME", ".config").ok()?;
    let text = fs::read_to_string(path.join("headrise/sync.env")).ok()?;
    let line = text.lines().find_map(|l| l.strip_prefix("HEADRISE_URL="))?;
    let url = line.trim().trim_matches('"').trim_end_matches('/');
    url.starts_with("https://").then(|| url.to_string())
}

/// The path of a page. `day` is a date such as 2026-12-31, or empty for today.
fn path(habit: &str, day: &str) -> Result<String, String> {
    let (_, page) = PAGES
        .iter()
        .find(|(name, _)| *name == habit)
        .ok_or("say headrise open gym, protein, steps, german or reading")?;
    let shape: String = day
        .chars()
        .map(|c| if c.is_ascii_digit() { '0' } else { c })
        .collect();
    match shape.as_str() {
        "" => Ok(page.to_string()),
        "0000-00-00" => Ok(format!("{page}?day={day}")),
        _ => Err("a day looks like 2026-12-31".into()),
    }
}

pub fn open(habit: &str, day: &str) -> Result<(), String> {
    let path = path(habit, day)?;
    let address = address().ok_or("run sync/setup.sh first. It sets up the app")?;
    let done = Command::new("xdg-open")
        .arg(format!("{address}{path}"))
        .status()
        .map_err(|e| format!("xdg-open: {e}"))?;
    done.success()
        .then_some(())
        .ok_or("the browser did not open".into())
}

#[cfg(test)]
mod tests {
    use super::path;

    #[test]
    fn a_page_on_a_day() {
        assert_eq!(path("gym", "").unwrap(), "/training");
        assert_eq!(
            path("protein", "2026-12-30").unwrap(),
            "/food?day=2026-12-30"
        );
        assert!(path("protein", "2026-12-30&x").is_err());
        assert!(path("upright", "").is_err());
    }
}
