//! Reads frames from the webcam (or a video file) through ffmpeg. Nothing is written to disk.
use headrise_core::desktop::{self, FPS, HEIGHT, WIDTH};
use std::io::{ErrorKind, Read};
use std::process::{Child, ChildStdout, Command, Stdio};

const FRAME_BYTES: usize = WIDTH * HEIGHT * 3;

pub enum Source {
    Camera(String),
    File(String),
}

impl desktop::Source for Source {
    fn open(&self) -> Result<Box<dyn desktop::Frames>, String> {
        Ok(Box::new(Frames::open(self)?))
    }
}

struct Frames {
    ffmpeg: Child,
    pipe: ChildStdout,
    buf: Vec<u8>,
}

impl Frames {
    fn open(source: &Source) -> Result<Self, String> {
        let mut cmd = Command::new("ffmpeg");
        // Webcams often send a few damaged frames as they start, and ffmpeg reports each one.
        let level = if matches!(source, Source::Camera(_)) {
            "fatal"
        } else {
            "error"
        };
        cmd.args(["-nostdin", "-hide_banner", "-loglevel", level]);
        match source {
            Source::Camera(dev) => cmd.args([
                "-f",
                "v4l2",
                "-input_format",
                "mjpeg",
                "-framerate",
                "30",
                "-video_size",
                "1280x720",
                "-i",
                dev,
            ]),
            Source::File(path) => cmd.args(["-i", path]),
        };
        // The webcam is wide: trimming the sides to 4:3 makes you bigger for the model.
        let trim = if matches!(source, Source::Camera(_)) {
            "crop=ih*4/3:ih,"
        } else {
            ""
        };
        // Fit to one frame size with black bars, so nothing is stretched.
        let filter = format!(
            "fps={FPS},{trim}scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=decrease,pad={WIDTH}:{HEIGHT}:(ow-iw)/2:(oh-ih)/2"
        );
        let mut ffmpeg = cmd
            .args([
                "-an", "-vf", &filter, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1",
            ])
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|e| format!("could not start ffmpeg: {e}"))?;
        let pipe = ffmpeg.stdout.take().expect("stdout is piped");
        Ok(Self {
            ffmpeg,
            pipe,
            buf: vec![0; FRAME_BYTES],
        })
    }
}

impl desktop::Frames for Frames {
    fn next(&mut self) -> Result<Option<&[u8]>, String> {
        match self.pipe.read_exact(&mut self.buf) {
            Ok(()) => Ok(Some(&self.buf)),
            Err(e) if e.kind() == ErrorKind::UnexpectedEof => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
}

impl Drop for Frames {
    fn drop(&mut self) {
        // Releases the camera.
        let _ = self.ffmpeg.kill();
        let _ = self.ffmpeg.wait();
    }
}
