//! The gym: nSuns 5/3/1 LP, the weights for your next session, and what you have done.
//!
//! Every weight is a share of a training max, which starts at 90% of what you could lift once. The
//! sets and the shares are the published ones. How the second lift of a day relates to a main lift
//! differs between versions; the ones here are on the careful side. The version for a cut is our own.
use crate::history::{day, now, History, Value};
use crate::os::random;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Lift {
    Bench,
    Squat,
    Deadlift,
    Press,
}

pub const LIFTS: [Lift; 4] = [Lift::Bench, Lift::Squat, Lift::Deadlift, Lift::Press];

impl Lift {
    pub fn id(self) -> &'static str {
        match self {
            Lift::Bench => "bench",
            Lift::Squat => "squat",
            Lift::Deadlift => "deadlift",
            Lift::Press => "press",
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Lift::Bench => "Bench press",
            Lift::Squat => "Squat",
            Lift::Deadlift => "Deadlift",
            Lift::Press => "Overhead press",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        LIFTS.into_iter().find(|l| l.id() == id)
    }

    /// How much the training max goes up after this many repeats with 95% of it, in kg.
    fn raise(self, reps: u32) -> f32 {
        let legs = matches!(self, Lift::Squat | Lift::Deadlift);
        match reps {
            0..=1 => 0.0,
            2..=3 => 2.5,
            4..=5 if !legs => 2.5,
            _ => 5.0,
        }
    }
}

/// Percent of the training max, and repeats. The last set of a main lift is always "or more".
type Sets = &'static [(u32, u32)];

const VOLUME: Sets = &[
    (65, 8),
    (75, 6),
    (85, 4),
    (85, 4),
    (85, 4),
    (80, 5),
    (75, 6),
    (70, 7),
    (65, 8),
];
const HEAVY: Sets = &[
    (75, 5),
    (85, 3),
    (95, 1),
    (90, 3),
    (85, 3),
    (80, 3),
    (75, 5),
    (70, 5),
    (65, 5),
];
const HEAVY_DEADLIFT: Sets = &[
    (75, 5),
    (85, 3),
    (95, 1),
    (90, 3),
    (85, 3),
    (80, 3),
    (75, 3),
    (70, 3),
    (65, 3),
];
const HEAVY_BENCH: Sets = &[
    (75, 5),
    (85, 3),
    (95, 1),
    (90, 3),
    (85, 5),
    (80, 3),
    (75, 5),
    (70, 3),
    (65, 5),
];
const SECOND: Sets = &[
    (50, 6),
    (60, 5),
    (70, 3),
    (70, 5),
    (70, 7),
    (70, 4),
    (70, 6),
    (70, 8),
];
const SECOND_LEGS: Sets = &[
    (50, 5),
    (60, 5),
    (70, 3),
    (70, 5),
    (70, 7),
    (70, 4),
    (70, 6),
    (70, 8),
];

// While you eat less: fewer heavy sets, none close to your limit, and the week starts with the incline.
const CUT_HEAVY: Sets = &[(70, 5), (80, 5), (90, 5), (80, 6), (80, 6), (75, 8)];
const CUT_DEADLIFT: Sets = &[(60, 5), (70, 5), (75, 5), (75, 5)];
const CUT_INCLINE: Sets = &[(70, 8), (80, 6), (85, 6), (85, 6), (80, 8)];
const CUT_ROMANIAN: Sets = &[(50, 8), (55, 8), (55, 8)];

/// The set that decides whether the training max goes up: as many as you can with 95%, or 90% in a cut.
const TOP: usize = 2;

struct Part {
    name: &'static str,
    /// The main lift that this one is reckoned from, and its share of that training max.
    of: (Lift, f32),
    sets: Sets,
}

/// Smaller work without a training max: the weight is the one you can do that many repeats with.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Extra {
    pub name: &'static str,
    pub sets: u32,
    pub reps: &'static str,
    /// What is counted, such as repeats or seconds.
    pub unit: &'static str,
}

struct Workout {
    id: &'static str,
    /// The first one is what the day is about.
    parts: &'static [Part],
    extras: &'static [Extra],
}

const fn part(name: &'static str, lift: Lift, share: f32, sets: Sets) -> Part {
    Part {
        name,
        of: (lift, share),
        sets,
    }
}

const fn extra(name: &'static str, sets: u32, reps: &'static str) -> Extra {
    held(name, sets, reps, "repeats")
}

const fn held(name: &'static str, sets: u32, reps: &'static str, unit: &'static str) -> Extra {
    Extra {
        name,
        sets,
        reps,
        unit,
    }
}

static WORKOUTS: [Workout; 5] = [
    Workout {
        id: "volume",
        parts: &[
            part("Bench press", Lift::Bench, 1.0, VOLUME),
            part("Overhead press", Lift::Press, 1.0, SECOND),
        ],
        extras: &[],
    },
    Workout {
        id: "squat",
        parts: &[
            part("Squat", Lift::Squat, 1.0, HEAVY),
            part("Sumo deadlift", Lift::Deadlift, 0.9, SECOND_LEGS),
        ],
        extras: &[],
    },
    // Left out of the four-day version.
    Workout {
        id: "press",
        parts: &[
            part("Overhead press", Lift::Press, 1.0, HEAVY),
            part("Incline bench press", Lift::Bench, 0.8, SECOND),
        ],
        extras: &[],
    },
    Workout {
        id: "deadlift",
        parts: &[
            part("Deadlift", Lift::Deadlift, 1.0, HEAVY_DEADLIFT),
            part("Front squat", Lift::Squat, 0.8, SECOND_LEGS),
        ],
        extras: &[],
    },
    Workout {
        id: "bench",
        parts: &[
            part("Bench press", Lift::Bench, 1.0, HEAVY_BENCH),
            part("Close-grip bench press", Lift::Bench, 0.85, SECOND),
        ],
        extras: &[],
    },
];

/// Four sessions, and the deadlift last, so that it is the one that slides in a busy week.
static CUT_WORKOUTS: [Workout; 4] = [
    Workout {
        id: "volume",
        parts: &[part("Incline bench press", Lift::Bench, 0.8, CUT_INCLINE)],
        extras: &[
            extra("Chest-supported row", 4, "8-10"),
            extra("Lat pulldown", 3, "10-12"),
            extra("Lateral raise", 4, "12-20"),
            extra("Triceps pushdown", 3, "10-15"),
        ],
    },
    Workout {
        id: "squat",
        parts: &[
            part("Squat", Lift::Squat, 1.0, CUT_HEAVY),
            part("Romanian deadlift", Lift::Deadlift, 1.0, CUT_ROMANIAN),
        ],
        extras: &[
            extra("Lateral raise", 3, "12-20"),
            extra("Calf raise", 3, "10-15"),
            held("Pallof press", 3, "10-12", "each side"),
        ],
    },
    Workout {
        id: "bench",
        parts: &[part("Bench press", Lift::Bench, 1.0, CUT_HEAVY)],
        extras: &[
            extra("Pull-up or pulldown", 4, "6-10"),
            extra("Seated cable row", 3, "10-12"),
            extra("Lateral raise", 4, "12-20"),
            extra("Biceps curl", 3, "8-12"),
            held("One-dumbbell carry", 2, "30-40", "m each side"),
        ],
    },
    Workout {
        id: "deadlift",
        parts: &[part("Deadlift", Lift::Deadlift, 1.0, CUT_DEADLIFT)],
        extras: &[
            extra("Leg press", 3, "10-12"),
            extra("Lateral raise", 4, "12-20"),
            extra("Incline curl", 3, "10-12"),
            extra("Overhead triceps extension", 3, "10-15"),
            held("Plank", 3, "30-45", "seconds"),
        ],
    },
];

/// What the setting for the number of days says in a cut. Older versions take it for four days.
const CUT: u32 = 0;

impl Workout {
    /// The bench is trained twice a week, and only the heavy day has a set that decides.
    /// In a cut, you raise the squat and the deadlift yourself.
    fn decides(&self, days: u32) -> bool {
        if days == CUT {
            self.id == "bench"
        } else {
            self.id != "volume"
        }
    }

    fn main(&self) -> Lift {
        self.parts[0].of.0
    }

    /// How much the training max goes up after this many repeats in the set that decides, in kg.
    fn raise(&self, reps: u32, days: u32) -> f32 {
        let lift = self.main();
        if !self.decides(days) {
            0.0
        } else if days != CUT {
            lift.raise(reps)
        } else {
            match reps {
                0..=5 => 0.0,
                _ => 2.5,
            }
        }
    }

    fn after(id: Option<String>, days: u32) -> &'static Workout {
        let all: &'static [Workout] = if days == CUT {
            &CUT_WORKOUTS
        } else {
            &WORKOUTS
        };
        let last = id.and_then(|id| all.iter().position(|w| w.id == id));
        let from = last.map_or(0, |n| n + 1);
        (0..all.len())
            .map(|n| &all[(from + n) % all.len()])
            .find(|w| days == CUT || days >= 5 || w.id != "press")
            .unwrap_or(&all[0])
    }
}

/// What the smallest pair of plates allows, and never less than the bar.
fn on_the_bar(kg: f32) -> f32 {
    ((kg / 2.5).round() * 2.5).max(20.0)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Set {
    pub kg: f32,
    pub reps: u32,
    /// As many as you can do well, at least `reps`.
    pub or_more: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Exercise {
    pub name: &'static str,
    pub sets: Vec<Set>,
}

/// Where you are in the programme.
#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
    pub days: u32,
    /// Training maxes in kg, in the order of `LIFTS`.
    pub maxes: [f32; 4],
    pub exercises: Vec<Exercise>,
    pub extras: &'static [Extra],
    /// The weight of the set whose repeats decide, if this workout has one.
    pub top: Option<f32>,
}

fn plan(workout: &'static Workout, days: u32, maxes: [f32; 4]) -> Plan {
    let exercise = |(p, part): (usize, &Part)| {
        let (lift, share) = part.of;
        let max = maxes[lift as usize] * share;
        let set = |(n, (percent, reps)): (usize, &(u32, u32))| Set {
            kg: on_the_bar(max * *percent as f32 / 100.0),
            reps: *reps,
            // In a cut only the set that decides is open-ended.
            or_more: p == 0
                && ((days != CUT && n + 1 == part.sets.len())
                    || (n == TOP && workout.decides(days))),
        };
        Exercise {
            name: part.name,
            sets: part.sets.iter().enumerate().map(set).collect(),
        }
    };
    let exercises: Vec<Exercise> = workout.parts.iter().enumerate().map(exercise).collect();
    Plan {
        days,
        maxes,
        top: workout.decides(days).then(|| exercises[0].sets[TOP].kg),
        exercises,
        extras: workout.extras,
    }
}

/// Weights that a person can have on a bar. Anything else is a slip.
fn sensible(kg: f32) -> Result<f32, String> {
    if (20.0..=500.0).contains(&kg) {
        Ok(kg)
    } else {
        Err("a weight has to be between 20 and 500 kg".into())
    }
}

/// Sessions a week to aim for, until you say otherwise.
const GOAL: u32 = 2;

impl History {
    fn setting(&self, name: &str) -> Result<Option<u32>, String> {
        let sql = "SELECT value FROM settings WHERE name = ?";
        let value = self.db.run(sql, &[Value::Text(name)])?;
        Ok(value.and_then(|v| v.parse().ok()))
    }

    fn set(&self, name: &str, value: u32) -> Result<(), String> {
        let sql = "INSERT OR REPLACE INTO settings VALUES (?, ?)";
        let value = Value::Int(i64::from(value));
        self.db.run(sql, &[Value::Text(name), value])?;
        let sql = "INSERT OR REPLACE INTO changed VALUES (?, ?)";
        self.db
            .run(sql, &[Value::Text(name), Value::Int(now())])
            .map(|_| ())
    }

    pub fn gym_goal(&self) -> Result<u32, String> {
        Ok(self.setting("gym_goal")?.unwrap_or(GOAL))
    }

    pub fn set_gym_goal(&self, sessions: u32) -> Result<(), String> {
        if !(1..=7).contains(&sessions) {
            return Err("the goal has to be 1 to 7 sessions a week".into());
        }
        self.set("gym_goal", sessions)
    }

    fn training_max(&self, lift: Lift) -> Result<Option<f32>, String> {
        let sql = "SELECT max FROM lifts WHERE lift = ? ORDER BY at DESC, rowid DESC LIMIT 1";
        let max = self.db.run(sql, &[Value::Text(lift.id())])?;
        Ok(max.and_then(|m| m.parse().ok()))
    }

    fn write_max(&self, at: i64, lift: Lift, kg: f32) -> Result<(), String> {
        let values = [Value::Int(at), Value::Text(lift.id()), Value::Real(kg)];
        self.db
            .run("INSERT INTO lifts VALUES (?, ?, ?)", &values)
            .map(|_| ())
    }

    pub fn set_training_max(&self, lift: Lift, kg: f32) -> Result<(), String> {
        self.write_max(now(), lift, sensible(kg)?)
    }

    /// Begins the programme. `once` is what you could lift once, in the order of `LIFTS`.
    pub fn start_plan(&self, days: u32, once: [f32; 4]) -> Result<(), String> {
        if !(4..=5).contains(&days) {
            return Err("the programme has 4 or 5 days".into());
        }
        for kg in once {
            sensible(kg)?;
        }
        self.set("gym_days", days)?;
        let at = now();
        for (lift, kg) in LIFTS.into_iter().zip(once) {
            self.write_max(at, lift, on_the_bar(0.9 * kg))?;
        }
        Ok(())
    }

    /// Switches between the lighter version for a cut and the four full days. The weights stay.
    pub fn set_cut(&self, cut: bool) -> Result<(), String> {
        self.plan()?.ok_or("the programme has not begun")?;
        self.set("gym_days", if cut { CUT } else { 4 })
    }

    fn next_workout(&self, days: u32) -> Result<&'static Workout, String> {
        let sql = "SELECT workout FROM gym WHERE workout IS NOT NULL ORDER BY at DESC LIMIT 1";
        Ok(Workout::after(self.db.run(sql, &[])?, days))
    }

    /// The next session. None before the programme has begun.
    pub fn plan(&self) -> Result<Option<Plan>, String> {
        let Some(days) = self.setting("gym_days")? else {
            return Ok(None);
        };
        let mut maxes = [0.0; 4];
        for lift in LIFTS {
            match self.training_max(lift)? {
                Some(kg) => maxes[lift as usize] = kg,
                None => return Ok(None),
            }
        }
        Ok(Some(plan(self.next_workout(days)?, days, maxes)))
    }

    fn write_session(
        &self,
        at: i64,
        source: &str,
        workout: Option<(&str, u32)>,
    ) -> Result<(), String> {
        let id = random(16)?;
        self.db
            .run(
                "INSERT INTO gym (id, device, at, source, workout, reps) VALUES (?, ?, ?, ?, ?, ?)",
                &[
                    Value::Text(&id),
                    Value::Text(&self.device),
                    Value::Int(at),
                    Value::Text(source),
                    workout.map_or(Value::Null, |w| Value::Text(w.0)),
                    workout.map_or(Value::Null, |w| Value::Int(i64::from(w.1))),
                ],
            )
            .map(|_| ())
    }

    /// The planned session is done, with this many repeats in the set that decides.
    /// Returns the lift that goes up and by how much.
    pub fn finish_workout(&self, reps: u32) -> Result<Option<(Lift, f32)>, String> {
        let plan = self.plan()?.ok_or("the programme has not begun")?;
        let workout = self.next_workout(plan.days)?;
        let at = now();
        self.write_session(at, "plan", Some((workout.id, reps)))?;
        let raise = workout.raise(reps, plan.days);
        if raise == 0.0 {
            return Ok(None);
        }
        let lift = workout.main();
        self.write_max(at, lift, plan.maxes[lift as usize] + raise)?;
        Ok(Some((lift, raise)))
    }

    /// A session of your own.
    pub fn went_to_the_gym(&self) -> Result<(), String> {
        self.write_session(now(), "own", None)
    }

    /// Takes back the last session you noted here, and the weight that went up with it.
    pub fn undo_session(&self) -> Result<(), String> {
        let last = "SELECT at FROM gym WHERE source <> 'calendar' ORDER BY at DESC LIMIT 1";
        let at = self.db.run(last, &[])?.and_then(|t| t.parse().ok());
        let at = Value::Int(at.ok_or("there is no session to take back")?);
        self.db.script("BEGIN")?;
        let done = self
            .db
            .run("INSERT OR IGNORE INTO undone VALUES (?)", &[at])
            .and_then(|_| self.db.run("DELETE FROM lifts WHERE at = ?", &[at]))
            .and_then(|_| {
                self.db.run(
                    "DELETE FROM gym WHERE at = ? AND source <> 'calendar'",
                    &[at],
                )
            });
        self.db
            .script(if done.is_ok() { "COMMIT" } else { "ROLLBACK" })?;
        done.map(|_| ())
    }

    /// A session from the calendar. `event` stays the same when the event moves. True if it is new.
    pub fn gym_from_calendar(&self, event: &str, at: i64) -> Result<bool, String> {
        let sql = "SELECT count(*) FROM gym WHERE event = ?";
        let known = self.db.run(sql, &[Value::Text(event)])?;
        if known.as_deref() != Some("0") {
            let sql = "UPDATE gym SET at = ? WHERE event = ?";
            self.db.run(sql, &[Value::Int(at), Value::Text(event)])?;
            return Ok(false);
        }
        let id = random(16)?;
        self.db.run(
            "INSERT INTO gym (id, device, at, source, event) VALUES (?, ?, ?, 'calendar', ?)",
            &[
                Value::Text(&id),
                Value::Text(&self.device),
                Value::Int(at),
                Value::Text(event),
            ],
        )?;
        Ok(true)
    }

    /// The number of each day with a session. Two on one day are one, wherever they were noted.
    pub(crate) fn gym_days(&self) -> Result<Vec<i64>, String> {
        let mut days = Vec::new();
        let sql = format!("SELECT DISTINCT {} FROM gym", day("at / 1000, 'unixepoch'"));
        self.db.each(&sql, &[], |row| {
            days.extend(row(0).and_then(|d| d.parse::<i64>().ok()));
        })?;
        Ok(days)
    }

    pub(crate) fn lifted(&self) -> Result<bool, String> {
        let sql = "SELECT count(*) FROM gym JOIN lifts USING (at) WHERE gym.source = 'plan'";
        Ok(self.db.run(sql, &[])?.is_some_and(|n| n != "0"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::history::scratch;

    fn kg(e: &Exercise) -> Vec<f32> {
        e.sets.iter().map(|s| s.kg).collect()
    }

    #[test]
    fn weights_and_repeats_of_a_heavy_day() {
        let p = plan(&WORKOUTS[1], 4, [80.0, 100.0, 140.0, 50.0]);
        assert_eq!(
            kg(&p.exercises[0]),
            [75.0, 85.0, 95.0, 90.0, 85.0, 80.0, 75.0, 70.0, 65.0]
        );
        let more: Vec<usize> = (0..9).filter(|n| p.exercises[0].sets[*n].or_more).collect();
        assert_eq!(more, [2, 8]);
        assert_eq!(p.top, Some(95.0));
        // 90% of 140 is 126, and half of that rounds to what plates can do.
        assert_eq!(kg(&p.exercises[1])[..3], [62.5, 75.0, 87.5]);
        assert!(p.exercises[1].sets.iter().all(|s| !s.or_more));
        for w in &WORKOUTS {
            assert_eq!((w.parts[0].sets.len(), w.parts[1].sets.len()), (9, 8));
        }
        let light = plan(&WORKOUTS[0], 4, [20.0; 4]);
        assert!(kg(&light.exercises[0]).iter().all(|k| *k == 20.0));
        assert_eq!(light.top, None);
    }

    /// The app in the browser reckons for itself. sync/test/nsuns.json is what both have to say.
    /// After a change here, write it anew: NSUNS=write cargo test -p headrise-core the_app
    #[test]
    fn the_app_in_the_browser_agrees() {
        let mut cases = Vec::new();
        for days in [4, 5, CUT] {
            for last in [None]
                .into_iter()
                .chain(WORKOUTS.iter().map(|w| Some(w.id)))
            {
                for m in [
                    [20.0, 20.0, 20.0, 20.0],
                    [62.5, 87.5, 102.5, 42.5],
                    [81.3, 118.7, 151.1, 53.9],
                    [97.5, 142.5, 177.5, 62.5],
                    [125.0, 200.0, 250.0, 75.0],
                ] {
                    let workout = Workout::after(last.map(String::from), days);
                    let p = plan(workout, days, m);
                    let sets = |e: &Exercise| {
                        let set = |s: &Set| format!("[{},{},{}]", s.kg, s.reps, s.or_more);
                        e.sets.iter().map(set).collect::<Vec<_>>().join(",")
                    };
                    let names: Vec<&str> = p.exercises.iter().map(|e| e.name).collect();
                    let all: Vec<String> = p
                        .exercises
                        .iter()
                        .map(|e| format!("[{}]", sets(e)))
                        .collect();
                    let extra =
                        |e: &Extra| format!("[{:?},{},{:?},{:?}]", e.name, e.sets, e.reps, e.unit);
                    let extras: Vec<String> = p.extras.iter().map(extra).collect();
                    cases.push(format!(
                        "{{\"last\":{},\"days\":{days},\"maxes\":{m:?},\"workout\":{:?},\"top\":{},\"names\":{names:?},\"sets\":[{}],\"extras\":[{}]}}",
                        last.map_or("null".into(), |l| format!("{l:?}")),
                        workout.id,
                        p.top.map_or("null".into(), |t| t.to_string()),
                        all.join(","),
                        extras.join(","),
                    ));
                }
            }
        }
        let raises = |all: &[Workout], days| {
            let raise = |w: &Workout| {
                let up = |r| w.raise(r, days);
                format!("{:?}:{:?}", w.id, (0..9).map(up).collect::<Vec<_>>())
            };
            all.iter().map(raise).collect::<Vec<_>>().join(",")
        };
        let said = format!(
            "{{\"raises\":{{{}}},\"cutRaises\":{{{}}},\"plans\":[\n{}\n]}}\n",
            raises(&WORKOUTS, 4),
            raises(&CUT_WORKOUTS, CUT),
            cases.join(",\n")
        );
        let file = concat!(env!("CARGO_MANIFEST_DIR"), "/../sync/test/nsuns.json");
        if std::env::var_os("NSUNS").is_some() {
            std::fs::write(file, &said).unwrap();
        }
        assert!(
            std::fs::read_to_string(file).unwrap() == said,
            "write it anew"
        );
    }

    #[test]
    fn days_follow_each_other() {
        let round = |days: u32, first: &str| {
            let mut ids = vec![first.to_string()];
            for _ in 0..days.max(4) {
                ids.push(Workout::after(ids.last().cloned(), days).id.into());
            }
            ids.join(" ")
        };
        assert_eq!(round(4, "volume"), "volume squat deadlift bench volume");
        assert_eq!(
            round(5, "volume"),
            "volume squat press deadlift bench volume"
        );
        assert_eq!(Workout::after(None, 4).id, "volume");
        assert_eq!(round(CUT, "volume"), "volume squat bench deadlift volume");
        // Whoever comes from the five-day version begins anew.
        assert_eq!(Workout::after(Some("press".into()), CUT).id, "volume");
    }

    #[test]
    fn a_cut_keeps_the_weights_and_raises_them_later() {
        let h = scratch();
        assert!(h.set_cut(true).is_err());
        h.start_plan(4, [100.0, 120.0, 150.0, 60.0]).unwrap();
        h.set_cut(true).unwrap();
        let p = h.plan().unwrap().unwrap();
        assert_eq!(p.maxes, [90.0, 107.5, 135.0, 55.0]);
        assert_eq!(p.exercises[0].name, "Incline bench press");
        assert!(p.exercises[0].sets.iter().all(|s| !s.or_more));
        assert_eq!(h.finish_workout(0).unwrap(), None);
        // However many repeats, the squat waits for you.
        for (reps, up) in [(12, None), (7, Some((Lift::Bench, 2.5)))] {
            std::thread::sleep(std::time::Duration::from_millis(3));
            assert_eq!(h.finish_workout(reps).unwrap(), up);
        }
        h.set_cut(false).unwrap();
        let p = h.plan().unwrap().unwrap();
        assert_eq!((p.days, p.maxes[0]), (4, 92.5));
    }

    #[test]
    fn a_cut_has_enough_for_what_it_is_about() {
        let sets = |name: &str| -> u32 {
            let extras = CUT_WORKOUTS.iter().flat_map(|w| w.extras);
            extras.filter(|e| e.name == name).map(|e| e.sets).sum()
        };
        assert!((12..=16).contains(&sets("Lateral raise")));
    }

    #[test]
    fn a_good_top_set_raises_the_weight_and_undo_takes_it_back() {
        let h = scratch();
        assert_eq!(h.plan().unwrap(), None);
        assert!(h.finish_workout(3).is_err());
        assert!(h.start_plan(4, [100.0, 120.0, 5.0, 60.0]).is_err());
        assert_eq!(h.plan().unwrap(), None, "nothing is half written");
        h.start_plan(4, [100.0, 120.0, 150.0, 60.0]).unwrap();
        let maxes = || h.plan().unwrap().unwrap().maxes;
        assert_eq!(maxes(), [90.0, 107.5, 135.0, 55.0]);
        // The volume day never decides.
        assert_eq!(h.finish_workout(12).unwrap(), None);
        std::thread::sleep(std::time::Duration::from_millis(3));
        assert_eq!(h.finish_workout(4).unwrap(), Some((Lift::Squat, 5.0)));
        assert_eq!(maxes()[1], 112.5);
        assert!(h.lifted().unwrap());
        assert_eq!(h.plan().unwrap().unwrap().exercises[0].name, "Deadlift");
        h.undo_session().unwrap();
        assert_eq!(maxes()[1], 107.5);
        assert_eq!(h.plan().unwrap().unwrap().exercises[0].name, "Squat");
        assert_eq!(h.finish_workout(1).unwrap(), None);
    }

    #[test]
    fn one_day_is_one_session() {
        let h = scratch();
        h.went_to_the_gym().unwrap();
        assert!(h.gym_from_calendar("a", now()).unwrap());
        assert!(!h.gym_from_calendar("a", now()).unwrap());
        assert_eq!(h.gym_days().unwrap().len(), 1);
        assert!(h.gym_from_calendar("b", now() - 3 * 86_400_000).unwrap());
        assert_eq!(h.gym_days().unwrap().len(), 2);
    }
}
