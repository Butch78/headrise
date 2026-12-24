//! Finds the files that ship beside the program: in its install folder, or in the source tree.
use std::path::{Path, PathBuf};

fn beside(name: &str) -> Option<PathBuf> {
    // <folder>/bin/headrise
    let path = std::env::current_exe().ok()?.parent()?.parent()?.join(name);
    path.exists().then_some(path)
}

pub fn model() -> PathBuf {
    beside("movenet.onnx")
        .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("vendor/movenet.onnx"))
}

fn shell(name: &str) -> PathBuf {
    beside(name).unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join(name))
}

pub fn glow() -> PathBuf {
    shell("glow/shell.qml")
}

pub fn stretch() -> PathBuf {
    shell("stretch/shell.qml")
}

pub fn gym() -> PathBuf {
    shell("stretch/gym-shell.qml")
}
