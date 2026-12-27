// SPDX-License-Identifier: GPL-3.0-only
//! What Comix Zone keeps in work RAM. The US, Europe and Japan releases keep the variables at the same places.

use shared::Bytes;

/// Health, a signed word: $04FF when full, zero or less when the hero is down.
pub const HEALTH: i32 = 0xbf04;
pub const FULL_HEALTH: i32 = 0x04ff;
/// Continues left, a signed byte. Below zero the game is over.
pub const CONTINUES: i32 = 0xbf06;
/// The page being played, 0 to 5 (two for each of the three episodes).
pub const PAGE: i32 = 0xbf1e;
/// The panel the hero is in: its place in the page's list of panels, from 0.
pub const PANEL: i32 = 0xbf24;
/// The three item slots: each holds the address of the item's record, or 0.
pub const ITEM_SLOTS: [i32; 3] = [0xbefa, 0xbefc, 0xbefe];
/// The low word of the pointer to the hero's record.
pub const HERO: i32 = 0xbf54;
/// The camera's top left corner on the page, signed words.
pub const CAMERA_X: i32 = 0xc004;
pub const CAMERA_Y: i32 = 0xc002;
/// Bit 15 of the pad word is set while a six-button pad answers.
pub const PAD: i32 = 0xc18c;
/// The eight palettes of the page, 16 colour words each, which the game copies to the chip part-way down a picture.
pub const PALETTES: i32 = 0xc044;
/// The game's own Control choices, a byte each: how A, B and C are dealt out (0 to 5) and what the Custom button does
/// (0 to 4). Europe and Japan keep a language byte before them.
pub const CONTROL_US: i32 = 0xbfcd;
pub const CONTROL_ABROAD: i32 = 0xbfce;

/// Offsets inside a record (the hero, an enemy, an item, a crate).
const X: i32 = 0x0c;
const Y: i32 = 0x0e;
const KIND: i32 = 0x12;
const MOVE: i32 = 0x28;

/// The item the game keeps out of sight: nothing is drawn, and Down does not pick it up.
pub const HIDDEN_ITEM: i32 = 0x3001;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Thing {
    /// The record's address in work RAM.
    pub at: i32,
    pub kind: i32,
    pub x: i32,
    pub y: i32,
    pub step: i32,
}

pub fn thing(ram: &[u8], at: i32) -> Thing {
    Thing { at, kind: ram.u16(at + KIND), x: ram.s16(at + X), y: ram.s16(at + Y), step: ram.u16(at + MOVE) }
}

/// The hero's record; none before a page has started.
pub fn hero(ram: &[u8]) -> Option<Thing> {
    let at = ram.u16(HERO);
    (at >= 0x5000 && ram.u16(HERO - 2) == 0xffff).then(|| thing(ram, at))
}

/// Every record in the page's working memory that looks live: the game keeps each one's position twice with a pointer
/// between. The memory is shared with picture data, so a caller keeps only the kinds it knows.
pub fn things(ram: &[u8]) -> Vec<Thing> {
    let word = |at| ram.u16(at);
    (0x5000..0xbe00)
        .step_by(2)
        // A record in use starts with a pointer into work RAM; a freed one keeps its other fields.
        .filter(|&at| word(at) == 0xffff && word(at + 0x16) == 0xffff && word(at + 0x18) >= 0x5000)
        .filter(|&at| word(at + 8) == 0 && word(at + 0x10) != 0)
        .filter(|&at| word(at + 0x1a) == word(at + X) && word(at + 0x1c) == word(at + Y))
        .map(|at| thing(ram, at))
        .collect()
}

/// The kind of thing is in its top nibble.
pub fn is_item(kind: i32) -> bool {
    kind >> 12 == 3
}

/// What each item slot holds: the item's kind, or 0.
pub fn item_slots(ram: &[u8]) -> [i32; 3] {
    ITEM_SLOTS.map(|slot| match ram.u16(slot) {
        0 => 0,
        at => ram.u16(at + KIND),
    })
}
