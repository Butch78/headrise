//! Runs the MoveNet pose model on one frame.
use crate::desktop::{HEIGHT, WIDTH};
use std::ffi::{c_char, c_int, c_void, CStr, CString};

const SIDE: usize = 192;
const SEEN: f32 = 0.3;

/// A body point. The frame sits in the middle of a square, measured 0..1 from its top left.
#[derive(Clone, Copy, Debug, Default)]
pub struct Point {
    pub y: f32,
    pub x: f32,
    pub score: f32,
}

/// In MoveNet order: nose, eyes, ears, shoulders, elbows, wrists, hips, knees, ankles.
pub type Body = [Point; 17];

extern "C" {
    fn pose_new(model: *const c_char, err: *mut c_char, n: usize) -> *mut c_void;
    fn pose_run(p: *mut c_void, rgb: *mut i32, out: *mut f32, err: *mut c_char, n: usize) -> c_int;
    fn pose_free(p: *mut c_void);
}

pub struct Model {
    raw: *mut c_void,
    input: Vec<i32>,
    followed: Option<Region>,
}

fn message(err: &[c_char]) -> String {
    // SAFETY: the shim always NUL-terminates within the buffer, which starts zeroed.
    unsafe { CStr::from_ptr(err.as_ptr()) }
        .to_string_lossy()
        .into_owned()
}

/// A square part of the picture, in the same units as `Point`.
#[derive(Clone, Copy)]
struct Region {
    x: f32,
    y: f32,
    side: f32,
}

fn upper_body_seen(body: &Body) -> bool {
    [1, 2, 5, 6].iter().all(|&i| body[i].score >= SEEN)
}

impl Region {
    /// A square with the eyes centred, `down` of the way from its top.
    fn around_eyes(body: &Body, side: f32, down: f32) -> Self {
        Self {
            x: (body[1].x + body[2].x - side) / 2.0,
            y: (body[1].y + body[2].y) / 2.0 - side * down,
            side,
        }
    }

    /// Shrinks this part of the frame to the model's input, averaging pixels. Outside is black.
    fn sample(self, frame: &[u8], out: &mut [i32]) {
        assert_eq!(frame.len(), WIDTH * HEIGHT * 3);
        let bar = (WIDTH - HEIGHT) as f32 / 2.0;
        let step = self.side * WIDTH as f32 / SIDE as f32;
        let grid = (step.ceil() as usize).max(2);
        let at = |start: f32, cell: usize, i: usize| {
            start * WIDTH as f32 + (cell as f32 + (i as f32 + 0.5) / grid as f32) * step
        };
        for (cell, pixel) in out.as_chunks_mut::<3>().0.iter_mut().enumerate() {
            let (row, col) = (cell / SIDE, cell % SIDE);
            let mut sum = [0u32; 3];
            for i in 0..grid {
                let y = (at(self.y, row, i) - bar).floor();
                for j in 0..grid {
                    let x = at(self.x, col, j).floor();
                    if (0.0..HEIGHT as f32).contains(&y) && (0.0..WIDTH as f32).contains(&x) {
                        let p = (y as usize * WIDTH + x as usize) * 3;
                        for (s, v) in sum.iter_mut().zip(&frame[p..p + 3]) {
                            *s += u32::from(*v);
                        }
                    }
                }
            }
            for (to, s) in pixel.iter_mut().zip(sum) {
                *to = (s / (grid * grid) as u32) as i32;
            }
        }
    }
}

impl Model {
    pub fn load(path: &str) -> Result<Self, String> {
        let path = CString::new(path).map_err(|e| e.to_string())?;
        let mut err = [0 as c_char; 512];
        // SAFETY: both pointers are valid for the call, and the length matches the buffer.
        let raw = unsafe { pose_new(path.as_ptr(), err.as_mut_ptr(), err.len()) };
        if raw.is_null() {
            return Err(message(&err));
        }
        Ok(Self {
            raw,
            input: vec![0; SIDE * SIDE * 3],
            followed: None,
        })
    }

    /// The whole picture.
    pub fn run(&mut self, frame: &[u8]) -> Result<Body, String> {
        self.run_on(
            frame,
            Region {
                x: 0.0,
                y: 0.0,
                side: 1.0,
            },
        )
    }

    /// A closer look at the head and shoulders found by `run`. The model works on a tiny
    /// picture, so zooming in places them more precisely. The first zoom finds the eyes well; the
    /// second is framed from the eyes alone, so the framing is the same at any distance.
    pub fn zoom(&mut self, frame: &[u8], body: &Body) -> Result<Option<Body>, String> {
        let width = (body[5].x - body[6].x).abs();
        if width < 0.05 || !upper_body_seen(body) {
            return Ok(None);
        }
        let near = self.run_on(frame, Region::around_eyes(body, 1.6 * width, 0.32))?;
        let eyes = (near[1].x - near[2].x).hypot(near[1].y - near[2].y);
        if eyes < 0.01 || !upper_body_seen(&near) {
            return Ok(None);
        }
        // Of the framings tried, this one kept face size against shoulder width within 1-2% on
        // the same person at different distances. Tighter ones were out by up to 20%.
        let last = self.run_on(frame, Region::around_eyes(&near, 13.0 * eyes, 0.4))?;
        Ok(upper_body_seen(&last).then_some(last))
    }

    /// A closer look at someone who is moving. Framed on the shoulders, so the head can tilt
    /// without a shoulder leaving the picture, and it stays put if they are lost for a moment.
    pub fn follow(&mut self, frame: &[u8], body: &Body) -> Result<Option<Body>, String> {
        let width = (body[5].x - body[6].x).hypot(body[5].y - body[6].y);
        if width >= 0.05 && upper_body_seen(body) {
            let side = 2.2 * width;
            self.followed = Some(Region {
                x: (body[5].x + body[6].x - side) / 2.0,
                y: (body[5].y + body[6].y) / 2.0 - side * 0.68,
                side,
            });
        }
        self.followed.map(|r| self.run_on(frame, r)).transpose()
    }

    fn run_on(&mut self, frame: &[u8], region: Region) -> Result<Body, String> {
        region.sample(frame, &mut self.input);
        let mut out = [0f32; 51];
        let mut err = [0 as c_char; 512];
        // SAFETY: raw came from pose_new; input and out have the sizes the shim expects.
        let bad = unsafe {
            pose_run(
                self.raw,
                self.input.as_mut_ptr(),
                out.as_mut_ptr(),
                err.as_mut_ptr(),
                err.len(),
            )
        };
        if bad != 0 {
            return Err(message(&err));
        }
        Ok(std::array::from_fn(|i| Point {
            y: region.y + out[i * 3] * region.side,
            x: region.x + out[i * 3 + 1] * region.side,
            score: out[i * 3 + 2],
        }))
    }
}

impl Drop for Model {
    fn drop(&mut self) {
        // SAFETY: raw came from pose_new and is freed once.
        unsafe { pose_free(self.raw) }
    }
}
