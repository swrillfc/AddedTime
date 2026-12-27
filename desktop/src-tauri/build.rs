use std::{env, path::Path, process::Command};

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        swift();
    }
    tauri_build::build()
}

fn run(command: &mut Command) -> String {
    let output = command.output().expect("the Xcode Command Line Tools are needed: xcode-select --install");
    assert!(output.status.success(), "{command:?}\n{}", String::from_utf8_lossy(&output.stderr));
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

/// Apple's on-device model can only be reached from Swift, so swift/model.swift is built into the app.
fn swift() {
    println!("cargo:rerun-if-changed=swift/model.swift");
    println!("cargo:rerun-if-env-changed=MACOSX_DEPLOYMENT_TARGET");
    let out = env::var("OUT_DIR").unwrap();
    let arm = env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("aarch64");
    let oldest = env::var("MACOSX_DEPLOYMENT_TARGET").unwrap_or_else(|_| "13.0".into());
    let target = format!("{}-apple-macosx{oldest}", if arm { "arm64" } else { "x86_64" });
    let sdk = run(Command::new("xcrun").args(["--sdk", "macosx", "--show-sdk-path"]));
    let swiftc = run(Command::new("xcrun").args(["--find", "swiftc"]));
    run(Command::new(&swiftc)
        .args(["-emit-library", "-static", "-parse-as-library", "-O", "-swift-version", "5"])
        .args(["-module-name", "AddedTimeModel", "-target", &target, "-sdk", &sdk])
        .args(["-o", &format!("{out}/libadded_time_model.a"), "swift/model.swift"]));

    println!("cargo:rustc-link-search=native={out}");
    println!("cargo:rustc-link-lib=static=added_time_model");
    // Swift's own libraries: those in macOS, and the small ones that fill gaps in an older macOS.
    println!("cargo:rustc-link-search=native={sdk}/usr/lib/swift");
    let toolchain = Path::new(&swiftc).parent().and_then(Path::parent).expect("swiftc is in usr/bin");
    println!("cargo:rustc-link-search=native={}", toolchain.join("lib/swift/macosx").display());
    println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
    // Weak, so the app still opens on a macOS without the model.
    if arm && Path::new(&sdk).join("System/Library/Frameworks/FoundationModels.framework").exists() {
        println!("cargo:rustc-link-arg=-Wl,-weak_framework,FoundationModels");
    }
}
