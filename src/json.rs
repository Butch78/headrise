//! What the QML side reads. Debug quoting is valid JSON for our own plain ASCII. Anything that somebody
//! else wrote goes through `quote`.
use headrise_core::coach::Say;
use headrise_core::desktop::Status;
use headrise_core::game::{Game, Kind};
use headrise_core::german::Step;
use headrise_core::gym::{Plan, LIFTS};
use headrise_core::progress::{Progress, GOAL};
use headrise_core::week::Week;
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

/// Also only the fields.
fn game(g: &Game) -> String {
    let kind = match g.challenge.kind {
        Kind::Upright => "upright",
        Kind::Breaks => "breaks",
        Kind::Walks => "walks",
        Kind::Eyes => "eyes",
    };
    format!(
        "\"points\":{},\"level\":{},\"into\":{},\"levelTakes\":{},\"challenge\":\"{kind}\",\"have\":{},\"want\":{},\"badges\":{:?},\"gymWeek\":{},\"gymGoal\":{}",
        g.points,
        g.level,
        g.into,
        g.level_takes,
        g.challenge.have,
        g.challenge.want,
        g.badges,
        g.gym_week,
        g.gym_goal
    )
}

/// For the gym card. `plan` is null until the programme has begun.
pub fn gym(plan: Option<&Plan>, p: &Progress, said: &str) -> String {
    let plan = plan.map_or("null".into(), |plan| {
        let maxes: Vec<String> = LIFTS
            .iter()
            .zip(plan.maxes)
            .map(|(l, kg)| {
                format!(
                    "{{\"id\":{:?},\"name\":{:?},\"kg\":{kg}}}",
                    l.id(),
                    l.name()
                )
            })
            .collect();
        let exercises: Vec<String> = plan
            .exercises
            .iter()
            .map(|e| {
                let sets: Vec<String> = e
                    .sets
                    .iter()
                    .map(|s| format!("[{},{},{}]", s.kg, s.reps, s.or_more))
                    .collect();
                format!("{{\"name\":{:?},\"sets\":[{}]}}", e.name, sets.join(","))
            })
            .collect();
        let extras: Vec<String> = plan
            .extras
            .iter()
            .map(|e| format!("[{:?},{},{:?},{:?}]", e.name, e.sets, e.reps, e.unit))
            .collect();
        format!(
            "{{\"days\":{},\"top\":{},\"maxes\":[{}],\"exercises\":[{}],\"extras\":[{}]}}",
            plan.days,
            plan.top.map_or("null".into(), |kg| kg.to_string()),
            maxes.join(","),
            exercises.join(","),
            extras.join(",")
        )
    });
    format!("{{\"plan\":{plan},\"said\":{said:?},{}}}", game(&p.game))
}

/// For the bar icon.
pub fn status(s: &Status) -> String {
    // Times of day, so the bar can count down by itself. 0 means none.
    let clock = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let at = |seconds: Option<u64>| seconds.map_or(0, |s| clock + s);
    format!(
        "{{\"state\":{:?},\"stance\":{:?},\"advice\":{:?},\"learned\":{},\"learnOf\":{},\"stretchAt\":{},\"walkAt\":{},\"eyes\":{},\"walksOn\":{},\"germanOn\":{},{},{},\"pid\":{}}}\n",
        s.state,
        s.stance,
        s.advice,
        s.learned,
        s.learn_of,
        at(s.stretch_in),
        at(s.walk_in),
        s.eyes,
        s.walks,
        s.german,
        progress(&s.progress),
        game(&s.progress.game),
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

fn quote(text: &str) -> String {
    let mut quoted = String::from("\"");
    for c in text.chars() {
        match c {
            '"' | '\\' => quoted.extend(['\\', c]),
            c if c.is_control() => quoted.push(' '),
            c => quoted.push(c),
        }
    }
    quoted + "\""
}

/// The steps of a German break.
pub fn quiz(steps: &[Step]) -> String {
    let steps: Vec<String> = steps
        .iter()
        .map(|s| {
            let choices: Vec<String> = s.choices.iter().map(|c| quote(c)).collect();
            format!(
                "{{\"id\":{},\"topic\":{},\"teach\":{},\"ask\":{},\"means\":{},\"choices\":[{}],\"right\":{},\"solved\":{},\"rule\":{}}}",
                quote(s.id),
                quote(s.topic),
                s.teach,
                quote(&s.ask),
                quote(s.means),
                choices.join(","),
                s.right,
                quote(&s.solved),
                quote(s.rule)
            )
        })
        .collect();
    format!("{{\"steps\":[{}]}}", steps.join(","))
}

/// For the desktop background. Without a week it is off.
pub fn week(week: Option<&Week>, app: bool) -> String {
    let Some(week) = week else {
        return "{\"on\":false}\n".into();
    };
    let habits: Vec<String> = week
        .habits
        .iter()
        .map(|h| {
            let days = h.days.map(|d| d.map_or(-1, i64::from).to_string());
            format!("{{\"name\":{:?},\"days\":[{}]}}", h.name, days.join(","))
        })
        .collect();
    let plans = week.plans.as_ref().map_or("null".into(), |plans| {
        let plans: Vec<String> = plans
            .iter()
            .map(|p| {
                format!(
                    "{{\"tomorrow\":{},\"whole\":{},\"start\":{},\"end\":{},\"title\":{}}}",
                    p.tomorrow,
                    p.whole,
                    p.start,
                    p.end,
                    quote(&p.title)
                )
            })
            .collect();
        format!("[{}]", plans.join(","))
    });
    format!(
        "{{\"on\":true,\"app\":{app},\"today\":{},\"goal\":{GOAL},\"habits\":[{}],\"plans\":{plans}}}\n",
        week.today,
        habits.join(",")
    )
}

#[cfg(test)]
mod tests {
    #[test]
    fn quotes_what_others_wrote() {
        assert_eq!(super::quote("a \"b\" \\ é\n🎉"), r#""a \"b\" \\ é 🎉""#);
    }
}
