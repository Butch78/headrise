//! Compares how you sit now with how you sat at the start.
//! A front camera cannot see your back, so this goes by your head and shoulders only.
use crate::pose::{Body, Point};
use std::collections::VecDeque;

const SEEN: f32 = 0.3;
/// Good frames used to learn your starting posture (3 s).
const LEARN: usize = 30;
/// Each reading is the median of this many frames (2 s), which hides jitter.
const WINDOW: usize = 20;
/// A change must last this many frames (3 s) before it is reported.
const SUSTAIN: u32 = 30;

// How far from the start counts as a change. LOWER and NECK were loosened after two real runs, where normal
// sitting reached 0.08 lower and 0.18 less neck; the rest are still first guesses.
const LOWER: f32 = 0.15; // eyes dropped, in shoulder widths
const NECK: f32 = 0.25; // head-to-shoulder height lost, as a fraction
const CLOSER: f32 = 1.15; // head looks this many times bigger
const FORWARD: f32 = 1.10; // face this many times bigger compared with the shoulders
const TILT: f32 = 6.0; // shoulder line, degrees
const SIDEWAYS: f32 = 0.12; // head off centre, in shoulder widths

// Turned shoulders look narrow against both the neck and the face. In a recording, one way of
// crossing the legs came out at 1.17. The other ways only slanted the shoulders, by 6 to 11 degrees.
const NARROW: f32 = 1.12;

/// Once posture has slipped, it must come back inside this share of the limits, so hovering at a
/// limit does not switch the signal on and off.
pub const RECOVERED: f32 = 0.8;

/// One frame's measurements, in frame units.
#[derive(Clone, Copy, Debug)]
pub struct Reading {
    pub eye_y: f32,
    pub neck: f32,
    pub head: f32,
    pub width: f32,
    pub tilt: f32,
    pub offset: f32,
}

pub fn measure(body: &Body) -> Option<Reading> {
    let get = |i: usize| (body[i].score >= SEEN).then_some(body[i]);
    let (eye_l, eye_r, left, right) = (get(1)?, get(2)?, get(5)?, get(6)?);
    let dist = |a: Point, b: Point| (a.x - b.x).hypot(a.y - b.y);
    let width = dist(left, right);
    if width < 0.05 {
        return None;
    }
    let eye_y = (eye_l.y + eye_r.y) / 2.0;
    Some(Reading {
        eye_y,
        neck: (left.y + right.y) / 2.0 - eye_y,
        head: dist(eye_l, eye_r),
        width,
        tilt: (left.y - right.y)
            .atan2((left.x - right.x).abs())
            .to_degrees(),
        offset: (eye_l.x + eye_r.x) / 2.0 - (left.x + right.x) / 2.0,
    })
}

/// The middle value of each measurement. `all` must not be empty.
pub fn median(all: &VecDeque<Reading>) -> Reading {
    let mid = |f: fn(&Reading) -> f32| {
        let mut v: Vec<f32> = all.iter().map(f).collect();
        v.sort_by(f32::total_cmp);
        v[v.len() / 2]
    };
    Reading {
        eye_y: mid(|r| r.eye_y),
        neck: mid(|r| r.neck),
        head: mid(|r| r.head),
        width: mid(|r| r.width),
        tilt: mid(|r| r.tilt),
        offset: mid(|r| r.offset),
    }
}

impl Reading {
    /// Eye height from the middle of the picture, in shoulder widths. Dividing by width
    /// keeps rolling the chair nearer or further from looking like a change in height.
    fn height(&self) -> f32 {
        (0.5 - self.eye_y) / self.width
    }

    /// Face size compared with shoulder width. It grows when the head moves towards the camera
    /// ahead of the shoulders, or the shoulders round in. Not a distance: turning also changes it.
    fn forward(&self) -> f32 {
        self.head / self.width
    }

    pub fn to_line(self) -> String {
        let r = self;
        format!(
            "{} {} {} {} {} {}\n",
            r.eye_y, r.neck, r.head, r.width, r.tilt, r.offset
        )
    }

    pub fn from_line(line: &str) -> Option<Self> {
        let v: Vec<f32> = line
            .split_whitespace()
            .map(|n| n.parse().ok())
            .collect::<Option<_>>()?;
        let [eye_y, neck, head, width, tilt, offset] = v[..] else {
            return None;
        };
        let sane = v.iter().all(|n| n.is_finite()) && neck > 0.0 && head > 0.0 && width > 0.0;
        sane.then_some(Self {
            eye_y,
            neck,
            head,
            width,
            tilt,
            offset,
        })
    }

    /// The numbers behind a verdict, for tuning the limits above.
    pub fn against(&self, start: &Self) -> String {
        format!(
            "forward x{:.2}, size x{:.2}, height {:+.2}, neck x{:.2}, tilt {:+.1}, sideways {:+.2}",
            self.forward() / start.forward(),
            self.head / start.head,
            self.height() - start.height(),
            (self.neck / self.width) / (start.neck / start.width),
            self.tilt - start.tilt,
            self.offset / self.width - start.offset / start.width
        )
    }
}

/// Your usual good posture, from glances taken while you work: the middle of the taller half.
/// Slouched moments fall in the lower half, and one unusually tall moment changes little.
pub fn typical(mut seen: Vec<Reading>) -> Option<Reading> {
    seen.sort_by(|a, b| b.height().total_cmp(&a.height()));
    seen.truncate(seen.len().div_ceil(2));
    (!seen.is_empty()).then(|| median(&seen.into()))
}

fn narrow(start: &Reading, now: &Reading) -> bool {
    let neck = (now.neck / now.width) / (start.neck / start.width);
    (neck * now.forward() / start.forward()).max(0.0).sqrt() > NARROW
}

fn off_centre(start: &Reading, now: &Reading, ease: f32) -> bool {
    (now.offset / now.width - start.offset / start.width).abs() > SIDEWAYS * ease
}

/// Shoulders turned or slanted with the head still over them, as when you cross your legs. That is
/// fine for a while, so it is not among the `problems`.
pub fn turned(start: &Reading, now: &Reading, ease: f32) -> bool {
    !off_centre(start, now, 1.0)
        && (narrow(start, now) || (now.tilt - start.tilt).abs() > TILT * ease)
}

/// What has changed since the start. `ease` scales every limit: 1 to notice a slip, and
/// `RECOVERED` to decide it is over.
pub fn problems(start: &Reading, now: &Reading, ease: f32) -> Vec<&'static str> {
    let mut found = Vec::new();
    // Narrow shoulders are no measure for the head or for height: go by the size of the face.
    let narrow = narrow(start, now);
    let mut level = *now;
    if narrow {
        level.width = start.width * now.head / start.head;
    }
    if !narrow && now.forward() / start.forward() > 1.0 + (FORWARD - 1.0) * ease {
        found.push("head pushed forward");
    }
    if now.head / start.head > 1.0 + (CLOSER - 1.0) * ease {
        found.push("head closer to the screen");
    }
    if start.height() - level.height() > LOWER * ease {
        found.push("sitting lower (slouching?)");
    }
    // Relative to shoulder width, so moving nearer or further does not matter.
    if (now.neck / now.width) / (start.neck / start.width) < 1.0 - NECK * ease {
        found.push("head dropped towards shoulders");
    }
    if off_centre(start, now, ease) && !turned(start, now, ease) {
        found.push("leaning to one side");
    }
    found
}

#[derive(Debug, PartialEq, Eq)]
pub enum Event {
    Learned,
    Slipped(Vec<&'static str>),
    Recovered,
}

#[derive(Default)]
pub struct Watcher {
    recent: VecDeque<Reading>,
    start: Option<Reading>,
    slipped: bool,
    streak: u32,
}

impl Watcher {
    /// Give it every frame where the arms are down.
    pub fn update(&mut self, body: &Body) -> Option<Event> {
        self.recent.push_back(measure(body)?);
        let Some(start) = &self.start else {
            if self.recent.len() < LEARN {
                return None;
            }
            self.start = Some(median(&self.recent));
            self.recent.clear();
            return Some(Event::Learned);
        };
        if self.recent.len() < WINDOW {
            return None;
        }
        while self.recent.len() > WINDOW {
            self.recent.pop_front();
        }
        let found = problems(
            start,
            &median(&self.recent),
            if self.slipped { RECOVERED } else { 1.0 },
        );
        if found.is_empty() != self.slipped {
            self.streak = 0;
            return None;
        }
        self.streak += 1;
        if self.streak < SUSTAIN {
            return None;
        }
        self.streak = 0;
        self.slipped = !self.slipped;
        Some(if self.slipped {
            Event::Slipped(found)
        } else {
            Event::Recovered
        })
    }

    pub fn learned(&self) -> bool {
        self.start.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// From a recording of one person: how each looked against sitting straight.
    #[test]
    fn crossed_legs_are_turned_and_leans_are_not() {
        let start = Reading {
            eye_y: 0.531,
            neck: 0.162,
            head: 0.061,
            width: 0.345,
            tilt: 2.0,
            offset: 0.0,
        };
        // Forward, size, neck, tilt, sideways, eye height.
        let like = |f: f32, s: f32, n: f32, tilt: f32, side: f32, eye_y: f32| {
            let head = start.head * s;
            let width = head / (start.head / start.width * f);
            Reading {
                eye_y,
                neck: start.neck / start.width * n * width,
                head,
                width,
                tilt: start.tilt + tilt,
                offset: side * width,
            }
        };
        let one_way = like(1.03, 0.82, 1.0, -11.0, 0.02, 0.548);
        let other_way = like(1.22, 0.79, 1.13, 11.2, -0.05, 0.553);
        let twist = like(1.06, 0.85, 1.04, -6.3, 0.02, 0.542);
        for now in [one_way, other_way, twist] {
            assert!(turned(&start, &now, 1.0));
            assert_eq!(problems(&start, &now, 1.0), Vec::<&str>::new());
        }
        let lean = like(1.14, 0.86, 0.66, -7.1, -0.41, 0.588);
        assert!(!turned(&start, &lean, 1.0));
        assert!(problems(&start, &lean, 1.0).contains(&"leaning to one side"));
        let forward = like(1.08, 1.03, 0.71, 1.5, -0.05, 0.565);
        assert!(!turned(&start, &forward, 1.0));
    }

    /// Facing the camera, moved down by `dy`, scaled by `zoom`, with the left shoulder `dip` lower.
    fn body(dy: f32, zoom: f32, dip: f32) -> Body {
        let mut b = Body::default();
        let mut set = |i: usize, x: f32, y: f32| {
            b[i] = Point {
                x: 0.5 + (x - 0.5) * zoom,
                y: 0.5 + (y - 0.5) * zoom + dy,
                score: 0.9,
            };
        };
        set(1, 0.54, 0.40);
        set(2, 0.46, 0.40);
        set(5, 0.68, 0.65 + dip);
        set(6, 0.32, 0.65);
        b
    }

    fn play(w: &mut Watcher, b: Body, frames: u32) -> Vec<Event> {
        (0..frames).filter_map(|_| w.update(&b)).collect()
    }

    fn after(b: Body) -> Vec<Event> {
        let mut w = Watcher::default();
        assert_eq!(play(&mut w, body(0.0, 1.0, 0.0), 40), [Event::Learned]);
        play(&mut w, b, 60)
    }

    #[test]
    fn steady_or_small_moves_are_fine() {
        assert_eq!(after(body(0.0, 1.0, 0.0)), []);
        assert_eq!(after(body(0.02, 1.05, 0.01)), []);
    }

    #[test]
    fn head_forward_of_the_shoulders_is_spotted() {
        let mut b = body(0.0, 1.0, 0.0);
        b[1].x += 0.005;
        b[2].x -= 0.005;
        assert_eq!(after(b), [Event::Slipped(vec!["head pushed forward"])]);
    }

    #[test]
    fn rolling_the_chair_back_is_fine() {
        assert_eq!(after(body(0.0, 0.7, 0.0)), []);
    }

    #[test]
    fn typical_posture_ignores_slouching() {
        let at = |dy| measure(&body(dy, 1.0, 0.0)).unwrap();
        // Mostly upright with small shifts, a third of the time slouched, and one tall stretch.
        let mut seen: Vec<Reading> = [0.0, 0.004, -0.004, 0.002, 0.0, 0.003, -0.002, 0.001]
            .map(at)
            .into();
        seen.extend([0.08, 0.09, 0.1, 0.08].map(at));
        seen.push(at(-0.05));
        let usual = typical(seen).unwrap();
        assert!(
            (usual.eye_y - at(0.0).eye_y).abs() < 0.005,
            "{}",
            usual.eye_y
        );
        assert!(typical(Vec::new()).is_none());
    }

    #[test]
    fn saved_posture_reads_back() {
        let r = measure(&body(0.0, 1.0, 0.0)).unwrap();
        let back = Reading::from_line(&r.to_line()).unwrap();
        assert_eq!(back.to_line(), r.to_line());
        assert!(Reading::from_line("1 2 3").is_none());
        assert!(Reading::from_line("0.4 0.2 0 0.3 0 0").is_none());
    }

    #[test]
    fn spots_each_change() {
        assert_eq!(
            after(body(0.08, 1.0, 0.0)),
            [Event::Slipped(vec!["sitting lower (slouching?)"])]
        );
        assert_eq!(
            after(body(0.0, 1.3, 0.0)),
            [Event::Slipped(vec!["head closer to the screen"])]
        );
        let mut leaning = body(0.0, 1.0, 0.06);
        assert_eq!(after(leaning), [], "one shoulder lower is fine for a while");
        for p in &mut leaning[1..=2] {
            p.x += 0.06;
        }
        assert_eq!(
            after(leaning),
            [Event::Slipped(vec!["leaning to one side"])]
        );
        let mut sunk = body(0.0, 1.0, 0.0);
        sunk[5].y -= 0.08;
        sunk[6].y -= 0.08;
        assert_eq!(
            after(sunk),
            [Event::Slipped(vec!["head dropped towards shoulders"])]
        );
    }

    #[test]
    fn brief_moves_are_ignored_and_recovery_is_noticed() {
        let (good, bad) = (body(0.0, 1.0, 0.0), body(0.08, 1.0, 0.0));
        let mut w = Watcher::default();
        play(&mut w, good, 60);
        assert_eq!(play(&mut w, bad, 15), []);
        assert_eq!(play(&mut w, good, 60), []);
        assert_eq!(play(&mut w, bad, 60).len(), 1);
        assert_eq!(play(&mut w, good, 60), [Event::Recovered]);
    }
}
