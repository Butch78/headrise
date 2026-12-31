//! Finds gym sessions in a calendar file (iCalendar), and what is planned for the coming week. Of a
//! session only the time is kept. Plans are kept only while the background shows them.
use crate::history::{now, History};
use crate::os::{ahead_at, from_zone};
use std::collections::HashSet;

/// Titles with one of these words count.
const WORDS: [&str; 2] = ["gym", "nsuns"];
const DAY: i64 = 24 * 60;
/// How far back to look, in minutes. Older sessions were read before, or came before Headrise.
const LOOK_BACK: i64 = 14 * DAY;
/// How far ahead to keep plans, so there is something to show without a connection.
const LOOK_AHEAD: i64 = 8 * DAY;
/// Longer titles are cut.
const TITLE: usize = 120;

/// Minutes that local time is ahead of UTC, for a moment in UTC.
type Here<'a> = &'a dyn Fn(i64) -> i64;

/// Days since 1970.
fn day_number(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let in_era = year - era * 400;
    let in_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    era * 146_097 + in_era * 365 + in_era / 4 - in_era / 100 + in_year - 719_468
}

/// The year, month and day of a day since 1970.
pub(crate) fn date(day: i64) -> (i64, i64, i64) {
    let days = day + 719_468;
    let era = days.div_euclid(146_097);
    let in_era = days.rem_euclid(146_097);
    let year = (in_era - in_era / 1460 + in_era / 36_524 - in_era / 146_096) / 365;
    let in_year = in_era - (365 * year + year / 4 - year / 100);
    let month = (5 * in_year + 2) / 153;
    let day = in_year - (153 * month + 2) / 5 + 1;
    let month = if month < 10 { month + 3 } else { month - 9 };
    (year + era * 400 + i64::from(month <= 2), month, day)
}

/// Reads 20260115, 20260115T170000 or 20260115T160000Z as local minutes since 1970, and whether it
/// is a whole day. A time in a zone that this computer does not know is taken as local.
fn when(text: &str, zone: Option<&str>, here: Here) -> Option<(i64, bool)> {
    let number = |from: usize, to: usize| text.get(from..to)?.parse::<i64>().ok();
    let (month, day) = (number(4, 6)?, number(6, 8)?);
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let year = number(0, 4)?;
    let days = day_number(year, month, day);
    if text.len() == 8 {
        return Some((days * DAY, true));
    }
    let (hour, minute) = (number(9, 11)?, number(11, 13)?);
    let minutes = days * DAY + hour * 60 + minute;
    let utc = if text.ends_with('Z') {
        Some(minutes)
    } else {
        zone.and_then(|zone| from_zone(zone, [year, month, day, hour, minute]))
    };
    Some((utc.map_or(minutes, |utc| utc + here(utc)), false))
}

#[derive(Default)]
struct Event {
    uid: String,
    title: String,
    cancelled: bool,
    start: Option<(i64, bool)>,
    end: Option<i64>,
    rule: Option<String>,
    except: Vec<i64>,
    /// This stands in for one date of a repeating event.
    instead_of: Option<i64>,
}

fn is_gym(title: &str) -> bool {
    title
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .any(|word| WORDS.contains(&word))
}

/// Commas, semicolons and line ends are written with a backslash.
fn plain(text: &str) -> String {
    let mut title = String::new();
    let mut letters = text.chars();
    while let Some(c) = letters.next() {
        title.push(match c {
            '\\' => match letters.next() {
                Some('n' | 'N') | None => ' ',
                Some(c) => c,
            },
            c if c.is_control() => ' ',
            c => c,
        });
    }
    title.trim().chars().take(TITLE).collect()
}

/// Splits "NAME;PARAMETERS:VALUE" into the name, the time zone if there is one, and the value. A colon
/// inside quotes belongs to a parameter.
fn split(line: &str) -> Option<(&str, Option<&str>, &str)> {
    let mut quoted = false;
    let colon = line.find(|c| {
        quoted ^= c == '"';
        c == ':' && !quoted
    })?;
    let mut parts = line[..colon].split(';');
    let name = parts.next()?;
    let zone = parts.find_map(|p| p.strip_prefix("TZID="));
    Some((name, zone.map(|z| z.trim_matches('"')), &line[colon + 1..]))
}

fn events(text: &str, here: Here) -> Vec<Event> {
    // Long lines are folded: the next one begins with a space.
    let text = text
        .replace("\r\n", "\n")
        .replace("\n ", "")
        .replace("\n\t", "");
    let mut found = Vec::new();
    let mut event: Option<Event> = None;
    // An alarm inside an event has fields with the same names.
    let mut inside = 0;
    for (name, zone, value) in text.lines().filter_map(split) {
        match (name, value) {
            ("BEGIN", "VEVENT") => event = Some(Event::default()),
            ("END", "VEVENT") => found.extend(event.take()),
            ("BEGIN", _) => inside += 1,
            ("END", _) => inside -= 1,
            _ => {}
        }
        // The calendar itself is one level.
        let Some(e) = event.as_mut().filter(|_| inside <= 1) else {
            continue;
        };
        match name {
            "UID" => e.uid = value.into(),
            "SUMMARY" => e.title = plain(value),
            "STATUS" => e.cancelled = value == "CANCELLED",
            "DTSTART" => e.start = when(value, zone, here),
            "DTEND" => e.end = when(value, zone, here).map(|w| w.0),
            "RRULE" => e.rule = Some(value.into()),
            "RECURRENCE-ID" => e.instead_of = when(value, zone, here).map(|w| w.0),
            "EXDATE" => {
                let dates = value.split(',').filter_map(|d| when(d, zone, here));
                e.except.extend(dates.map(|w| w.0));
            }
            _ => {}
        }
    }
    found
}

/// When a repeating event takes place, up to `last`.
fn repeats(rule: &str, start: i64, last: i64, here: Here) -> Vec<i64> {
    let part = |name: &str| {
        rule.split(';')
            .find_map(|p| p.strip_prefix(name)?.strip_prefix('='))
    };
    let number = |name: &str| part(name).and_then(|n| n.parse::<i64>().ok());
    let every = number("INTERVAL").unwrap_or(1).max(1);
    let until = part("UNTIL").and_then(|u| when(u, None, here));
    let until = until.map_or(last, |(t, whole)| if whole { t + DAY - 1 } else { t });
    let count = number("COUNT").map_or(usize::MAX, |n| n.max(0) as usize);

    let first = start.div_euclid(DAY);
    // 1970 began on a Thursday.
    let weekday = |day: i64| (day + 3).rem_euclid(7);
    let names = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
    let chosen = part("BYDAY");
    let fits = |day: i64| match chosen {
        Some(list) => list.split(',').any(|d| d == names[weekday(day) as usize]),
        None => part("FREQ") == Some("DAILY") || weekday(day) == weekday(first),
    };
    let monday = |day: i64| day - weekday(day);
    let begins = date(first);
    // "2TU" is the second Tuesday of the month, "-1FR" the last Friday.
    let nth = |day: i64, in_month: i64, last: i64| match chosen {
        Some(list) => list.split(',').any(|d| {
            let (nth, name) = d.split_at(d.len().saturating_sub(2));
            name == names[weekday(day) as usize]
                && match nth.parse::<i64>() {
                    Ok(n) if n < 0 => (last - in_month) / 7 + 1 == -n,
                    Ok(n) => (in_month - 1) / 7 + 1 == n,
                    Err(_) => true,
                }
        }),
        None => part("BYMONTHDAY").map_or(in_month == begins.2, |list| {
            list.split(',').any(|d| d.parse() == Ok(in_month))
        }),
    };
    let on = |day: i64| match part("FREQ") {
        Some(freq @ ("MONTHLY" | "YEARLY")) => {
            let (year, month, in_month) = date(day);
            let months = (year - begins.0) * 12 + month - begins.1;
            let every = if freq == "YEARLY" { 12 * every } else { every };
            let next = day_number(year + month / 12, month % 12 + 1, 1);
            months % every == 0 && nth(day, in_month, in_month + next - day - 1)
        }
        Some("DAILY") => (day - first) % every == 0 && fits(day),
        Some("WEEKLY") => (monday(day) - monday(first)) / 7 % every == 0 && fits(day),
        _ => day == first,
    };
    (first..=last.div_euclid(DAY))
        .filter(|day| on(*day))
        .map(|day| day * DAY + start.rem_euclid(DAY))
        .take_while(|t| *t <= until)
        .take(count)
        .collect()
}

/// One time that an event takes place, in local minutes since 1970.
#[derive(Debug, PartialEq)]
pub(crate) struct Occasion {
    id: String,
    pub(crate) title: String,
    pub(crate) start: i64,
    pub(crate) ends: i64,
    pub(crate) whole: bool,
}

/// Everything that begins by `last`.
fn occasions(text: &str, last: i64, here: Here) -> Vec<Occasion> {
    let events = events(text, here);
    let replaced: HashSet<(&str, i64)> = events
        .iter()
        .filter_map(|e| Some((e.uid.as_str(), e.instead_of?)))
        .collect();
    let mut found = Vec::new();
    for e in events.iter().filter(|e| !e.cancelled) {
        let Some((start, whole)) = e.start else {
            continue;
        };
        let lasts = e
            .end
            .map_or(if whole { DAY } else { 60 }, |end| end - start);
        let mut add = |id: String, start: i64| {
            if start <= last {
                found.push(Occasion {
                    id,
                    title: e.title.clone(),
                    start,
                    ends: start + lasts,
                    whole,
                });
            }
        };
        match (&e.rule, e.instead_of) {
            (Some(rule), None) => {
                for t in repeats(rule, start, last, here) {
                    if !e.except.contains(&t) && !replaced.contains(&(e.uid.as_str(), t)) {
                        add(format!("{}/{t}", e.uid), t);
                    }
                }
            }
            (_, Some(t)) => add(format!("{}/{t}", e.uid), start),
            (None, None) => add(e.uid.clone(), start),
        }
    }
    found
}

/// Whether this was a session that ended in the last two weeks.
fn is_session(o: &Occasion, now: i64) -> bool {
    is_gym(&o.title) && (now - LOOK_BACK..=now).contains(&o.ends)
}

/// Takes in a calendar. Returns how many sessions are new.
pub fn read(text: &str, history: &History) -> Result<usize, String> {
    if !text.trim_start().starts_with("BEGIN:VCALENDAR") {
        return Err("that is not a calendar".into());
    }
    let offset = history.utc_offset()?;
    let now = now() / 60_000 + offset;
    let today = now - now.rem_euclid(DAY);
    let mut all = occasions(text, today + LOOK_AHEAD, &ahead_at);
    let mut new = 0;
    for s in all.iter().filter(|o| is_session(o, now)) {
        // Noon is safely on the right day.
        let start = s.start + if s.whole { DAY / 2 } else { 0 };
        new += usize::from(history.gym_from_calendar(&s.id, (start - offset) * 60_000)?);
    }
    if history.background()? {
        all.retain(|o| o.ends > today || o.start >= today);
        history.plan_ahead(&all)?;
    }
    Ok(new)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Thursday 15 January 2026.
    const TODAY: i64 = 20_468 * DAY;

    fn calendar(events: &[&str]) -> String {
        let mut text = "BEGIN:VCALENDAR\r\nBEGIN:VTIMEZONE\r\nBEGIN:STANDARD\r\nDTSTART:19701025T030000\r\nRRULE:FREQ=YEARLY\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\n".to_string();
        for e in events {
            text += &format!(
                "BEGIN:VEVENT\r\n{}\r\nEND:VEVENT\r\n",
                e.replace('\n', "\r\n")
            );
        }
        text + "END:VCALENDAR\r\n"
    }

    /// Day of the month in January, hour and minute.
    fn times(events: &[&str], now: i64) -> Vec<(i64, i64, i64)> {
        let found = occasions(&calendar(events), now, &|_| 60);
        let day = |t: i64| t.div_euclid(DAY) - TODAY / DAY + 15;
        found
            .iter()
            .filter(|o| is_session(o, now))
            .map(|s| (day(s.start), s.start.rem_euclid(DAY) / 60, s.start % 60))
            .collect()
    }

    #[test]
    fn counts_days() {
        assert_eq!(day_number(1970, 1, 1), 0);
        assert_eq!(day_number(2024, 2, 29), 19_782);
        assert_eq!(day_number(2026, 1, 15) * DAY, TODAY);
    }

    #[test]
    fn finds_gym_sessions_that_are_over() {
        let evening = "UID:a\nSUMMARY:Gym with Erik\nDTSTART;TZID=\"Europe/Zurich:x\":20260115T170000\nDTEND:20260115T180000";
        assert!(times(&[evening], TODAY + 17 * 60 + 59).is_empty());
        assert_eq!(times(&[evening], TODAY + 18 * 60), [(15, 17, 0)]);
        assert!(times(&[evening], TODAY + 16 * DAY).is_empty(), "long ago");
        let now = TODAY + DAY;
        assert_eq!(
            times(&["UID:b\nSUMMARY:Morning G\n YM 🏋️\nDTSTART:20260114T233000Z\nDTEND:20260115T003000Z"], now),
            [(15, 0, 30)]
        );
        assert_eq!(
            times(
                &["UID:c\nSUMMARY:nSuns\nDTSTART;VALUE=DATE:20260113\nDTEND;VALUE=DATE:20260114"],
                now
            ),
            [(13, 0, 0)]
        );
        for no in [
            "UID:d\nSUMMARY:Gymnastics club\nDTSTART:20260114T100000",
            "UID:e\nSUMMARY:Gym\nSTATUS:CANCELLED\nDTSTART:20260114T100000",
            "UID:f\nSUMMARY:Lunch\nDTSTART:20260114T100000\nBEGIN:VALARM\nSUMMARY:gym\nEND:VALARM",
            "UID:g\nSUMMARY:Gym\nDTSTART:nonsense",
        ] {
            assert!(times(&[no], now).is_empty(), "{no}");
        }
    }

    #[test]
    fn follows_repeating_events() {
        let now = TODAY + DAY;
        let weekly = "UID:a\nSUMMARY:Gym\nDTSTART:20250901T180000\nDTEND:20250901T190000\nRRULE:FREQ=WEEKLY;BYDAY=MO,TH";
        let days =
            |events: &[&str]| -> Vec<i64> { times(events, now).iter().map(|t| t.0).collect() };
        assert_eq!(days(&[weekly]), [5, 8, 12, 15]);
        assert_eq!(days(&[&format!("{weekly};INTERVAL=2")]), [5, 8]);
        assert_eq!(days(&[&format!("{weekly};UNTIL=20260108T170000Z")]), [5, 8]);
        assert_eq!(days(&[&format!("{weekly};UNTIL=20260107")]), [5]);
        assert_eq!(days(&[&format!("{weekly};COUNT=3")]), [0; 0]);
        // Skipped on the 5th, moved from the 12th to the 13th, and turned into something else.
        let changed = [
            &format!("{weekly}\nEXDATE;TZID=Europe/Zurich:20260105T180000") as &str,
            "UID:a\nSUMMARY:Gym\nRECURRENCE-ID:20260112T180000\nDTSTART:20260113T070000",
            "UID:a\nSUMMARY:Dentist\nRECURRENCE-ID:20260115T180000\nDTSTART:20260115T180000",
        ];
        assert_eq!(days(&changed), [8, 13]);
        let daily =
            "UID:d\nSUMMARY:Gym\nDTSTART:20260111T060000\nRRULE:FREQ=DAILY;INTERVAL=2;COUNT=2";
        assert_eq!(days(&[daily]), [11, 13]);
    }

    #[test]
    fn knows_dates() {
        for day in [-1, 0, 58, 59, 19_782, 20_468, 47_540] {
            let (y, m, d) = date(day);
            assert_eq!(day_number(y, m, d), day);
        }
        assert_eq!(date(19_782), (2024, 2, 29));
    }

    #[test]
    fn finds_plans() {
        let starts = |event: &str| -> Vec<(i64, i64, i64)> {
            occasions(&calendar(&[event]), TODAY + 45 * DAY, &|_| 60)
                .iter()
                .filter(|o| o.start >= TODAY)
                .map(|o| date(o.start.div_euclid(DAY)))
                .collect()
        };
        let rule = |start: &str, rule: &str| {
            starts(&format!(
                "UID:a\nSUMMARY:x\nDTSTART:{start}\nRRULE:FREQ={rule}"
            ))
        };
        assert_eq!(rule("20200201", "YEARLY"), [(2026, 2, 1)]);
        assert_eq!(
            rule("20251220T100000", "MONTHLY"),
            [(2026, 1, 20), (2026, 2, 20)]
        );
        assert_eq!(
            rule("20251220T100000", "MONTHLY;INTERVAL=2"),
            [(2026, 2, 20)]
        );
        assert_eq!(
            rule("20251209T100000", "MONTHLY;BYDAY=2TU"),
            [(2026, 2, 10)]
        );
        assert_eq!(
            rule("20251226T100000", "MONTHLY;BYDAY=-1FR"),
            [(2026, 1, 30), (2026, 2, 27)]
        );
        let one = &occasions(
            &calendar(&["UID:a\nSUMMARY:Lunch\\, with <b>Ana</b>\\nand \"Jo\" \\\\\nDTSTART;TZID=Asia/Dubai:20260115T150000\nDTEND;TZID=Asia/Dubai:20260115T160000"]),
            TODAY + DAY,
            &|_| 60,
        )[0];
        assert_eq!(one.title, "Lunch, with <b>Ana</b> and \"Jo\" \\");
        assert_eq!((one.start, one.ends), (TODAY + 12 * 60, TODAY + 13 * 60));
        assert_eq!(from_zone("../../etc/passwd", [2026, 1, 1, 0, 0]), None);
        assert_eq!(
            from_zone("America/New_York", [2026, 7, 1, 8, 0]),
            Some(day_number(2026, 7, 1) * DAY + 12 * 60)
        );
    }
}
