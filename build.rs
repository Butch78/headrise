use std::{env, path::Path, process::Command};

fn run(cmd: &mut Command) {
    let status = cmd.status().unwrap_or_else(|e| panic!("{cmd:?}: {e}"));
    assert!(status.success(), "{cmd:?} failed");
}

fn main() {
    let root = env::var("CARGO_MANIFEST_DIR").unwrap();
    let out = env::var("OUT_DIR").unwrap();
    let ort = format!("{root}/vendor/onnxruntime");
    assert!(
        Path::new(&format!("{ort}/lib/libonnxruntime.so")).exists(),
        "ONNX Runtime is missing: run ./setup.sh first"
    );
    let obj = format!("{out}/pose_shim.o");
    run(Command::new("cc")
        .args([
            "-O2",
            "-Wall",
            "-Wextra",
            "-Wno-unused-parameter",
            "-fPIC",
            "-c",
            "src/pose_shim.c",
            "-o",
            &obj,
        ])
        .arg(format!("-I{ort}/include")));
    run(Command::new("ar").args(["crs", &format!("{out}/libpose_shim.a"), &obj]));
    println!("cargo:rustc-link-search=native={out}");
    println!("cargo:rustc-link-lib=static=pose_shim");
    println!("cargo:rustc-link-search=native={ort}/lib");
    println!("cargo:rustc-link-lib=dylib=onnxruntime");
    // The installed copy keeps the library beside it; the source tree uses vendor/.
    println!("cargo:rustc-link-arg=-Wl,-rpath,$ORIGIN/../lib");
    println!("cargo:rustc-link-arg=-Wl,-rpath,{ort}/lib");
    println!("cargo:rerun-if-changed=src/pose_shim.c");
    println!("cargo:rerun-if-changed=vendor/onnxruntime/lib");
}
