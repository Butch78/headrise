//! The monitor as it runs all day: glances, shows the glow, and takes orders from the bar icon.
//! It talks to the bar through two small files in the runtime folder, which is emptied at logout.
use crate::breaks::{self, Breaks, Show, Stretch};
use crate::camera::Source;
use crate::glow::{catch_stop, rest_unless, stopping, Glow};
use crate::history::{random, History};
use crate::monitor::{
    advice, announce, describe, dir, fullscreen, glance, notify, save, saved, saved_path, Glance,
    Monitor, Stance,
};
use crate::pose::Model;
use crate::posture::{typical, Reading};
use crate::progress::{Progress, Tally};
use crate::walks::{Walks, CLEAR};
use std::path::PathBuf;
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use std::{fs, process};

/// Learning from work: this many clear glances, this many seconds apart (about 5 minutes).
const LEARN_GLANCES: usize = 15;
const LEARN_EVERY: u64 = 20;

pub const ORDERS: [&str; 15] = [
    "pause",
    "resume",
    "learn-work",
    "learn-standing",
    "save-now",
    "save-standing",
    "stretch",
    "look-away",
    "eyes-on",
    "eyes-off",
    "walk",
    "walk-later",
    "walk-skip",
    "walks-on",
    "walks-off",
];

/// No need to welcome you back from lunch.
const WELCOME: u64 = 60 * 60;

/// Eye breaks and walks come by themselves unless a file with this name exists.
const NO_EYES: &str = "no-eye-breaks";
const NO_WALKS: &str = "no-walks";

fn is_on(off: &str) -> Result<bool, String> {
    Ok(!saved_path()?.with_file_name(off).exists())
}

fn switch(off: &str, on: bool) -> Result<bool, String> {
    let path = saved_path()?.with_file_name(off);
    if on {
        let _ = fs::remove_file(path);
    } else {
        fs::write(path, "").map_err(|e| e.to_string())?;
    }
    Ok(on)
}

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
#[derive(Default)]
struct Status {
    tally: Tally,
    progress: Progress,
    stance: &'static str,
    /// Eye breaks come by themselves.
    eyes: bool,
    /// And so do walks.
    walks: bool,
}

impl Status {
    fn count(&mut self, history: Option<&History>) {
        match history.map(|h| h.progress(&mut self.tally)) {
            Some(Ok(progress)) => self.progress = progress,
            Some(Err(e)) => eprintln!("could not read the history: {e}"),
            None => {}
        }
    }

    fn report(&self, state: &str, advice: &str, learned: usize) -> Result<(), String> {
        self.report_with(state, advice, learned, [None; 2])
    }

    /// `next` is the seconds until the next stretch and the next walk, if they are planned.
    fn report_with(
        &self,
        state: &str,
        advice: &str,
        learned: usize,
        next: [Option<u64>; 2],
    ) -> Result<(), String> {
        let pid = process::id();
        // A time of day, so the bar can count down by itself. 0 means none.
        let clock = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_secs());
        let [stretch_at, walk_at] = next.map(|s| s.map_or(0, |s| clock + s));
        let (progress, stance) = (self.progress.json(), self.stance);
        let (eyes, walks) = (self.eyes, self.walks);
        // Debug quoting is valid JSON here: every string is our own plain ASCII.
        let json = format!(
            "{{\"state\":{state:?},\"stance\":{stance:?},\"advice\":{advice:?},\"learned\":{learned},\"learnOf\":{LEARN_GLANCES},\"stretchAt\":{stretch_at},\"walkAt\":{walk_at},\"eyes\":{eyes},\"walksOn\":{walks},{progress},\"pid\":{pid}}}\n"
        );
        put(&status_path()?, &json)
    }
}

enum Mode {
    Watching,
    Learning(Stance, Vec<Reading>),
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
    let _ = Status::default().report("off", "", 0);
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
    let mut status = Status::default();
    status.count(history.as_ref());
    status.eyes = is_on(NO_EYES)?;
    status.walks = is_on(NO_WALKS)?;
    let mut walks = Walks::default();
    let mut mode = Mode::Watching;
    println!("Glancing every {every}s for about 3s. Ctrl+C stops.");
    while !stopping() {
        let mut save_now = None;
        match take_order()?.as_deref() {
            Some("pause") => mode = Mode::Paused,
            Some("resume") => mode = Mode::Watching,
            Some("learn-work") => mode = Mode::Learning(Stance::Sitting, Vec::new()),
            Some("learn-standing") => mode = Mode::Learning(Stance::Standing, Vec::new()),
            Some("save-now") => save_now = Some(Stance::Sitting),
            Some("save-standing") => save_now = Some(Stance::Standing),
            Some("look-away") => match stretch.start(Show::Eyes) {
                Ok(()) => breaks.eyes_rested(began.elapsed().as_secs()),
                Err(e) => eprintln!("could not show the eye break: {e}"),
            },
            Some("eyes-on") => status.eyes = switch(NO_EYES, true)?,
            Some("eyes-off") => status.eyes = switch(NO_EYES, false)?,
            Some("walks-on") => status.walks = switch(NO_WALKS, true)?,
            Some("walks-off") => status.walks = switch(NO_WALKS, false)?,
            Some("walk") => {
                let now = began.elapsed().as_secs();
                match stretch.start(Show::Walk(walks.minutes(now))) {
                    Ok(()) => walks.shown(now),
                    Err(e) => eprintln!("could not show the walk: {e}"),
                }
            }
            Some("walk-later") => walks.later(began.elapsed().as_secs()),
            Some("walk-skip") => walks.skip(began.elapsed().as_secs()),
            Some("stretch") => match stretch.start(Show::Now) {
                Ok(()) => breaks.taken(began.elapsed().as_secs()),
                Err(e) => eprintln!("could not show the stretch: {e}"),
            },
            _ => {}
        }
        walks.on = status.walks;
        if matches!(mode, Mode::Paused) && save_now.is_none() {
            glow.set(false)?;
            status.report("paused", "", 0)?;
            println!("Paused.");
            rest_unless(u64::MAX, order_waiting);
            continue;
        }

        // Read each time, so a posture saved by "headrise learn" is picked up.
        let postures = saved()?;
        if postures.is_empty() && matches!(mode, Mode::Watching) {
            mode = Mode::Learning(Stance::Sitting, Vec::new());
        }
        let lines = |p: &[(Stance, Reading)]| -> Vec<_> {
            p.iter().map(|(s, r)| (*s, r.to_line())).collect()
        };
        if monitor
            .as_ref()
            .is_none_or(|m| lines(&m.postures) != lines(&postures))
        {
            for (_, posture) in &postures {
                if let Some(Err(e)) = history.as_ref().map(|h| h.posture(posture)) {
                    eprintln!("could not write the history: {e}");
                }
            }
            monitor = Monitor::new(postures, every);
        }
        if let Mode::Learning(stance, seen) = &mode {
            status.stance = stance.name();
            glow.set(false)?;
            status.report("learning", "", seen.len())?;
        }

        if save_now.is_none() && stretch.running() {
            glow.set(false)?;
            let state = match stretch.showing {
                Show::Eyes => "resting",
                Show::Walk(_) => "walk",
                _ => "stretching",
            };
            status.report(state, "", 0)?;
            rest_unless(2, order_waiting);
            continue;
        }

        let seen = glance(source, model)?;
        if stopping() {
            break;
        }
        if let Some(stance) = save_now {
            match &seen {
                Glance::Seen(r) => {
                    save(stance, r)?;
                    println!("Saved your {} posture.", stance.name());
                    notify(match stance {
                        Stance::Sitting => "Saved. I compare your sitting with this now.",
                        Stance::Standing => "Saved. I compare your standing with this now.",
                    });
                    mode = Mode::Watching;
                }
                _ => notify("I could not see your eyes and both shoulders, so nothing was saved."),
            }
            continue;
        }

        let now = began.elapsed().as_secs();
        let wait = match (&mut mode, &mut monitor) {
            (Mode::Learning(stance, all), _) => {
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
                        save(*stance, &usual)?;
                    }
                    println!("Learned your usual {} posture.", stance.name());
                    notify(match stance {
                        Stance::Sitting => "I have learned how you usually sit. Watching from now on.",
                        Stance::Standing => {
                            "I have learned how you usually stand. I can tell the two apart by myself."
                        }
                    });
                    mode = Mode::Watching;
                    continue;
                }
                status.report("learning", "", all.len())?;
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
                if let Some(away) = walks.looked(now, there) {
                    println!("        WALKED {} min", away / 60);
                    let saved = random(8).and_then(|visit| {
                        history
                            .as_ref()
                            .map_or(Ok(()), |h| h.stretch(&visit, "walk", Some(true), None))
                    });
                    if let Err(e) = saved {
                        eprintln!("could not write the history: {e}");
                    }
                    breaks.taken(now);
                    breaks.looked(now, there, monitor.state);
                    if walks.on && away < WELCOME {
                        let text = format!("You were away for {} minutes.", away / 60);
                        announce("Welcome back", &text);
                    }
                }
                let text = if slipped {
                    advice(&monitor.why, monitor.stance)
                } else {
                    ""
                };
                let walk = walks.next(now);
                // A walk takes the place of a stretch that would come at the same time.
                let next = breaks.next(now).map(|at| match walk {
                    Some(walk) if at + CLEAR > walk => walk + breaks::AT_DESK,
                    _ => at,
                });
                let next = [next, walk].map(|t| t.map(|at| at - now));
                status.stance = monitor.stance.name();
                status.count(history.as_ref());
                status.report_with(monitor.state, text, 0, next)?;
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
                if walks.due(now) {
                    if !matches!(seen, Glance::Seen(_)) || fullscreen() {
                        walks.missed(now);
                    } else if let Err(e) = stretch.start(Show::Walk(walks.minutes(now))) {
                        eprintln!("could not show the walk: {e}");
                        walks.missed(now);
                    } else {
                        println!("        WALK");
                        walks.shown(now);
                        breaks.taken(now);
                        continue;
                    }
                } else if !walks.leaves_room(now) {
                    // The walk comes first.
                } else if breaks.due(now, breaks::claude_for()) {
                    // Only while you are there: a busy camera usually means a call.
                    if !matches!(seen, Glance::Seen(_)) || fullscreen() {
                        breaks.missed(now);
                    } else if let Err(e) = stretch.start(Show::Invite) {
                        eprintln!("could not show the stretch: {e}");
                        breaks.missed(now);
                    } else {
                        println!("        STRETCH");
                        breaks.taken(now);
                        walks.after_a_break(now);
                        continue;
                    }
                } else if status.eyes && breaks.eyes_due(now) {
                    if !matches!(seen, Glance::Seen(_)) || fullscreen() {
                        breaks.eyes_missed(now);
                    } else if let Err(e) = stretch.start(Show::Eyes) {
                        eprintln!("could not show the eye break: {e}");
                        breaks.eyes_missed(now);
                    } else {
                        println!("        LOOK AWAY");
                        breaks.eyes_rested(now);
                        walks.after_a_break(now);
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
                || (watching && {
                    let now = began.elapsed().as_secs();
                    walks.leaves_room(now) && breaks.due(now, breaks::claude_for())
                })
        });
    }
    Ok(())
}
