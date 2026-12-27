// SPDX-License-Identifier: GPL-3.0-only
//! The fighters' moves and the foes on the street, for the second screen, in the American release. The harm of a move is
//! what the game holds in the fighter's record ($34, the low six bits) as the move runs, read with each fighter in
//! Stage 1. The other releases hit differently and are shown no figures.

use crate::wideview::{GAME_MODE, P1_STATE, P2_AWAY, P2_STATE, PLAYING};
use shared::streetpages::{name, Foe, Move, Reads, Sheet, Status, Street};
use shared::Bytes;

/// The first player's record, and the others'.
const ME: i32 = P1_STATE;
const FOES: i32 = 0xe100;
/// In a record: the place along the street, whose it is (the number of the name), the strength left and full.
const X: i32 = 0x02;
const WHO: i32 = 0x1f;
const LEFT: i32 = 0x6c;
const FULL: i32 = 0x6d;
const CAMERA: i32 = 0x8890;
/// In the cartridge, the names over the bars: 8 letters each, two bytes a letter, each letter $8D up.
const NAMES: i32 = 0x32f7;
/// Numbers 1 to 4 are the four fighters; 5 to 10 the others who can be played.
const FIRST_FOE: i32 = 11;
/// A fighter's own full bar.
const BAR: i32 = 52;

pub static SHEET: Sheet = Sheet {
    fighters: &["Axel", "Blaze", "Skate", "Zan"],
    moves: &[
        Move { name: "One blow", press: "{attack}", harm: &["2", "2", "2", "2"] },
        Move { name: "Dash blow", press: "Forward twice, {attack}", harm: &["1-6", "2-10", "8-12", "8"] },
        Move { name: "Hit behind you", press: "{behind}, or {attack} and {jump}", harm: &["2-4", "6", "2-4", "4"] },
        Move { name: "Y attack", press: "{y}", harm: &["3", "2-4", "2-4", "3"] },
        Move { name: "Special", press: "{special}", harm: &["8", "8", "8", "2"] },
        Move { name: "Forward special", press: "Forward and {special}", harm: &["2-4", "1-4", "2-10", "3-6"] },
        Move { name: "Jump straight up", press: "{jump}, then {attack}", harm: &["4-6", "8", "8", "6"] },
        Move { name: "Jump forward", press: "Forward and {jump}, {attack}", harm: &["6", "6", "6", "1-6"] },
        Move { name: "Jump, strike down", press: "{jump}, Down and {attack}", harm: &["4", "4", "4", "2"] },
    ],
    also: &[["Special, meter empty", "{special}", "Costs you 3"]],
    figures: &[("Walks in a second", &[75, 90, 97, 90])],
    note: "Harm is for each hit, in the game's own units: your full bar is 52. Buttons as the game's options come.",
};

pub const READS: Reads = Reads { status, street };

fn name_of(rom: &[u8], who: i32) -> Option<String> {
    let letter = |i: i32| match (rom.u8(NAMES + who * 16 + i * 2) - 0x8d) as u8 as char {
        // So a blank reads.
        '(' => ' ',
        c => c,
    };
    name((0..8).map(letter).collect())
}

fn status(ram: &[u8]) -> Option<Status> {
    let lives = ram.u16(0xdf8a);
    let alone = ram.u16(GAME_MODE) == PLAYING && ram.u16(P1_STATE) != 0 && ram.u16(P2_STATE) == P2_AWAY;
    let meter = ram.u16(0xf616);
    (alone && lives != 0xffff).then(|| Status {
        // As the counters show it: the lives in reserve.
        lives,
        health: ram.u8(ME + LEFT),
        score: ram.u32(0xdf80),
        next: None,
        special: Some(if meter >= 128 { "Ready".into() } else { format!("{}%", meter * 100 / 128) }),
    })
}

fn street(rom: &[u8], ram: &[u8]) -> Option<Street> {
    let american = rom.u8(0x1f0) == i32::from(b'U') && name_of(rom, 1).as_deref() == Some("Axel");
    let fighter = ram.u8(ME + WHO) - 1;
    (american && status(ram).is_some() && (0..4).contains(&fighter)).then(|| Street {
        fighter: fighter as usize,
        pad: [("special", "A"), ("attack", "B"), ("jump", "C"), ("y", "Y"), ("behind", "Z")].into(),
        foes: foes(rom, ram),
    })
}

fn foes(rom: &[u8], ram: &[u8]) -> Vec<Foe> {
    let foe = |slot: i32| {
        let base = FOES + slot * 0x100;
        let (kind, left, full, x) = (ram.u8(base + WHO), ram.u8(base + LEFT), ram.u8(base + FULL), ram.u16(base + X));
        let seen = (-16..=336).contains(&(x - ram.u16(CAMERA)));
        if ram.u16(base) == 0 || !(FIRST_FOE..64).contains(&kind) || !(1..=full).contains(&left) || !seen {
            return None;
        }
        let side = if x < ram.u16(ME + X) { "left" } else { "right" };
        Some(Foe { slot, kind, name: name_of(rom, kind)?, left, full, guardian: full > BAR, side })
    };
    (0..14).filter_map(foe).collect()
}
