//! Judges a stretch from the tracked points, one frame at a time: whether you are in it, how far,
//! and the one thing most worth correcting. Lengths are in shoulder widths, angles in degrees.
use crate::camera::FPS;
use crate::pose::{Body, Point};

const SEEN: f32 = 0.3;
/// How much of each new frame to believe. Hides jitter, and lags by about a quarter of a second.
const FRESH: f32 = 0.4;
/// Once in a stretch, this share of each limit is enough to stay in it.
const EASE: f32 = 0.85;
/// Without any progress for this long, the camera is not helping (12 s).
const LOST: u32 = 12 * FPS;

const HOLD: f32 = 10.0;
const SIDE_HOLD: f32 = 8.0;
const ROLLS: f32 = 5.0;

// First guesses, from the size of these movements in general. Not yet tuned on real stretches.
const LEAN: f32 = 15.0; // head against the shoulder line
const TOO_FAR: f32 = 42.0;
const SLANT: f32 = 9.0; // shoulder line against the horizon
const LIFTED: f32 = 0.08; // shoulders towards the eyes
const REACH: f32 = 1.0; // wrists above the shoulders
const STRAIGHT: f32 = 145.0; // elbow
const WIDE: f32 = 1.7; // from elbow to elbow
const LEVEL: f32 = 0.22; // one arm above the other

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    NeckTilt,
    ShoulderRoll,
    ReachUp,
    ChestOpen,
}

impl Kind {
    /// None for a stretch that goes straight back, which a front camera cannot judge.
    pub fn from_name(name: &str) -> Option<Self> {
        match name {
            "neckTilt" => Some(Self::NeckTilt),
            "shoulderRoll" => Some(Self::ShoulderRoll),
            "reachUp" => Some(Self::ReachUp),
            "chestOpen" => Some(Self::ChestOpen),
            _ => None,
        }
    }

    /// Small movements of the head and shoulders need the closer look.
    pub fn close_up(self) -> bool {
        matches!(self, Self::NeckTilt | Self::ShoulderRoll)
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
    /// 0 to 1, and what is left: seconds, or rolls.
    pub progress: f32,
    pub left: u32,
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
    /// The movement itself: angle, height or width.
    main: f32,
    /// What is wrong with the way it is done, if anything: slant, bent elbow, one arm lower.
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

fn measure(kind: Kind, body: &Body) -> Option<Measure> {
    let (eye_l, eye_r) = (seen(body, 1)?, seen(body, 2)?);
    let (left, right) = (seen(body, 5)?, seen(body, 6)?);
    let width = (left.x - right.x).hypot(left.y - right.y);
    if width < 0.05 {
        return None;
    }
    // Your left is on the right of the picture. Positive means that your left side is lower.
    let slope = |l: Point, r: Point| (l.y - r.y).atan2(l.x - r.x).to_degrees();
    let slant = slope(left, right);
    let above = |shoulder: Point, p: Point| (shoulder.y - p.y) / width;
    Some(match kind {
        Kind::NeckTilt => Measure {
            main: slope(eye_l, eye_r) - slant,
            side: slant,
            ready: true,
        },
        Kind::ShoulderRoll => Measure {
            main: ((left.y + right.y) - (eye_l.y + eye_r.y)) / 2.0 / width,
            side: 0.0,
            ready: true,
        },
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
                        main: if up { REACH * 1.2 } else { l.min(r) },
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
                main: (elbow_l.x - elbow_r.x).abs() / width,
                side: l - r,
                ready: tucked && l.min(r) > 0.05,
            }
        }
    })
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
    /// The lowest the shoulders have been, and how many times they went up and down.
    rest: f32,
    up: bool,
    rolls: u32,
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
            rest: 0.0,
            up: false,
            rolls: 0,
            idle: 0,
            unseen: 0,
            holds: [Spread::default(); 2],
            uneven: Spread::default(),
        }
    }

    pub fn frame(&mut self, body: Option<&Body>) -> Shown {
        self.idle += 1;
        let Some(new) = body.and_then(|b| measure(self.kind, b)) else {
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
            Kind::ShoulderRoll => self.roll(m),
            Kind::ReachUp | Kind::ChestOpen => self.arms(m, ease),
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

    fn roll(&mut self, m: Measure) -> Shown {
        self.rest = self.rest.max(m.main);
        let lift = self.rest - m.main;
        if self.up && lift < LIFTED / 2.0 {
            self.up = false;
            self.rolls += 1;
            self.idle = 0;
        } else if lift >= LIFTED {
            self.up = true;
        }
        self.good = self.up;
        let tip = if self.up {
            "Now back and down."
        } else if self.rolls > 0 {
            "Good. Up to your ears again."
        } else {
            "Lift your shoulders to your ears."
        };
        self.shown(true, lift / 0.15, tip)
    }

    fn arms(&mut self, m: Measure, ease: f32) -> Shown {
        let reach = self.kind == Kind::ReachUp;
        let (limit, rest) = if reach { (REACH, 0.3) } else { (WIDE, 1.0) };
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
        self.shown(true, (m.main - rest) / (limit * 1.15 - rest), tip)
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
            Kind::ShoulderRoll => (self.rolls as f32, ROLLS),
            _ => (held, HOLD),
        };
        Shown {
            seen,
            pose: pose.clamp(-1.3, 1.3),
            good: self.good,
            right: self.kind == Kind::NeckTilt && self.first_left == self.second,
            tip,
            progress: (done / all).min(1.0),
            left: (all - done).max(0.0).ceil() as u32,
            done: done >= all,
            lost: self.idle >= LOST,
        }
    }

    pub fn quality(&self) -> Quality {
        let [first, second] = self.holds;
        match self.kind {
            Kind::ShoulderRoll => Quality {
                uneven: None,
                wobble: None,
            },
            Kind::NeckTilt => Quality {
                uneven: Some((first.mean - second.mean).abs()),
                wobble: Some((first.deviation() + second.deviation()) / 2.0),
            },
            _ => Quality {
                uneven: Some(self.uneven.mean),
                wobble: Some(first.deviation()),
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
    const UP: [f32; 4] = [0.05, 0.7, 0.1, 1.35];
    const BENT: [f32; 4] = [0.6, 0.45, 0.0, 1.05];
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
            play(&mut j, &person(0.0, 0.16, [DOWN; 2]), 10);
            last = play(&mut j, &person(0.0, 0.0, [DOWN; 2]), 10);
        }
        assert!(last.done, "{last:?}");
    }

    #[test]
    fn reaching_needs_straight_level_arms() {
        let mut j = Judge::new(Kind::ReachUp);
        let tip = |j: &mut Judge, arms| play(j, &person(0.0, 0.0, arms), 20).tip;
        assert!(tip(&mut j, [DOWN; 2]).contains("ceiling"));
        assert!(tip(&mut j, [BENT; 2]).contains("Straighten"));
        let short = [0.05, 0.55, 0.1, 1.05];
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
        let narrow = [0.2, 0.4, -0.2, 0.7];
        assert!(play(&mut j, &person(0.0, 0.0, [narrow; 2]), 20)
            .tip
            .contains("wider"));
        assert!(play(&mut j, &person(0.0, 0.0, [BEHIND; 2]), 115).done);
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
