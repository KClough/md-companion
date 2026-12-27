// SPDX-License-Identifier: GPL-3.0-only
//! The fighters' moves and the foes on the street, for the second screen. The harm of a move is the number the game holds
//! in the attacking fighter ($34 of his record) as the move runs, read with each fighter in Round 1.

use crate::wideview::{MODE, PLAYERS, PLAYING};
use shared::streetpages::{Foe, Move, Reads, Sheet, Status, Street};
use shared::Bytes;

/// Player 1's record.
const ME: i32 = 0xb800;
/// 0 Axel, 1 Adam, 2 Blaze.
const FIGHTER: i32 = ME + 0x50;
/// The control setting of the options screen: which pad button does what.
const CONTROL: i32 = 0xffc8;
/// The game's own list of the guardian whose bar it draws.
const GUARDIAN_FLAG: i32 = 0xf500;
const GUARDIAN_AT: i32 = 0xf502;
/// Where the camera is along the street.
const CAMERA: i32 = 0xe006;

pub static SHEET: Sheet = Sheet {
    fighters: &["Axel", "Adam", "Blaze"],
    moves: &[
        Move { name: "One blow", press: "{attack}", harm: &["1", "1", "1"] },
        Move { name: "A whole row of blows", press: "{attack} again and again", harm: &["5", "5", "5"] },
        Move { name: "Hit behind you", press: "{attack} and {jump} together", harm: &["3", "3", "2"] },
        Move { name: "Jump straight up", press: "{jump}, then {attack}", harm: &["3", "3", "2"] },
        Move { name: "Jump forward", press: "Forward and {jump}, {attack}", harm: &["3", "3", "2"] },
        Move { name: "Held: strike", press: "{attack}", harm: &["2", "2", "2"] },
        Move { name: "Held: throw back", press: "Back and {attack}", harm: &["4", "4", "4"] },
        Move { name: "Held: over, then slam", press: "{jump}, then {attack}", harm: &["5", "5", "5"] },
    ],
    also: &[["Police special", "{special} (one call)", "Clears ordinary foes"]],
    figures: &[("Walks in a second", &[90, 75, 98]), ("Jumps up", &[35, 45, 55])],
    note: "Harm is in the game's own units of a foe's strength.",
};

pub const READS: Reads = Reads { status, street };

/// A one-player street is running.
fn in_street(ram: &[u8]) -> bool {
    ram.u16(MODE) == PLAYING && ram.u8(PLAYERS) == 1
}

fn status(ram: &[u8]) -> Option<Status> {
    let calls = ram.u8(0xff21);
    in_street(ram).then(|| Status {
        lives: ram.u8(0xff20),
        health: ram.u8(0xb833),
        // Eight decimal digits, four bits each.
        score: format!("{:x}", ram.u32(0xff08)).parse().unwrap_or(0),
        next: None,
        special: Some(if calls == 1 { "1 police call".into() } else { format!("{calls} police calls") }),
    })
}

fn street(_rom: &[u8], ram: &[u8]) -> Option<Street> {
    // Special, attack and jump under each of the game's three control settings.
    let [special, attack, jump] = match ram.u16(CONTROL) {
        1 => ["C", "A", "B"],
        2 => ["B", "C", "A"],
        _ => ["A", "B", "C"],
    };
    in_street(ram).then(|| Street {
        fighter: ram.u8(FIGHTER).min(2) as usize,
        pad: [("special", special), ("attack", attack), ("jump", jump)].into(),
        foes: foes(ram),
    })
}

/// Everybody in the picture who still has strength. Kinds $20 to $5F are fighters (Round 1's foes are $20 to $26, its
/// guardian $56); what lies on the ground and what flies has no strength or another number.
fn foes(ram: &[u8]) -> Vec<Foe> {
    let marked = if ram.u8(GUARDIAN_FLAG) != 0 { ram.u16(GUARDIAN_AT) } else { 0 };
    let mine = ram.u16(ME + 0x10);
    let foe = |slot: i32| {
        let base = 0xb900 + slot * 0x80;
        let (kind, left, x) = (ram.u8(base), ram.s16(base + 0x32), ram.u16(base + 0x10));
        let seen = (-16..=336).contains(&(x - ram.u16(CAMERA)));
        let guardian = kind >= 0x50 || base == marked;
        ((0x20..0x60).contains(&kind) && (1..=200).contains(&left) && seen).then(|| Foe {
            slot,
            kind,
            name: if guardian { "Guardian" } else { "Foe" }.into(),
            left,
            full: 0,
            guardian,
            side: if x < mine { "left" } else { "right" },
        })
    };
    (0..30).filter_map(foe).collect()
}
