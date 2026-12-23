//! What Headrise does on every system: it finds you in the picture, judges how you sit and
//! stretch, decides when a break is due and remembers how it went. It draws nothing itself.
//! What it needs from the computer it runs on is in `desktop`.
pub mod breaks;
pub mod coach;
pub mod desktop;
pub mod history;
pub mod monitor;
pub mod os;
pub mod pose;
pub mod posture;
pub mod progress;
pub mod reach;
pub mod service;
pub mod technique;
pub mod walks;
