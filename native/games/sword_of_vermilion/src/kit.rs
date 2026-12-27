// SPDX-License-Identifier: GPL-3.0-only
//! What the hero holds and wears, and the cartridge's figures and prices for it.

use crate::world::World;
use mdpages::ui::thousands;
use shared::Bytes;

/// RAM. Kims are 6 digits of coded decimal in the low three bytes.
const KIMS: i32 = 0xc620;
pub const HP: i32 = 0xc62c;
pub const MAX_HP: i32 = 0xc62e;
pub const MAX_MP: i32 = 0xc630;
pub const MP: i32 = 0xc632;
pub const STR: i32 = 0xc634;
pub const AC: i32 = 0xc636;
pub const INT: i32 = 0xc638;
pub const DEX: i32 = 0xc63a;
pub const LUK: i32 = 0xc63c;
pub const LEVEL: i32 = 0xc640;
pub const POISONED: i32 = 0xc642;
/// A poison that no church cures.
pub const STRONG_POISON: i32 = 0xc76c;
pub const TOWN: i32 = 0xc40c;

/// The states of `automap::STATE` in a fight.
pub const FIGHT: [i32; 2] = [0x0f, 0x10];

/// The kinds of thing that shops' lists and chests hold.
pub const GOODS: usize = 0;
pub const KIT: usize = 1;
pub const BOOK: usize = 2;
/// Each kind's list in RAM: how many, then a word each.
pub const BAGS: [i32; 3] = [0xc442, 0xc482, 0xc462];
pub const FULL: usize = 8;

pub const SWORD: usize = 0;
pub const SHIELD: usize = 1;
pub const ARMOUR: usize = 2;
pub const SLOTS: [&str; 3] = ["Sword", "Shield", "Armour"];
/// What is worn, by slot, and the battle book readied. The word is negative where there is nothing.
pub const ON: [i32; 3] = [0xc4d0, 0xc4d2, 0xc4d4];
pub const READIED: i32 = 0xc4d6;
pub const NONE: i32 = 0x8000;
/// In the word of a thing in a bag: worn or readied, cursed, needed by the quest.
pub const WORN: i32 = 0x8000;
pub const CURSED: i32 = 0x0200;
pub const QUEST: i32 = 0x0100;

/// The cartridge: what a piece adds to STR or AC ($251C8), and tables of prices for each kind and town.
const FIGURES: i32 = 0x251c8;
const STOCKS: i32 = 0x21fb0;
const PRICES: i32 = 0x220b0;
/// Shops pay the same in every town.
const SALES: i32 = 0x221b0;
pub const MP_COST: i32 = 0x2267e;
/// The swords and the armour that chests give with a curse.
const CURSED_IDS: [i32; 3] = [0x0e, 0x0f, 0x38];

/// A number of coded decimal.
pub fn coded(value: u32) -> i64 {
    (0..8).rev().fold(0, |sum, digit| sum * 10 + i64::from((value >> (digit * 4) & 15).min(9)))
}

pub fn n(value: impl Into<i64>) -> String {
    thousands(value.into())
}

pub fn kims(ram: &[u8]) -> i64 {
    coded(ram.u32(KIMS) & 0xff_ffff)
}

pub fn price(rom: &[u8], at: i32) -> i64 {
    coded(rom.u32(at))
}

/// The words of a bag.
pub fn bag(ram: &[u8], kind: usize) -> Vec<i32> {
    (0..ram.u16(BAGS[kind]).min(10)).map(|n| ram.u16(BAGS[kind] + 2 + n * 2)).collect()
}

pub fn holds(ram: &[u8], kind: usize, id: i32) -> bool {
    bag(ram, kind).iter().any(|word| word & 0xff == id)
}

/// AC takes an eighth of itself off every hit.
pub fn blocks(ac: i32) -> i32 {
    ac >> 3
}

#[derive(Clone, Debug, PartialEq)]
pub struct Piece {
    pub id: i32,
    pub name: String,
    pub slot: usize,
    /// What it adds to STR for a sword, to AC for the rest.
    pub value: i32,
    pub cursed: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Book {
    pub id: i32,
    pub name: String,
    pub mp: i32,
}

pub struct Tables {
    pub goods: Vec<String>,
    kit: Vec<Piece>,
    pub books: Vec<Book>,
}

impl Tables {
    /// None for a cartridge whose tables are elsewhere: these are the first figures of two of them.
    pub fn read(rom: &[u8], world: &World) -> Option<Tables> {
        if rom.u32(FIGURES) != 0x001c_0029 || rom.u32(MP_COST) != 0x0003_0009 {
            return None;
        }
        let piece = |(name, id): (&String, i32)| Piece {
            id,
            name: name.clone(),
            slot: match id {
                0x28.. => ARMOUR,
                0x14.. => SHIELD,
                _ => SWORD,
            },
            value: rom.u16(FIGURES + id * 2),
            cursed: CURSED_IDS.contains(&id),
        };
        let book = |(name, id): (&String, i32)| Book { id, name: name.clone(), mp: rom.u16(MP_COST + id * 2) };
        Some(Tables {
            goods: world.items.clone(),
            kit: world.equipment.iter().zip(0..).map(piece).collect(),
            books: world.spells.iter().zip(0..).map(book).collect(),
        })
    }

    /// The piece of a word; the word says whether it is still cursed.
    pub fn piece(&self, word: i32) -> Option<Piece> {
        Some(Piece { cursed: word & CURSED != 0, ..self.kit.get((word & 0xff) as usize)?.clone() })
    }

    pub fn book(&self, word: i32) -> Option<&Book> {
        self.books.get((word & 0xff) as usize)
    }

    pub fn worn(&self, ram: &[u8], slot: usize) -> Option<Piece> {
        self.piece(Some(ram.u16(ON[slot])).filter(|word| word & NONE == 0)?)
    }

    pub fn cursed(&self, ram: &[u8]) -> Vec<Piece> {
        (SWORD..=ARMOUR).filter_map(|slot| self.worn(ram, slot)).filter(|p| p.cursed).collect()
    }
}

/// What any shop pays.
pub fn sale(rom: &[u8], kind: usize, id: i32) -> i64 {
    price(rom, rom.address(SALES + kind as i32 * 4) + id * 4)
}

pub struct Stocked {
    pub word: i32,
    pub price: i64,
}

/// What a kind of shop has in this town; nothing where no such shop stands.
pub fn stock(ram: &[u8], rom: &[u8], kind: usize) -> Vec<Stocked> {
    let town = ram.u16(TOWN);
    let at = (town & 15) * 16 + kind as i32 * 4;
    let (list, prices) = (rom.address(STOCKS + at), rom.address(PRICES + at));
    let count = rom.u16(list);
    // The last two towns have no item shop: their place in the table points at another list.
    if count > FULL as i32 || kind == GOODS && town > 13 {
        return Vec::new();
    }
    (0..count).map(|i| Stocked { word: rom.u16(list + 2 + i * 2), price: price(rom, prices + i * 4) }).collect()
}
