// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic II: what the temples and training grounds charge, worked out by the rules of the game's own price
//! routines before the party walks in.
//!
//! Found by disassembling the routines and checked by running them on the machine with set-up memory
//! (the figures below are what they returned):
//! - Training (ROM $18E14): the member's level plus one, times 50, times a word of the table at
//!   ROM $BF7D4 for the town (area 0 to 4: 1, 5, 2, 3, 2). Free when record byte +$0E is not 0.
//! - The experience a level needs ($18C20): two rows of nine longs at $BF78C for levels 2 to 10 (Paladin,
//!   Archer, Sorcerer and Ninja the second), and steps in the code after that.
//! - What a level gives ($1934C, $191B6): hit points by class ($BF7DE) times the town's word at $BF7D4 over the
//!   one at $BF7EE, rounded up but for Cleric, Robber and Ninja, and the bonus for Endurance. A caster's spell
//!   level is half the level (less 6 for Paladin and Archer), rounded up; a new one brings up to four spells
//!   and sets the spell points to it times 3 and the bonus for Intellect or Personality.
//! - Restore Condition (ROM $1B304): by the condition byte (+$2B): 1000 when it is $FF, 100 when
//!   it is $80 or more, 10 for any other condition, and for a good member 10 when hit points differ
//!   from the most and 0 when they are equal. Then times record byte +$75 when that is not 0, then times
//!   the town's word of the same table.
//! - Restore Alignment (ROM $1B278): 100 when the alignment bytes +$12 and +$6E differ, else 0,
//!   times +$75 when not 0, times the town's word.
//! - The Donation (ROM $1B3E6): a long of the table at ROM $BF6DA for the town (100, 500, 200,
//!   300, 200), the same figures the town board gives.

use crate::panels::{bonus_of, MemberView};
use crate::spells::caster_of;
use shared::Bytes;

pub const TRAIN_TABLE: i32 = 0xbf7d4;
pub const DONATION_TABLE: i32 = 0xbf6da;
pub const NEED_TABLE: i32 = 0xbf78c;
pub const HITS_TABLE: i32 = 0xbf7de;
pub const DIVIDE_TABLE: i32 = 0xbf7ee;
pub const LEARN_TABLE: i32 = 0xbf74b;
pub const TOWNS: i32 = 5;

pub struct PriceTables {
    /// The town's multiplier for training and healing (area 0 to 4).
    pub scale: Vec<i32>,
    /// The town's donation.
    pub donation: Vec<i64>,
    /// What a level's hit points are divided by in the town, and what each class has of them.
    pub divide: Vec<i32>,
    pub hits: Vec<i32>,
    /// The experience for levels 2 to 10, a row for each of the two kinds of class.
    pub need: [Vec<i64>; 2],
    /// The spells that come with each spell level, sorcerer's then cleric's, 0 to 47 in their list.
    pub learns: [Vec<Vec<i32>>; 2],
}

/// The tables, or None when a multiplier or a donation is out of range, as in a ROM of another game or revision.
pub fn read_price_tables(rom: &[u8]) -> Option<PriceTables> {
    let words = |at: i32, n: i32| -> Vec<i32> { (0..n).map(|i| rom.u16(at + 2 * i)).collect() };
    let longs = |at: i32, n: i32| -> Vec<i64> { (0..n).map(|i| rom.u32(at + 4 * i) as i64).collect() };
    let (scale, donation) = (words(TRAIN_TABLE, TOWNS), longs(DONATION_TABLE, TOWNS));
    if !scale.iter().all(|n| (1..=100).contains(n)) || !donation.iter().all(|n| (1..=100_000).contains(n)) {
        return None;
    }
    let taught = |at: i32| (0..4).map(|i| rom.u8(at + i)).filter(|&b| b < 0x80).map(|b| b % 48).collect();
    Some(PriceTables {
        scale,
        donation,
        divide: words(DIVIDE_TABLE, TOWNS),
        hits: words(HITS_TABLE, 8),
        need: [0, 1].map(|row| longs(NEED_TABLE + 36 * row, 9)),
        learns: [0, 1].map(|list| (0..9).map(|l| taught(LEARN_TABLE + 32 * list + 4 * l)).collect()),
    })
}

/// What the training ground charges for the member's next level in town `area`.
pub fn training_price(t: &PriceTables, area: i32, m: &MemberView) -> i64 {
    if m.no_fee != 0 {
        return 0;
    }
    (t.scale[area as usize] * (m.level.min(254) + 1) * 50) as i64
}

/// The total experience that a level needs.
pub fn experience_for(t: &PriceTables, job: i32, level: i32) -> i64 {
    let row = &t.need[matches!(job, 1 | 2 | 4 | 6) as usize];
    let first = row.get((level.min(10) - 2) as usize).copied().unwrap_or(0);
    // The first level, for how many levels, and how much more each of them needs.
    let steps =
        [(11, 3, 192000), (14, 2, 384000), (16, 5, 768000), (21, 10, 1536000), (31, 20, 3072000), (51, 25, 1638400), (76, 255, 6144000)];
    first + steps.iter().map(|&(from, most, step)| step * (level - from + 1).clamp(0, most) as i64).sum::<i64>()
}

pub struct LevelGain {
    /// The experience still missing (0: ready to train).
    pub short: i64,
    pub hp: i32,
    /// The spell level and the spell points after it (as they are when it brings no new spell level).
    pub spell_level: i32,
    pub sp_max: i32,
    /// The spells it teaches that the member lacks, 0 to 47 in the member's list.
    pub learns: Vec<i32>,
}

/// What the next level needs and gives in a town.
pub fn level_gain(t: &PriceTables, area: i32, m: &MemberView) -> LevelGain {
    let next = (m.level + 1).min(255);
    let all = t.scale[area as usize] * t.hits.get(m.job_number as usize).copied().unwrap_or(0);
    let divide = t.divide[area as usize].max(1);
    let part = if matches!(m.job_number, 3 | 5 | 6) { all / divide } else { (all + divide - 1) / divide };
    let mut out = LevelGain {
        short: (experience_for(t, m.job_number, next) - m.experience).max(0),
        hp: part + bonus_of(m.endurance).max(0),
        spell_level: m.spell_level,
        sp_max: m.sp_max,
        learns: vec![],
    };
    let Some(caster) = caster_of(m.job_number) else { return out };
    let late = matches!(m.job_number, 1 | 2);
    let reached = (next - if late { 6 } else { 0 } + 1).div_euclid(2);
    if !(1..=9).contains(&reached) || reached <= m.spell_level {
        return out;
    }
    let (list, mind) = if caster.list == "cleric" { (1, m.personality) } else { (0, m.intellect) };
    out.spell_level = if late { reached.min(7) } else { reached };
    out.sp_max = (bonus_of(mind).max(0) + 3) * out.spell_level;
    let taught = &t.learns[list][out.spell_level as usize - 1];
    out.learns = taught.iter().copied().filter(|i| !m.spells.contains(i)).collect();
    out
}

/// What the temple charges to restore the member's condition (0 when nothing needs it).
pub fn healing_price(t: &PriceTables, area: i32, m: &MemberView) -> i64 {
    let base = match m.condition_byte {
        0xff => 1000,
        0x80.. => 100,
        0 if m.hp == m.hp_max => 0,
        _ => 10,
    };
    (base * m.price_factor.max(1) * t.scale[area as usize]) as i64
}

/// What the temple charges to restore the member's alignment (0 when it is as it should be).
pub fn alignment_price(t: &PriceTables, area: i32, m: &MemberView) -> i64 {
    if m.alignment == m.alignment_born {
        return 0;
    }
    (100 * m.price_factor.max(1) * t.scale[area as usize]) as i64
}

#[derive(Clone, Debug, PartialEq)]
pub struct PriceLine {
    pub name: String,
    /// The charges in words, such as "50 gold".
    pub training: String,
    pub healing: String,
    pub alignment: String,
}
say::fields!(PriceLine { name, training, healing, alignment });

#[derive(Clone, Debug, PartialEq)]
pub struct PriceView {
    /// The temple's donation in this town.
    pub donation: i64,
    pub lines: Vec<PriceLine>,
    /// Shown once under the lines.
    pub note: &'static str,
}
say::fields!(PriceView { donation, lines, note });

pub fn gold(n: i64) -> String {
    format!("{n} gold")
}

/// The prices for each member in a town; None when the area is not one of the five towns.
pub fn price_view(t: &PriceTables, area: i32, party: &[MemberView]) -> Option<PriceView> {
    if !(0..TOWNS).contains(&area) {
        return None;
    }
    let needed = |price: i64| if price != 0 { gold(price) } else { "none needed".into() };
    let line = |m: &MemberView| PriceLine {
        name: m.name.clone(),
        training: if m.no_fee != 0 { "free".into() } else { gold(training_price(t, area, m)) },
        healing: needed(healing_price(t, area, m)),
        alignment: needed(alignment_price(t, area, m)),
    };
    Some(PriceView {
        donation: t.donation[area as usize],
        lines: party.iter().map(line).collect(),
        note: "Training is the fee once a member has the experience for a level. The game's own price routines, read from this ROM.",
    })
}
