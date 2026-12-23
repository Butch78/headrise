//! Reminds you to leave the desk, and notices when you have. Being out of the picture is all the
//! camera can tell, so fetching a coffee is a walk as well.

/// After this long at the desk without a real break.
const DUE: u64 = 60 * 60;
/// Away this long is a walk.
const ENOUGH: u64 = 5 * 60;
/// Away much longer than this is going home, not a walk.
const HOME: u64 = 3 * 60 * 60;
/// When to ask again: nobody answered, "In 10 minutes", and "Not now".
const AGAIN: u64 = 20 * 60;
const LATER: u64 = 10 * 60;
/// No other break this close to a walk.
pub const CLEAR: u64 = 5 * 60;
const RETRY: u64 = 60;
/// Looks are about a minute apart, so you left at most this long before the first empty one.
const LOOK: u64 = 2 * 60;

/// Times are seconds on the monitor's own clock.
#[derive(Default)]
pub struct Walks {
    /// Whether to remind you at all.
    pub on: bool,
    /// When you came to the desk, and when you were last there.
    here: Option<(u64, u64)>,
    /// When you left. Only set once the camera has seen the empty desk: a pause leaves a gap too.
    left: Option<u64>,
    not_before: u64,
}

impl Walks {
    /// After every look. Back from a walk, it says how many seconds that took.
    pub fn looked(&mut self, now: u64, there: bool) -> Option<u64> {
        if !there {
            if let (None, Some((_, last))) = (self.left, self.here) {
                self.left = Some(last.max(now.saturating_sub(LOOK)));
            }
            return None;
        }
        let away = self.left.take().map(|t| now - t).filter(|s| *s >= ENOUGH);
        let since = match self.here {
            Some((since, last)) if away.is_none() && now - last < ENOUGH => since,
            _ => {
                self.not_before = 0;
                now
            }
        };
        self.here = Some((since, now));
        away.filter(|s| *s < HOME)
    }

    /// When the next reminder comes if you stay.
    pub fn next(&self, now: u64) -> Option<u64> {
        let (since, last) = self.here?;
        (self.on && now - last < ENOUGH).then(|| (since + DUE).max(self.not_before).max(now))
    }

    pub fn due(&self, now: u64) -> bool {
        self.next(now) == Some(now)
    }

    /// Far enough from the next walk for another break.
    pub fn leaves_room(&self, now: u64) -> bool {
        self.next(now).is_none_or(|t| t - now >= CLEAR)
    }

    /// Minutes at the desk.
    pub fn minutes(&self, now: u64) -> u64 {
        self.here.map_or(0, |(since, _)| (now - since) / 60)
    }

    pub fn shown(&mut self, now: u64) {
        self.not_before = now + AGAIN;
    }
    pub fn later(&mut self, now: u64) {
        self.not_before = now + LATER;
    }
    pub fn skip(&mut self, now: u64) {
        self.not_before = now + DUE;
    }
    pub fn missed(&mut self, now: u64) {
        self.not_before = now + RETRY;
    }
    /// Another break was just shown.
    pub fn after_a_break(&mut self, now: u64) {
        self.not_before = self.not_before.max(now + CLEAR);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sit(w: &mut Walks, from: u64, to: u64) {
        for t in (from..=to).step_by(60) {
            assert_eq!(w.looked(t, true), None, "at {t}");
        }
    }
    fn leave(w: &mut Walks, from: u64, to: u64) {
        for t in (from..=to).step_by(60) {
            assert_eq!(w.looked(t, false), None);
        }
    }
    fn new() -> Walks {
        Walks {
            on: true,
            ..Walks::default()
        }
    }

    #[test]
    fn an_hour_brings_one_and_leaving_resets_it() {
        let mut w = new();
        sit(&mut w, 0, 3240);
        assert!(!w.due(3240) && w.leaves_room(3240));
        sit(&mut w, 3300, 3360);
        assert!(!w.leaves_room(3360) && !w.due(3360));
        sit(&mut w, 3420, 3600);
        assert!(w.due(3600));
        assert_eq!(w.minutes(3600), 60);
        w.shown(3600);
        leave(&mut w, 3660, 3960);
        assert_eq!(w.looked(4020, true), Some(420));
        assert_eq!(w.next(4020), Some(4020 + DUE));
    }

    #[test]
    fn a_short_one_does_not_count() {
        let mut w = new();
        sit(&mut w, 0, 3600);
        w.shown(3600);
        leave(&mut w, 3660, 3780);
        assert_eq!(w.looked(3840, true), None);
        assert_eq!(w.next(3840), Some(3600 + AGAIN), "asks again");
        w.later(3840);
        assert_eq!(w.next(3840), Some(3840 + LATER));
        w.skip(3840);
        assert_eq!(w.next(3840), Some(3840 + DUE));
    }

    #[test]
    fn a_gap_nobody_saw_is_not_a_walk() {
        let mut w = new();
        sit(&mut w, 0, 1200);
        // Paused for twenty minutes.
        assert_eq!(w.looked(2400, true), None);
        assert_eq!(w.next(2400), Some(2400 + DUE));
        // Paused again, and away when it goes on: only what was seen counts.
        leave(&mut w, 6000, 6060);
        assert_eq!(w.looked(6120, true), None);
        // Overnight.
        leave(&mut w, 6180, 6180 + HOME);
        assert_eq!(w.looked(6240 + HOME, true), None);
    }

    #[test]
    fn switched_off_it_stays_out_of_the_way() {
        let mut w = Walks::default();
        sit(&mut w, 0, 7200);
        assert!(!w.due(7200) && w.leaves_room(7200));
        leave(&mut w, 7260, 7560);
        assert!(w.looked(7620, true).is_some(), "still counted");
    }
}
