//! Finds gym sessions in a calendar file (iCalendar). Only when they took place is kept.
use crate::history::{now, History};
use std::collections::HashSet;

/// Titles with one of these words count.
const WORDS: [&str; 2] = ["gym", "nsuns"];
const DAY: i64 = 24 * 60;
/// How far back to look, in minutes. Older sessions were read before, or came before Headrise.
const LOOK_BACK: i64 = 14 * DAY;

/// Days since 1970.
fn day_number(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let in_era = year - era * 400;
    let in_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    era * 146_097 + in_era * 365 + in_era / 4 - in_era / 100 + in_year - 719_468
}

/// Reads 20260115, 20260115T170000 or 20260115T160000Z as local minutes since 1970, and whether it
/// is a whole day. A time with a zone is taken as local: that is the zone you live in.
fn when(text: &str, offset: i64) -> Option<(i64, bool)> {
    let number = |from: usize, to: usize| text.get(from..to)?.parse::<i64>().ok();
    let (month, day) = (number(4, 6)?, number(6, 8)?);
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let days = day_number(number(0, 4)?, month, day);
    if text.len() == 8 {
        return Some((days * DAY, true));
    }
    let minutes = days * DAY + number(9, 11)? * 60 + number(11, 13)?;
    Some((
        minutes + if text.ends_with('Z') { offset } else { 0 },
        false,
    ))
}

#[derive(Default)]
struct Event {
    uid: String,
    gym: bool,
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

/// Splits "NAME;PARAMETERS:VALUE". A colon inside quotes belongs to a parameter.
fn split(line: &str) -> Option<(&str, &str)> {
    let mut quoted = false;
    let colon = line.find(|c| {
        quoted ^= c == '"';
        c == ':' && !quoted
    })?;
    let name = line[..colon].split(';').next()?;
    Some((name, &line[colon + 1..]))
}

fn events(text: &str, offset: i64) -> Vec<Event> {
    // Long lines are folded: the next one begins with a space.
    let text = text
        .replace("\r\n", "\n")
        .replace("\n ", "")
        .replace("\n\t", "");
    let mut found = Vec::new();
    let mut event: Option<Event> = None;
    // An alarm inside an event has fields with the same names.
    let mut inside = 0;
    for (name, value) in text.lines().filter_map(split) {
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
            "SUMMARY" => e.gym = is_gym(value),
            "STATUS" => e.cancelled = value == "CANCELLED",
            "DTSTART" => e.start = when(value, offset),
            "DTEND" => e.end = when(value, offset).map(|w| w.0),
            "RRULE" => e.rule = Some(value.into()),
            "RECURRENCE-ID" => e.instead_of = when(value, offset).map(|w| w.0),
            "EXDATE" => {
                let dates = value.split(',').filter_map(|d| when(d, offset));
                e.except.extend(dates.map(|w| w.0));
            }
            _ => {}
        }
    }
    found
}

/// When a repeating event takes place, up to `last`. Knows events that repeat by day or by week.
fn repeats(rule: &str, start: i64, last: i64, offset: i64) -> Vec<i64> {
    let part = |name: &str| {
        rule.split(';')
            .find_map(|p| p.strip_prefix(name)?.strip_prefix('='))
    };
    let number = |name: &str| part(name).and_then(|n| n.parse::<i64>().ok());
    let every = number("INTERVAL").unwrap_or(1).max(1);
    let until = part("UNTIL").and_then(|u| when(u, offset));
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
    let on = |day: i64| match part("FREQ") {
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

#[derive(Debug, PartialEq)]
struct Session {
    event: String,
    /// Local minutes since 1970.
    start: i64,
}

/// Sessions that ended in the last two weeks. `now` is in local minutes, `offset` from UTC.
fn sessions(text: &str, now: i64, offset: i64) -> Vec<Session> {
    let events = events(text, offset);
    let replaced: HashSet<(&str, i64)> = events
        .iter()
        .filter_map(|e| Some((e.uid.as_str(), e.instead_of?)))
        .collect();
    let mut found = Vec::new();
    for e in events.iter().filter(|e| e.gym && !e.cancelled) {
        let Some((start, whole)) = e.start else {
            continue;
        };
        let lasts = e
            .end
            .map_or(if whole { DAY } else { 60 }, |end| end - start);
        let mut add = |id: String, start: i64| {
            if (now - LOOK_BACK..=now).contains(&(start + lasts)) {
                // Noon is safely on the right day.
                let start = if whole { start + DAY / 2 } else { start };
                found.push(Session { event: id, start });
            }
        };
        match (&e.rule, e.instead_of) {
            (Some(rule), None) => {
                for t in repeats(rule, start, now, offset) {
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

/// Takes in a calendar. Returns how many sessions are new.
pub fn read(text: &str, history: &History) -> Result<usize, String> {
    if !text.trim_start().starts_with("BEGIN:VCALENDAR") {
        return Err("that is not a calendar".into());
    }
    let offset = history.utc_offset()?;
    let mut new = 0;
    for s in sessions(text, now() / 60_000 + offset, offset) {
        let at = (s.start - offset) * 60_000;
        new += usize::from(history.gym_from_calendar(&s.event, at)?);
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
        let found = sessions(&calendar(events), now, 60);
        let day = |t: i64| t.div_euclid(DAY) - TODAY / DAY + 15;
        found
            .iter()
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
            [(13, 12, 0)]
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
}
