//! Points, levels, a small challenge a day and badges. All of it is worked out from the history each
//! time, so nothing can get out of step, and nothing here ever takes points away.
use crate::german::ROUND;
use crate::progress::{Day, GOAL};
use std::collections::BTreeMap;

/// What you did on one day, besides sitting well.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Deeds {
    /// Finished stretch breaks, and how many different stretches.
    pub breaks: u32,
    pub kinds: u32,
    pub eyes: u32,
    pub walks: u32,
    pub gym: bool,
    /// Noted what you ate, and reached your protein goal. How little you ate never counts.
    pub food: bool,
    pub protein: bool,
    /// Reached the steps to aim for, by your watch.
    pub steps: bool,
    /// Did some German, and finished homework.
    pub german: bool,
    pub homework: bool,
    /// Read some pages, and finished books.
    pub reading: bool,
    pub books: u32,
    /// Questions answered in the German breaks or in Anki, right or wrong.
    pub answers: u32,
}

const MINUTE: i64 = 60_000;
/// One point for this much time upright.
const POINT: i64 = 2 * MINUTE;
const BREAK: u32 = 20;
const EYES: u32 = 5;
const WALK: u32 = 15;
const GYM: u32 = 100;
const FOOD: u32 = 10;
const PROTEIN: u32 = 30;
const STEPS: u32 = 20;
const GERMAN: u32 = 20;
const HOMEWORK: u32 = 20;
const READING: u32 = 10;
const BOOK: u32 = 100;
/// For a handful of answers.
const QUIZ: u32 = 5;
const CHALLENGE: u32 = 50;
/// The second level takes this many points, the third twice as many again, and so on.
const LEVEL: u32 = 250;

pub const BADGES: [&str; 10] = [
    "First stretch break",
    "All six stretches in a day",
    "Four breaks in a day",
    "Five-day streak",
    "An hour upright",
    "Ten walks",
    "25 eye breaks",
    "First gym session",
    "Ten gym sessions",
    "A lift went up",
];

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Kind {
    /// Minutes in a row without a slouch.
    #[default]
    Upright,
    Breaks,
    Walks,
    Eyes,
}

/// Something for today, a little more than you usually do.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Challenge {
    pub kind: Kind,
    pub have: u32,
    pub want: u32,
}

impl Challenge {
    pub fn done(&self) -> bool {
        self.have >= self.want
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Game {
    pub points: u32,
    pub level: u32,
    /// Points into this level, and what the whole level takes.
    pub into: u32,
    pub level_takes: u32,
    pub challenge: Challenge,
    pub badges: [bool; BADGES.len()],
    /// Days with a gym session, this week from Monday.
    pub gym_week: u32,
    pub gym_goal: u32,
}

fn challenge(n: i64, day: &dyn Fn(i64) -> (Day, Deeds)) -> Challenge {
    let kind = match n.rem_euclid(4) {
        0 => Kind::Upright,
        1 => Kind::Breaks,
        2 => Kind::Walks,
        _ => Kind::Eyes,
    };
    let count = |(time, deeds): (Day, Deeds)| match kind {
        Kind::Upright => (time.longest / MINUTE) as u32,
        Kind::Breaks => deeds.breaks,
        Kind::Walks => deeds.walks,
        Kind::Eyes => deeds.eyes,
    };
    // Your usual, from the days of the past week that you were at the desk.
    let before: Vec<u32> = (n - 7..n)
        .map(day)
        .filter(|(time, _)| time.desk > 0)
        .map(count)
        .collect();
    let usual = before.iter().sum::<u32>() / (before.len() as u32).max(1);
    let want = match kind {
        Kind::Upright => (usual / 5 * 5 + 5).clamp(10, 60),
        Kind::Breaks => (usual + 1).clamp(2, GOAL),
        Kind::Walks => (usual + 1).clamp(1, 3),
        Kind::Eyes => (usual + 1).clamp(2, 6),
    };
    Challenge {
        kind,
        have: count(day(n)),
        want,
    }
}

/// `best_streak` in days; `lifted` once a lift has gone up.
pub fn play(
    today: i64,
    days: &BTreeMap<i64, Day>,
    deeds: &BTreeMap<i64, Deeds>,
    best_streak: u32,
    lifted: bool,
) -> Game {
    let day = |n: i64| {
        (
            days.get(&n).copied().unwrap_or_default(),
            deeds.get(&n).copied().unwrap_or_default(),
        )
    };
    let first = days.keys().chain(deeds.keys()).min().copied();
    let mut points = 0;
    let mut sum = Deeds::default();
    let (mut gym, mut most_kinds, mut most_breaks, mut longest) = (0, 0, 0, 0);
    for n in first.unwrap_or(today)..=today {
        let (time, done) = day(n);
        points += (time.good / POINT) as u32
            + done.breaks * BREAK
            + done.eyes * EYES
            + done.walks * WALK
            + u32::from(done.gym) * GYM
            + u32::from(done.food) * FOOD
            + u32::from(done.protein) * PROTEIN
            + u32::from(done.steps) * STEPS
            + u32::from(done.german) * GERMAN
            + u32::from(done.homework) * HOMEWORK
            + u32::from(done.reading) * READING
            + done.books * BOOK
            + done.answers / ROUND as u32 * QUIZ
            + u32::from(challenge(n, &day).done()) * CHALLENGE;
        sum.breaks += done.breaks;
        sum.eyes += done.eyes;
        sum.walks += done.walks;
        gym += u32::from(done.gym);
        most_kinds = most_kinds.max(done.kinds);
        most_breaks = most_breaks.max(done.breaks);
        longest = longest.max(time.longest);
    }
    let (mut level, mut into) = (1, points);
    while into >= level * LEVEL {
        into -= level * LEVEL;
        level += 1;
    }
    Game {
        points,
        level,
        into,
        level_takes: level * LEVEL,
        challenge: challenge(today, &day),
        badges: [
            sum.breaks >= 1,
            most_kinds >= 6,
            most_breaks >= GOAL,
            best_streak >= 5,
            longest >= 60 * MINUTE,
            sum.walks >= 10,
            sum.eyes >= 25,
            gym >= 1,
            gym >= 10,
            lifted,
        ],
        // Days are numbered so that Mondays divide by seven.
        gym_week: (today - today.rem_euclid(7)..=today)
            .filter(|n| day(*n).1.gym)
            .count() as u32,
        gym_goal: 0,
    }
}

/// What is worth telling you about, now that `before` has become `now`.
pub fn news(before: &Game, now: &Game) -> Vec<(String, String)> {
    let mut news = Vec::new();
    let same_day = before.challenge.kind == now.challenge.kind;
    if same_day && !before.challenge.done() && now.challenge.done() {
        news.push((
            "Challenge done".into(),
            format!("That is {CHALLENGE} extra points."),
        ));
    }
    for (n, name) in BADGES.iter().enumerate() {
        if now.badges[n] && !before.badges[n] {
            news.push(("New badge".into(), format!("{name}.")));
        }
    }
    if now.level > before.level {
        let next = now.level_takes - now.into;
        news.push((
            format!("Level {}", now.level),
            format!("{next} points to the next one."),
        ));
    }
    news
}

#[cfg(test)]
mod tests {
    use super::*;

    fn time(good: i64, longest: i64) -> Day {
        Day {
            good: good * MINUTE,
            desk: good * MINUTE,
            longest: longest * MINUTE,
            ..Day::default()
        }
    }

    #[test]
    fn adds_up_points_and_levels() {
        // Day 4 asks for ten upright minutes, day 5 for two breaks.
        let days = BTreeMap::from([(4, time(120, 9)), (5, time(60, 30))]);
        let deeds = BTreeMap::from([(
            5,
            Deeds {
                breaks: 2,
                kinds: 6,
                eyes: 1,
                walks: 1,
                gym: true,
                ..Deeds::default()
            },
        )]);
        let g = play(5, &days, &deeds, 0, false);
        assert_eq!(g.points, 60 + 30 + 40 + 5 + 15 + 100 + 50);
        assert_eq!((g.level, g.into, g.level_takes), (2, 50, 500));
        assert!(g.badges[0] && g.badges[1] && g.badges[7] && !g.badges[4]);
        assert_eq!(
            play(5, &BTreeMap::new(), &BTreeMap::new(), 0, false).level,
            1
        );
    }

    #[test]
    fn the_challenge_follows_what_you_usually_do() {
        let mut days = BTreeMap::new();
        let none = BTreeMap::new();
        let want = |days: &BTreeMap<i64, Day>| play(8, days, &none, 0, false).challenge;
        assert_eq!(want(&days).want, 10);
        days.insert(6, time(100, 13));
        days.insert(7, time(100, 21));
        assert_eq!((want(&days).kind, want(&days).want), (Kind::Upright, 20));
        days.insert(8, time(100, 20));
        assert!(want(&days).done());
        days.insert(7, time(600, 400));
        assert_eq!(want(&days).want, 60, "never out of reach");
    }

    #[test]
    fn gym_weeks_begin_on_monday() {
        let gym = Deeds {
            gym: true,
            ..Deeds::default()
        };
        let deeds = BTreeMap::from([(13, gym), (14, gym), (16, gym)]);
        assert_eq!(play(13, &BTreeMap::new(), &deeds, 0, false).gym_week, 1);
        assert_eq!(play(16, &BTreeMap::new(), &deeds, 0, false).gym_week, 2);
    }

    #[test]
    fn tells_you_once() {
        let deeds = |breaks| {
            BTreeMap::from([(
                5,
                Deeds {
                    breaks,
                    ..Deeds::default()
                },
            )])
        };
        let at = |breaks| play(5, &BTreeMap::new(), &deeds(breaks), 0, false);
        let titles = |a: u32, b: u32| -> Vec<String> {
            news(&at(a), &at(b)).into_iter().map(|n| n.0).collect()
        };
        assert_eq!(titles(0, 1), ["New badge"]);
        assert_eq!(titles(1, 2), ["Challenge done"]);
        assert!(titles(2, 3).is_empty());
    }
}
