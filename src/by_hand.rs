//! `learn`, and `watch` on video files: the monitor's work, one step at a time.
use crate::camera::Source;
use headrise_core::monitor::{
    advice, describe, glance, path_for, save, saved, Glance, Monitor, Stance,
};
use headrise_core::pose::Model;
use std::thread;
use std::time::Duration;

pub fn learn(source: &Source, model: &mut Model) -> Result<(), String> {
    if matches!(source, Source::Camera(_)) {
        println!("Sit the way you want to sit, looking at your screen, arms down.");
        for n in (1..=5).rev() {
            println!("Camera on in {n}...");
            thread::sleep(Duration::from_secs(1));
        }
    }
    let reading = match glance(source, model)? {
        Glance::Seen(r) => r,
        Glance::Away => return Err("I could not see your eyes and both shoulders. Move back or tilt the camera, then try again".into()),
        Glance::NoCamera => return Err("no picture arrived (is another app using the camera?)".into()),
    };
    save(Stance::Sitting, &reading)?;
    println!(
        "Saved your posture (six numbers, no picture) to {}",
        path_for(Stance::Sitting)?.display()
    );
    Ok(())
}

/// Runs the monitor over video files, one per glance, without waiting.
pub fn replay(sources: &[Source], model: &mut Model, every: u64) -> Result<(), String> {
    let mut monitor = Monitor::new(saved()?, every)
        .ok_or("no saved posture yet: run \"headrise learn\" first")?;
    let mut now = 0;
    for source in sources {
        let seen = glance(source, model)?;
        let (wait, due) = monitor.update(now, &seen);
        println!("{}", describe(now, &monitor, &seen));
        if due {
            println!("        NUDGE: {}", advice(&monitor.why, monitor.stance));
            monitor.nudged(now);
        }
        now += wait;
    }
    Ok(())
}
