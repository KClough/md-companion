// SPDX-License-Identifier: GPL-3.0-only
//! The names and figures of the cartridge in play, and what work RAM holds of Adol's. The rules are the cartridge's
//! own: it works out strength and defence at $227C, the harm of a blow at $EBF0 and of a hit at $ED38, and what a ring
//! does at $6530. The fan retranslation keeps all of them at the same places.

use crate::areas::has;
use shared::Bytes;

pub const ROOM: i32 = 0xe236;
pub const LEVEL: i32 = 0xe294;
pub const HP: i32 = 0xe296;
pub const HP_MAX: i32 = 0xe298;
pub const POWER: i32 = 0xe29a;
pub const EXPERIENCE: i32 = 0xe29c;
pub const STRENGTH: i32 = 0xe29e;
pub const DEFENCE: i32 = 0xe2a0;
pub const GOLD: i32 = 0xe2aa;
/// One byte a thing: bit 7 owned, bit 6 chosen on the Equipment page. Swords 0-4, armor 5-9, shields 10-14, rings
/// 15-19, items 20-24.
pub const THINGS: i32 = 0xe2b6;
pub const RING_ON: i32 = 0xe2e3;
/// The main program's stack while it waits: return addresses at fixed depths.
pub const TALK: i32 = 0xffdc;
pub const FREE: u32 = 0xe6a;
pub const START_MENU: u32 = 0x1122;
pub const IN_TALK: u32 = 0x110e;

/// Cartridge addresses: the names, and by level or piece the figures.
const NAMES: i32 = 0xa92e;
const LEVEL_HP: i32 = 0x967c;
const LEVEL_BASE: i32 = 0x9696;
const LEVEL_EXPERIENCE: i32 = 0x96b0;
const ADDS: [i32; 3] = [0x96ca, 0x96d6, 0x96e2];
pub const TOP_LEVEL: i32 = 11;
pub const NECKLACE: i32 = 35;

pub const POWER_RING: i32 = 0;
pub const SHIELD_RING: i32 = 1;
pub const TIME_RING: i32 = 2;
pub const HEAL_RING: i32 = 3;
pub const PROTECT_RING: i32 = 4;
pub const FULL_POWER: i32 = 255;
/// Not a thing: ring power filled up at the counter.
pub const RECHARGE: i32 = -1;

pub struct Cartridge {
    pub names: Vec<String>,
    /// Price by thing, read where the shop's own program charges it.
    prices: Vec<(i32, i32)>,
    /// By line (sword, armor, shield) and place on it, the first for nothing worn.
    adds: [[i32; 6]; 3],
    hp: [i32; 12],
    base: [i32; 12],
    experience: [i32; 12],
}

/// A name of the cartridge's list.
pub fn name(rom: &[u8], thing: i32) -> String {
    let start = rom.u32(NAMES + 4 * thing) as i32;
    let dots = (0..24).map(|i| rom.u8(start.saturating_add(i)) as u8);
    dots.take_while(|c| (32..127).contains(c)).map(char::from).collect()
}

impl Cartridge {
    /// None when it is not one these addresses belong to.
    pub fn read(rom: &[u8]) -> Option<Cartridge> {
        // The recount of strength and defence, a blow, and the shop's till, as this program has them.
        let same = rom.u32(0x227c) == 0x3038e294 && rom.u32(0xebf0) == 0x3038e29e && rom.u32(0x8652) == 0x41f8e2b6;
        if rom.len() < 0x100000 || !same {
            return None;
        }
        let names: Vec<String> = (0..=NECKLACE).map(|i| name(rom, i)).collect();
        if names.iter().any(String::is_empty) {
            return None;
        }
        let mut prices = Vec::new();
        for &(asked, item) in crate::shop::QUESTIONS {
            // moveq #item,d0 then move.w #price,d1, a few words after the question.
            for a in (asked + 6..asked + 16).step_by(2) {
                if rom.u16(a) == 0x7000 | item && rom.u16(a + 2) == 0x323c {
                    prices.push((item, rom.u16(a + 4)));
                }
            }
        }
        let level = |from: i32| std::array::from_fn(|i| rom.u16(from + 2 * i as i32));
        Some(Cartridge {
            names,
            prices,
            adds: ADDS.map(|from| std::array::from_fn(|i| rom.u16(from + 2 * i as i32))),
            hp: level(LEVEL_HP),
            base: level(LEVEL_BASE),
            experience: level(LEVEL_EXPERIENCE),
        })
    }

    pub fn price(&self, thing: i32) -> Option<i32> {
        self.prices.iter().rev().find(|p| p.0 == thing).map(|p| p.1)
    }

    pub fn most_hp(&self, level: i32) -> i32 {
        self.hp[level.clamp(0, TOP_LEVEL) as usize]
    }

    /// The experience that brings a level.
    pub fn needed(&self, level: i32) -> Option<i32> {
        self.experience.get(level as usize).copied()
    }

    /// Experience still missing for the next level; none at the highest.
    pub fn to_next(&self, ram: &[u8]) -> Option<i32> {
        self.needed(ram.u16(LEVEL) + 1).map(|need| (need - ram.u16(EXPERIENCE)).max(0))
    }

    /// What a piece of a line adds: `place` -1 for none.
    pub fn adds(&self, line: i32, place: i32) -> i32 {
        self.adds[line as usize][(place + 1) as usize]
    }

    pub fn figures(&self, level: i32, on: [i32; 3]) -> Figures {
        let base = self.base[level.clamp(0, TOP_LEVEL) as usize];
        Figures { strength: base + self.adds(0, on[0]), defence: base + self.adds(1, on[1]) + self.adds(2, on[2]) }
    }
}

#[derive(Clone, Copy)]
pub struct Figures {
    pub strength: i32,
    pub defence: i32,
}

/// The place chosen on one line of the Equipment page, -1 for none.
pub fn chosen(ram: &[u8], line: i32) -> i32 {
    (0..5).find(|i| ram.u8(THINGS + 5 * line + i) & 0x40 != 0).unwrap_or(-1)
}

/// The place on a line that counts: chosen and owned.
pub fn worn(ram: &[u8], line: i32) -> i32 {
    (0..5).find(|i| ram.u8(THINGS + 5 * line + i) == 0xc0).unwrap_or(-1)
}

pub fn worn_now(ram: &[u8]) -> [i32; 3] {
    [0, 1, 2].map(|line| worn(ram, line))
}

/// The ring that is at work now, -1 for none.
pub fn ring_on(ram: &[u8]) -> i32 {
    if ram.u16(POWER) != 0 {
        worn(ram, 3)
    } else {
        -1
    }
}

pub fn owns_a_ring(ram: &[u8]) -> bool {
    (0..5).any(|i| has(ram, 15 + i))
}

/// Seconds a ring lasts on `power`.
pub fn lasting(ring: i32, power: i32) -> i32 {
    let each = if ring == PROTECT_RING { 8 } else { 32 };
    (f64::from(power * each) / 59.92).round() as i32
}

/// Minutes and seconds, "1:47".
pub fn clock(seconds: i32) -> String {
    format!("{}:{:02}", seconds / 60, seconds % 60)
}
