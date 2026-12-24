//! The gym: nSuns 5/3/1 LP, the weights for your next session, and what you have done.
//!
//! Every weight is a share of a training max, which starts at 90% of what you could lift once. The
//! sets and the shares are the published ones. How the second lift of a day relates to a main lift
//! differs between versions; the ones here are on the careful side.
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

/// The set that decides whether the training max goes up: as many as you can with 95%.
const TOP: usize = 2;

struct Workout {
    id: &'static str,
    main: Lift,
    sets: Sets,
    second: &'static str,
    /// The main lift that the second one is reckoned from, and its share of that training max.
    from: (Lift, f32),
    second_sets: Sets,
    /// Left out of the four-day version.
    fifth: bool,
}

const WORKOUTS: [Workout; 5] = [
    Workout {
        id: "volume",
        main: Lift::Bench,
        sets: VOLUME,
        second: "Overhead press",
        from: (Lift::Press, 1.0),
        second_sets: SECOND,
        fifth: false,
    },
    Workout {
        id: "squat",
        main: Lift::Squat,
        sets: HEAVY,
        second: "Sumo deadlift",
        from: (Lift::Deadlift, 0.9),
        second_sets: SECOND_LEGS,
        fifth: false,
    },
    Workout {
        id: "press",
        main: Lift::Press,
        sets: HEAVY,
        second: "Incline bench press",
        from: (Lift::Bench, 0.8),
        second_sets: SECOND,
        fifth: true,
    },
    Workout {
        id: "deadlift",
        main: Lift::Deadlift,
        sets: HEAVY_DEADLIFT,
        second: "Front squat",
        from: (Lift::Squat, 0.8),
        second_sets: SECOND_LEGS,
        fifth: false,
    },
    Workout {
        id: "bench",
        main: Lift::Bench,
        sets: HEAVY_BENCH,
        second: "Close-grip bench press",
        from: (Lift::Bench, 0.85),
        second_sets: SECOND,
        fifth: false,
    },
];

impl Workout {
    /// The bench is trained twice a week, and only the heavy day has a set that decides.
    fn decides(&self) -> bool {
        self.id != "volume"
    }

    fn after(id: Option<String>, days: u32) -> &'static Workout {
        let last = id.and_then(|id| WORKOUTS.iter().position(|w| w.id == id));
        let from = last.map_or(0, |n| n + 1);
        (0..WORKOUTS.len())
            .map(|n| &WORKOUTS[(from + n) % WORKOUTS.len()])
            .find(|w| days >= 5 || !w.fifth)
            .unwrap_or(&WORKOUTS[0])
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
    pub exercises: [Exercise; 2],
    /// The weight of the set whose repeats decide, if this workout has one.
    pub top: Option<f32>,
}

fn plan(workout: &Workout, days: u32, maxes: [f32; 4]) -> Plan {
    let max = |lift: Lift| maxes[lift as usize];
    let sets = |sets: Sets, max: f32, main: bool| -> Vec<Set> {
        let set = |(n, (percent, reps)): (usize, &(u32, u32))| Set {
            kg: on_the_bar(max * *percent as f32 / 100.0),
            reps: *reps,
            or_more: main && (n + 1 == sets.len() || (n == TOP && workout.decides())),
        };
        sets.iter().enumerate().map(set).collect()
    };
    let main = sets(workout.sets, max(workout.main), true);
    let (from, share) = workout.from;
    Plan {
        days,
        maxes,
        top: workout.decides().then(|| main[TOP].kg),
        exercises: [
            Exercise {
                name: workout.main.name(),
                sets: main,
            },
            Exercise {
                name: workout.second,
                sets: sets(workout.second_sets, max(from) * share, false),
            },
        ],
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
        let raise = workout.main.raise(reps);
        if !workout.decides() || raise == 0.0 {
            return Ok(None);
        }
        self.write_max(at, workout.main, plan.maxes[workout.main as usize] + raise)?;
        Ok(Some((workout.main, raise)))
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
            assert_eq!((w.sets.len(), w.second_sets.len()), (9, 8));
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
        for days in [4, 5] {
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
                    let [a, b] = &p.exercises;
                    cases.push(format!(
                        "{{\"last\":{},\"days\":{days},\"maxes\":{m:?},\"workout\":{:?},\"top\":{},\"names\":[{:?},{:?}],\"sets\":[[{}],[{}]]}}",
                        last.map_or("null".into(), |l| format!("{l:?}")),
                        workout.id,
                        p.top.map_or("null".into(), |t| t.to_string()),
                        a.name,
                        b.name,
                        sets(a),
                        sets(b),
                    ));
                }
            }
        }
        let raise = |w: &Workout| {
            let up = |r| if w.decides() { w.main.raise(r) } else { 0.0 };
            format!("{:?}:{:?}", w.id, (0..9).map(up).collect::<Vec<_>>())
        };
        let raises: Vec<String> = WORKOUTS.iter().map(raise).collect();
        let said = format!(
            "{{\"raises\":{{{}}},\"plans\":[\n{}\n]}}\n",
            raises.join(","),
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
        let round = |days, first: &str| {
            let mut ids = vec![first.to_string()];
            for _ in 0..days {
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
