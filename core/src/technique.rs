//! Judges a stretch from the tracked points, one frame at a time: whether you are in it, how far,
//! and the one thing most worth correcting. Lengths are in shoulder widths, angles in degrees.
use crate::desktop::FPS;
use crate::pose::{Body, Point};

const SEEN: f32 = 0.3;
/// How much of each new frame to believe. Hides jitter, and lags by about a quarter of a second.
const FRESH: f32 = 0.4;
/// Once in a stretch, this share of each limit is enough to stay in it.
const EASE: f32 = 0.85;
/// Without any progress for this long, the camera is not helping (12 s).
const LOST: u32 = 12 * FPS;

const HOLD: f32 = 10.0;
const SIDE_HOLD: f32 = 6.0;
const REST_EYES: f32 = 20.0;

// Set from one recording of all six stretches, three of them also done wrong on purpose. The
// numbers beside each limit are what it showed.
const LEAN: f32 = 14.0; // head against the shoulder line: 21 to 30, and 3 when the whole body leans
const TOO_FAR: f32 = 42.0;
const SLANT: f32 = 15.0; // shoulder line against the horizon: 10 in a good tilt, 32 in a lean
const REACH: f32 = 1.1; // wrists above the shoulders: 1.45, and 0.7 with bent elbows
const STRAIGHT: f32 = 140.0; // elbow: 160, and 60 bent
const WIDE: f32 = 1.8; // from elbow to elbow: 2.0 and more, and 1.5 pointing forward
const TURN: f32 = 0.28; // nose off the middle, in eye distances: 0.18 at most in front of the screen
const LEVEL: f32 = 0.22; // one arm above the other: up to 0.13

/// A stretch done several times over: how much smaller something must get, as a share of its size
/// at rest, for how long, and how many times.
struct Repeat {
    limit: f32,
    full: f32,
    hold: f32,
    times: u32,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    NeckTilt,
    ShoulderRoll,
    ChinTuck,
    Squeeze,
    ReachUp,
    ChestOpen,
    /// A rest for the eyes: the head turned from the screen.
    LookAway,
}

impl Kind {
    pub fn from_name(name: &str) -> Option<Self> {
        match name {
            "neckTilt" => Some(Self::NeckTilt),
            "shoulderRoll" => Some(Self::ShoulderRoll),
            "chinTuck" => Some(Self::ChinTuck),
            "scapula" => Some(Self::Squeeze),
            "reachUp" => Some(Self::ReachUp),
            "chestOpen" => Some(Self::ChestOpen),
            "lookAway" => Some(Self::LookAway),
            _ => None,
        }
    }

    /// Small movements of the head and shoulders need the closer look.
    pub fn close_up(self) -> bool {
        !matches!(self, Self::ReachUp | Self::ChestOpen)
    }

    /// Whether missing it means that you did not do it. The two that go straight back are small
    /// movements, and eyes can rest without a turned head: those get the benefit of the doubt.
    pub fn plain_to_see(self) -> bool {
        !matches!(self, Self::ChinTuck | Self::Squeeze | Self::LookAway)
    }

    fn repeat(self) -> Option<Repeat> {
        match self {
            // The gap between eyes and shoulders: 33 to 65% smaller, and under 20% in most chin tucks.
            Self::ShoulderRoll => Some(Repeat {
                limit: 0.2,
                full: 0.35,
                hold: 0.0,
                times: 5,
            }),
            // The face, as it moves away from the camera: 8 to 15% smaller.
            Self::ChinTuck => Some(Repeat {
                limit: 0.05,
                full: 0.12,
                hold: 2.0,
                times: 3,
            }),
            // The shoulders, as they are drawn back: 13 to 16% narrower.
            Self::Squeeze => Some(Repeat {
                limit: 0.08,
                full: 0.15,
                hold: 2.0,
                times: 3,
            }),
            _ => None,
        }
    }
}

/// What the card shows for one frame.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Shown {
    pub seen: bool,
    /// 0 at rest, 1 in the stretch. Below 0 is a tilt towards your right.
    pub pose: f32,
    pub good: bool,
    /// The side to go to is your right one.
    pub right: bool,
    pub tip: &'static str,
    /// 0 to 1, and what is left: times over, or seconds.
    pub progress: f32,
    pub left: u32,
    pub times: bool,
    pub done: bool,
    pub lost: bool,
}

/// How a finished stretch went. Smaller is better for both.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Quality {
    /// The difference between your two sides.
    pub uneven: Option<f32>,
    /// How much you moved while holding still.
    pub wobble: Option<f32>,
}

/// Mean and spread, without keeping the numbers.
#[derive(Clone, Copy, Default)]
struct Spread {
    n: f32,
    mean: f32,
    sum: f32,
}

impl Spread {
    fn add(&mut self, x: f32) {
        self.n += 1.0;
        let off = x - self.mean;
        self.mean += off / self.n;
        self.sum += off * (x - self.mean);
    }

    fn deviation(self) -> f32 {
        (self.sum / self.n.max(1.0)).sqrt()
    }
}

/// One frame's measurements for one kind of stretch.
#[derive(Clone, Copy)]
struct Measure {
    /// The movement itself: angle, height, width or size.
    main: f32,
    /// What is wrong with the way it is done, if anything: slant, or one arm lower.
    side: f32,
    /// Everything else the stretch needs is in place.
    ready: bool,
}

fn seen(body: &Body, i: usize) -> Option<Point> {
    (body[i].score >= SEEN).then_some(body[i])
}

fn angle(a: Point, b: Point, c: Point) -> f32 {
    let (ax, ay, cx, cy) = (a.x - b.x, a.y - b.y, c.x - b.x, c.y - b.y);
    (ax * cy - ay * cx)
        .atan2(ax * cx + ay * cy)
        .abs()
        .to_degrees()
}

/// How far the head is turned to either side, 0 to 1: the nose moves away from the middle of the eyes.
fn turned(body: &Body) -> f32 {
    let (Some(nose), Some(l), Some(r)) = (seen(body, 0), seen(body, 1), seen(body, 2)) else {
        return 1.0;
    };
    let eyes = (l.x - r.x).hypot(l.y - r.y).max(0.001);
    ((nose.x - (l.x + r.x) / 2.0).abs() / eyes).min(1.0)
}

/// Shoulder width, while the arms are down. Raising them brings the shoulders together.
fn width(body: &Body) -> Option<(f32, bool)> {
    let (left, right) = (seen(body, 5)?, seen(body, 6)?);
    let width = (left.x - right.x).hypot(left.y - right.y);
    let down = |shoulder: Point, i: usize| seen(body, i).is_none_or(|e| e.y > shoulder.y);
    (width >= 0.05).then_some((width, down(left, 7) && down(right, 8)))
}

/// `rest` is the shoulder width at rest, which arm stretches are measured in.
fn measure(kind: Kind, body: &Body, rest: f32) -> Option<Measure> {
    let (eye_l, eye_r) = (seen(body, 1)?, seen(body, 2)?);
    let (left, right) = (seen(body, 5)?, seen(body, 6)?);
    let (width, _) = width(body)?;
    let face = (eye_l.x - eye_r.x).hypot(eye_l.y - eye_r.y);
    let plain = |main: f32| Measure {
        main,
        side: 0.0,
        ready: true,
    };
    // Your left is on the right of the picture. Positive means that your left side is lower.
    let slope = |l: Point, r: Point| (l.y - r.y).atan2(l.x - r.x).to_degrees();
    let slant = slope(left, right);
    let above = |shoulder: Point, p: Point| (shoulder.y - p.y) / rest;
    // Hanging arms are often behind the desk, where a guess at the elbows is good enough.
    let arms = matches!(kind, Kind::ReachUp | Kind::ChestOpen);
    if arms && above(left, body[7]).max(above(right, body[8])) < 0.0 {
        return Some(Measure {
            main: 0.0,
            side: 0.0,
            ready: false,
        });
    }
    Some(match kind {
        Kind::NeckTilt => Measure {
            main: slope(eye_l, eye_r) - slant,
            side: slant,
            ready: true,
        },
        Kind::ShoulderRoll => plain(((left.y + right.y) - (eye_l.y + eye_r.y)) / 2.0 / width),
        // Against each other, so that rolling the chair changes neither.
        Kind::ChinTuck => plain(face / width),
        Kind::Squeeze => plain(width / face.max(0.01)),
        Kind::LookAway => plain(turned(body)),
        Kind::ReachUp => {
            let (elbow_l, elbow_r) = (seen(body, 7)?, seen(body, 8)?);
            match (seen(body, 9), seen(body, 10)) {
                (Some(wrist_l), Some(wrist_r)) => {
                    let (l, r) = (above(left, wrist_l), above(right, wrist_r));
                    let bend = angle(left, elbow_l, wrist_l).min(angle(right, elbow_r, wrist_r));
                    Measure {
                        main: l.min(r),
                        side: l - r,
                        ready: bend >= STRAIGHT,
                    }
                }
                // Hands above the picture: elbows above the eyes say the same.
                _ => {
                    let (l, r) = (above(left, elbow_l), above(right, elbow_r));
                    let up = elbow_l.y < eye_l.y && elbow_r.y < eye_r.y;
                    Measure {
                        main: if up { REACH * 1.3 } else { l.min(r) },
                        side: l - r,
                        ready: up,
                    }
                }
            }
        }
        Kind::ChestOpen => {
            let (elbow_l, elbow_r) = (seen(body, 7)?, seen(body, 8)?);
            let (l, r) = (above(left, elbow_l), above(right, elbow_r));
            let middle = (left.x + right.x) / 2.0;
            // Behind the head the hands are often hidden. Seen, they must be up and inside the elbows.
            let tucked =
                [(9, elbow_l, left), (10, elbow_r, right)]
                    .iter()
                    .all(|&(i, elbow, shoulder)| {
                        seen(body, i).is_none_or(|w| {
                            above(shoulder, w) > 0.15
                                && (w.x - middle).abs() < (elbow.x - middle).abs()
                        })
                    });
            Measure {
                main: (elbow_l.x - elbow_r.x).abs() / rest,
                side: l - r,
                ready: tucked && l.min(r) > 0.05,
            }
        }
    })
}

/// How something is when you are not stretching: the mean of the first second, and slowly
/// adjusted from then on.
#[derive(Default)]
struct Rest {
    n: u32,
    size: f32,
}

impl Rest {
    fn add(&mut self, x: f32) {
        self.n = (self.n + 1).min(2 * FPS);
        self.size += (x - self.size) / self.n as f32;
    }
}

/// Follows one stretch from start to finish.
pub struct Judge {
    kind: Kind,
    now: Option<Measure>,
    good: bool,
    /// Frames held in the current part, and which side of the neck that part is.
    held: u32,
    second: bool,
    first_left: bool,
    /// Shoulder width with the arms down.
    width: Rest,
    /// For a stretch done several times: its size at rest, whether you are in it, and the count.
    rest: Rest,
    into: bool,
    times: u32,
    idle: u32,
    unseen: u32,
    holds: [Spread; 2],
    uneven: Spread,
}

impl Judge {
    pub fn new(kind: Kind) -> Self {
        Self {
            kind,
            now: None,
            good: false,
            held: 0,
            second: false,
            first_left: true,
            width: Rest::default(),
            rest: Rest::default(),
            into: false,
            times: 0,
            idle: 0,
            unseen: 0,
            holds: [Spread::default(); 2],
            uneven: Spread::default(),
        }
    }

    pub fn frame(&mut self, body: Option<&Body>) -> Shown {
        self.idle += 1;
        if self.kind == Kind::LookAway {
            return self.away(body);
        }
        if let Some((width, down)) = body.and_then(width) {
            if down || self.width.n == 0 {
                self.width.add(width);
            }
        }
        let rest = self.width.size;
        let Some(new) = body.and_then(|b| measure(self.kind, b, rest)) else {
            self.unseen += 1;
            // A dropped frame or two is not worth a word.
            if self.unseen > FPS / 2 {
                self.good = false;
                self.now = None;
            }
            let tip = match self.kind {
                _ if self.unseen <= 2 * FPS => "",
                Kind::ReachUp | Kind::ChestOpen => "Move back a little, so I can see your arms.",
                _ => "I need your eyes and both shoulders in view.",
            };
            return self.shown(false, 0.0, tip);
        };
        self.unseen = 0;
        let mix = |old: f32, new: f32| old + (new - old) * FRESH;
        let m = match self.now {
            Some(old) => Measure {
                main: mix(old.main, new.main),
                side: mix(old.side, new.side),
                ready: new.ready,
            },
            None => new,
        };
        self.now = Some(m);
        let ease = if self.good { EASE } else { 1.0 };
        match self.kind {
            Kind::NeckTilt => self.neck(m, ease),
            Kind::ReachUp | Kind::ChestOpen => self.arms(m, ease),
            _ => self.repeated(m),
        }
    }

    fn neck(&mut self, m: Measure, ease: f32) -> Shown {
        let (size, left) = (m.main.abs(), m.main > 0.0);
        let leaning = size >= LEAN * ease;
        if !self.second && self.held == 0 && leaning {
            self.first_left = left;
        }
        let right_side = left == (self.first_left != self.second);
        self.good = leaning && right_side && size < TOO_FAR;
        if self.good {
            self.hold(m.main.abs());
        }
        let tip = if size >= TOO_FAR {
            "Not so far. Ease off a little."
        } else if self.second && !(leaning && right_side) {
            "Now the other side, slowly."
        } else if !right_side && self.held > 0 {
            "Finish the first side before you switch."
        } else if m.side.abs() > SLANT {
            "Keep both shoulders down and level."
        } else if leaning {
            "Good. Hold it there."
        } else {
            "Lower one ear towards its shoulder."
        };
        if !self.second && self.held as f32 >= SIDE_HOLD * FPS as f32 {
            self.second = true;
            self.held = 0;
            self.good = false;
        }
        self.shown(true, m.main / 25.0, tip)
    }

    /// Turned so far that the face is gone, or walked off, is away too.
    fn away(&mut self, body: Option<&Body>) -> Shown {
        let turn = body.map_or(1.0, turned);
        let old = self.now.map_or(0.0, |m| m.main);
        let main = old + (turn - old) * FRESH;
        self.now = Some(Measure {
            main,
            side: 0.0,
            ready: true,
        });
        self.good = main >= TURN * if self.good { EASE } else { 1.0 };
        if self.good {
            self.hold(main);
        }
        let tip = match (self.good, self.held) {
            (true, _) => "Good. Let your eyes rest far away.",
            (_, 0) => "",
            _ => "Not yet. Look away a little longer.",
        };
        self.shown(true, main, tip)
    }

    fn repeated(&mut self, m: Measure) -> Shown {
        let Some(r) = self.kind.repeat() else {
            return Shown::default();
        };
        // Nobody holds one of these for so long: you must have sat differently since the start.
        if self.held > 12 * FPS {
            self.rest = Rest::default();
            self.into = false;
            self.held = 0;
        }
        // Halfway into the next one is no longer at rest.
        let way = 1.0 - m.main / self.rest.size;
        if self.rest.n < FPS || (!self.into && way < r.limit / 2.0) {
            self.rest.add(m.main);
        }
        let less = 1.0 - m.main / self.rest.size;
        let settled = self.rest.n >= FPS;
        if self.into && less < r.limit / 2.0 {
            if self.held as f32 >= r.hold * FPS as f32 {
                self.times += 1;
            }
            self.into = false;
            self.held = 0;
        } else if settled && less >= r.limit {
            self.into = true;
        }
        if self.into {
            self.held += 1;
            self.idle = 0;
        }
        self.good = self.into;
        let enough = self.held as f32 >= r.hold * FPS as f32;
        let [start, stay, leave, again] = match self.kind {
            Kind::ChinTuck => [
                "Draw your chin straight back.",
                "Good. Hold it there.",
                "And let go.",
                "Good. Chin back again.",
            ],
            Kind::Squeeze => [
                "Pull your elbows back and squeeze.",
                "Good. Keep squeezing.",
                "And let go.",
                "Good. Elbows back again.",
            ],
            _ => [
                "Lift your shoulders to your ears.",
                "",
                "Now back and down.",
                "Good. Up to your ears again.",
            ],
        };
        let tip = match (self.into, enough) {
            (true, true) => leave,
            (true, false) => stay,
            _ if self.times > 0 => again,
            _ if !settled => "Sit tall and relax for a moment.",
            _ => start,
        };
        self.shown(true, (less / r.full).max(0.0), tip)
    }

    fn arms(&mut self, m: Measure, ease: f32) -> Shown {
        let reach = self.kind == Kind::ReachUp;
        let (limit, rest, full) = if reach {
            (REACH, 0.4, 1.4)
        } else {
            (WIDE, 1.1, 2.0)
        };
        let far = m.main >= limit * ease;
        let level = m.side.abs() <= LEVEL / ease;
        self.good = far && level && m.ready;
        if self.good {
            self.hold(m.main);
            self.uneven.add(m.side.abs());
        }
        let tip = match (reach, self.good) {
            (_, true) => "Good. Hold it, and keep breathing.",
            (true, _) if !far => "Reach for the ceiling with both hands.",
            (true, _) if !level && m.side > 0.0 => "Lift your right hand as high as your left.",
            (true, _) if !level => "Lift your left hand as high as your right.",
            (true, _) => "Straighten your elbows.",
            (false, _) if !m.ready => "Hands behind your head, elbows up.",
            (false, _) if !far => "Open your elbows wider.",
            (false, _) if m.side > 0.0 => "Lift your right elbow to match the left.",
            (false, _) => "Lift your left elbow to match the right.",
        };
        self.shown(true, (m.main - rest) / (full - rest), tip)
    }

    fn hold(&mut self, size: f32) {
        self.held += 1;
        self.idle = 0;
        self.holds[usize::from(self.second)].add(size);
    }

    fn shown(&self, seen: bool, pose: f32, tip: &'static str) -> Shown {
        let held = self.held as f32 / FPS as f32;
        let (done, all) = match self.kind {
            Kind::NeckTilt => (
                held + if self.second { SIDE_HOLD } else { 0.0 },
                2.0 * SIDE_HOLD,
            ),
            Kind::ReachUp | Kind::ChestOpen => (held, HOLD),
            Kind::LookAway => (held, REST_EYES),
            _ => (
                self.times as f32,
                self.kind.repeat().map_or(1.0, |r| r.times as f32),
            ),
        };
        Shown {
            seen,
            pose: pose.clamp(-1.3, 1.3),
            good: self.good,
            right: self.kind == Kind::NeckTilt && self.first_left == self.second,
            tip,
            progress: (done / all).min(1.0),
            left: (all - done).max(0.0).ceil() as u32,
            times: self.kind.repeat().is_some(),
            done: done >= all,
            // The card decides how long to wait for you to look up from your work.
            lost: self.idle >= LOST && self.kind != Kind::LookAway,
        }
    }

    pub fn quality(&self) -> Quality {
        let [first, second] = self.holds;
        match self.kind {
            Kind::NeckTilt => Quality {
                uneven: Some((first.mean - second.mean).abs()),
                wobble: Some((first.deviation() + second.deviation()) / 2.0),
            },
            Kind::ReachUp | Kind::ChestOpen => Quality {
                uneven: Some(self.uneven.mean),
                wobble: Some(first.deviation()),
            },
            _ => Quality {
                uneven: None,
                wobble: None,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Someone facing the camera. Head tilt in degrees towards their left, shoulders lifted by
    /// `shrug`, and an elbow and wrist for each arm, away from the shoulder and up.
    fn person(tilt: f32, shrug: f32, arms: [[f32; 4]; 2]) -> Body {
        let mut body = Body::default();
        let mut put = |i: usize, x: f32, y: f32| body[i] = Point { x, y, score: 0.9 };
        let w = 0.25;
        let (sin, cos) = tilt.to_radians().sin_cos();
        put(1, 0.5 + 0.035 * cos, 0.4 + 0.035 * sin);
        put(2, 0.5 - 0.035 * cos, 0.4 - 0.035 * sin);
        let y = 0.6 - shrug * w;
        for (side, sign) in [(0, 1.0), (1, -1.0)] {
            let x = 0.5 + sign * w / 2.0;
            let [ex, ey, wx, wy] = arms[side];
            put(5 + side, x, y);
            put(7 + side, x + sign * ex * w, y - ey * w);
            put(9 + side, x + sign * wx * w, y - wy * w);
        }
        body
    }

    const DOWN: [f32; 4] = [0.1, -0.7, 0.0, -1.2];
    const UP: [f32; 4] = [0.05, 0.75, 0.1, 1.45];
    const BENT: [f32; 4] = [0.8, 0.5, 0.0, 1.2];
    const BEHIND: [f32; 4] = [0.6, 0.35, -0.3, 0.7];

    fn play(j: &mut Judge, body: &Body, frames: u32) -> Shown {
        let mut last = Shown::default();
        for _ in 0..frames {
            last = j.frame(Some(body));
            if last.done {
                break;
            }
        }
        last
    }

    #[test]
    fn neck_needs_both_sides() {
        let mut j = Judge::new(Kind::NeckTilt);
        let tilt = |d: f32| person(d, 0.0, [DOWN; 2]);
        assert!(!play(&mut j, &tilt(3.0), 20).good, "just sitting");
        let s = play(&mut j, &tilt(25.0), 30);
        assert!(s.good && s.pose > 0.8, "{s:?}");
        let s = play(&mut j, &tilt(25.0), 100);
        assert!(!s.good && !s.done && s.tip.contains("other side"), "{s:?}");
        let s = play(&mut j, &tilt(-20.0), 100);
        assert!(s.done && s.pose < 0.0, "{s:?}");
        let q = j.quality();
        assert!((3.0..7.0).contains(&q.uneven.unwrap()), "{q:?}");
    }

    #[test]
    fn leaning_over_is_not_a_neck_tilt() {
        let mut j = Judge::new(Kind::NeckTilt);
        let mut body = person(20.0, 0.0, [DOWN; 2]);
        // Shoulders slanted just as much as the head.
        body[5].y += 0.0455;
        body[6].y -= 0.0455;
        let s = play(&mut j, &body, 30);
        assert!(!s.good && s.tip.contains("shoulders"), "{s:?}");
    }

    #[test]
    fn too_far_is_not_rewarded() {
        let mut j = Judge::new(Kind::NeckTilt);
        let s = play(&mut j, &person(50.0, 0.0, [DOWN; 2]), 40);
        assert!(s.tip.contains("Not so far") && !s.good, "{s:?}");
    }

    #[test]
    fn counts_rolls() {
        let mut j = Judge::new(Kind::ShoulderRoll);
        play(&mut j, &person(0.0, 0.0, [DOWN; 2]), 10);
        let mut last = Shown::default();
        for n in 0..5 {
            assert!(!last.done, "after {n}");
            play(&mut j, &person(0.0, 0.25, [DOWN; 2]), 10);
            last = play(&mut j, &person(0.0, 0.0, [DOWN; 2]), 10);
        }
        assert!(last.done, "{last:?}");
    }

    #[test]
    fn tucks_must_be_held_and_let_go() {
        // The face gets a tenth smaller as the head moves back.
        let back = {
            let mut body = person(0.0, 0.0, [DOWN; 2]);
            body[1].x -= 0.0035;
            body[2].x += 0.0035;
            body
        };
        let rest = person(0.0, 0.0, [DOWN; 2]);
        let mut j = Judge::new(Kind::ChinTuck);
        play(&mut j, &rest, 15);
        play(&mut j, &back, 10);
        assert_eq!(play(&mut j, &rest, 10).left, 3, "too short");
        for left in [2, 1, 0] {
            assert!(play(&mut j, &back, 35).tip.contains("let go"));
            assert_eq!(play(&mut j, &rest, 10).left, left);
        }
    }

    #[test]
    fn reaching_needs_straight_level_arms() {
        let mut j = Judge::new(Kind::ReachUp);
        let tip = |j: &mut Judge, arms| play(j, &person(0.0, 0.0, arms), 20).tip;
        assert!(tip(&mut j, [DOWN; 2]).contains("ceiling"));
        assert!(tip(&mut j, [BENT; 2]).contains("Straighten"));
        let short = [0.05, 0.6, 0.1, 1.15];
        assert!(tip(&mut j, [UP, short]).contains("right hand"));
        assert!(play(&mut j, &person(0.0, 0.0, [UP; 2]), 110).done);
    }

    #[test]
    fn hands_above_the_picture_still_count() {
        let mut j = Judge::new(Kind::ReachUp);
        let mut body = person(0.0, 0.0, [[0.05, 0.95, 0.1, 1.6]; 2]);
        body[9].score = 0.1;
        body[10].score = 0.1;
        assert!(play(&mut j, &body, 110).done);
    }

    #[test]
    fn chest_opener_wants_wide_elbows_and_hands_in() {
        let mut j = Judge::new(Kind::ChestOpen);
        assert!(!play(&mut j, &person(0.0, 0.0, [DOWN; 2]), 20).good);
        let spread = [0.7, 0.1, 1.3, 0.3];
        assert!(
            !play(&mut j, &person(0.0, 0.0, [spread; 2]), 20).good,
            "arms out"
        );
        let narrow = [0.15, 0.4, -0.2, 0.7];
        assert!(play(&mut j, &person(0.0, 0.0, [narrow; 2]), 20)
            .tip
            .contains("wider"));
        assert!(play(&mut j, &person(0.0, 0.0, [BEHIND; 2]), 115).done);
    }

    #[test]
    fn eyes_rest_only_while_turned_away() {
        let face = |off: f32| {
            let mut body = person(0.0, 0.0, [DOWN; 2]);
            body[0] = Point {
                x: 0.5 + off * 0.07,
                y: 0.44,
                score: 0.9,
            };
            body
        };
        let mut j = Judge::new(Kind::LookAway);
        let s = play(&mut j, &face(0.18), 300);
        assert!(!s.good && !s.lost && s.left == 20, "{s:?}");
        let s = play(&mut j, &face(-0.6), 100);
        assert!(s.good && s.left < 12, "{s:?}");
        let s = play(&mut j, &face(0.0), 50);
        assert!(!s.good && s.left > 9, "{s:?}");
        for _ in 0..115 {
            j.frame(None);
        }
        assert!(j.frame(None).done, "out of the picture");
    }

    #[test]
    fn gives_up_when_nobody_can_be_seen() {
        let mut j = Judge::new(Kind::ReachUp);
        for _ in 1..LOST {
            assert!(!j.frame(None).lost);
        }
        assert!(j.frame(None).lost);
    }
}
