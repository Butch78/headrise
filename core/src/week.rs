//! This week at a glance, for the desktop background: what you did on each day, and what is planned.
use crate::calendar::Occasion;
use crate::game::Deeds;
use crate::history::{now, History, Value};
use crate::progress::{Tally, GOAL};

const DAY: i64 = 24 * 60;
/// So many German answers in a day are as good as a lesson.
const LESSON: u32 = 20;
/// The number that history gives to the first day of 1970.
const EPOCH: i64 = 2_440_588;

/// One habit, in percent for each day from Monday. None where there is nothing to say yet.
#[derive(Debug, PartialEq)]
pub struct Habit {
    pub name: &'static str,
    pub days: [Option<u32>; 7],
}

/// Times are minutes into its day.
#[derive(Debug, PartialEq)]
pub struct Plan {
    pub tomorrow: bool,
    pub whole: bool,
    pub start: i64,
    pub end: i64,
    pub title: String,
}

#[derive(Debug, PartialEq)]
pub struct Week {
    /// 0 is Monday.
    pub today: usize,
    pub habits: Vec<Habit>,
    /// None until a calendar has been read.
    pub plans: Option<Vec<Plan>>,
}

impl History {
    /// Whether the background shows your week.
    pub fn background(&self) -> Result<bool, String> {
        let sql = "SELECT 1 FROM settings WHERE name = 'background'";
        Ok(self.db.run(sql, &[])?.is_some())
    }

    /// Turning it off also forgets what was planned.
    pub fn set_background(&self, on: bool) -> Result<(), String> {
        self.db.script(if on {
            "INSERT OR REPLACE INTO settings VALUES ('background', 1)"
        } else {
            "DELETE FROM settings WHERE name IN ('background', 'planned'); DELETE FROM agenda"
        })
    }

    pub(crate) fn plan_ahead(&self, plans: &[Occasion]) -> Result<(), String> {
        self.db.script("BEGIN IMMEDIATE; DELETE FROM agenda")?;
        let add = |o: &Occasion| {
            let values = [
                Value::Int(o.start),
                Value::Int(o.ends),
                Value::Int(o.whole.into()),
                Value::Text(&o.title),
            ];
            self.db
                .run("INSERT INTO agenda VALUES (?, ?, ?, ?)", &values)
        };
        let done = plans.iter().try_for_each(|o| add(o).map(|_| ()));
        self.db.script(match done {
            Ok(()) => "INSERT OR REPLACE INTO settings VALUES ('planned', 1); COMMIT",
            Err(_) => "ROLLBACK",
        })?;
        done
    }

    /// `app` is whether you have the app in the browser, where food, German and reading are noted.
    pub fn week(&self, app: bool) -> Result<Week, String> {
        let mut tally = Tally::default();
        self.progress(&mut tally)?;
        let deeds = self.deeds()?;
        let today = (now() / 60_000 + self.utc_offset()?).div_euclid(DAY);
        let number = today + EPOCH;
        // Days are numbered so that Mondays divide by seven.
        let monday = number - number.rem_euclid(7);
        let habit = |name, count: &dyn Fn(i64, Deeds) -> Option<u32>| Habit {
            name,
            days: std::array::from_fn(|n| {
                let day = monday + n as i64;
                let done = deeds.get(&day).copied().unwrap_or_default();
                (day <= number).then(|| count(day, done)).flatten()
            }),
        };
        let done = |yes: bool| Some(if yes { 100 } else { 0 });
        let mut habits = vec![
            habit("upright", &|day, _| tally.upright(day)),
            habit("breaks", &|_, d| Some((100 * d.breaks / GOAL).min(100))),
            habit("walk", &|_, d| done(d.walks > 0)),
            habit("gym", &|_, d| done(d.gym)),
        ];
        // The rest only for those who use it, or can begin with a click.
        let used = |sql: &str| Ok::<_, String>(self.db.run(sql, &[])?.is_some());
        if app || used("SELECT 1 FROM food_days LIMIT 1")? {
            habits.push(habit("protein", &|_, d| {
                Some(if d.protein {
                    100
                } else {
                    50 * u32::from(d.food)
                })
            }));
        }
        if used("SELECT 1 FROM health LIMIT 1")? {
            habits.push(habit("steps", &|_, d| done(d.steps)));
        }
        if app || used("SELECT 1 FROM settings WHERE name = 'german_hour' UNION ALL SELECT 1 FROM german UNION ALL SELECT 1 FROM answers LIMIT 1")? {
            habits.push(habit("german", &|_, d| {
                Some(if d.german || d.homework {
                    100
                } else {
                    (100 * d.answers / LESSON).min(100)
                })
            }));
        }
        if app || used("SELECT 1 FROM reading LIMIT 1")? {
            habits.push(habit("reading", &|_, d| done(d.reading)));
        }
        let plans = if used("SELECT 1 FROM settings WHERE name = 'planned'")? {
            Some(self.plans(today)?)
        } else {
            None
        };
        Ok(Week {
            today: (number - monday) as usize,
            habits,
            plans,
        })
    }

    /// What touches today or tomorrow. A day trip or a holiday is there on each of its days.
    fn plans(&self, today: i64) -> Result<Vec<Plan>, String> {
        let mut plans = Vec::new();
        for tomorrow in [false, true] {
            let from = (today + i64::from(tomorrow)) * DAY;
            self.db.each(
                "SELECT start, ends, whole, title FROM agenda
                 WHERE start < ?1 + 1440 AND (ends > ?1 OR start = ?1) ORDER BY whole DESC, start, title",
                &[Value::Int(from)],
                |row| {
                    let number = |n| row(n).and_then(|t| t.parse::<i64>().ok()).unwrap_or(0);
                    let (start, end) = ((number(0) - from).max(0), (number(1) - from).min(DAY));
                    plans.push(Plan {
                        tomorrow,
                        whole: number(2) == 1 || (start == 0 && end == DAY),
                        start,
                        end,
                        title: row(3).unwrap_or_default(),
                    });
                },
            )?;
        }
        Ok(plans)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::history::scratch;

    #[test]
    fn shows_the_week_so_far() {
        let h = scratch();
        let week = h.week(false).unwrap();
        assert_eq!(week.habits.len(), 4);
        assert_eq!(week.plans, None);
        h.db.script(
            "INSERT INTO food_days VALUES (date('now', 'localtime'), 90, 100);
             INSERT INTO german VALUES (date('now', 'localtime'), 1, 0);",
        )
        .unwrap();
        for stretch in ["neckTilt", "chinTuck"] {
            h.stretch("a", stretch, None, None).unwrap();
        }
        let week = h.week(false).unwrap();
        let on = |name: &str| week.habits.iter().find(|h| h.name == name).unwrap().days;
        let today = week.today;
        assert_eq!(on("breaks")[today], Some(25));
        assert_eq!(on("protein")[today], Some(50));
        assert_eq!(on("german")[today], Some(100));
        h.db.script("UPDATE german SET done = 0").unwrap();
        for _ in 0..5 {
            h.german_answer("the head", true).unwrap();
        }
        let german = h.week(false).unwrap().habits.pop().unwrap();
        assert_eq!((german.name, german.days[today]), ("german", Some(25)));
        h.db.script("INSERT INTO reading VALUES (date('now', 'localtime'), 12, 0)")
            .unwrap();
        let reading = h.week(false).unwrap().habits.pop().unwrap();
        assert_eq!((reading.name, reading.days[today]), ("reading", Some(100)));
        assert_eq!(on("gym")[today], Some(0));
        assert_eq!(on("upright")[today], None, "too little to go by");
        assert!(on("gym")[today + 1..].iter().all(Option::is_none));
        assert!(on("gym")[..today].iter().all(|d| *d == Some(0)));
    }

    #[test]
    fn keeps_plans_only_while_they_are_shown() {
        let h = scratch();
        let today = (now() / 60_000 + h.utc_offset().unwrap()).div_euclid(DAY);
        let (y, m, d) = crate::calendar::date(today);
        let calendar = format!(
            "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:a\nSUMMARY:Dentist\nDTSTART:{y}{m:02}{d:02}T140000\nDTEND:{y}{m:02}{d:02}T150000\nEND:VEVENT\nBEGIN:VEVENT\nUID:b\nSUMMARY:Trash\nDTSTART:20260101\nRRULE:FREQ=DAILY\nEND:VEVENT\nEND:VCALENDAR"
        );
        crate::calendar::read(&calendar, &h).unwrap();
        assert_eq!(h.week(false).unwrap().plans, None);
        h.set_background(true).unwrap();
        crate::calendar::read(&calendar, &h).unwrap();
        let plans = h.week(false).unwrap().plans.unwrap();
        let short: Vec<_> = plans
            .iter()
            .map(|p| (p.tomorrow, p.whole, p.start, p.title.as_str()))
            .collect();
        assert_eq!(
            short,
            [
                (false, true, 0, "Trash"),
                (false, false, 840, "Dentist"),
                (true, true, 0, "Trash")
            ]
        );
        h.set_background(false).unwrap();
        assert_eq!(h.week(false).unwrap().plans, None);
        assert_eq!(
            h.db.run("SELECT count(*) FROM agenda", &[])
                .unwrap()
                .as_deref(),
            Some("0")
        );
    }
}
