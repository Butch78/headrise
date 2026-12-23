//! The monitor as it runs all day: glances, shows the glow, and takes orders from the bar icon.
//! It talks to the bar through two small files in the runtime folder, which is emptied at logout.
use crate::breaks::{self, Breaks, Stretch};
use crate::camera::Source;
use crate::glow::{catch_stop, rest_unless, stopping, Glow};
use crate::history::History;
use crate::monitor::{
    advice, describe, dir, fullscreen, glance, notify, save, saved, Glance, Monitor,
};
use crate::pose::Model;
use crate::posture::{typical, Reading};
use std::path::PathBuf;
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use std::{fs, process};

/// Learning from work: this many clear glances, this many seconds apart (about 5 minutes).
const LEARN_GLANCES: usize = 15;
const LEARN_EVERY: u64 = 20;

pub const ORDERS: [&str; 5] = ["pause", "resume", "learn-work", "save-now", "stretch"];

fn status_path() -> Result<PathBuf, String> {
    Ok(dir("XDG_RUNTIME_DIR", ".cache")?.join("headrise.json"))
}

fn order_path() -> Result<PathBuf, String> {
    Ok(dir("XDG_RUNTIME_DIR", ".cache")?.join("headrise.order"))
}

/// Replaces a file in one step, so a reader never sees half of it.
fn put(path: &PathBuf, text: &str) -> Result<(), String> {
    let new = path.with_extension("new");
    fs::write(&new, text)
        .and_then(|()| fs::rename(&new, path))
        .map_err(|e| format!("{}: {e}", path.display()))
}

/// The process id of a monitor that is running now.
fn running() -> Option<u32> {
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

fn take_order() -> Result<Option<String>, String> {
    let path = order_path()?;
    let Ok(word) = fs::read_to_string(&path) else {
        return Ok(None);
    };
    let _ = fs::remove_file(&path);
    Ok(Some(word.trim().to_string()))
}

/// What the bar icon shows. Never holds a picture.
fn report(state: &str, advice: &str, learned: usize) -> Result<(), String> {
    report_with(state, advice, learned, None)
}

/// `stretch_in` is the seconds until the next stretch, if one is planned.
fn report_with(
    state: &str,
    advice: &str,
    learned: usize,
    stretch_in: Option<u64>,
) -> Result<(), String> {
    let pid = process::id();
    // A time of day, so the bar can count down by itself. 0 means none.
    let clock = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let stretch_at = stretch_in.map_or(0, |s| clock + s);
    // Debug quoting is valid JSON here: every string is our own plain ASCII.
    let json = format!(
        "{{\"state\":{state:?},\"advice\":{advice:?},\"learned\":{learned},\"learnOf\":{LEARN_GLANCES},\"stretchAt\":{stretch_at},\"pid\":{pid}}}\n"
    );
    put(&status_path()?, &json)
}

enum Mode {
    Watching,
    Learning(Vec<Reading>),
    Paused,
}

pub fn run(source: &Source, model: &mut Model, every: u64) -> Result<(), String> {
    if let Some(pid) = running() {
        return Err(format!("the monitor is already running (process {pid})"));
    }
    catch_stop();
    let _ = take_order();
    let mut glow = Glow::default();
    let result = work(source, model, every, &mut glow);
    let _ = report("off", "", 0);
    result
}

fn work(source: &Source, model: &mut Model, every: u64, glow: &mut Glow) -> Result<(), String> {
    let began = Instant::now();
    let order_waiting = || order_path().is_ok_and(|p| p.exists());
    let mut monitor: Option<Monitor> = None;
    let mut breaks = Breaks::new(0);
    let mut stretch = Stretch::default();
    // Looking back is a bonus: without it the monitor still does its job.
    let mut history = History::open()
        .map_err(|e| eprintln!("no history: {e}"))
        .ok();
    let mut mode = Mode::Watching;
    println!("Glancing every {every}s for about 3s. Ctrl+C stops.");
    while !stopping() {
        let mut save_now = false;
        match take_order()?.as_deref() {
            Some("pause") => mode = Mode::Paused,
            Some("resume") => mode = Mode::Watching,
            Some("learn-work") => mode = Mode::Learning(Vec::new()),
            Some("save-now") => save_now = true,
            Some("stretch") => match stretch.start(true) {
                Ok(()) => breaks.taken(began.elapsed().as_secs()),
                Err(e) => eprintln!("could not show the stretch: {e}"),
            },
            _ => {}
        }
        if matches!(mode, Mode::Paused) && !save_now {
            glow.set(false)?;
            report("paused", "", 0)?;
            println!("Paused.");
            rest_unless(u64::MAX, order_waiting);
            continue;
        }

        // Read each time, so a posture saved by "headrise learn" is picked up.
        let start = saved()?;
        if start.is_none() && matches!(mode, Mode::Watching) {
            mode = Mode::Learning(Vec::new());
        }
        if let Some(start) = start {
            if monitor
                .as_ref()
                .is_none_or(|m| m.start.to_line() != start.to_line())
            {
                monitor = Some(Monitor::new(start, every));
                if let Some(Err(e)) = history.as_ref().map(|h| h.posture(&start)) {
                    eprintln!("could not write the history: {e}");
                }
            }
        }
        if let Mode::Learning(seen) = &mode {
            glow.set(false)?;
            report("learning", "", seen.len())?;
        }

        if !save_now && stretch.running() {
            glow.set(false)?;
            report("stretching", "", 0)?;
            rest_unless(2, order_waiting);
            continue;
        }

        let seen = glance(source, model)?;
        if stopping() {
            break;
        }
        if save_now {
            match &seen {
                Glance::Seen(r) => {
                    save(r)?;
                    println!("Saved the posture you were in.");
                    notify("Saved. This is now the posture I compare you with.");
                    mode = Mode::Watching;
                }
                _ => notify("I could not see your eyes and both shoulders, so nothing was saved."),
            }
            continue;
        }

        let now = began.elapsed().as_secs();
        let wait = match (&mut mode, &mut monitor) {
            (Mode::Learning(all), _) => {
                if let Glance::Seen(r) = &seen {
                    all.push(*r);
                }
                println!(
                    "{:>3}m{:02}s  learning  {} of {LEARN_GLANCES}",
                    now / 60,
                    now % 60,
                    all.len()
                );
                if all.len() >= LEARN_GLANCES {
                    if let Some(usual) = typical(std::mem::take(all)) {
                        save(&usual)?;
                    }
                    println!("Learned your usual posture.");
                    notify("I have learned how you usually sit. Watching from now on.");
                    mode = Mode::Watching;
                    continue;
                }
                report("learning", "", all.len())?;
                LEARN_EVERY.min(every)
            }
            (_, Some(monitor)) => {
                let (wait, due) = monitor.update(now, &seen);
                println!("{}", describe(now, monitor, &seen));
                let kept = history
                    .as_mut()
                    .map(|h| h.check(monitor.state, &monitor.why, &seen));
                if let Some(Err(e)) = kept {
                    eprintln!("could not write the history: {e}");
                }
                let slipped = monitor.state == "slipped";
                // A busy camera usually means a call, which is time at the desk too.
                let there = !matches!(seen, Glance::Away);
                breaks.looked(now, there, monitor.state);
                let text = if slipped { advice(&monitor.why) } else { "" };
                let next = breaks.next(now).map(|at| at - now);
                report_with(monitor.state, text, 0, next)?;
                let quiet = slipped && fullscreen();
                // "checking" leaves the glow as it is until the verdict is in.
                if monitor.state != "checking" {
                    if let Err(e) = glow.set(slipped && !quiet) {
                        eprintln!("could not show the glow: {e}");
                    }
                }
                if due && !quiet {
                    println!("        NUDGE: {text}");
                    notify(text);
                    monitor.nudged(now);
                }
                if breaks.due(now, breaks::claude_for()) {
                    // Only while you are there: a busy camera usually means a call.
                    if !matches!(seen, Glance::Seen(_)) || fullscreen() {
                        breaks.missed(now);
                    } else if let Err(e) = stretch.start(false) {
                        eprintln!("could not show the stretch: {e}");
                        breaks.missed(now);
                    } else {
                        println!("        STRETCH");
                        breaks.taken(now);
                        continue;
                    }
                }
                wait
            }
            _ => 1,
        };
        // A break that falls due is worth waking early for; learning is not interrupted.
        let watching = matches!(mode, Mode::Watching);
        rest_unless(wait, || {
            order_waiting()
                || (watching && breaks.due(began.elapsed().as_secs(), breaks::claude_for()))
        });
    }
    Ok(())
}
