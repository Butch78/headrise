//! Leads a stretch break together with the card on the screen: the card asks, and this answers with
//! what it sees. The camera is on only during a stretch that it can judge.
//! No picture is kept: only how each stretch went is saved.
use crate::desktop::{Frames, Source, FPS};
use crate::history::History;
use crate::os::{kept, random};
use crate::pose::Model;
use crate::progress::{Progress, Tally};
use crate::technique::{Judge, Kind, Quality, Shown};
use std::fs;
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, TryRecvError};

/// What the card asks for. Stretches go by their names.
pub enum Ask {
    Start(String),
    /// The card counted this one down by itself.
    Finished(String),
    Skip,
    Camera(bool),
    End,
}

/// What the card gets to hear.
pub enum Say {
    /// How you are doing, at the start and once the break is `over`.
    Summary {
        camera: bool,
        over: bool,
        praise: &'static str,
        progress: Progress,
    },
    /// The camera is no help for this one: count it down.
    Clock,
    Live(Shown),
}

/// Fails once the card is gone, which ends the coaching.
pub type Tell<'a> = &'a mut dyn FnMut(Say) -> Result<(), String>;

/// Frames skipped while the camera adjusts its exposure.
const WARM_UP: u32 = FPS / 2;
/// This much better than usual is worth saying.
const BETTER: f32 = 0.8;

/// Coaching is on unless this file exists.
fn off_switch() -> Result<PathBuf, String> {
    kept("no-coaching")
}

struct Coach<'a> {
    source: &'a dyn Source,
    tell: Tell<'a>,
    load: fn() -> Result<Model, String>,
    model: Option<Model>,
    frames: Option<Box<dyn Frames>>,
    judge: Option<(String, Kind, Judge)>,
    camera: bool,
    /// The camera is busy or unplugged, which is not your fault.
    blind: bool,
    history: Option<History>,
    visit: String,
    praise: &'static str,
}

pub fn run(
    source: &dyn Source,
    load: fn() -> Result<Model, String>,
    asked: &Receiver<Ask>,
    tell: Tell,
) -> Result<(), String> {
    let mut coach = Coach {
        source,
        tell,
        load,
        model: None,
        frames: None,
        judge: None,
        camera: !off_switch()?.exists(),
        blind: false,
        history: History::open()
            .map_err(|e| eprintln!("no history: {e}"))
            .ok(),
        visit: random(8)?,
        praise: "",
    };
    coach.sum_up(false)?;
    loop {
        let ask = if coach.judge.is_some() {
            match asked.try_recv() {
                Ok(ask) => Some(ask),
                Err(TryRecvError::Empty) => None,
                Err(TryRecvError::Disconnected) => return Ok(()),
            }
        } else {
            match asked.recv() {
                Ok(ask) => Some(ask),
                Err(_) => return Ok(()),
            }
        };
        match ask {
            None => coach.look()?,
            Some(Ask::End) => return coach.sum_up(true),
            Some(ask) => coach.obey(ask)?,
        }
    }
}

impl Coach<'_> {
    fn obey(&mut self, ask: Ask) -> Result<(), String> {
        match ask {
            Ask::Start(name) => match Kind::from_name(&name) {
                Some(kind) if self.camera && self.open() => {
                    self.judge = Some((name, kind, Judge::new(kind)));
                }
                _ => self.leave_it_to_the_clock()?,
            },
            Ask::Finished(name) => {
                let missed = Kind::from_name(&name).is_some_and(Kind::plain_to_see)
                    && self.camera
                    && !self.blind;
                self.save(&name, missed.then_some(false), None);
            }
            Ask::Camera(on) => {
                self.camera = on;
                let switch = off_switch()?;
                let _ = if self.camera {
                    fs::remove_file(switch)
                } else {
                    fs::write(switch, "")
                };
                if !self.camera {
                    self.judge = None;
                    self.frames = None;
                }
            }
            Ask::Skip | Ask::End => self.judge = None,
        }
        Ok(())
    }

    fn leave_it_to_the_clock(&mut self) -> Result<(), String> {
        self.judge = None;
        self.frames = None;
        (self.tell)(Say::Clock)
    }

    /// Turns the camera on. False if it is busy or missing.
    fn open(&mut self) -> bool {
        if self.frames.is_some() {
            return true;
        }
        let mut start = || -> Result<Box<dyn Frames>, String> {
            if self.model.is_none() {
                self.model = Some((self.load)()?);
            }
            let mut frames = self.source.open()?;
            for _ in 0..WARM_UP {
                frames.next()?.ok_or("no picture arrived")?;
            }
            Ok(frames)
        };
        match start() {
            Ok(frames) => self.frames = Some(frames),
            Err(e) => eprintln!("no coaching: {e}"),
        }
        self.blind = self.frames.is_none();
        !self.blind
    }

    fn look(&mut self) -> Result<(), String> {
        let (Some((name, kind, judge)), Some(model), Some(frames)) =
            (&mut self.judge, &mut self.model, &mut self.frames)
        else {
            return self.leave_it_to_the_clock();
        };
        let Some(rgb) = frames.next()? else {
            self.blind = true;
            return self.leave_it_to_the_clock();
        };
        let mut body = Some(model.run(rgb)?);
        if kind.close_up() {
            body = match body {
                Some(b) => model.follow(rgb, &b)?,
                None => None,
            };
        }
        let s = judge.frame(body.as_ref());
        if s.done {
            let (name, quality) = (name.clone(), judge.quality());
            self.judge = None;
            self.praise_for(&name, quality);
            self.save(&name, Some(true), Some(quality));
        }
        (self.tell)(Say::Live(s))?;
        if s.lost && !s.done {
            return self.leave_it_to_the_clock();
        }
        Ok(())
    }

    fn praise_for(&mut self, name: &str, now: Quality) {
        let Some(Ok(Some(usual))) = self.history.as_ref().map(|h| h.usual(name, &self.visit))
        else {
            return;
        };
        let better = |now: Option<f32>, usual: Option<f32>| matches!((now, usual), (Some(n), Some(u)) if n < u * BETTER);
        if better(now.uneven, usual.uneven) {
            self.praise = "Your two sides were more even than usual.";
        } else if better(now.wobble, usual.wobble) && self.praise.is_empty() {
            self.praise = "You held steadier than usual.";
        }
    }

    fn save(&self, name: &str, confirmed: Option<bool>, quality: Option<Quality>) {
        let saved = self
            .history
            .as_ref()
            .map(|h| h.stretch(&self.visit, name, confirmed, quality));
        if let Some(Err(e)) = saved {
            eprintln!("could not write the history: {e}");
        }
    }

    fn sum_up(&mut self, over: bool) -> Result<(), String> {
        // Turned off before the sums, so that its light goes out at once.
        self.frames = None;
        let progress = self
            .history
            .as_ref()
            .and_then(|h| h.progress(&mut Tally::default()).ok())
            .unwrap_or_default();
        (self.tell)(Say::Summary {
            camera: self.camera,
            over,
            praise: self.praise,
            progress,
        })
    }
}
