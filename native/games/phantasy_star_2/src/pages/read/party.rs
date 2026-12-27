// SPDX-License-Identifier: GPL-3.0-only
//! The party, and the enemies of a battle.

use crate::ram::*;
use shared::starpages::{Enemy, Member};
use shared::Bytes;

/// The groups of enemies, at most two: the number in it less one, and its enemy number. `$FFFF`: none.
pub const GROUPS: i32 = 0xcb10;
/// A record for each enemy, the first group's first, laid out as a member's.
pub const ENEMIES: i32 = 0xc200;

/// The party in the game's order; empty when the records do not look like one.
pub fn party(ram: &[u8]) -> Vec<Member> {
    let count = ram.u16(PARTY_LESS_ONE) + 1;
    if count > MOST_MEMBERS || (0..count).any(|i| ram.u16(PARTY + i * 2) >= 8) {
        return Vec::new();
    }
    let member = |(i, at): (usize, i32)| {
        let (hp, hp_max, level) = (ram.u16(at + HP), ram.u16(at + HP_MOST), ram.u16(at + LEVEL));
        if hp_max == 0 || level == 0 || hp_max > 9999 || level > 999 {
            return None;
        }
        let status = ram.u8(at + STATUS);
        let held = [(ram.u8(at + PARALYSIS) != 0, "paralysed"), (status & ASLEEP != 0, "asleep")];
        let conditions: Vec<&str> = held.into_iter().filter(|h| h.0).map(|h| h.1).collect();
        let name = member_name(ram, at);
        Some(Member {
            name: if name.is_empty() { (ram.u16(PARTY + i as i32 * 2) + 1).to_string() } else { name },
            level,
            hp,
            hp_max,
            tp: ram.u16(at + TP),
            tp_max: ram.u16(at + TP_MOST),
            poisoned: status & POISONED != 0,
            down: hp == 0,
            conditions: (!conditions.is_empty()).then_some(conditions),
        })
    };
    members(ram).into_iter().enumerate().map(member).collect::<Option<_>>().unwrap_or_default()
}

/// The enemies' names: ten letters each, found by the code that reads them.
pub struct Names<'a> {
    rom: &'a [u8],
    table: Option<i32>,
}

impl<'a> Names<'a> {
    /// Where the table is, to be looked for once.
    pub fn find(rom: &[u8]) -> Option<i32> {
        // lea (table).l,a3 / move.w d0,d1 / mulu.w #$A,d1
        let reads = |at: i32| rom.u16(at) == 0x47f9 && rom.u16(at + 6) == 0x3200 && rom.u32(at + 8) == 0xc2fc_000a;
        let at = (0..rom.len() as i32 - 11).step_by(2).find(|&at| reads(at))?;
        Some(rom.address(at + 2)).filter(|&table| (0..rom.len() as i32).contains(&table))
    }

    pub fn new(rom: &'a [u8], table: Option<i32>) -> Names<'a> {
        Names { rom, table }
    }

    /// None when the table is not known or has no name for this number.
    pub fn of(&self, enemy: i32) -> Option<String> {
        let table = self.table?;
        let letter = |i: i32| match self.rom.u8(table + enemy * 10 + i) {
            c @ 1..=10 => (47 + c as u8) as char,
            c @ 0x0b..=0x24 => (54 + c as u8) as char,
            0x46 => '-',
            0x40 => '.',
            _ => ' ',
        };
        let name: String = (0..10).map(letter).collect();
        Some(name.trim().to_string()).filter(|n| !n.is_empty())
    }
}

/// To be asked only in a battle.
pub fn enemies(ram: &[u8], names: &Names) -> Vec<Enemy> {
    let mut out: Vec<Enemy> = Vec::new();
    let mut slot = 0;
    for group in 0..2 {
        let (count, enemy) = (ram.u16(GROUPS + group * 4) + 1, ram.u16(GROUPS + group * 4 + 2));
        if count > 8 {
            continue;
        }
        for _ in 0..count.min(8 - slot) {
            let at = ENEMIES + slot * RECORD_BYTES;
            slot += 1;
            // In a battle's first frame a record is not yet filled.
            let hp_max = ram.u16(at + HP_MOST);
            if hp_max != 0 {
                let name = names.of(enemy).unwrap_or_else(|| format!("Enemy {slot}"));
                out.push(Enemy { name, hp: ram.u16(at + HP), hp_max });
            }
        }
    }
    out
}
