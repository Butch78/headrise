//! What Headrise needs from the computer it runs on. Each system brings its own.
use crate::progress::Progress;

/// Every frame is this size, in 8-bit RGB, and this many come each second. A camera with another
/// shape is trimmed to 4:3; a video gets black bars.
pub const FPS: u32 = 10;
pub const WIDTH: usize = 960;
pub const HEIGHT: usize = 720;

/// Something to watch: a camera, or a video for trying things out.
pub trait Source {
    /// Turns it on. It goes off when the frames are dropped.
    fn open(&self) -> Result<Box<dyn Frames>, String>;
}

pub trait Frames {
    /// The next frame, or None when the video ends or the camera stops.
    fn next(&mut self) -> Result<Option<&[u8]>, String>;
}

/// Which card to show.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Show {
    #[default]
    Invite,
    /// The stretches at once, without an invitation.
    Now,
    /// A rest for the eyes.
    Eyes,
    /// A walk, after this many minutes at the desk.
    Walk(u64),
    /// A few German questions. With an invitation first, unless you asked for it.
    German(bool),
}

/// What you can ask of a monitor that is running.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Order {
    Pause,
    Resume,
    LearnSitting,
    LearnStanding,
    SaveSitting,
    SaveStanding,
    Stretch,
    LookAway,
    EyesOn,
    EyesOff,
    Walk,
    WalkLater,
    WalkSkip,
    WalksOn,
    WalksOff,
    German,
    GermanLater,
    GermanOn,
    GermanOff,
}

/// How the monitor is doing, for an icon and its menu. Never holds a picture.
#[derive(Default)]
pub struct Status {
    /// good, checking, slipped, away, no-camera, learning, stretching, resting, walk, german, paused or off.
    pub state: &'static str,
    /// sitting or standing.
    pub stance: &'static str,
    pub advice: &'static str,
    /// Glances learned from so far, and how many it takes.
    pub learned: usize,
    pub learn_of: usize,
    /// Seconds until the next ones, if they are planned.
    pub stretch_in: Option<u64>,
    pub walk_in: Option<u64>,
    /// Whether eye breaks and walks come by themselves.
    pub eyes: bool,
    pub walks: bool,
    /// The same for German, which is off until you ask for it.
    pub german: bool,
    pub progress: Progress,
}

pub trait Desktop {
    /// The program was asked to end.
    fn stopping(&self) -> bool;
    fn order_waiting(&self) -> bool;
    fn take_order(&mut self) -> Result<Option<Order>, String>;
    fn report(&mut self, status: &Status) -> Result<(), String>;

    /// The soft light around the screen while posture has slipped.
    fn glow(&mut self, on: bool) -> Result<(), String>;
    /// The card stays until it is done or sent away. There is never more than one.
    fn show_card(&mut self, card: Show) -> Result<(), String>;
    fn card_showing(&mut self) -> bool;
    fn announce(&self, title: &str, text: &str);

    /// A film or a presentation is on: not the time to interrupt.
    fn fullscreen(&self) -> bool;
    /// For how many seconds a coding agent has been working, which leaves you waiting.
    fn agent_working(&self) -> Option<u64>;
}
