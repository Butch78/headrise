//! Finds the files that ship beside the program: in its install folder, or in the source tree.
use std::path::{Path, PathBuf};

fn beside(name: &str) -> Option<PathBuf> {
    // <folder>/bin/desk-stretch
    let path = std::env::current_exe().ok()?.parent()?.parent()?.join(name);
    path.exists().then_some(path)
}

pub fn model() -> PathBuf {
    beside("movenet.onnx")
        .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("vendor/movenet.onnx"))
}

pub fn glow() -> PathBuf {
    beside("glow/shell.qml")
        .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("glow/shell.qml"))
}
