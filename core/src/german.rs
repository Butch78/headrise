//! Short German breaks: a few new things, then questions with answers to pick. What you know comes back
//! after longer and longer, what you missed comes back the same day.
use crate::history::{day, now, History, Value};
use crate::os::{dir, random};
use std::collections::HashMap;
use std::fs;

/// Between two breaks, from the start until the first, and after "In 10 minutes".
const EVERY: u64 = 90 * 60;
const FIRST: u64 = 20 * 60;
const LATER: u64 = 10 * 60;
const RETRY: u64 = 60;
/// Only once you have settled at the desk.
const SETTLED: u64 = 5 * 60;

/// When a break is due. Times are seconds on the monitor's own clock.
#[derive(Default)]
pub struct Lessons {
    pub on: bool,
    /// When you came to the desk, and when you were last there.
    here: Option<(u64, u64)>,
    not_before: u64,
}

impl Lessons {
    pub fn new() -> Self {
        Self {
            not_before: FIRST,
            ..Self::default()
        }
    }

    pub fn looked(&mut self, now: u64, there: bool) {
        if there {
            let since = match self.here {
                Some((since, last)) if now - last < SETTLED => since,
                _ => now,
            };
            self.here = Some((since, now));
        }
    }

    pub fn due(&self, now: u64) -> bool {
        let settled = |(since, last)| last == now && now - since >= SETTLED;
        self.on && now >= self.not_before && self.here.is_some_and(settled)
    }

    pub fn shown(&mut self, now: u64) {
        self.not_before = now + EVERY;
    }
    pub fn later(&mut self, now: u64) {
        self.not_before = now + LATER;
    }
    pub fn missed(&mut self, now: u64) {
        self.not_before = now + RETRY;
    }
}

/// Days until a card comes back, by how often in a row you knew it.
const WAIT: [i64; 7] = [0, 1, 3, 7, 14, 30, 60];
/// Questions in a break, and how many of them can be new.
pub const ROUND: usize = 5;
const NEW: usize = 3;
/// From here on a noun is known by its meaning, so the question is its article.
const ARTICLES: usize = 2;

#[derive(Debug)]
struct Card {
    topic: &'static str,
    rule: &'static str,
    /// The sentence with its gap, or the English word. Also its name in the history.
    ask: &'static str,
    /// The usual answer first.
    right: Vec<&'static str>,
    /// Only for sentences: a word takes the others of its kind.
    wrong: Vec<&'static str>,
    /// What a sentence means. Empty for a word.
    means: &'static str,
}

/// One step on the card. Something new is shown first, without a question.
#[derive(Debug, PartialEq)]
pub struct Step {
    pub id: &'static str,
    pub topic: &'static str,
    pub teach: bool,
    pub ask: String,
    /// The English of a sentence.
    pub means: &'static str,
    pub choices: Vec<String>,
    pub right: usize,
    /// The whole answer, to read once more.
    pub solved: String,
    pub rule: &'static str,
}

/// Your own lessons, from your course. In the same form as german.txt, and only on this computer.
fn own() -> &'static str {
    let path = dir("XDG_CONFIG_HOME", ".config").map(|d| d.join("headrise/german.txt"));
    let text = path.ok().and_then(|p| fs::read_to_string(p).ok());
    // Read once by a program that ends with the question.
    text.map_or("", |t| Box::leak(t.into_boxed_str()))
}

/// Yours first, in your order. A question that is in both is only yours.
fn deck(own: &'static str) -> Vec<Card> {
    let mut deck: Vec<Card> = Vec::new();
    let built_in = mixed(parse(include_str!("german.txt")).0);
    for card in parse(own).0.into_iter().chain(built_in) {
        if deck.iter().all(|c| c.ask != card.ask) {
            deck.push(card);
        }
    }
    deck
}

/// How many questions your own lessons have, and the lines that make no sense.
pub fn check() -> (usize, Vec<&'static str>) {
    let (cards, odd) = parse(own());
    (cards.len(), odd)
}

fn parse(text: &'static str) -> (Vec<Card>, Vec<&'static str>) {
    let (mut cards, mut odd) = (Vec::new(), Vec::new());
    let (mut topic, mut rule) = ("", "");
    for line in text.lines().map(str::trim) {
        let parts: Vec<&str> = line.split(" | ").collect();
        if let Some(name) = line.strip_prefix("## ") {
            (topic, rule) = (name, "");
        } else if let Some(text) = line.strip_prefix("> ") {
            rule = text;
        } else if line.is_empty() || line.starts_with('#') {
            // A note.
        } else if let [ask, right, wrong @ .., means] = &parts[..] {
            // Without a gap or a wrong answer there is no question.
            if !ask.contains("___") || wrong.is_empty() || wrong.contains(right) {
                odd.push(line);
                continue;
            }
            cards.push(Card {
                topic,
                rule,
                ask,
                right: vec![right],
                wrong: wrong.to_vec(),
                means,
            });
        } else if let Some((ask, answers)) = line.split_once(" = ") {
            cards.push(Card {
                topic,
                rule,
                ask,
                right: answers.split(" / ").collect(),
                wrong: Vec::new(),
                means: "",
            });
        } else {
            odd.push(line);
        }
    }
    (cards, odd)
}

/// Every topic in turn, so that a day is never only about food.
fn mixed(cards: Vec<Card>) -> Vec<Card> {
    let mut topics: Vec<Vec<Card>> = Vec::new();
    for card in cards {
        match topics.last_mut() {
            Some(topic) if topic[0].topic == card.topic => topic.push(card),
            _ => topics.push(vec![card]),
        }
    }
    let longest = topics.iter().map(Vec::len).max().unwrap_or(0);
    let mut topics: Vec<_> = topics.into_iter().map(Vec::into_iter).collect();
    (0..longest)
        .flat_map(|_| {
            let next = topics.iter_mut().filter_map(Iterator::next);
            next.collect::<Vec<_>>()
        })
        .collect()
}

fn article(word: &str) -> Option<(&str, &str)> {
    word.split_once(' ')
        .filter(|(first, _)| ["der", "die", "das"].contains(first))
}

fn shuffle<T>(all: &mut [T]) -> Result<(), String> {
    for n in (1..all.len()).rev() {
        let number = u32::from_str_radix(&random(4)?, 16).map_err(|e| e.to_string())?;
        all.swap(n, number as usize % (n + 1));
    }
    Ok(())
}

impl Card {
    /// Nouns, verbs and the rest: the wrong answers to a word are of its own kind.
    fn kind(&self) -> u8 {
        match self.right[0] {
            word if article(word).is_some() => 0,
            _ if self.ask.starts_with("to ") => 1,
            _ => 2,
        }
    }

    fn solved(&self) -> String {
        if self.means.is_empty() {
            self.right.join(" or ")
        } else {
            self.ask.replace("___", self.right[0])
        }
    }

    fn step(&self, teach: bool, box_: usize, deck: &[Card]) -> Result<Step, String> {
        let right = self.right[0];
        let mut step = Step {
            id: self.ask,
            topic: self.topic,
            teach,
            ask: self.ask.into(),
            means: self.means,
            choices: Vec::new(),
            right: 0,
            solved: self.solved(),
            rule: if self.means.is_empty() { "" } else { self.rule },
        };
        if teach {
            return Ok(step);
        }
        let noun = article(right).filter(|_| self.means.is_empty() && box_ >= ARTICLES);
        if let Some((_, noun)) = noun {
            step.ask = format!("{}: ___ {noun}", self.ask);
            step.choices = ["der", "die", "das"].map(String::from).to_vec();
            let is = |c: &String| right.starts_with(&format!("{c} "));
            step.right = step.choices.iter().position(is).unwrap_or(0);
            return Ok(step);
        }
        let mut wrong = self.wrong.clone();
        if wrong.is_empty() {
            let mut others: Vec<&Card> = deck
                .iter()
                .filter(|c| c.means.is_empty() && c.ask != self.ask && c.kind() == self.kind())
                .collect();
            shuffle(&mut others)?;
            // Its own topic first: those are the ones to mix up.
            others.sort_by_key(|c| c.topic != self.topic);
            wrong = others.iter().take(3).map(|c| c.right[0]).collect();
        }
        wrong.push(right);
        shuffle(&mut wrong)?;
        step.right = wrong.iter().position(|w| *w == right).unwrap_or(0);
        step.choices = wrong.into_iter().map(String::from).collect();
        Ok(step)
    }
}

impl History {
    /// How well you know each card, and the day it comes back.
    fn learned(&self) -> Result<HashMap<String, (usize, i64)>, String> {
        let mut learned = HashMap::new();
        self.db
            .each("SELECT card, box, due FROM learned", &[], |row| {
                let number = |n| row(n).and_then(|t| t.parse::<i64>().ok()).unwrap_or(0);
                let level = (number(1).max(0) as usize).min(WAIT.len() - 1);
                learned.insert(row(0).unwrap_or_default(), (level, number(2)));
            })?;
        Ok(learned)
    }

    fn today(&self) -> Result<i64, String> {
        let text = self.db.run(&format!("SELECT {}", day("'now'")), &[])?;
        text.and_then(|t| t.parse().ok())
            .ok_or("no date".to_string())
    }

    /// The steps of one break.
    pub fn german_round(&self) -> Result<Vec<Step>, String> {
        self.round(deck(own()))
    }

    fn round(&self, deck: Vec<Card>) -> Result<Vec<Step>, String> {
        let (learned, today) = (self.learned()?, self.today()?);
        let known = |c: &&Card| learned.contains_key(c.ask);
        let mut again: Vec<&Card> = deck.iter().filter(known).collect();
        again.sort_by_key(|c| learned[c.ask].1);
        let due = again.iter().filter(|c| learned[c.ask].1 <= today).count();
        let mut fresh: Vec<&Card> = deck.iter().filter(|c| !known(c)).collect();
        // Always something new, unless you have seen it all.
        fresh.truncate(NEW.min(ROUND - due.min(ROUND - 1)));
        // With nothing left to learn, what comes back soonest comes early.
        let count = if fresh.is_empty() { ROUND } else { due };
        again.truncate(count.min(ROUND - fresh.len()));

        let mut steps = Vec::new();
        for card in &fresh {
            steps.push(card.step(true, 0, &deck)?);
        }
        let mut asked: Vec<&Card> = again.into_iter().chain(fresh).collect();
        shuffle(&mut asked)?;
        for card in asked {
            let level = learned.get(card.ask).map_or(0, |l| l.0);
            steps.push(card.step(false, level, &deck)?);
        }
        Ok(steps)
    }

    pub fn german_answer(&self, card: &str, right: bool) -> Result<(), String> {
        if !deck(own()).iter().any(|c| c.ask == card) {
            return Err("there is no such question".into());
        }
        let level = self.learned()?.get(card).map_or(0, |l| l.0);
        let level = if right {
            (level + 1).min(WAIT.len() - 1)
        } else {
            0
        };
        let due = self.today()? + WAIT[level];
        let sql = "INSERT OR REPLACE INTO learned VALUES (?, ?, ?)";
        let values = [Value::Text(card), Value::Int(level as i64), Value::Int(due)];
        self.db.run(sql, &values)?;
        let sql = "INSERT INTO answers VALUES (?, ?, ?)";
        let values = [
            Value::Int(now()),
            Value::Text(card),
            Value::Int(right.into()),
        ];
        self.db.run(sql, &values).map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::history::scratch;
    use std::collections::HashSet;

    #[test]
    fn every_card_has_one_right_answer() {
        let deck = deck("");
        assert_eq!(parse(include_str!("german.txt")).1, [""; 0]);
        assert!(deck.len() > 130, "{}", deck.len());
        let names: HashSet<_> = deck.iter().map(|c| c.ask).collect();
        assert_eq!(names.len(), deck.len(), "a question is there twice");
        for card in &deck {
            let sentence = !card.means.is_empty();
            assert_eq!(
                card.ask.matches("___").count(),
                usize::from(sentence),
                "{card:?}"
            );
            assert_eq!(card.wrong.len(), if sentence { 3 } else { 0 }, "{card:?}");
            assert_eq!(card.rule.is_empty(), !sentence, "{card:?}");
            for level in [0, ARTICLES] {
                let step = card.step(false, level, &deck).unwrap();
                let different: HashSet<_> = step.choices.iter().collect();
                assert_eq!(different.len(), step.choices.len(), "{step:?}");
                assert!(step.choices.len() >= 3);
                let answer = step.choices[step.right].as_str();
                assert!(card.right[0].starts_with(answer), "{step:?}");
                let good = |c: &&String| card.right.contains(&c.as_str());
                assert!(step.choices.iter().filter(good).count() <= 1, "{step:?}");
            }
        }
    }

    #[test]
    fn what_you_know_comes_back_later() {
        let h = scratch();
        let first = h.round(deck("")).unwrap();
        let asked = |steps: &[Step]| -> Vec<&str> {
            steps.iter().filter(|s| !s.teach).map(|s| s.id).collect()
        };
        assert_eq!((first.len(), asked(&first).len()), (2 * NEW, NEW));
        for (n, id) in asked(&first).into_iter().enumerate() {
            h.german_answer(id, n > 0).unwrap();
        }
        // The one you missed is back, with more that is new.
        let second = h.round(deck("")).unwrap();
        let ids = asked(&second);
        assert_eq!(ids.len(), 1 + NEW);
        assert!(ids.contains(&asked(&first)[0]) && !ids.contains(&asked(&first)[1]));
        // A day later the others are as well.
        h.db.script("UPDATE learned SET due = due - 1").unwrap();
        assert_eq!(asked(&h.round(deck("")).unwrap()).len(), ROUND);
        assert!(h.german_answer("nonsense", true).is_err());
        // With everything known there is still something to do, and no lesson.
        for card in deck("") {
            h.german_answer(card.ask, true).unwrap();
            h.german_answer(card.ask, true).unwrap();
        }
        let last = h.round(deck("")).unwrap();
        assert_eq!((last.len(), asked(&last).len()), (ROUND, ROUND));
    }

    #[test]
    fn your_own_lessons_come_first() {
        let own = "## Chapter 5\n> A rule.\nIch ___ hier. | bin | ist | I am here.\nno gap | a | b | c\nthe head = der Schädel\nnonsense\nthe tree = der Baum\n";
        let deck = deck(own);
        let first: Vec<_> = deck.iter().take(4).map(|c| c.ask).collect();
        assert_eq!(first[..3], ["Ich ___ hier.", "the head", "the tree"]);
        assert_eq!(deck.iter().filter(|c| c.ask == "the head").count(), 1);
        let steps = scratch().round(deck).unwrap();
        assert!(steps.iter().all(|s| s.topic == "Chapter 5"), "{steps:?}");
    }

    #[test]
    fn it_waits_until_you_have_settled() {
        let mut l = Lessons::new();
        l.on = true;
        for t in (0..=FIRST).step_by(60) {
            assert!(!l.due(t));
            l.looked(t, true);
        }
        assert!(l.due(FIRST));
        l.later(FIRST);
        assert!(!l.due(FIRST));
        let back = FIRST + EVERY;
        l.looked(back, true);
        assert!(!l.due(back), "just back from lunch");
        for t in (back..=back + SETTLED).step_by(60) {
            l.looked(t, true);
        }
        assert!(l.due(back + SETTLED));
        l.shown(back + SETTLED);
        assert!(!l.due(back + SETTLED));
        l.on = false;
        l.not_before = 0;
        assert!(!l.due(back + SETTLED));
    }
}
