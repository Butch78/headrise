//! The posture monitor: learns how you want to sit, then glances through the camera now and then.
//! The camera is off between glances, which also leaves it free for calls.
use crate::desktop::Source;
use crate::os::kept;
use crate::pose::Model;
use crate::posture::{measure, median, problems, turned, Reading, RECOVERED};
use crate::reach::{classify, Pose};
use std::collections::VecDeque;
use std::fs;
use std::path::PathBuf;

/// Frames skipped while the camera adjusts its exposure (1 s).
const WARM_UP: usize = 10;
/// Frames looked at per glance (2 s), and how many must show you.
const LOOK: usize = 20;
const ENOUGH: usize = 10;
/// Look again this soon after a bad glance, so one odd moment is not a nudge.
const RECHECK: u64 = 15;
/// Bad glances in a row before a nudge.
const CONFIRM: u32 = 3;
/// Crossed legs or turned shoulders are only worth a word after this long.
const TURNED: u64 = 10 * 60;
/// Seconds between nudges.
const QUIET: u64 = 10 * 60;

#[derive(Debug)]
pub enum Glance {
    /// Arms down and clearly visible.
    Seen(Reading),
    /// Nobody there, arms up, or turned away.
    Away,
    /// Another app has the camera, or it is unplugged.
    NoCamera,
}

pub fn glance(source: &dyn Source, model: &mut Model) -> Result<Glance, String> {
    let mut frames = source.open()?;
    let mut good = VecDeque::new();
    let mut n = 0;
    while n < WARM_UP + LOOK {
        let Some(rgb) = frames.next()? else { break };
        n += 1;
        if n <= WARM_UP {
            continue;
        }
        let body = model.run(rgb)?;
        if classify(&body) == Pose::Down {
            good.extend(model.zoom(rgb, &body)?.as_ref().and_then(measure));
        }
    }
    Ok(match (n, good.len()) {
        (0, _) => Glance::NoCamera,
        (_, seen) if seen >= ENOUGH => Glance::Seen(median(&good)),
        _ => Glance::Away,
    })
}

/// With a standing desk there are two good postures, and each is only compared with itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stance {
    Sitting,
    Standing,
}

impl Stance {
    pub fn name(self) -> &'static str {
        match self {
            Self::Sitting => "sitting",
            Self::Standing => "standing",
        }
    }
}

pub type Postures = Vec<(Stance, Reading)>;

/// The saved posture you are in: the one whose eye height is nearest. Slouching moves the eyes
/// much less than sitting down does.
fn nearest(postures: &Postures, now: &Reading) -> Option<(Stance, Reading)> {
    let off = |r: &Reading| (r.eye_y - now.eye_y).abs();
    postures
        .iter()
        .min_by(|a, b| off(&a.1).total_cmp(&off(&b.1)))
        .copied()
}

/// Decides when to look next and when to speak up. Times are seconds on any steady clock.
pub struct Monitor {
    pub postures: Postures,
    pub stance: Stance,
    /// The posture for this stance.
    pub start: Reading,
    every: u64,
    bad: u32,
    last_nudge: Option<u64>,
    /// Since when your shoulders have been turned, and how many looks in a row they were not.
    turn: Option<u64>,
    straight: u32,
    pub state: &'static str,
    pub why: Vec<&'static str>,
}

impl Monitor {
    /// None without any saved posture.
    pub fn new(postures: Postures, every: u64) -> Option<Self> {
        let (stance, start) = *postures.first()?;
        Some(Self {
            postures,
            stance,
            start,
            every,
            bad: 0,
            last_nudge: None,
            turn: None,
            straight: 0,
            state: "starting",
            why: Vec::new(),
        })
    }

    /// Takes in a glance. Returns seconds until the next one, and whether a nudge is due.
    pub fn update(&mut self, now: u64, glance: &Glance) -> (u64, bool) {
        if let Glance::Seen(r) = glance {
            if let Some(found) = nearest(&self.postures, r) {
                (self.stance, self.start) = found;
            }
        }
        let ease = if self.bad >= CONFIRM { RECOVERED } else { 1.0 };
        self.why = match glance {
            Glance::Seen(r) => problems(&self.start, r, ease),
            _ => Vec::new(),
        };
        if self.long_turned(now, glance, ease) {
            self.why.push("shoulders turned or uneven");
        }
        if self.why.is_empty() {
            self.bad = 0;
            self.state = match glance {
                Glance::Seen(_) => "good",
                Glance::Away => "away",
                Glance::NoCamera => "no-camera",
            };
            return (self.every, false);
        }
        self.bad += 1;
        if self.bad < CONFIRM {
            self.state = "checking";
            return (RECHECK.min(self.every), false);
        }
        // Keeps looking often, so the glow clears soon after you sit up.
        self.state = "slipped";
        (
            RECHECK.min(self.every),
            self.last_nudge.is_none_or(|t| now - t >= QUIET),
        )
    }

    /// One straight look in between does not start the time over.
    fn long_turned(&mut self, now: u64, glance: &Glance, ease: f32) -> bool {
        let now_turned = matches!(glance, Glance::Seen(r) if turned(&self.start, r, ease));
        if now_turned {
            self.straight = 0;
            return now - *self.turn.get_or_insert(now) >= TURNED;
        }
        self.straight += 1;
        if self.straight >= 2 {
            self.turn = None;
        }
        false
    }

    /// Call once a nudge has been shown. One held back for a full-screen app stays due.
    pub fn nudged(&mut self, now: u64) {
        self.last_nudge = Some(now);
    }
}

pub fn advice(why: &[&str], stance: Stance) -> &'static str {
    match why.first() {
        Some(w) if w.contains("lower") && stance == Stance::Standing => {
            "You are sinking. Stand tall, with your weight on both feet."
        }
        Some(w) if w.contains("forward") => {
            "Your head is poking forward. Draw your chin back over your shoulders."
        }
        Some(w) if w.contains("closer") => "You have crept towards the screen. Ease back.",
        Some(w) if w.contains("lower") => "You are sinking. Sit back and grow a little taller.",
        Some(w) if w.contains("dropped") => {
            "Your head is dipping. Lift it and drop your shoulders."
        }
        Some(w) if w.contains("uneven") => {
            "Your shoulders have been uneven for a while. Face the screen, both feet down, or swap sides."
        }
        _ => "You are leaning to one side. Even out your weight.",
    }
}

pub fn path_for(stance: Stance) -> Result<PathBuf, String> {
    kept(match stance {
        Stance::Sitting => "posture",
        Stance::Standing => "posture-standing",
    })
}

pub fn save(stance: Stance, reading: &Reading) -> Result<(), String> {
    let path = path_for(stance)?;
    fs::create_dir_all(path.parent().unwrap_or(&path))
        .and_then(|()| fs::write(&path, reading.to_line()))
        .map_err(|e| format!("{}: {e}", path.display()))
}

pub fn saved() -> Result<Postures, String> {
    let mut found = Vec::new();
    for stance in [Stance::Sitting, Stance::Standing] {
        let text = fs::read_to_string(path_for(stance)?).ok();
        if let Some(r) = text.and_then(|s| Reading::from_line(&s)) {
            found.push((stance, r));
        }
    }
    Ok(found)
}

/// One line per glance, with the numbers behind the verdict.
pub fn describe(seconds: u64, monitor: &Monitor, seen: &Glance) -> String {
    let numbers = match seen {
        Glance::Seen(r) => r.against(&monitor.start),
        _ => String::new(),
    };
    format!(
        "{:>3}m{:02}s  {:<8}  {:<9} {numbers}  {}",
        seconds / 60,
        seconds % 60,
        monitor.stance.name(),
        monitor.state,
        monitor.why.join(", ")
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seen(eye_y: f32) -> Glance {
        Glance::Seen(Reading {
            eye_y,
            neck: 0.2,
            head: 0.08,
            width: 0.36,
            tilt: 0.0,
            offset: 0.0,
        })
    }

    fn monitor() -> Monitor {
        let Glance::Seen(start) = seen(0.4) else {
            unreachable!()
        };
        Monitor::new(vec![(Stance::Sitting, start)], 60).unwrap()
    }

    /// Measured on a real standing desk: sitting, slouching, standing.
    #[test]
    fn standing_up_is_not_creeping_towards_the_screen() {
        let real = |eye_y, neck, head, width| Reading {
            eye_y,
            neck,
            head,
            width,
            tilt: 3.0,
            offset: 0.0,
        };
        let (sit, stand) = (
            real(0.515, 0.177, 0.057, 0.348),
            real(0.465, 0.21, 0.068, 0.395),
        );
        let up = Glance::Seen(real(0.471, 0.216, 0.07, 0.392));
        let mut one = Monitor::new(vec![(Stance::Sitting, sit)], 60).unwrap();
        one.update(0, &up);
        assert_eq!(one.state, "checking");
        let mut both =
            Monitor::new(vec![(Stance::Sitting, sit), (Stance::Standing, stand)], 60).unwrap();
        both.update(0, &up);
        assert_eq!((both.state, both.stance), ("good", Stance::Standing));
        both.update(60, &Glance::Seen(real(0.602, 0.128, 0.051, 0.298)));
        assert_eq!((both.state, both.stance), ("checking", Stance::Sitting));
    }

    #[test]
    fn nudges_only_after_three_bad_glances_then_stays_quiet() {
        let mut m = monitor();
        assert_eq!(m.update(0, &seen(0.4)), (60, false));
        assert_eq!(m.update(60, &seen(0.5)), (15, false));
        assert_eq!(m.update(75, &seen(0.5)), (15, false));
        assert_eq!(m.state, "checking");
        assert_eq!(m.update(90, &seen(0.5)), (15, true));
        assert_eq!(m.state, "slipped");
        m.nudged(90);
        assert_eq!(m.update(150, &seen(0.5)), (15, false));
        assert_eq!(m.update(690, &seen(0.5)), (15, true));
    }

    #[test]
    fn clears_only_once_properly_back_up() {
        let mut m = monitor();
        // 0.05 lower is 0.14 shoulder widths: inside the limit, but not by much.
        assert_eq!(m.update(0, &seen(0.45)), (60, false));
        for t in 1..4 {
            m.update(t, &seen(0.5));
        }
        m.update(20, &seen(0.45));
        assert_eq!(m.state, "slipped");
        m.update(40, &seen(0.42));
        assert_eq!(m.state, "good");
    }

    #[test]
    fn crossing_your_legs_is_fine_for_ten_minutes() {
        let mut m = monitor();
        let straight = seen(0.4);
        // Shoulders a fifth narrower and slanted, the head still over them.
        let crossed = Glance::Seen(Reading {
            eye_y: 0.41,
            neck: 0.19,
            head: 0.075,
            width: 0.29,
            tilt: -10.0,
            offset: 0.01,
        });
        for t in (0..600).step_by(60) {
            m.update(t, if t == 300 { &straight } else { &crossed });
            assert_eq!(m.state, "good", "at {t}: {:?}", m.why);
        }
        for t in [600, 615, 630] {
            m.update(t, &crossed);
        }
        assert_eq!(
            (m.state, &m.why[..]),
            ("slipped", &["shoulders turned or uneven"][..])
        );
        assert!(advice(&m.why, Stance::Sitting).contains("swap sides"));
        m.update(645, &seen(0.4));
        assert_eq!(m.state, "good");
        m.update(660, &seen(0.4));
        m.update(720, &crossed);
        assert_eq!(m.state, "good", "the time starts over");
    }

    #[test]
    fn a_held_nudge_stays_due() {
        let mut m = monitor();
        for t in 0..3 {
            m.update(t, &seen(0.5));
        }
        assert!(m.update(100, &seen(0.5)).1);
    }

    #[test]
    fn leaving_or_a_call_starts_over() {
        for gap in [Glance::Away, Glance::NoCamera, seen(0.4)] {
            let mut m = monitor();
            m.update(0, &seen(0.5));
            m.update(15, &seen(0.5));
            assert_eq!(m.update(30, &gap), (60, false));
            assert_eq!(m.update(90, &seen(0.5)), (15, false));
        }
    }
}
