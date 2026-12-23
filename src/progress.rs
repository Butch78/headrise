//! Adds up the history: time spent upright, stretch breaks, the daily goal and the streak.
use std::collections::BTreeMap;

/// Stretch breaks to aim for in a day.
pub const GOAL: u32 = 4;
/// A check speaks for the time until the next one, but for no longer than this.
const LASTS: i64 = 3 * 60 * 1000;
/// A day with less time at the desk than this does not end a streak.
const DESK_DAY: i64 = 2 * 60 * 60 * 1000;
/// Less than this says nothing about how upright a day was.
const ENOUGH: i64 = 10 * 60 * 1000;

/// Milliseconds. Days are numbered, so that neighbours differ by one.
#[derive(Clone, Copy, Default)]
struct Day {
    good: i64,
    slipped: i64,
    desk: i64,
}

impl Day {
    fn upright(self) -> Option<u32> {
        let judged = self.good + self.slipped;
        (judged >= ENOUGH).then(|| (100 * self.good / judged) as u32)
    }
}

/// Takes in checks in order of time, each once.
#[derive(Default)]
pub struct Tally {
    days: BTreeMap<i64, Day>,
    last: Option<(i64, i64, String)>,
    /// When the current upright stretch of time began, and the longest one so far.
    since: Option<i64>,
    longest: i64,
}

impl Tally {
    /// The time of the newest check taken in.
    pub fn newest(&self) -> i64 {
        self.last.as_ref().map_or(0, |l| l.1)
    }

    pub fn add(&mut self, day: i64, at: i64, state: &str) {
        if let Some((day, before, state)) = &self.last {
            let gap = at - before;
            let time = gap.min(LASTS);
            let sum = self.days.entry(*day).or_default();
            match state.as_str() {
                "good" => sum.good += time,
                "slipped" => sum.slipped += time,
                _ => {}
            }
            if state != "away" {
                sum.desk += time;
            }
            if gap > LASTS {
                self.since = None;
            }
        }
        match state {
            "good" => {
                let since = *self.since.get_or_insert(at);
                self.longest = self.longest.max(at - since);
            }
            // Only a second look, which may well turn out fine.
            "checking" => {}
            _ => self.since = None,
        }
        self.last = Some((day, at, state.to_string()));
    }

    /// `breaks` is the number of finished stretch breaks by day.
    pub fn progress(&self, today: i64, breaks: &BTreeMap<i64, u32>) -> Progress {
        let day = |n: i64| self.days.get(&n).copied().unwrap_or_default();
        let done = |n: i64| breaks.get(&n).copied().unwrap_or(0);
        let before = (today - 6..today).fold(Day::default(), |a, n| Day {
            good: a.good + day(n).good,
            slipped: a.slipped + day(n).slipped,
            desk: 0,
        });
        let first = self
            .days
            .keys()
            .chain(breaks.keys())
            .min()
            .copied()
            .unwrap_or(today);
        // Today still has time, so it only ever adds.
        let mut streak = u32::from(done(today) >= GOAL);
        for n in (first..today).rev() {
            if done(n) >= GOAL {
                streak += 1;
            } else if day(n).desk >= DESK_DAY {
                break;
            }
        }
        Progress {
            upright: day(today).upright(),
            usual: before.upright(),
            week: std::array::from_fn(|i| day(today - 6 + i as i64).upright()),
            longest: (self.longest / 60_000) as u32,
            best: self
                .days
                .values()
                .filter(|d| d.good + d.slipped >= DESK_DAY)
                .filter_map(|d| d.upright())
                .max(),
            breaks: done(today),
            streak,
            walks: 0,
        }
    }
}

#[derive(Debug, PartialEq, Default)]
pub struct Progress {
    /// Percent of today, and of the six days before.
    pub upright: Option<u32>,
    pub usual: Option<u32>,
    /// The last seven days, today last.
    pub week: [Option<u32>; 7],
    /// The longest time without a slouch, in minutes, and the best day in percent.
    pub longest: u32,
    pub best: Option<u32>,
    pub breaks: u32,
    pub streak: u32,
    pub walks: u32,
}

impl Progress {
    /// The fields of a JSON object, without its braces. -1 stands for not known.
    pub fn json(&self) -> String {
        let n = |v: Option<u32>| v.map_or(-1, i64::from);
        let week: Vec<String> = self.week.iter().map(|d| n(*d).to_string()).collect();
        format!(
            "\"upright\":{},\"usual\":{},\"week\":[{}],\"longest\":{},\"best\":{},\"breaks\":{},\"goal\":{GOAL},\"streak\":{},\"walks\":{}",
            n(self.upright),
            n(self.usual),
            week.join(","),
            self.longest,
            n(self.best),
            self.breaks,
            self.streak,
            self.walks
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIN: i64 = 60_000;

    #[test]
    fn scores_by_time_not_by_number_of_looks() {
        let mut t = Tally::default();
        // 30 minutes good, looked at once a minute; 10 minutes slipped, three times a minute.
        for n in 0..30 {
            t.add(1, n * MIN, "good");
        }
        for n in 0..=30 {
            t.add(1, 30 * MIN + n * MIN / 3, "slipped");
        }
        let p = t.progress(1, &BTreeMap::new());
        assert_eq!((p.upright, p.longest), (Some(75), 29));
        assert_eq!(p.week, [None, None, None, None, None, None, Some(75)]);
        assert_eq!((p.usual, p.best), (None, None));
    }

    #[test]
    fn a_night_is_not_an_upright_stretch() {
        let mut t = Tally::default();
        t.add(1, 0, "good");
        t.add(1, MIN, "good");
        t.add(2, 600 * MIN, "good");
        t.add(2, 601 * MIN, "good");
        assert_eq!(t.progress(2, &BTreeMap::new()).longest, 1);
        assert_eq!(t.days[&1].good, MIN + LASTS);
    }

    #[test]
    fn streaks_skip_days_away_from_the_desk() {
        let mut t = Tally::default();
        // A full day at the desk on days 1, 2, 3 and 6. Days 4 and 5 are a weekend.
        for day in [1, 2, 3, 6] {
            for n in 0..150 {
                t.add(day, day * 1440 * MIN + n * MIN, "good");
            }
        }
        let made = |days: &[i64]| days.iter().map(|d| (*d, GOAL)).collect();
        let streak = |days: &[i64]| t.progress(7, &made(days)).streak;
        assert_eq!(streak(&[2, 3, 6]), 3);
        assert_eq!(streak(&[2, 3, 6, 7]), 4);
        assert_eq!(streak(&[1, 2, 6]), 1, "missed day 3");
        assert_eq!(streak(&[1, 2, 3]), 0, "missed day 6");
    }
}
