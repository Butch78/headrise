//! Shows a soft orange glow around the screen while posture has slipped.
//! The glow is a small Quickshell program (glow/shell.qml) that runs only while it is needed.
use crate::assets;
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

static STOP: AtomicBool = AtomicBool::new(false);

extern "C" {
    fn signal(number: i32, handler: extern "C" fn(i32)) -> usize;
    fn prctl(option: i32, value: usize) -> i32;
}

extern "C" fn on_signal(_: i32) {
    STOP.store(true, Ordering::Relaxed);
}

/// Makes Ctrl+C and a normal stop end the loop, so the glow is taken down.
pub fn catch_stop() {
    // SAFETY: the handler only sets an atomic flag. 1, 2 and 15 are SIGHUP, SIGINT and SIGTERM.
    unsafe {
        for number in [1, 2, 15] {
            signal(number, on_signal);
        }
    }
}

pub fn stopping() -> bool {
    STOP.load(Ordering::Relaxed)
}

/// Sleeps, but wakes early when asked to stop.
pub fn rest(seconds: u64) {
    rest_unless(seconds, || false);
}

/// Sleeps, but wakes early when asked to stop or when `wake` says so.
pub fn rest_unless(seconds: u64, wake: impl Fn() -> bool) {
    for _ in 0..seconds.saturating_mul(5) {
        if stopping() || wake() {
            return;
        }
        thread::sleep(Duration::from_millis(200));
    }
}

/// A Quickshell program that is not started yet.
pub fn quickshell(file: &Path) -> Command {
    let mut command = Command::new("quickshell");
    command.arg("-p").arg(file);
    command
}

/// A program that draws on the screen. Taken down when dropped.
#[derive(Default)]
pub struct Window {
    shown: Option<Child>,
}

impl Window {
    pub fn open(&mut self, mut command: Command) -> Result<(), String> {
        command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        // SAFETY: prctl is safe to call between fork and exec. Option 1 with SIGTERM (15) ends
        // the program if this one dies, so it can never be left on the screen.
        unsafe {
            command.pre_exec(|| {
                prctl(1, 15);
                Ok(())
            });
        }
        self.close();
        self.shown = Some(command.spawn().map_err(|e| format!("quickshell: {e}"))?);
        Ok(())
    }

    pub fn close(&mut self) {
        if let Some(mut child) = self.shown.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    /// False if it failed to start, was closed by hand or is done.
    pub fn running(&mut self) -> bool {
        self.shown
            .as_mut()
            .is_some_and(|c| matches!(c.try_wait(), Ok(None)))
    }
}

impl Drop for Window {
    fn drop(&mut self) {
        self.close();
    }
}

#[derive(Default)]
pub struct Glow {
    window: Window,
}

impl Glow {
    pub fn set(&mut self, on: bool) -> Result<(), String> {
        if !on {
            self.window.close();
        } else if !self.window.running() {
            self.window.open(quickshell(&assets::glow()))?;
        }
        Ok(())
    }
}

pub fn demo() -> Result<(), String> {
    catch_stop();
    println!("Glow around the screen for 10 seconds. You can keep clicking and typing.");
    let mut glow = Glow::default();
    glow.set(true)?;
    rest(10);
    if !stopping() && !glow.window.running() {
        return Err(format!(
            "the glow did not stay up. To see why, run: quickshell -p {}",
            assets::glow().display()
        ));
    }
    glow.set(false)?;
    println!("Glow off.");
    Ok(())
}
