fn main() {
    // The installed copy keeps ONNX Runtime beside it; the source tree uses vendor/.
    let root = std::env::var("CARGO_MANIFEST_DIR").unwrap();
    println!("cargo:rustc-link-arg=-Wl,-rpath,$ORIGIN/../lib");
    println!("cargo:rustc-link-arg=-Wl,-rpath,{root}/vendor/onnxruntime/lib");
    println!("cargo:rerun-if-changed=build.rs");
}
