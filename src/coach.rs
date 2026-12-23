//! Leads a stretch break together with the card on the screen, which starts this program and talks
//! to it line by line. The camera is on only during a stretch that it can judge.
//! No picture is kept: only how each stretch went is saved.
use crate::camera::{Frames, Source, FPS};
use crate::history::{random, History};
use crate::monitor::saved_path;
use crate::pose::Model;
use crate::progress::Tally;
use crate::technique::{Judge, Kind, Quality, Shown};
use std::io::{stdin, stdout, BufRead, Write};
use std::path::PathBuf;
use std::sync::mpsc::{channel, Receiver, TryRecvError};
use std::{fs, thread};

/// Frames skipped while the camera adjusts its exposure.
const WARM_UP: u32 = FPS / 2;
/// This much better than usual is worth saying.
const BETTER: f32 = 0.8;

/// Coaching is on unless this file exists.
fn off_switch() -> Result<PathBuf, String> {
    Ok(saved_path()?.with_file_name("no-coaching"))
}

/// Fails once the card is gone, which ends the program.
fn say(line: &str) -> Result<(), String> {
    writeln!(stdout(), "{{{line}}}")
        .and_then(|()| stdout().flush())
        .map_err(|e| e.to_string())
}

fn listen() -> Receiver<String> {
    let (send, receive) = channel();
    thread::spawn(move || {
        for line in stdin().lock().lines() {
            let Ok(line) = line else { break };
            if send.send(line).is_err() {
                break;
            }
        }
    });
    receive
}

struct Coach<'a> {
    source: &'a Source,
    load: fn() -> Result<Model, String>,
    model: Option<Model>,
    frames: Option<Frames>,
    judge: Option<(String, Kind, Judge)>,
    camera: bool,
    /// The camera is busy or unplugged, which is not your fault.
    blind: bool,
    history: Option<History>,
    visit: String,
    praise: &'static str,
}

pub fn run(source: &Source, load: fn() -> Result<Model, String>) -> Result<(), String> {
    let orders = listen();
    let mut coach = Coach {
        source,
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
        let order = if coach.judge.is_some() {
            match orders.try_recv() {
                Ok(order) => Some(order),
                Err(TryRecvError::Empty) => None,
                Err(TryRecvError::Disconnected) => return Ok(()),
            }
        } else {
            match orders.recv() {
                Ok(order) => Some(order),
                Err(_) => return Ok(()),
            }
        };
        match order {
            None => coach.look()?,
            Some(order) if order == "end" => return coach.sum_up(true),
            Some(order) => coach.obey(&order)?,
        }
    }
}

impl Coach<'_> {
    fn obey(&mut self, order: &str) -> Result<(), String> {
        let (word, name) = order.split_once(' ').unwrap_or((order, ""));
        match word {
            "start" => match Kind::from_name(name) {
                Some(kind) if self.camera && self.open() => {
                    self.judge = Some((name.to_string(), kind, Judge::new(kind)));
                }
                _ => self.leave_it_to_the_clock()?,
            },
            // The card counted this one down by itself.
            "finished" => {
                let missed = Kind::from_name(name).is_some_and(Kind::plain_to_see)
                    && self.camera
                    && !self.blind;
                self.save(name, missed.then_some(false), None);
            }
            "camera" => {
                self.camera = name == "on";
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
            // "skip"
            _ => self.judge = None,
        }
        Ok(())
    }

    fn leave_it_to_the_clock(&mut self) -> Result<(), String> {
        self.judge = None;
        self.frames = None;
        say("\"guided\":true")
    }

    /// Turns the camera on. False if it is busy or missing.
    fn open(&mut self) -> bool {
        if self.frames.is_some() {
            return true;
        }
        let mut start = || -> Result<Frames, String> {
            if self.model.is_none() {
                self.model = Some((self.load)()?);
            }
            let mut frames = Frames::open(self.source)?;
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
        tell(&s)?;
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
        say(&format!(
            "\"camera\":{},\"over\":{over},\"praise\":{:?},{}",
            self.camera,
            self.praise,
            progress.json()
        ))
    }
}

fn tell(s: &Shown) -> Result<(), String> {
    say(&format!(
        "\"live\":true,\"seen\":{},\"pose\":{:.3},\"good\":{},\"right\":{},\"tip\":{:?},\"progress\":{:.3},\"left\":{},\"times\":{},\"done\":{}",
        s.seen, s.pose, s.good, s.right, s.tip, s.progress, s.left, s.times, s.done
    ))
}
