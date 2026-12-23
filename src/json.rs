//! What the QML side reads. Debug quoting is valid JSON here: every string is our own plain ASCII.
use headrise_core::coach::Say;
use headrise_core::desktop::Status;
use headrise_core::progress::{Progress, GOAL};
use std::process;
use std::time::{SystemTime, UNIX_EPOCH};

/// The fields of an object, without its braces. -1 stands for not known.
fn progress(p: &Progress) -> String {
    let n = |v: Option<u32>| v.map_or(-1, i64::from);
    let week: Vec<String> = p.week.iter().map(|d| n(*d).to_string()).collect();
    format!(
        "\"upright\":{},\"usual\":{},\"week\":[{}],\"longest\":{},\"best\":{},\"breaks\":{},\"goal\":{GOAL},\"streak\":{},\"walks\":{}",
        n(p.upright),
        n(p.usual),
        week.join(","),
        p.longest,
        n(p.best),
        p.breaks,
        p.streak,
        p.walks
    )
}

/// For the bar icon.
pub fn status(s: &Status) -> String {
    // Times of day, so the bar can count down by itself. 0 means none.
    let clock = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let at = |seconds: Option<u64>| seconds.map_or(0, |s| clock + s);
    format!(
        "{{\"state\":{:?},\"stance\":{:?},\"advice\":{:?},\"learned\":{},\"learnOf\":{},\"stretchAt\":{},\"walkAt\":{},\"eyes\":{},\"walksOn\":{},{},\"pid\":{}}}\n",
        s.state,
        s.stance,
        s.advice,
        s.learned,
        s.learn_of,
        at(s.stretch_in),
        at(s.walk_in),
        s.eyes,
        s.walks,
        progress(&s.progress),
        process::id()
    )
}

/// For the card.
pub fn say(said: &Say) -> String {
    match said {
        Say::Summary {
            camera,
            over,
            praise,
            progress: p,
        } => format!(
            "{{\"camera\":{camera},\"over\":{over},\"praise\":{praise:?},{}}}",
            progress(p)
        ),
        Say::Clock => "{\"guided\":true}".into(),
        Say::Live(s) => format!(
            "{{\"live\":true,\"seen\":{},\"pose\":{:.3},\"good\":{},\"right\":{},\"tip\":{:?},\"progress\":{:.3},\"left\":{},\"times\":{},\"done\":{}}}",
            s.seen, s.pose, s.good, s.right, s.tip, s.progress, s.left, s.times, s.done
        ),
    }
}
