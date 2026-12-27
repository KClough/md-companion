// SPDX-License-Identifier: GPL-3.0-only
//! Names of gear and things, as the cartridge writes them: the translations do not agree, and the player reads them beside
//! the same names on the game's screen. A copy that does not write them in Latin letters gets our words, which follow the
//! official English.

use shared::Bytes;
use std::collections::HashMap;

static SWORDS: &[&str] = &[
    "Asha's",
    "Khan's",
    "Shah's",
    "Cyrus's",
    "Caliph's",
    "Ishtar's",
    "Babel",
    "Legendary",
];
static SHIELDS: &[&str] = &["Plain", "Flame", "Thunder", "Ice", "Steel", "Rainbow", "Magic", "Legend"];
static ARMOUR: &[&str] = &[
    "Traveler's",
    "Warrior's",
    "Knight's",
    "Hero's",
    "Legendary",
    "Debug",
    "Debug",
    "Debug",
];
static THINGS: &[&str] = &[
    "Herb",
    "Medicine",
    "Magic Lamp",
    "Pepelogoo Egg",
    "Courage Crystal",
    "Key",
    "Bomb",
    "Bucket",
    "Water Bucket",
    "Gold Bar",
    "Statue 1",
    "Statue 2",
    "Statue 3",
    "Statue 4",
    "Statue 5",
    "Map",
    "Earth Medallion",
    "Moon Medallion",
    "Sun Medallion",
    "Wind Medallion",
    "Magic Carpet",
];

/// Where every copy keeps the address of its lists, and where the official releases keep that of the English ones.
const LISTS: i32 = 0x7c014;
const ENGLISH_LISTS: i32 = 0x154f34;
/// The routine that finds a text. The official releases call one of their own on the way, which asks for the language. The
/// fan translations look each address up in a table of moved texts: old and new address, to $FFFFFFFF.
const FINDER: i32 = 0x19f84;
const ASKS_LANGUAGE: u32 = 0x154f98;
const LOOKS_UP: u32 = 0x171000;
const MOVED: i32 = 0x160000;
/// Bytes from here on stand for a name out of one of four lists: people, gear, places, sundries. The next byte says which.
const NAMED: i32 = 0xb4;
const GEAR: i32 = 1;
const END: i32 = 0xff;
/// The gear's names, and all that the list holds.
const PIECES: usize = 21;
const ALL: usize = 0x30;

fn ours(id: usize) -> String {
    match id {
        0..=7 => format!("{} Sword", SWORDS[id]),
        8..=15 => format!("{} Shield", SHIELDS[id - 8]),
        16..=23 => format!("{} Armor", ARMOUR[id - 16]),
        _ => id.checked_sub(0x1b).and_then(|n| THINGS.get(n)).map_or_else(|| format!("Item {id}"), |name| name.to_string()),
    }
}

fn calls(rom: &[u8], at: i32, to: u32) -> bool {
    rom.u16(at) == 0x4eb9 && rom.u32(at + 2) == to
}

struct Texts<'a> {
    rom: &'a [u8],
    moved: HashMap<i32, i32>,
    base: i32,
}

impl Texts<'_> {
    /// None for a text that is not in Latin letters.
    fn read(&self, list: i32, id: i32, deep: i32) -> Option<String> {
        let rom = self.rom;
        let names = self.base + rom.u16(self.base + 2 * list);
        let place = names + rom.u16(names + 2 * id);
        let mut at = *self.moved.get(&place).unwrap_or(&place);
        let mut out = String::new();
        while (at as usize) < rom.len() && rom.u8(at) != END {
            match rom.u8(at) {
                c if (NAMED..NAMED + 4).contains(&c) && deep < 2 => {
                    at += 1;
                    out += &self.read(c - NAMED, rom.u8(at), deep + 1)?;
                }
                // The French copy draws its "é" in the place of this mark.
                0x7c => out.push('é'),
                c @ (0x20 | 0x27 | 0x2d | 0x30..=0x7a) => out.push(c as u8 as char),
                _ => return None,
            }
            if out.chars().count() > 32 {
                return None;
            }
            at += 1;
        }
        Some(out.trim().to_string()).filter(|out| !out.is_empty())
    }
}

pub struct Names(Vec<String>);

impl Names {
    pub fn read(rom: &[u8]) -> Names {
        let base = rom.address(if calls(rom, FINDER + 10, ASKS_LANGUAGE) { ENGLISH_LISTS } else { LISTS });
        let mut moved = HashMap::new();
        if calls(rom, FINDER, LOOKS_UP) {
            let pairs = (MOVED..rom.len() as i32 - 8).step_by(8);
            moved.extend(pairs.take_while(|&at| rom.u32(at) != u32::MAX).map(|at| (rom.address(at), rom.address(at + 4))));
        }
        let texts = Texts { rom, moved, base };
        let known = (1..rom.len() as i32 - 0x1000).contains(&base);
        let read: Vec<Option<String>> = (0..ALL).map(|id| known.then(|| texts.read(GEAR, id as i32, 0)).flatten()).collect();
        let has_words = |name: &String| name.as_bytes().windows(3).any(|three| three.iter().all(u8::is_ascii_lowercase));
        // Otherwise the list is written another way, and some would be read by chance.
        let latin = read[..PIECES].iter().all(|name| name.as_ref().is_some_and(has_words));
        Names(read.into_iter().enumerate().map(|(id, name)| name.filter(|_| latin).unwrap_or_else(|| ours(id))).collect())
    }

    /// By the game's number of the piece or thing.
    pub fn of(&self, id: i32) -> String {
        self.0.get(id as usize).cloned().unwrap_or_else(|| ours(id as usize))
    }
}
