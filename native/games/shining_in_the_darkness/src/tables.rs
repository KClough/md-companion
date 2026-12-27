// SPDX-License-Identifier: GPL-3.0-only
//! The cartridge's items, spells and shop goods, and what was unpacked from it.
//!
//! An item's record is 8 bytes at $1224: its kind (bits 0 to 2) with bit 3 for a blow at a whole group and bit 7 for a
//! curse, who can use it (bit 0 the hero, 1 Milo, 2 Pyra), its price, and two effects.

use crate::battle::Foe;
use crate::labyrinth::Floors;
use shared::Bytes;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

const ITEMS: i32 = 0x1224;
pub const ITEM_COUNT: i32 = 0x7f;
const FIRST_NAMES: i32 = 0x69e4;
const LAST_NAMES: i32 = 0x6ddb;
const SPELL_NAMES: i32 = 0x74b2;
const SPELL_COUNT: usize = 0x13;
/// What the shops' own lists hold; any other piece is rare.
const LISTED: usize = 0x20008;
const LISTED_COUNT: usize = 50;

pub const WEAPON: i32 = 0;
pub const HELM: i32 = 3;

#[derive(Clone, Copy, Debug)]
pub struct Effect {
    /// Bit 7: only while the piece is worn. Bit 6: a percentage. The low five bits: of what.
    pub code: i32,
    pub value: i32,
}

pub struct Item {
    pub id: i32,
    pub name: String,
    pub kind: i32,
    pub group: bool,
    pub cursed: bool,
    /// Bit 0 the hero, 1 Milo, 2 Pyra.
    pub who: i32,
    pub price: i32,
    pub effects: [Effect; 2],
}

impl Item {
    /// A weapon, armour, a shield or a helm.
    pub fn is_gear(&self) -> bool {
        self.kind <= HELM
    }

    /// Effects that count without being worn.
    pub fn works_unworn(&self) -> bool {
        !self.is_gear() && self.effects.iter().any(|e| e.code != 0 && e.code & 0x80 == 0)
    }

    /// A shop buys at three quarters of the price ($203DC).
    pub fn sells_for(&self) -> i32 {
        self.price * 3 / 4
    }
}

/// Whether the cartridge is this one: its first item, a knife all three can use, 100 gold, attack 5, and the lengths of the
/// first two names.
pub fn fits(rom: &[u8]) -> bool {
    let first = [0x10, 0x07, 0x00, 0x64, 0x80, 0x05];
    rom.get(ITEMS as usize..).is_some_and(|b| b.starts_with(&first)) && rom.u8(FIRST_NAMES) == 8 && rom.u8(LAST_NAMES) == 6
}

/// Names are kept as a length (itself counted) and letters in the game's own codes, 0 a space.
fn names(rom: &[u8], mut at: i32, count: usize) -> Vec<String> {
    let letter = |c: i32| match c {
        0x01..=0x0a => (b'0' + c as u8 - 1) as char,
        0x25..=0x3e => (b'A' + c as u8 - 0x25) as char,
        0x3f => '\'',
        0x43 => '-',
        _ => ' ',
    };
    let next = |_| {
        let long = rom.u8(at);
        let name = (1..long).map(|i| letter(rom.u8(at + i))).collect();
        at += long.max(1);
        name
    };
    (0..count).map(next).collect()
}

pub struct Cart {
    pub rom: Rc<[u8]>,
    items: Vec<Item>,
    /// As the panel writes its own words: "Blaze".
    spells: Vec<String>,
    listed: Vec<u8>,
    pub foe_names: Vec<String>,
    pub foes: RefCell<HashMap<i32, Option<Rc<Foe>>>>,
    pub floors: RefCell<Option<Floors>>,
}

impl Cart {
    pub fn new(rom: &[u8]) -> Option<Cart> {
        if !fits(rom) {
            return None;
        }
        let count = ITEM_COUNT as usize;
        let item = |(id, (first, last)): (i32, (String, String))| {
            let at = ITEMS + id * 8;
            let kind = rom.u8(at);
            Item {
                id,
                name: format!("{first}{last}").trim().into(),
                kind: kind & 7,
                group: kind & 8 != 0,
                cursed: kind & 0x80 != 0,
                who: rom.u8(at + 1) & 7,
                price: rom.u16(at + 2),
                effects: [4, 6].map(|n| Effect { code: rom.u8(at + n), value: rom.u8(at + n + 1) }),
            }
        };
        let both = names(rom, FIRST_NAMES, count).into_iter().zip(names(rom, LAST_NAMES, count));
        let spell = |name: String| name[..1].to_string() + &name[1..].to_lowercase();
        Some(Cart {
            rom: rom.into(),
            items: (0..).zip(both).map(item).collect(),
            spells: names(rom, SPELL_NAMES, SPELL_COUNT).into_iter().map(|n| if n.is_empty() { n } else { spell(n) }).collect(),
            listed: rom[LISTED..][..LISTED_COUNT].to_vec(),
            foe_names: names(rom, crate::battle::FOE_NAMES, crate::battle::FOE_COUNT as usize),
            foes: RefCell::default(),
            floors: RefCell::default(),
        })
    }

    /// The item of a place in a bag, whether it is worn or not.
    pub fn item(&self, id: i32) -> Option<&Item> {
        self.items.get((id & 0x7f) as usize)
    }

    pub fn spell(&self, id: i32) -> &str {
        self.spells.get(id as usize).map_or("", |s| s)
    }

    /// In the shops' own lists.
    pub fn is_listed(&self, id: i32) -> bool {
        self.listed.iter().any(|&l| i32::from(l) == id)
    }
}
