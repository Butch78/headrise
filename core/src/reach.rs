//! Decides whether someone is reaching overhead, and counts the reaches.
use crate::pose::{Body, Point};

const SEEN: f32 = 0.3;
/// Frames in a row before a change counts, so one bad frame does not.
const SETTLE: u32 = 3;
/// Ending takes longer, so losing track of one arm for a moment does not split a reach in two.
const RELEASE: u32 = 7;
/// Frames without a visible person before a reach is ended.
const LOST: u32 = 10;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pose {
    NotVisible,
    Down,
    OneArm,
    BothArms,
}

fn seen(p: Point) -> Option<Point> {
    (p.score >= SEEN).then_some(p)
}

pub fn classify(body: &Body) -> Pose {
    let head = (0..5)
        .filter_map(|i| seen(body[i]))
        .map(|p| p.y)
        .reduce(f32::min);
    let (Some(eyes), Some(left), Some(right)) = (head, seen(body[5]), seen(body[6])) else {
        return Pose::NotVisible;
    };
    // Shoulder width sets the scale; the head-to-shoulder height covers someone turned sideways.
    let shoulders = (left.y + right.y) / 2.0;
    let scale = (left.x - right.x).abs().max(1.5 * (shoulders - eyes));
    let head_top = eyes - 0.35 * scale;

    let up = |shoulder: Point, elbow: Point, wrist: Point| {
        let Some(elbow) = seen(elbow) else {
            return false;
        };
        elbow.y < shoulder.y
            && match seen(wrist) {
                Some(wrist) => wrist.y < head_top,
                // Hands often leave the top of the picture: a high elbow is enough then.
                None => elbow.y < eyes,
            }
    };
    match (up(left, body[7], body[9]), up(right, body[8], body[10])) {
        (true, true) => Pose::BothArms,
        (false, false) => Pose::Down,
        _ => Pose::OneArm,
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Event {
    Started,
    /// Held for this many frames.
    Ended(u32),
}

#[derive(Default)]
pub struct Counter {
    pub reaches: u32,
    reaching: bool,
    held: u32,
    streak: u32,
    lost: u32,
}

impl Counter {
    pub fn update(&mut self, pose: Pose) -> Option<Event> {
        if self.reaching {
            self.held += 1;
        }
        if pose == Pose::NotVisible {
            self.lost += 1;
            if !self.reaching {
                self.streak = 0;
            }
            return (self.reaching && self.lost >= LOST).then(|| self.end(self.lost));
        }
        self.lost = 0;
        if (pose == Pose::BothArms) == self.reaching {
            self.streak = 0;
            return None;
        }
        self.streak += 1;
        if self.streak < if self.reaching { RELEASE } else { SETTLE } {
            return None;
        }
        if self.reaching {
            return Some(self.end(RELEASE));
        }
        self.reaching = true;
        self.reaches += 1;
        self.held = SETTLE;
        self.streak = 0;
        Some(Event::Started)
    }

    /// Call when the video stops, to close a reach still being held.
    pub fn finish(&mut self) -> Option<Event> {
        self.reaching.then(|| self.end(0))
    }

    fn end(&mut self, trailing: u32) -> Event {
        let held = self.held.saturating_sub(trailing);
        *self = Self {
            reaches: self.reaches,
            ..Self::default()
        };
        Event::Ended(held)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(y: f32, x: f32) -> Point {
        Point { y, x, score: 0.9 }
    }

    /// Someone facing the camera; each arm is (elbow y, wrist y).
    fn body(left: (f32, f32), right: (f32, f32)) -> Body {
        let mut b = Body::default();
        b[0] = p(0.42, 0.5);
        b[1] = p(0.40, 0.52);
        b[2] = p(0.40, 0.48);
        b[5] = p(0.58, 0.6);
        b[6] = p(0.58, 0.4);
        b[7] = p(left.0, 0.65);
        b[8] = p(right.0, 0.35);
        b[9] = p(left.1, 0.6);
        b[10] = p(right.1, 0.4);
        b
    }
    const UP: (f32, f32) = (0.36, 0.15);
    const DOWN: (f32, f32) = (0.75, 0.8);

    #[test]
    fn tells_poses_apart() {
        assert_eq!(classify(&body(UP, UP)), Pose::BothArms);
        assert_eq!(classify(&body(UP, DOWN)), Pose::OneArm);
        assert_eq!(classify(&body(DOWN, DOWN)), Pose::Down);
        assert_eq!(classify(&Body::default()), Pose::NotVisible);
    }

    #[test]
    fn hands_behind_head_is_not_a_reach() {
        assert_eq!(classify(&body((0.42, 0.40), (0.42, 0.40))), Pose::Down);
    }

    #[test]
    fn hands_out_of_the_picture_still_count() {
        let mut b = body(UP, UP);
        b[9].score = 0.1;
        b[10].score = 0.1;
        assert_eq!(classify(&b), Pose::BothArms);
    }

    fn play(c: &mut Counter, pose: Pose, frames: u32) -> Vec<Event> {
        (0..frames).filter_map(|_| c.update(pose)).collect()
    }

    #[test]
    fn counts_one_held_reach() {
        let mut c = Counter::default();
        assert_eq!(play(&mut c, Pose::Down, 5), []);
        assert_eq!(play(&mut c, Pose::BothArms, 20), [Event::Started]);
        assert_eq!(play(&mut c, Pose::OneArm, 5), []);
        assert_eq!(play(&mut c, Pose::BothArms, 5), []);
        assert_eq!(play(&mut c, Pose::Down, 10), [Event::Ended(30)]);
        assert_eq!(c.reaches, 1);
    }

    #[test]
    fn ignores_flicker_and_short_dropouts() {
        let mut c = Counter::default();
        assert_eq!(play(&mut c, Pose::BothArms, 2), []);
        assert_eq!(play(&mut c, Pose::Down, 2), []);
        assert_eq!(play(&mut c, Pose::BothArms, 10), [Event::Started]);
        assert_eq!(play(&mut c, Pose::NotVisible, 5), []);
        assert_eq!(play(&mut c, Pose::BothArms, 5), []);
        assert_eq!(c.finish(), Some(Event::Ended(20)));
        assert_eq!(c.reaches, 1);
    }

    #[test]
    fn leaving_ends_the_reach() {
        let mut c = Counter::default();
        play(&mut c, Pose::BothArms, 10);
        assert_eq!(play(&mut c, Pose::NotVisible, 15), [Event::Ended(10)]);
    }
}
