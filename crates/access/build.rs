use std::{env, fs, path::PathBuf};

fn main() {
    let folder =
        PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap()).join("../../contracts/openapi");
    println!("cargo:rerun-if-changed={}", folder.display());
    let mut files: Vec<PathBuf> = fs::read_dir(&folder)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "yaml"))
        .collect();
    files.sort();
    for path in &files {
        println!("cargo:rerun-if-changed={}", path.display());
    }
    let items: String = files
        .iter()
        .map(|path| format!("include_str!({:?}),\n", path.canonicalize().unwrap()))
        .collect();
    let out = PathBuf::from(env::var("OUT_DIR").unwrap()).join("contracts.rs");
    fs::write(
        out,
        format!("pub const CONTRACTS: &[&str] = &[\n{items}];\n"),
    )
    .unwrap();
}
