// SPDX-License-Identifier: GPL-3.0-only
//! Writes the list of games from the dependencies in `Cargo.toml`: every one whose path is the folder of its name
//! beside this one, except `shared`.

use std::{env, fs, path::Path};

fn main() {
    println!("cargo:rerun-if-changed=Cargo.toml");
    let text = fs::read_to_string("Cargo.toml").expect("this crate's Cargo.toml");
    let mut list = String::new();
    for (name, from) in text.lines().filter_map(|line| line.split_once('=')) {
        let name = name.trim();
        if name != "shared" && from.contains(&format!("\"../{name}\"")) {
            list += &format!("&::{name}::MODULE,\n");
        }
    }
    let out = env::var("OUT_DIR").expect("Cargo names it");
    fs::write(Path::new(&out).join("games.rs"), format!("&[\n{list}]\n")).expect("the list of games");
}
