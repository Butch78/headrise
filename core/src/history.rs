//! Keeps the result of each check in a small SQLite file, so there is something to look back on.
//! Rows carry the device and a random id, so histories from several devices can be put together.
use crate::game::Deeds;
use crate::monitor::Glance;
use crate::os::{c_path, host_name, kept, private_file, random};
use crate::posture::Reading;
use crate::progress::{Progress, Tally};
use crate::technique::Quality;
use std::collections::BTreeMap;
use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::fs;
use std::path::Path;
use std::ptr::{null, null_mut};
use std::time::{SystemTime, UNIX_EPOCH};

const TABLES: &str = include_str!("history.sql");

type Column = extern "C" fn(*mut c_void);

#[link(name = "sqlite3")]
extern "C" {
    fn sqlite3_open_v2(
        path: *const c_char,
        db: *mut *mut c_void,
        flags: c_int,
        vfs: *const c_char,
    ) -> c_int;
    fn sqlite3_close(db: *mut c_void) -> c_int;
    fn sqlite3_busy_timeout(db: *mut c_void, ms: c_int) -> c_int;
    fn sqlite3_errmsg(db: *mut c_void) -> *const c_char;
    fn sqlite3_exec(
        db: *mut c_void,
        sql: *const c_char,
        each: *const c_void,
        with: *mut c_void,
        err: *mut *mut c_char,
    ) -> c_int;
    fn sqlite3_prepare_v2(
        db: *mut c_void,
        sql: *const c_char,
        len: c_int,
        out: *mut *mut c_void,
        rest: *mut *const c_char,
    ) -> c_int;
    fn sqlite3_bind_text(
        q: *mut c_void,
        n: c_int,
        text: *const c_char,
        len: c_int,
        free: Option<Column>,
    ) -> c_int;
    fn sqlite3_bind_int64(q: *mut c_void, n: c_int, value: i64) -> c_int;
    fn sqlite3_bind_double(q: *mut c_void, n: c_int, value: f64) -> c_int;
    fn sqlite3_step(q: *mut c_void) -> c_int;
    fn sqlite3_column_text(q: *mut c_void, n: c_int) -> *const c_char;
    fn sqlite3_finalize(q: *mut c_void) -> c_int;
}

const ROW: c_int = 100;
const DONE: c_int = 101;
/// To read and write, made if it is not there. Other files can be added by address.
const OPEN: c_int = 0x02 | 0x04 | 0x40;

#[derive(Clone, Copy)]
pub(crate) enum Value<'a> {
    Text(&'a str),
    Int(i64),
    Real(f32),
    Null,
}

pub(crate) struct Db(*mut c_void);

impl Drop for Db {
    fn drop(&mut self) {
        unsafe { sqlite3_close(self.0) };
    }
}

impl Db {
    fn open(path: &Path) -> Result<Self, String> {
        let name = c_path(path)?;
        let mut db = Self(null_mut());
        let ok = unsafe { sqlite3_open_v2(name.as_ptr(), &mut db.0, OPEN, null()) } == 0;
        if !ok {
            return Err(db.error());
        }
        unsafe { sqlite3_busy_timeout(db.0, 2000) };
        Ok(db)
    }

    fn error(&self) -> String {
        let text = unsafe { CStr::from_ptr(sqlite3_errmsg(self.0)) };
        text.to_string_lossy().into_owned()
    }

    pub(crate) fn script(&self, sql: &str) -> Result<(), String> {
        let sql = CString::new(sql).map_err(|e| e.to_string())?;
        match unsafe { sqlite3_exec(self.0, sql.as_ptr(), null(), null_mut(), null_mut()) } {
            0 => Ok(()),
            _ => Err(self.error()),
        }
    }

    /// Runs one statement. Returns the first column of its first row, if it has one.
    pub(crate) fn run(&self, sql: &str, values: &[Value]) -> Result<Option<String>, String> {
        let mut first = None;
        self.each(sql, values, |row| {
            first.get_or_insert_with(|| row(0));
        })?;
        Ok(first.flatten())
    }

    /// Runs one statement and hands over each row, as a way to read its columns.
    pub(crate) fn each(
        &self,
        sql: &str,
        values: &[Value],
        mut take: impl FnMut(&dyn Fn(c_int) -> Option<String>),
    ) -> Result<(), String> {
        let sql = CString::new(sql).map_err(|e| e.to_string())?;
        let mut q = null_mut();
        // SAFETY: the texts in `values` outlive the statement, which is finalized below.
        unsafe {
            if sqlite3_prepare_v2(self.0, sql.as_ptr(), -1, &mut q, null_mut()) != 0 {
                return Err(self.error());
            }
            for (n, value) in (1..).zip(values) {
                match value {
                    Value::Text(s) => {
                        sqlite3_bind_text(q, n, s.as_ptr().cast(), s.len() as c_int, None)
                    }
                    Value::Int(i) => sqlite3_bind_int64(q, n, *i),
                    Value::Real(r) => sqlite3_bind_double(q, n, f64::from(*r)),
                    Value::Null => 0,
                };
            }
            let column = |n: c_int| {
                let text = sqlite3_column_text(q, n);
                (!text.is_null()).then(|| CStr::from_ptr(text).to_string_lossy().into_owned())
            };
            let result = loop {
                match sqlite3_step(q) {
                    ROW => take(&column),
                    DONE => break Ok(()),
                    _ => break Err(self.error()),
                }
            };
            sqlite3_finalize(q);
            result
        }
    }
}

/// SQL for the number of the local day. Julian days begin at noon, hence the half.
pub(crate) fn day(time: &str) -> String {
    format!("CAST(julianday({time}, 'localtime') + 0.5 AS INTEGER)")
}

pub(crate) fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

fn numbers(r: Option<&Reading>) -> [Value<'static>; 6] {
    match r {
        Some(r) => [r.eye_y, r.neck, r.head, r.width, r.tilt, r.offset].map(Value::Real),
        None => [const { Value::Null }; 6],
    }
}

pub struct History {
    pub(crate) db: Db,
    pub(crate) device: String,
    last: String,
}

impl History {
    pub fn open() -> Result<Self, String> {
        let path = kept("history.db")?;
        Self::at(&path).map_err(|e| format!("{}: {e}", path.display()))
    }

    fn at(path: &Path) -> Result<Self, String> {
        if let Some(folder) = path.parent() {
            fs::create_dir_all(folder).map_err(|e| e.to_string())?;
        }
        // When you are at your desk is nobody else's business. SQLite copies this to its side files.
        private_file(path)?;
        Self::with(Db::open(path)?)
    }

    fn with(db: Db) -> Result<Self, String> {
        db.script(TABLES)?;
        let device = match db.run("SELECT name FROM device", &[])? {
            Some(name) => name,
            None => {
                // Many machines share a host name, so add something of our own.
                let name = format!("{}-{}", host_name(), random(3)?);
                db.run("INSERT INTO device VALUES (?)", &[Value::Text(&name)])?;
                name
            }
        };
        Ok(Self {
            db,
            device,
            last: String::new(),
        })
    }

    /// The posture that checks are compared with from now on.
    pub fn posture(&self, start: &Reading) -> Result<(), String> {
        let [a, b, c, d, e, f] = numbers(Some(start));
        let sql = "INSERT INTO postures VALUES (?, ?, ?, ?, ?, ?, ?)";
        self.db
            .run(sql, &[Value::Int(now()), a, b, c, d, e, f])
            .map(|_| ())
    }

    /// One finished stretch. `confirmed` is None where there was nothing for the camera to judge.
    pub fn stretch(
        &self,
        visit: &str,
        name: &str,
        confirmed: Option<bool>,
        quality: Option<Quality>,
    ) -> Result<(), String> {
        let real = |v: Option<f32>| v.map_or(Value::Null, Value::Real);
        self.db
            .run(
                "INSERT INTO stretches VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                &[
                    Value::Text(&random(16)?),
                    Value::Text(&self.device),
                    Value::Text(visit),
                    Value::Int(now()),
                    Value::Text(name),
                    confirmed.map_or(Value::Null, |c| Value::Int(i64::from(c))),
                    real(quality.and_then(|q| q.uneven)),
                    real(quality.and_then(|q| q.wobble)),
                ],
            )
            .map(|_| ())
    }

    /// Your usual quality for a stretch, from up to ten times before this break. None before the third.
    pub fn usual(&self, name: &str, visit: &str) -> Result<Option<Quality>, String> {
        let mut usual = None;
        self.db.each(
            "SELECT count(*), avg(uneven), avg(wobble) FROM (SELECT uneven, wobble FROM stretches
             WHERE stretch = ? AND visit <> ? AND confirmed = 1 ORDER BY at DESC LIMIT 10)",
            &[Value::Text(name), Value::Text(visit)],
            |row| {
                let number = |n| row(n).and_then(|t| t.parse::<f32>().ok());
                if number(0) >= Some(3.0) {
                    usual = Some(Quality {
                        uneven: number(1),
                        wobble: number(2),
                    });
                }
            },
        )?;
        Ok(usual)
    }

    /// Brings the tally up to date and says how you are doing.
    pub fn progress(&self, tally: &mut Tally) -> Result<Progress, String> {
        let number = |t: Option<String>| t.and_then(|t| t.parse::<i64>().ok()).unwrap_or(0);
        self.db.each(
            &format!(
                "SELECT {}, at, state FROM checks WHERE at > ? ORDER BY at",
                day("at / 1000, 'unixepoch'")
            ),
            &[Value::Int(tally.newest())],
            |row| tally.add(number(row(0)), number(row(1)), &row(2).unwrap_or_default()),
        )?;
        let deeds = self.deeds()?;
        let today = number(self.db.run(&format!("SELECT {}", day("'now'")), &[])?);
        let mut progress = tally.progress(today, &deeds, self.lifted()?);
        progress.game.gym_goal = self.gym_goal()?;
        Ok(progress)
    }

    /// What you did, by the number of the day.
    pub(crate) fn deeds(&self) -> Result<BTreeMap<i64, Deeds>, String> {
        let number = |t: Option<String>| t.and_then(|t| t.parse::<i64>().ok()).unwrap_or(0);
        let mut deeds: BTreeMap<i64, Deeds> = BTreeMap::new();
        // A break counts with two stretches done. One the camera should have seen but did not is left out.
        self.db.each(
            &format!(
                "SELECT day, count(*) FROM (SELECT min({}) AS day FROM stretches
                 WHERE confirmed IS NOT 0 GROUP BY visit HAVING count(*) >= 2) GROUP BY day",
                day("at / 1000, 'unixepoch'")
            ),
            &[],
            |row| deeds.entry(number(row(0))).or_default().breaks = number(row(1)) as u32,
        )?;
        self.db.each(
            &format!(
                "SELECT {} AS day, stretch, count(*) FROM stretches
                 WHERE confirmed IS NOT 0 GROUP BY day, stretch",
                day("at / 1000, 'unixepoch'")
            ),
            &[],
            |row| {
                let deeds = deeds.entry(number(row(0))).or_default();
                match row(1).as_deref() {
                    Some("walk") => deeds.walks = number(row(2)) as u32,
                    Some("lookAway") => deeds.eyes = number(row(2)) as u32,
                    _ => deeds.kinds += 1,
                }
            },
        )?;
        for day in self.gym_days()? {
            deeds.entry(day).or_default().gym = true;
        }
        // The day is a date where you were, so it needs no time zone.
        self.db.each(
            "SELECT CAST(julianday(day) + 0.5 AS INTEGER), goal IS NOT NULL AND protein >= goal FROM food_days",
            &[],
            |row| {
                let deeds = deeds.entry(number(row(0))).or_default();
                deeds.food = true;
                deeds.protein = number(row(1)) == 1;
            },
        )?;
        // A walk that the watch recorded is often one that the camera noticed too, so they are not added up.
        self.db.each(
            "SELECT CAST(julianday(day) + 0.5 AS INTEGER), walks, goal > 0 AND steps >= goal FROM health",
            &[],
            |row| {
                let deeds = deeds.entry(number(row(0))).or_default();
                deeds.walks = deeds.walks.max(number(row(1)) as u32);
                deeds.steps = number(row(2)) == 1;
            },
        )?;
        self.db.each(
            "SELECT CAST(julianday(day) + 0.5 AS INTEGER), done, homework > 0 FROM german",
            &[],
            |row| {
                let deeds = deeds.entry(number(row(0))).or_default();
                deeds.german = number(row(1)) == 1;
                deeds.homework = number(row(2)) == 1;
            },
        )?;
        self.db.each(
            "SELECT CAST(julianday(day) + 0.5 AS INTEGER), pages > 0, finished FROM reading",
            &[],
            |row| {
                let deeds = deeds.entry(number(row(0))).or_default();
                deeds.reading = number(row(1)) == 1;
                deeds.books = number(row(2)) as u32;
            },
        )?;
        self.db.each(
            &format!(
                "SELECT {} AS day, count(*) FROM answers GROUP BY day",
                day("at / 1000, 'unixepoch'")
            ),
            &[],
            |row| deeds.entry(number(row(0))).or_default().answers = number(row(1)) as u32,
        )?;
        Ok(deeds)
    }

    /// Minutes that local time is ahead of UTC.
    pub(crate) fn utc_offset(&self) -> Result<i64, String> {
        let sql = "SELECT (unixepoch('now', 'localtime') - unixepoch('now')) / 60";
        Ok(self
            .db
            .run(sql, &[])?
            .and_then(|m| m.parse().ok())
            .unwrap_or(0))
    }

    /// Being away is written once, not every minute until you are back.
    pub fn check(&mut self, state: &str, why: &[&str], glance: &Glance) -> Result<(), String> {
        let reading = match glance {
            Glance::Seen(r) => Some(r),
            _ => None,
        };
        if reading.is_none() && self.last == state {
            return Ok(());
        }
        let (id, why) = (random(16)?, why.join(", "));
        let [a, b, c, d, e, f] = numbers(reading);
        self.db.run(
            "INSERT INTO checks (id, device, at, state, why, eye_y, neck, head, width, tilt, offset)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            &[
                Value::Text(&id),
                Value::Text(&self.device),
                Value::Int(now()),
                Value::Text(state),
                Value::Text(&why),
                a,
                b,
                c,
                d,
                e,
                f,
            ],
        )?;
        self.last = state.to_string();
        Ok(())
    }
}

/// An empty history that is gone when the test ends.
#[cfg(test)]
pub(crate) fn scratch() -> History {
    History::with(Db::open(Path::new(":memory:")).unwrap()).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_checks_and_the_device_name() {
        let folder = std::env::temp_dir().join(format!("headrise-{}", random(4).unwrap()));
        let path = folder.join("history.db");
        let r = Reading::from_line("0.5 0.2 0.05 0.3 1.5 0.01").unwrap();
        let mut h = History::at(&path).unwrap();
        h.posture(&r).unwrap();
        h.check("good", &[], &Glance::Seen(r)).unwrap();
        h.check("good", &[], &Glance::Seen(r)).unwrap();
        h.check("slipped", &["it's low", "leaning"], &Glance::Seen(r))
            .unwrap();
        for _ in 0..3 {
            h.check("away", &[], &Glance::Away).unwrap();
        }
        h.check("no-camera", &[], &Glance::NoCamera).unwrap();
        let one = |h: &History, sql: &str| h.db.run(sql, &[]).unwrap().unwrap_or_default();
        assert_eq!(
            one(&h, "SELECT group_concat(state) FROM checks"),
            "good,good,slipped,away,no-camera"
        );
        assert_eq!(
            one(&h, "SELECT why FROM checks WHERE state = 'slipped'"),
            "it's low, leaning"
        );
        assert_eq!(one(&h, "SELECT tilt FROM checks LIMIT 1"), "1.5");
        assert_eq!(
            one(
                &h,
                "SELECT count(*) FROM checks WHERE tilt IS NULL AND sent = 0"
            ),
            "2"
        );
        let q = |uneven| {
            Some(Quality {
                uneven: Some(uneven),
                wobble: None,
            })
        };
        for (visit, name, confirmed) in [
            ("a", "neckTilt", Some(true)),
            ("a", "chinTuck", None),
            ("b", "neckTilt", Some(true)),
            ("b", "reachUp", Some(false)),
            ("c", "neckTilt", Some(true)),
        ] {
            h.stretch(visit, name, confirmed, q(2.0)).unwrap();
        }
        let p = h.progress(&mut Tally::default()).unwrap();
        let points = |h: &History| h.progress(&mut Tally::default()).unwrap().game.points;
        let before = points(&h);
        h.db.script("INSERT INTO food_days VALUES (date('now', 'localtime'), 90, 100)")
            .unwrap();
        assert_eq!(points(&h), before + 10);
        h.db.script("UPDATE food_days SET protein = 100").unwrap();
        assert_eq!(points(&h), before + 40);
        h.stretch("walk", "walk", None, None).unwrap();
        let walked = points(&h);
        h.db.script(
            "INSERT INTO health (day, steps, goal, walks) VALUES (date('now', 'localtime'), 7999, 8000, 1)",
        )
        .unwrap();
        assert_eq!(points(&h), walked, "the same walk, seen twice");
        h.db.script("UPDATE health SET steps = 8000").unwrap();
        assert_eq!(points(&h), walked + 20);
        h.db.script("INSERT INTO german VALUES (date('now', 'localtime'), 0, 2)")
            .unwrap();
        assert_eq!(points(&h), walked + 20 + 20);
        h.db.script("UPDATE german SET done = 1").unwrap();
        assert_eq!(points(&h), walked + 20 + 40);
        for right in [true, false, true, true, false] {
            h.german_answer("the head", right).unwrap();
        }
        assert_eq!(points(&h), walked + 20 + 40 + 5);
        let before_reading = points(&h);
        h.db.script("INSERT INTO reading VALUES (date('now', 'localtime'), 12, 0)")
            .unwrap();
        assert_eq!(points(&h), before_reading + 10);
        h.db.script("UPDATE reading SET finished = 1").unwrap();
        assert_eq!(points(&h), before_reading + 110);
        assert_eq!(
            (p.breaks, p.streak),
            (1, 0),
            "only the first has two that count"
        );
        assert_eq!(h.usual("neckTilt", "c").unwrap(), None);
        assert_eq!(h.usual("neckTilt", "d").unwrap(), q(2.0));
        let device = h.device.clone();
        drop(h);
        let again = History::at(&path).unwrap();
        assert_eq!(again.device, device);
        assert_eq!(one(&again, "SELECT count(*) FROM checks"), "5");
        fs::remove_dir_all(folder).unwrap();
    }
}
