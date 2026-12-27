// SPDX-License-Identifier: GPL-3.0-only
//! The cartridge's tables of items, classes, spells, ranges and ground, named as in the public disassembly SF1DISASM.

use shared::Bytes;

/// Names, each after its length.
const ITEM_NAMES: i32 = 0x25640;
const CLASS_NAMES: i32 = 0x25d6c;
const SPELL_NAMES: i32 = 0x26404;
/// 16 bytes an item: a bit for each class that may wear it, its kind, what wearing it adds, its range and spell, its price.
const ITEMS: i32 = 0x25916;
pub const ITEM_COUNT: i32 = 63;
/// 8 bytes a class: how it moves, its foes' action, its resistances, its blow's range and effect.
const CLASSES: i32 = 0x260bc;
/// 4 bytes a spell and level: range, effect, cost.
const SPELLS: i32 = 0x26466;
/// 8 bytes each: an effect's element and power; a range's most and least distance, and its area.
const EFFECTS: i32 = 0x20a04;
const RANGES: i32 = 0x23178;
/// For each way to move, 16 kinds of ground: the cost of a square (255 closed), and its land effect in percent.
const MOVE_COST: i32 = 0x26566;
const LAND_EFFECT: i32 = 0x265e6;
/// 4 bytes a terrain number, the first its kind.
const GROUND: i32 = 0x269fe;
const GROUND_END: i32 = 0x26bf2;

/// No element.
pub const NONE: i32 = 7;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Weapon,
    Ring,
    Other,
}

/// What wearing a thing adds to: attack, defence, agility, move.
pub type Stats = [i32; 4];
pub const SHORT: [&str; 4] = ["AT", "DF", "AG", "MV"];
/// The figures of a level or a promotion.
pub const GROWS: [&str; 5] = ["Attack", "Defence", "Agility", "HP", "MP"];

#[derive(Clone, Debug, PartialEq)]
pub struct Item {
    pub index: i32,
    pub name: String,
    classes: u32,
    pub kind: Kind,
    pub adds: Stats,
    pub price: i32,
    /// Once worn, it does harm of its own.
    pub cursed: bool,
    /// The spell it casts when used, and its level.
    pub casts: Option<[i32; 2]>,
    /// How far a weapon strikes, when not one square.
    pub reach: Option<[i32; 2]>,
    /// The hit points it gives back, from the lowest to the highest roll.
    pub heals: Option<[i32; 2]>,
}

impl Item {
    pub fn worn_by(&self, class: i32) -> bool {
        self.kind != Kind::Other && self.classes >> (class & 31) & 1 != 0
    }
}

/// How far something reaches, and how many squares around the target it takes too.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Reach {
    pub near: i32,
    pub far: i32,
    pub area: i32,
}
say::fields!(Reach { near, far, area });

#[derive(Clone, Debug, Default)]
pub struct Tables {
    pub items: Vec<Item>,
    /// The Force's classes, then the foes'.
    pub classes: Vec<String>,
    pub spells: Vec<String>,
}

fn names(rom: &[u8], start: i32, end: i32, most: usize) -> Vec<String> {
    let mut out = Vec::new();
    let mut at = start;
    while at < end && out.len() < most {
        let mut name = String::new();
        for i in 1..=rom.u8(at) {
            match rom.u8(at + i) {
                // A tab breaks a long name over two lines: a space, or nothing after a hyphen.
                9 if name.ends_with('-') => {}
                9 => name.push(' '),
                c => name.push(c as u8 as char),
            }
        }
        out.push(name);
        at += 1 + rom.u8(at);
    }
    out
}

/// Whether the tables are where they are read.
pub fn fits(rom: &[u8]) -> bool {
    let first = |at: i32, name: &str| names(rom, at, at + 1, 1).first().is_some_and(|n| n == name);
    first(ITEM_NAMES, "Medical Herb") && first(CLASS_NAMES, "SDMN") && first(SPELL_NAMES, "HEAL")
}

pub fn class_byte(rom: &[u8], class: i32, at: i32) -> i32 {
    rom.u8(CLASSES + class * 8 + at)
}

pub fn class_resists(rom: &[u8], class: i32) -> i32 {
    rom.u16(CLASSES + class * 8 + 2)
}

/// The effect's element and power.
pub fn effect(rom: &[u8], n: i32) -> (i32, i32) {
    (rom.u8(EFFECTS + n * 8 + 2), rom.u8(EFFECTS + n * 8 + 3))
}

pub fn reach(rom: &[u8], range: i32) -> Reach {
    let at = RANGES + range * 8;
    Reach { near: rom.u8(at + 1), far: rom.u8(at), area: rom.u8(at + 2) & 0x7f }
}

/// A spell's range, effect and cost; levels count from 1.
pub fn spell(rom: &[u8], index: i32, level: i32) -> [i32; 3] {
    [0, 1, 2].map(|i| rom.u8(SPELLS + (index * 4 + level - 1) * 4 + i))
}

/// An item's kind word, and a byte of its record.
pub fn item_kind(rom: &[u8], item: i32) -> i32 {
    rom.u16(ITEMS + item * 16 + 4)
}

pub fn item_byte(rom: &[u8], item: i32, at: i32) -> i32 {
    rom.u8(ITEMS + item * 16 + at)
}

pub fn ground_kind(rom: &[u8], terrain: i32) -> i32 {
    if terrain < (GROUND_END - GROUND) / 4 { rom.u8(GROUND + terrain * 4) } else { 0 }
}

/// The game's own reading, whatever the number.
pub fn ground_byte(rom: &[u8], terrain: i32) -> i32 {
    rom.u8(GROUND + terrain * 4)
}

/// None where that way to move is closed.
pub fn move_cost(rom: &[u8], way: i32, kind: i32) -> Option<i32> {
    Some(rom.u8(MOVE_COST + way * 16 + kind)).filter(|&cost| cost != 255)
}

pub fn land_effect(rom: &[u8], way: i32, kind: i32) -> i32 {
    rom.u8(LAND_EFFECT + way * 16 + kind)
}

pub const WEAPON: i32 = 0x100;
const RING: i32 = 0x200;
const USED: i32 = 0x400;
const CURSED: i32 = 0x2000;

fn item(rom: &[u8], index: i32, name: String) -> Item {
    let at = ITEMS + index * 16;
    let kind = item_kind(rom, index);
    let worn = kind & (WEAPON | RING) != 0;
    let mut adds = [0; 4];
    let to: &[usize] = match rom.u8(at + 6) {
        0 | 4 => &[0],
        1 => &[1],
        2 => &[2],
        3 => &[3],
        5 => &[0, 1],
        _ => &[],
    };
    to.iter().for_each(|&i| adds[i] = rom.u8(at + 7));
    let casts = rom.u8(at + 9);
    let range = rom.u8(at + 12);
    let far = reach(rom, range);
    let power = effect(rom, casts).1;
    // An item names the effect alone. Spell 14 shares its effects with another.
    let cast_by = || (0..64).find(|i| i >> 2 != 14 && spell(rom, i >> 2, (i & 3) + 1)[1] == casts).map(|i| [i >> 2, (i & 3) + 1]);
    Item {
        index,
        name,
        classes: rom.u32(at),
        kind: if kind & WEAPON != 0 { Kind::Weapon } else if kind & RING != 0 { Kind::Ring } else { Kind::Other },
        adds,
        price: rom.u16(at + 14),
        cursed: kind & CURSED != 0 && worn,
        casts: if kind & USED != 0 && worn { cast_by() } else { None },
        reach: (kind & WEAPON != 0 && range != 0xff && far.far > 1).then_some([far.near, far.far]),
        // The herb, the seed and the Shower of Cure.
        heals: matches!(casts, 15 | 16 | 18).then_some([power * 80 / 100, power]),
    }
}

impl Tables {
    pub fn read(rom: &[u8]) -> Tables {
        let named = names(rom, ITEM_NAMES, ITEMS, ITEM_COUNT as usize);
        Tables {
            items: (0..).zip(named).map(|(n, name)| item(rom, n, name)).collect(),
            classes: names(rom, CLASS_NAMES, CLASSES, 255),
            spells: names(rom, SPELL_NAMES, SPELLS, 16),
        }
    }

    pub fn item(&self, n: i32) -> Option<&Item> {
        self.items.get(n as usize)
    }

    pub fn item_name(&self, n: i32) -> String {
        self.item(n).map_or(format!("Item {n}"), |i| i.name.clone())
    }

    pub fn class(&self, n: i32) -> String {
        self.classes.get(n as usize).cloned().unwrap_or_else(|| format!("Class {n}"))
    }

    pub fn spell(&self, n: i32) -> String {
        self.spells.get(n as usize).cloned().unwrap_or_else(|| "Spell".into())
    }

    /// How a class moves.
    pub fn way(&self, rom: &[u8], class: i32) -> i32 {
        if (class as usize) < self.classes.len() { class_byte(rom, class, 0) } else { 1 }
    }
}
