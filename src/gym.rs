//! `headrise gym`: the card with your next session, and the commands behind it.
use crate::glow::quickshell;
use crate::{assets, background, json, omarchy};
use headrise_core::gym::{Lift, Plan};
use headrise_core::history::History;
use headrise_core::{calendar, progress::Tally};
use std::io::{stdin, Read};
use std::os::unix::process::CommandExt;

const HELP: &str = "\
Usage:
  headrise gym                     open the gym card
  headrise gym list                print your next session, to take along
  headrise gym start DAYS BENCH SQUAT DEADLIFT PRESS
                                   begin nSuns with 4 or 5 days, and what you could lift once in kg
  headrise gym done REPS           the session is done, with REPS in the set that decides
  headrise gym own                 you went, but did something else
  headrise gym undo                take back the last one
  headrise gym max LIFT KG         change a training max: bench, squat, deadlift or press
  headrise gym cut on|off          the lighter version while you eat less, or the full four days
  headrise gym goal N              sessions a week to aim for
  headrise gym calendar            read a calendar file from standard input";

/// A calendar larger than this is not one.
const LARGEST: u64 = 50 << 20;

fn number<T: std::str::FromStr>(word: Option<&String>) -> Result<T, String> {
    word.and_then(|w| w.parse().ok())
        .ok_or_else(|| format!("a number is missing\n{HELP}"))
}

fn list(plan: &Plan) -> String {
    let mut text = String::new();
    for e in &plan.exercises {
        text += &format!("{}\n", e.name);
        for s in &e.sets {
            let more = if s.or_more { "+" } else { "" };
            text += &format!("  {:>5} kg x {}{more}\n", s.kg, s.reps);
        }
    }
    for e in plan.extras {
        text += &format!("{}\n  {} x {} {}\n", e.name, e.sets, e.reps, e.unit);
    }
    text + "\n+ means as many as you can do well."
}

pub fn run(words: &[String]) -> Result<(), String> {
    let Some(word) = words.first() else {
        let mut card = quickshell(&assets::gym());
        let program = std::env::current_exe().map_err(|e| e.to_string())?;
        card.arg("--no-duplicate");
        card.env("HEADRISE_PROGRAM", program);
        card.env("HEADRISE_SCREEN", omarchy::screen().unwrap_or_default());
        return Err(format!("quickshell: {}", card.exec()));
    };
    if ["help", "-h", "--help"].contains(&word.as_str()) {
        println!("{HELP}");
        return Ok(());
    }
    let history = History::open()?;
    let mut said = String::new();
    match word.as_str() {
        "state" => {}
        "list" => {
            let plan = history.plan()?;
            let plan = plan.ok_or("the programme has not begun: run \"headrise gym\"")?;
            println!("{}", list(&plan));
            return Ok(());
        }
        "start" => {
            let kg = |n: usize| number(words.get(n));
            history.start_plan(number(words.get(1))?, [kg(2)?, kg(3)?, kg(4)?, kg(5)?])?;
        }
        "done" => {
            said = match history.finish_workout(number(words.get(1))?)? {
                Some((lift, raise)) => format!("{} goes up {raise} kg.", lift.name()),
                None => "Saved. The weights stay as they are.".into(),
            }
        }
        "own" => {
            history.went_to_the_gym()?;
            said = "Saved.".into();
        }
        "undo" => {
            history.undo_session()?;
            said = "Taken back.".into();
        }
        "max" => {
            let lift = words.get(1).and_then(|w| Lift::from_id(w));
            history.set_training_max(lift.ok_or(HELP)?, number(words.get(2))?)?;
        }
        "cut" => match words.get(1).map(String::as_str) {
            Some("on") => history.set_cut(true)?,
            Some("off") => history.set_cut(false)?,
            _ => return Err(HELP.into()),
        },
        "goal" => history.set_gym_goal(number(words.get(1))?)?,
        "calendar" => {
            let mut bytes = Vec::new();
            stdin()
                .take(LARGEST)
                .read_to_end(&mut bytes)
                .map_err(|e| e.to_string())?;
            let new = calendar::read(&String::from_utf8_lossy(&bytes), &history)?;
            println!("New gym sessions: {new}");
            background::refresh(&history)?;
            return Ok(());
        }
        _ => return Err(format!("unknown command {word}\n{HELP}")),
    }
    let progress = history.progress(&mut Tally::default())?;
    println!("{}", json::gym(history.plan()?.as_ref(), &progress, &said));
    Ok(())
}
