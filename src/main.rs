//! Watches posture through the webcam, and tests what the camera can see.
mod app;
mod assets;
mod background;
mod by_hand;
mod camera;
mod card;
mod glow;
mod gym;
mod json;
mod omarchy;

use camera::Source;
use headrise_core::desktop::{Desktop as _, Source as _, FPS};
use headrise_core::history::History;
use headrise_core::reach::{classify, Counter, Event, Pose};
use headrise_core::{pose, posture, service};
use omarchy::Omarchy;
use std::io::{stdout, IsTerminal, Write};
use std::process::ExitCode;
use std::time::Instant;

const HELP: &str = "\
Usage:
  headrise learn            save how you are sitting, after a countdown
  headrise watch [--every N]  glance every N seconds (default 60) and nudge you when it slips
  headrise learn-work       learn how you usually sit from about 5 minutes of work
  headrise save-now         save how you are sitting right now
  headrise learn-standing   the same for standing, if you have a standing desk
  headrise save-standing    save how you are standing right now
  headrise pause | resume   camera off, and on again
  headrise stretch          take a stretch break now
  headrise look-away        rest your eyes for 20 seconds now
  headrise eyes-on | eyes-off  whether eye breaks come by themselves
  headrise walk             show the walk reminder now
  headrise walks-on | walks-off  whether walk reminders come by themselves
  headrise german           the German break now
  headrise anki             goes to Anki, or starts it
  headrise german-on | german-off  whether they come by themselves, about every 90 minutes
  headrise gym              your next gym session (headrise gym help lists more)
  headrise background on | off  your week and your plans above the wallpaper
  headrise open gym | protein | steps | german | reading [DAY]  its page in your browser
  headrise glow             show the posture glow for 10 seconds
  headrise [test options]   live camera test

learn-work, save-now, learn-standing, save-standing, pause, resume, stretch, look-away, walk, german and the on and off switches talk to a monitor that is already running.

learn and watch take --device and --file. watch takes --file more than once: one video per glance.

Test options: [--seconds N] [--device /dev/videoN] [--file VIDEO] [--posture] [--points]

  --seconds N   stop after N seconds (default 30)
  --device DEV  webcam to use (default /dev/video0)
  --file VIDEO  read a video instead of the webcam
  --posture     also learn how you sit at the start, and say when that slips
  --points      print the tracked points for every frame

The test exits with 0 if it saw a reach, 1 if not, 2 on an error.";

fn main() -> ExitCode {
    match run() {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::from(1),
        Err(e) => {
            eprintln!("headrise: {e}");
            ExitCode::from(2)
        }
    }
}

fn run() -> Result<bool, String> {
    let command = std::env::args().nth(1).unwrap_or_default();
    if command == "glow" {
        return glow::demo().map(|()| true);
    }
    if command == "claude-start" || command == "claude-stop" {
        omarchy::claude(command == "claude-start");
        return Ok(true);
    }
    if omarchy::is_order(&command) {
        return omarchy::order(&command).map(|()| true);
    }
    // Started by the stretch card, never by hand. The file is for trying it on a video.
    if command == "coach" {
        let source = match std::env::args().nth(2) {
            Some(video) => Source::File(video),
            None => Source::Camera("/dev/video0".into()),
        };
        return card::coach(&source, load_model).map(|()| true);
    }
    if command == "gym" {
        let words: Vec<String> = std::env::args().skip(2).collect();
        return gym::run(&words).map(|()| true);
    }
    // For the German card: its questions, and what you answered.
    if command == "quiz" {
        let words: Vec<String> = std::env::args().skip(2).collect();
        let history = History::open()?;
        match &words.iter().map(String::as_str).collect::<Vec<_>>()[..] {
            [] => println!("{}", json::quiz(&history.german_round()?)),
            ["check"] => {
                let (count, odd) = headrise_core::german::check();
                println!("{count} questions of your own.");
                for line in odd {
                    println!("Not understood: {line}");
                }
            }
            [card, said @ ("right" | "wrong")] => history.german_answer(card, *said == "right")?,
            _ => return Err(
                "say headrise quiz, headrise quiz check, or headrise quiz QUESTION right or wrong"
                    .into(),
            ),
        }
        return Ok(true);
    }
    if command == "anki" {
        return omarchy::open_anki().map(|()| true);
    }
    if command == "background" {
        let word = std::env::args().nth(2).unwrap_or_default();
        return background::run(&word).map(|()| true);
    }
    if command == "open" {
        let mut words = std::env::args().skip(2);
        let (habit, day) = (words.next(), words.next());
        return app::open(&habit.unwrap_or_default(), &day.unwrap_or_default()).map(|()| true);
    }
    if command == "learn" || command == "watch" {
        return posture_command(&command);
    }
    let mut source = Source::Camera("/dev/video0".into());
    let (mut seconds, mut points, mut watch) = (30u32, false, false);
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        let mut value = || args.next().ok_or(format!("{arg} needs a value"));
        match arg.as_str() {
            "--seconds" => {
                seconds = value()?
                    .parse()
                    .map_err(|_| "--seconds needs a whole number")?
            }
            "--device" => source = Source::Camera(value()?),
            "--file" => source = Source::File(value()?),
            "--posture" => watch = true,
            "--points" => points = true,
            "-h" | "--help" => {
                println!("{HELP}");
                return Ok(true);
            }
            _ => return Err(format!("unknown option {arg}\n{HELP}")),
        }
    }

    let mut model = load_model()?;
    let live = matches!(source, Source::Camera(_));
    if live {
        println!("Camera on for {seconds}s. Sit so your head and shoulders show.");
        println!(
            "{}",
            if watch {
                "Sit tall, the way you want to sit, and hold still until I say so."
            } else {
                "Then reach both arms overhead."
            }
        );
    }
    let tty = stdout().is_terminal();
    let mut frames = source.open()?;
    let mut counter = Counter::default();
    let mut posture = posture::Watcher::default();
    // Leaves time to settle after pressing Enter.
    let settle = if live { 2 * FPS } else { 0 };
    let (mut n, mut spent) = (0u32, 0f64);
    let mut last = None;
    while n < seconds.saturating_mul(FPS) {
        let Some(rgb) = frames.next()? else { break };
        let start = Instant::now();
        let body = model.run(rgb)?;
        spent += start.elapsed().as_secs_f64();
        n += 1;
        let time = f64::from(n) / f64::from(FPS);
        let pose = classify(&body);
        if points {
            let list: Vec<String> = body[..11]
                .iter()
                .map(|p| format!("{:.2},{:.2}({:.1})", p.x, p.y, p.score))
                .collect();
            println!("{time:6.1}s {pose:?} {}", list.join(" "));
        } else if tty {
            print!("\r\x1b[K{time:5.1}s  {}", describe(pose));
            let _ = stdout().flush();
        } else if last != Some(pose) {
            println!("{time:5.1}s  {}", describe(pose));
        }
        last = Some(pose);
        if let Some(event) = counter.update(pose) {
            report(&event, counter.reaches, tty);
        }
        if watch && pose == Pose::Down && n > settle {
            let close = model.zoom(rgb, &body)?;
            if let Some(event) = close.and_then(|b| posture.update(&b)) {
                if tty {
                    print!("\r\x1b[K");
                }
                match event {
                    posture::Event::Learned => {
                        println!("{time:5.1}s  Got your posture. Now slouch, lean, or carry on.")
                    }
                    posture::Event::Slipped(why) => {
                        println!("{time:5.1}s  POSTURE: {}", why.join(", "))
                    }
                    posture::Event::Recovered => {
                        println!("{time:5.1}s  Posture is back to where you started.")
                    }
                }
            }
        }
    }
    drop(frames);
    if let Some(event) = counter.finish() {
        report(&event, counter.reaches, tty);
    }
    if n == 0 {
        return Err("no picture arrived (is another app using the camera?)".into());
    }
    if tty {
        print!("\r\x1b[K");
    }
    if live {
        println!("Camera off.");
    }
    if watch && !posture.learned() {
        println!(
            "I never got a steady view of your eyes and shoulders, so posture was not checked."
        );
    }
    println!(
        "Saw {} overhead reach(es) in {:.1}s of video. Model time: {:.1} ms per frame.",
        counter.reaches,
        f64::from(n) / f64::from(FPS),
        spent * 1000.0 / f64::from(n)
    );
    Ok(counter.reaches > 0)
}

fn load_model() -> Result<pose::Model, String> {
    let path = assets::model();
    pose::Model::load(&path.to_string_lossy())
        .map_err(|e| format!("could not load the pose model: {e}"))
}

fn posture_command(command: &str) -> Result<bool, String> {
    let (mut device, mut files, mut every) = ("/dev/video0".to_string(), Vec::new(), 60u64);
    let mut args = std::env::args().skip(2);
    while let Some(arg) = args.next() {
        let mut value = || args.next().ok_or(format!("{arg} needs a value"));
        match arg.as_str() {
            "--device" => device = value()?,
            "--file" => files.push(Source::File(value()?)),
            "--every" if command == "watch" => {
                every = value()?
                    .parse()
                    .ok()
                    .filter(|n| *n >= 5)
                    .ok_or("--every needs 5 or more seconds")?
            }
            _ => return Err(format!("unknown option {arg}\n{HELP}")),
        }
    }
    if files.is_empty() {
        files.push(Source::Camera(device));
    }
    let mut model = load_model()?;
    match command {
        "learn" => by_hand::learn(&files[0], &mut model)?,
        _ if matches!(files[0], Source::File(_)) => by_hand::replay(&files, &mut model, every)?,
        _ => {
            if let Some(pid) = omarchy::running() {
                return Err(format!("the monitor is already running (process {pid})"));
            }
            glow::catch_stop();
            let mut desktop = Omarchy::default();
            // One left from before is not for this monitor.
            let _ = desktop.take_order();
            service::run(&files[0], &mut model, every, &mut desktop)?
        }
    }
    Ok(true)
}

fn describe(pose: Pose) -> &'static str {
    match pose {
        Pose::NotVisible => "I can't see your head and shoulders",
        Pose::Down => "arms down",
        Pose::OneArm => "one arm up",
        Pose::BothArms => "both arms up",
    }
}

fn report(event: &Event, count: u32, tty: bool) {
    if tty {
        print!("\r\x1b[K");
    }
    match event {
        Event::Started => println!("OVERHEAD REACH #{count}"),
        Event::Ended(frames) => println!("  held for {:.1}s", f64::from(*frames) / f64::from(FPS)),
    }
}
