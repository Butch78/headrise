//! The monitor as it runs all day: glances, asks for the glow and the cards, and takes orders.
use crate::anki;
use crate::breaks::{Breaks, AT_DESK};
use crate::desktop::{Desktop, Order, Show, Source, Status};
use crate::game::news;
use crate::german::Lessons;
use crate::history::History;
use crate::monitor::{advice, describe, glance, save, saved, Glance, Monitor, Stance};
use crate::os::{kept, random};
use crate::pose::Model;
use crate::posture::{typical, Reading};
use crate::progress::Tally;
use crate::walks::{Walks, CLEAR};
use std::time::{Duration, Instant};
use std::{fs, thread};

/// Learning from work: this many clear glances, this many seconds apart (about 5 minutes).
const LEARN_GLANCES: usize = 15;
const LEARN_EVERY: u64 = 20;

/// No need to welcome you back from lunch.
const WELCOME: u64 = 60 * 60;

/// Eye breaks and walks come by themselves unless a file with this name exists.
const NO_EYES: &str = "no-eye-breaks";
const NO_WALKS: &str = "no-walks";
/// German comes only if this one exists.
const GERMAN: &str = "german-breaks";

fn is_on(off: &str) -> Result<bool, String> {
    Ok(!kept(off)?.exists())
}

fn switch(off: &str, on: bool) -> Result<bool, String> {
    let path = kept(off)?;
    if on {
        let _ = fs::remove_file(path);
    } else {
        fs::write(path, "").map_err(|e| e.to_string())?;
    }
    Ok(on)
}

fn switch_german(on: bool) -> Result<bool, String> {
    switch(GERMAN, !on).map(|off| !off)
}

fn count(status: &mut Status, tally: &mut Tally, history: Option<&History>) {
    if let Some(Err(e)) = history.map(|h| h.anki(&anki::collections())) {
        eprintln!("could not read Anki: {e}");
    }
    match history.map(|h| h.progress(tally)) {
        Some(Ok(progress)) => status.progress = progress,
        Some(Err(e)) => eprintln!("could not read the history: {e}"),
        None => {}
    }
}

/// For the times when nothing is planned.
fn report(
    desktop: &mut dyn Desktop,
    status: &mut Status,
    state: &'static str,
    learned: usize,
) -> Result<(), String> {
    status.state = state;
    status.advice = "";
    status.learned = learned;
    status.stretch_in = None;
    status.walk_in = None;
    desktop.report(status)
}

fn notify(desktop: &dyn Desktop, text: &str) {
    desktop.announce("Posture check", text);
}

/// One card at a time: a second one waits for its next turn.
fn show(desktop: &mut dyn Desktop, showing: &mut Show, card: Show) -> Result<(), String> {
    if !desktop.card_showing() {
        *showing = card;
        desktop.show_card(card)?;
    }
    Ok(())
}

/// Sleeps, but wakes early for an order, to stop, or when `wake` says so.
fn rest(desktop: &dyn Desktop, seconds: u64, wake: impl Fn() -> bool) {
    for _ in 0..seconds.saturating_mul(5) {
        if desktop.stopping() || desktop.order_waiting() || wake() {
            return;
        }
        thread::sleep(Duration::from_millis(200));
    }
}

enum Mode {
    Watching,
    Learning(Stance, Vec<Reading>),
    Paused,
}

/// Until the desktop says to stop.
pub fn run(
    source: &dyn Source,
    model: &mut Model,
    every: u64,
    desktop: &mut dyn Desktop,
) -> Result<(), String> {
    let result = work(source, model, every, desktop);
    let mut off = Status {
        learn_of: LEARN_GLANCES,
        ..Status::default()
    };
    let _ = report(desktop, &mut off, "off", 0);
    result
}

fn work(
    source: &dyn Source,
    model: &mut Model,
    every: u64,
    desktop: &mut dyn Desktop,
) -> Result<(), String> {
    let began = Instant::now();
    let mut monitor: Option<Monitor> = None;
    let mut breaks = Breaks::new(0);
    let mut showing = Show::default();
    // Looking back is a bonus: without it the monitor still does its job.
    let mut history = History::open()
        .map_err(|e| eprintln!("no history: {e}"))
        .ok();
    let mut tally = Tally::default();
    let mut status = Status {
        learn_of: LEARN_GLANCES,
        eyes: is_on(NO_EYES)?,
        walks: is_on(NO_WALKS)?,
        german: !is_on(GERMAN)?,
        ..Status::default()
    };
    count(&mut status, &mut tally, history.as_ref());
    let mut walks = Walks::default();
    let mut lessons = Lessons::new();
    let mut mode = Mode::Watching;
    println!("Glancing every {every}s for about 3s. Ctrl+C stops.");
    while !desktop.stopping() {
        let mut save_now = None;
        match desktop.take_order()? {
            Some(Order::Pause) => mode = Mode::Paused,
            Some(Order::Resume) => mode = Mode::Watching,
            Some(Order::LearnSitting) => mode = Mode::Learning(Stance::Sitting, Vec::new()),
            Some(Order::LearnStanding) => mode = Mode::Learning(Stance::Standing, Vec::new()),
            Some(Order::SaveSitting) => save_now = Some(Stance::Sitting),
            Some(Order::SaveStanding) => save_now = Some(Stance::Standing),
            Some(Order::LookAway) => match show(desktop, &mut showing, Show::Eyes) {
                Ok(()) => breaks.eyes_rested(began.elapsed().as_secs()),
                Err(e) => eprintln!("could not show the eye break: {e}"),
            },
            Some(Order::EyesOn) => status.eyes = switch(NO_EYES, true)?,
            Some(Order::EyesOff) => status.eyes = switch(NO_EYES, false)?,
            Some(Order::WalksOn) => status.walks = switch(NO_WALKS, true)?,
            Some(Order::WalksOff) => status.walks = switch(NO_WALKS, false)?,
            Some(Order::GermanOn) => status.german = switch_german(true)?,
            Some(Order::GermanOff) => status.german = switch_german(false)?,
            Some(Order::GermanLater) => lessons.later(began.elapsed().as_secs()),
            Some(Order::German) => match show(desktop, &mut showing, Show::German(false)) {
                Ok(()) => lessons.shown(began.elapsed().as_secs()),
                Err(e) => eprintln!("could not show the German break: {e}"),
            },
            Some(Order::Walk) => {
                let now = began.elapsed().as_secs();
                match show(desktop, &mut showing, Show::Walk(walks.minutes(now))) {
                    Ok(()) => walks.shown(now),
                    Err(e) => eprintln!("could not show the walk: {e}"),
                }
            }
            Some(Order::WalkLater) => walks.later(began.elapsed().as_secs()),
            Some(Order::WalkSkip) => walks.skip(began.elapsed().as_secs()),
            Some(Order::Stretch) => match show(desktop, &mut showing, Show::Now) {
                Ok(()) => breaks.taken(began.elapsed().as_secs()),
                Err(e) => eprintln!("could not show the stretch: {e}"),
            },
            None => {}
        }
        walks.on = status.walks;
        lessons.on = status.german;
        if matches!(mode, Mode::Paused) && save_now.is_none() {
            desktop.glow(false)?;
            report(desktop, &mut status, "paused", 0)?;
            println!("Paused.");
            rest(desktop, u64::MAX, || false);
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
            desktop.glow(false)?;
            report(desktop, &mut status, "learning", seen.len())?;
        }

        if save_now.is_none() && desktop.card_showing() {
            desktop.glow(false)?;
            let state = match showing {
                Show::Eyes => "resting",
                Show::Walk(_) => "walk",
                Show::German(_) => "german",
                _ => "stretching",
            };
            report(desktop, &mut status, state, 0)?;
            rest(desktop, 2, || false);
            continue;
        }

        let seen = glance(source, model)?;
        if desktop.stopping() {
            break;
        }
        if let Some(stance) = save_now {
            match &seen {
                Glance::Seen(r) => {
                    save(stance, r)?;
                    println!("Saved your {} posture.", stance.name());
                    notify(
                        desktop,
                        match stance {
                            Stance::Sitting => "Saved. I compare your sitting with this now.",
                            Stance::Standing => "Saved. I compare your standing with this now.",
                        },
                    );
                    mode = Mode::Watching;
                }
                _ => notify(
                    desktop,
                    "I could not see your eyes and both shoulders, so nothing was saved.",
                ),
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
                    notify(desktop, match stance {
                        Stance::Sitting => "I have learned how you usually sit. Watching from now on.",
                        Stance::Standing => {
                            "I have learned how you usually stand. I can tell the two apart by myself."
                        }
                    });
                    mode = Mode::Watching;
                    continue;
                }
                report(desktop, &mut status, "learning", all.len())?;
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
                lessons.looked(now, there);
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
                        desktop.announce("Welcome back", &text);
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
                    Some(walk) if at + CLEAR > walk => walk + AT_DESK,
                    _ => at,
                });
                status.stance = monitor.stance.name();
                let before = status.progress.game.clone();
                count(&mut status, &mut tally, history.as_ref());
                for (title, text) in news(&before, &status.progress.game) {
                    println!("        {title}: {text}");
                    desktop.announce(&title, &text);
                }
                status.state = monitor.state;
                status.advice = text;
                status.learned = 0;
                status.stretch_in = next.map(|at| at - now);
                status.walk_in = walk.map(|at| at - now);
                desktop.report(&status)?;
                let quiet = slipped && desktop.fullscreen();
                // "checking" leaves the glow as it is until the verdict is in.
                if monitor.state != "checking" {
                    if let Err(e) = desktop.glow(slipped && !quiet) {
                        eprintln!("could not show the glow: {e}");
                    }
                }
                if due && !quiet {
                    println!("        NUDGE: {text}");
                    notify(desktop, text);
                    monitor.nudged(now);
                }
                if walks.due(now) {
                    if !matches!(seen, Glance::Seen(_)) || desktop.fullscreen() {
                        walks.missed(now);
                    } else if let Err(e) =
                        show(desktop, &mut showing, Show::Walk(walks.minutes(now)))
                    {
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
                } else if breaks.due(now, desktop.agent_working()) {
                    // Only while you are there: a busy camera usually means a call.
                    if !matches!(seen, Glance::Seen(_)) || desktop.fullscreen() {
                        breaks.missed(now);
                    } else if let Err(e) = show(desktop, &mut showing, Show::Invite) {
                        eprintln!("could not show the stretch: {e}");
                        breaks.missed(now);
                    } else {
                        println!("        STRETCH");
                        breaks.taken(now);
                        walks.after_a_break(now);
                        continue;
                    }
                } else if lessons.due(now) && breaks.leaves_room(now) {
                    if !matches!(seen, Glance::Seen(_)) || desktop.fullscreen() {
                        lessons.missed(now);
                    } else if let Err(e) = show(desktop, &mut showing, Show::German(true)) {
                        eprintln!("could not show the German break: {e}");
                        lessons.missed(now);
                    } else {
                        println!("        GERMAN");
                        lessons.shown(now);
                        breaks.after_another(now);
                        walks.after_a_break(now);
                        continue;
                    }
                } else if status.eyes && breaks.eyes_due(now) {
                    if !matches!(seen, Glance::Seen(_)) || desktop.fullscreen() {
                        breaks.eyes_missed(now);
                    } else if let Err(e) = show(desktop, &mut showing, Show::Eyes) {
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
        rest(desktop, wait, || {
            let now = began.elapsed().as_secs();
            watching && walks.leaves_room(now) && breaks.due(now, desktop.agent_working())
        });
    }
    Ok(())
}
