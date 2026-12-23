//! The program behind a stretch card. The card starts it and talks to it line by line: a word and
//! sometimes a name come in, and JSON goes out.
use crate::json;
use headrise_core::coach::{run, Ask};
use headrise_core::desktop::Source;
use headrise_core::pose::Model;
use std::io::{stdin, stdout, BufRead, Write};
use std::sync::mpsc::{channel, Receiver};
use std::thread;

fn meant(line: &str) -> Ask {
    let (word, name) = line.split_once(' ').unwrap_or((line, ""));
    match word {
        "start" => Ask::Start(name.into()),
        "finished" => Ask::Finished(name.into()),
        "camera" => Ask::Camera(name == "on"),
        "end" => Ask::End,
        _ => Ask::Skip,
    }
}

fn listen() -> Receiver<Ask> {
    let (send, receive) = channel();
    thread::spawn(move || {
        for line in stdin().lock().lines() {
            let Ok(line) = line else { break };
            if send.send(meant(&line)).is_err() {
                break;
            }
        }
    });
    receive
}

pub fn coach(source: &dyn Source, load: fn() -> Result<Model, String>) -> Result<(), String> {
    run(source, load, &listen(), &mut |said| {
        writeln!(stdout(), "{}", json::say(&said))
            .and_then(|()| stdout().flush())
            .map_err(|e| e.to_string())
    })
}
