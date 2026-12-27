// SPDX-License-Identifier: GPL-3.0-only
//! What a blow or a technique would take, and what each enemy does, by the cartridge's own tables and sums.
//!
//! - A member's blow ($27D4): (84 to 115 + strength) x 256 / (100 + 5 x the enemy's defence), times the weapon's attack + 2,
//!   / 256. Each hand with a weapon strikes once, the right one first.
//! - The weapons ($276C6), 12 bytes each: power (0 a blade; else a gun, whose power x 92 to 107 / 100 passes any defence,
//!   $284C; 1 may paralyse), then 1 for a blade that strikes the whole group, or a gun's number of shots.
//! - Hitting ($2762): 80, 90 or 100 in a hundred, by the member's dexterity against the enemy's agility.
//! - A technique ($2836): its power x 84 to 115 / 100, whatever the defence. Its chance is the first byte of its row at $27878.
//!   Bits 5 and 6 of its second byte say what it works on, bio-monsters or robots, as the same bits of an enemy's
//!   second byte say what that is ($27AA). Power 255 ends an enemy outright, but never in a battle whose word $CB18 is 0.
//! - An enemy's blow ($2AA8): (68 to 131 + its attack) x 256 / (100 + 5 x the member's defence), times its attack, / 256. It
//!   never misses; defending halves it. Its other act is its byte +$25, taken when a random byte is below its byte +$26,
//!   or always when that is 255.

use mdpages::say;
use super::party::{Names, ENEMIES, GROUPS};
use super::shop::ITEMS;
use crate::pages::tables::{FOE_KINDS, REACHES};
use crate::ram::*;
use shared::starpages::Member;
use shared::Bytes;

const WEAPONS: i32 = 0x276c6;
/// The number of the first thing in that table, and of the last.
const FIRST_WEAPON: i32 = 0x56;
const LAST_WEAPON: i32 = 0x7a;
pub const TECHNIQUES: i32 = 0x13568;
const CHANCES: i32 = 0x27878;
/// It takes half of the party's own hit points for its blow.
const MEGID: i32 = 0x34;
/// An enemy's word: 0 in a battle that no technique may end.
const MAY_END: i32 = 0xcb18;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hit {
    pub low: i32,
    pub high: i32,
    /// In a hundred.
    pub chance: i32,
}
say::fields!(Hit { low, high, chance });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Blow {
    pub low: i32,
    pub high: i32,
    pub chance: i32,
    /// It reaches every enemy of the group.
    pub all: bool,
    /// Shots at enemies chosen at random; 1 for other weapons.
    pub shots: i32,
    /// A silent shot: it takes nothing and may paralyse a bio-monster.
    pub stuns: Option<bool>,
}
say::fields!(Blow { low, high, chance, all, shots, stuns });

/// What a technique does to a group. `ends`: even the least of it ends the strongest enemy there.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Reach {
    pub ends: bool,
    /// "no effect", "ends it" or nothing.
    pub text: &'static str,
    pub hit: Option<Hit>,
}
say::fields!(Reach { ends, text, hit });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Points {
    pub hp: i32,
    pub max: i32,
}
say::fields!(Points { hp, max });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Range {
    pub low: i32,
    pub high: i32,
}
say::fields!(Range { low, high });

/// An enemy's other act, and how often in a hundred.
#[derive(Clone, Debug, PartialEq)]
pub struct Other {
    pub what: String,
    pub often: i32,
}
say::fields!(Other { what, often });

#[derive(Clone, Debug, PartialEq)]
pub struct Group {
    pub name: String,
    pub kind: &'static str,
    pub foes: Vec<Points>,
    /// What its blow would take from the party's members, the least to the most.
    pub blow: Range,
    pub other: Option<Other>,
}
say::fields!(Group { name, kind, foes, blow, other });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Against {
    /// None without a weapon.
    pub hit: Option<Blow>,
    pub ends: bool,
}
say::fields!(Against { hit, ends });

/// The strongest technique that harms a group and can be paid for.
#[derive(Clone, Debug, PartialEq)]
pub struct Best {
    pub name: String,
    pub cost: i32,
    pub hit: Hit,
    pub all: bool,
    pub ends: bool,
}
say::fields!(Best { name, cost, hit, all, ends });

#[derive(Clone, Debug, PartialEq)]
pub struct Fighter {
    pub name: String,
    pub hp: i32,
    pub hp_max: i32,
    pub tp: i32,
    pub tp_max: i32,
    pub state: &'static str,
    /// For each group.
    pub blows: Vec<Against>,
    pub best: Vec<Option<Best>>,
}
say::fields!(Fighter { name, hp, hp_max, tp, tp_max, state, blows, best });

#[derive(Clone, Debug, PartialEq)]
pub struct Fight {
    pub groups: Vec<Group>,
    pub party: Vec<Fighter>,
}
say::fields!(Fight { groups, party });

/// The cartridge has these tables where the code above reads them.
pub fn reads(rom: &[u8]) -> bool {
    let uses = [(0x1da0, WEAPONS), (0x1f82, TECHNIQUES + 5), (0x1fb2, CHANCES), (0x2800, ITEMS + 14)];
    rom.len() == 0xc0000 && uses.iter().all(|&(at, table)| rom.address(at) == table)
}

/// A chance out of 256 as one in a hundred.
fn share(byte: i32) -> i32 {
    (f64::from(byte + 1) / 256.0 * 100.0).round() as i32
}

/// The range of power x `least` to `most` hundredths.
fn spread(power: i32, least: i32, most: i32) -> (i32, i32) {
    (power * least / 100, power * most / 100)
}

/// What the hands of the member at `at` do to the enemy at `foe`; None without a weapon that harms.
fn blow(rom: &[u8], ram: &[u8], at: i32, foe: i32) -> Option<Blow> {
    let ratio = (ram.u16(at + DEXTERITY) << 8) / ram.u16(foe + AGILITY).max(1);
    let mut chance = match ratio {
        ..0x80 => 0xcc,
        0x80..0x180 => 0xe5,
        _ => 0xff,
    };
    if ram.u8(at + STATUS) & 0x10 != 0 {
        chance >>= 1;
    }
    let hand = |n: i32| ram.u8(at + WORN + n) & 0x7f;
    let (right, left) = (hand(1), hand(2));
    let two_handed = rom.u8(ITEMS + left * 16 + 12) & 7 == 3;
    let mut silent = false;
    let mut all: Option<Blow> = None;
    for id in [Some(right), (!two_handed).then_some(left)].into_iter().flatten() {
        if !(FIRST_WEAPON..=LAST_WEAPON).contains(&id) {
            continue;
        }
        let row = WEAPONS + (id - FIRST_WEAPON) * 12;
        let (power, more) = (rom.u8(row), rom.u8(row + 1));
        if power == 1 {
            silent = true;
            continue;
        }
        let (low, high) = if power != 0 {
            spread(power, 92, 107)
        } else {
            let attack = rom.u8(ITEMS + id * 16 + 14) + 2;
            let one = |roll: i32| (((roll + ram.u16(at + STRENGTH)) << 8) / (ram.u16(foe + DEFENCE) * 5 + 100) * attack) >> 8;
            (one(84), one(115))
        };
        let next = Blow { low, high, chance: share(chance), all: power == 0 && more == 1, shots: if power != 0 { more.max(1) } else { 1 }, stuns: None };
        all = Some(all.map_or(next, |b| Blow { low: b.low + low, high: b.high + high, all: b.all && next.all, shots: b.shots.max(next.shots), ..b }));
    }
    let stuns = silent && ram.u8(foe + 1) & 0x20 != 0;
    all.or(stuns.then(|| Blow { low: 0, high: 0, chance: share(0x99), all: false, shots: 1, stuns: Some(true) }))
}

/// What a technique of the member at `at` does to the enemy at `foe`, and whether it reaches more than one; None for one
/// that does no harm.
fn technique(rom: &[u8], ram: &[u8], id: i32, at: i32, foe: i32) -> Option<(bool, Reach)> {
    let all = *REACHES.get(id)? != "one";
    let row = TECHNIQUES + id * 8;
    let power = if id == MEGID { 400 } else { rom.u8(row + 7) };
    let ends_all = power == 255;
    if rom.u8(row + 6) & ram.u8(foe + 1) & 0x60 == 0 || ends_all && ram.u16(MAY_END) == 0 {
        return Some((all, Reach { ends: false, text: "no effect", hit: None }));
    }
    let mut chance = rom.u8(CHANCES + id * 10);
    if ram.u8(at + STATUS) & 8 != 0 {
        chance >>= 1;
    }
    let most = strongest(ram, foe);
    let (low, high) = if ends_all { (most, most) } else { spread(power, 84, 115) };
    let hit = Hit { low, high, chance: share(chance) };
    Some((all, Reach { ends: low >= most, text: if ends_all { "ends it" } else { "" }, hit: Some(hit) }))
}

/// The enemy number of each group and its records. They keep the number there was at the battle's start; a beaten enemy
/// has no hit points.
fn groups(ram: &[u8]) -> Vec<(i32, Vec<i32>)> {
    let second = ram.u16(0xcb02);
    let group = |n: i32| {
        let id = ram.u16(GROUPS + n * 4 + 2);
        if id == 0 || n == 1 && second == 0 {
            return None;
        }
        let slots = if n == 1 { second..8 } else if second == 0 { 0..8 } else { 0..second };
        let at: Vec<i32> = slots.map(|k| ENEMIES + k * RECORD_BYTES).filter(|&at| ram.u16(at + HP_MOST) != 0).collect();
        (!at.is_empty()).then_some((id, at))
    };
    (0..2).filter_map(group).collect()
}

fn alive(ram: &[u8], group: &[i32]) -> Option<i32> {
    group.iter().copied().find(|&at| ram.u16(at + HP) > 0)
}

/// The most hit points an enemy of the same group has left.
fn strongest(ram: &[u8], foe: i32) -> i32 {
    let group = groups(ram).into_iter().map(|g| g.1).find(|g| g.contains(&foe)).unwrap_or(vec![foe]);
    group.iter().map(|&at| ram.u16(at + HP)).max().unwrap_or(0)
}

/// An enemy's other act in words: the routines behind $2C9E, by their number.
fn other_act(ram: &[u8], at: i32, id: i32) -> String {
    let n = ram.u8(at + 0x25) as i8 as i32;
    if n < 0 {
        let (low, high) = spread(-n & !1, 84, 115);
        return format!("{low}-{high} to {}", if -n & 1 != 0 { "all" } else { "one" });
    }
    let words = match n {
        3 => "paralyses",
        4 => "poisons",
        5 => "sends to sleep",
        6 => return format!("drains {} HP", match id { 4 => 2, 5 => 4, _ => 6 }),
        7 => "captures the party after 8 acts",
        8 => "turns a member's mind",
        9 => "heals a foe by 20",
        10 => "heals a foe fully",
        12 => "calls another",
        14 => "takes all TP",
        15 => "weakens attack by 20",
        16 => "takes all defence",
        17 | 18 => "weakens defence by 20",
        19 => "kills outright",
        _ => "",
    };
    words.into()
}

/// The battle under way; None outside one, or before its records are filled.
pub fn fight(rom: &[u8], ram: &[u8], party: &[Member], names: &Names) -> Option<Fight> {
    if !reads(rom) || ram.u8(MODE) != MODE_BATTLE || party.is_empty() {
        return None;
    }
    let members = members(ram);
    let found: Vec<(i32, Vec<i32>, i32)> = groups(ram).into_iter().filter_map(|(id, at)| alive(ram, &at).map(|foe| (id, at, foe))).collect();
    if found.is_empty() || members.len() != party.len() {
        return None;
    }
    let group = |(id, at, foe): &(i32, Vec<i32>, i32)| {
        let attack = ram.u16(foe + ATTACK);
        let taken = |roll: i32| {
            let one = move |m: &i32| (((roll + attack) << 8) / (ram.u16(m + DEFENCE) * 5 + 100) * attack) >> 8;
            members.iter().filter(|&m| ram.u16(m + HP) > 0).map(one)
        };
        let often = ram.u8(foe + 0x26);
        let often = if often == 255 { 100 } else { (f64::from(often) / 256.0 * 100.0).round() as i32 };
        let what = if ram.u8(foe + 0x25) != 0 { other_act(ram, *foe, *id) } else { String::new() };
        Group {
            name: names.of(*id).unwrap_or("Foe".into()),
            kind: FOE_KINDS.get(ram.u8(foe + 1) & 0x60).copied().unwrap_or(""),
            foes: at.iter().map(|&at| Points { hp: ram.u16(at + HP), max: ram.u16(at + HP_MOST) }).collect(),
            blow: Range { low: taken(68).min().unwrap_or(0), high: taken(131).max().unwrap_or(0) },
            other: (!what.is_empty() && often != 0).then_some(Other { what, often }),
        }
    };
    let fighter = |(m, &at): (&Member, &i32)| {
        let id = (at - RECORDS) / RECORD_BYTES;
        let known = (0..(ram.u8(at + BATTLE_ARTS) & 31).min(16)).map(|k| ram.u8(ARTS + 16 + id * 32 + k) & 63);
        let best = |foe: i32| {
            let mut top: Option<Best> = None;
            for art in known.clone().filter(|&art| !m.down && art != MEGID) {
                let cost = rom.u8(TECHNIQUES + art * 8 + 5);
                // One that ends an enemy outright has no figure.
                let Some((all, Reach { ends, text: "", hit: Some(hit) })) = technique(rom, ram, art, at, foe) else { continue };
                let better = |t: &Best| hit.high > t.hit.high || hit.high == t.hit.high && cost < t.cost;
                if cost <= m.tp && top.as_ref().is_none_or(better) {
                    top = Some(Best { name: super::arts::name(rom, art), cost, hit, all, ends });
                }
            }
            top
        };
        let against = |foe: i32| {
            let hit = if m.down { None } else { blow(rom, ram, at, foe) };
            Against { hit, ends: hit.is_some_and(|h| h.low >= strongest(ram, foe)) }
        };
        let state = if m.down {
            "down"
        } else if let Some(first) = m.conditions.as_ref().and_then(|c| c.first()) {
            first
        } else if m.poisoned {
            "poisoned"
        } else if ram.u8(at + STATUS) & 8 != 0 {
            "silenced"
        } else {
            ""
        };
        Fighter {
            name: m.name.clone(),
            hp: m.hp,
            hp_max: m.hp_max,
            tp: m.tp,
            tp_max: m.tp_max,
            state,
            blows: found.iter().map(|g| against(g.2)).collect(),
            best: found.iter().map(|g| best(g.2)).collect(),
        }
    };
    Some(Fight { groups: found.iter().map(group).collect(), party: party.iter().zip(&members).map(fighter).collect() })
}

/// What a technique under the cursor would do to a group.
#[derive(Clone, Debug, PartialEq)]
pub struct Aimed {
    pub name: String,
    /// The hit points of the strongest there.
    pub most: i32,
    pub all: bool,
    pub reach: Reach,
}
say::fields!(Aimed { name, most, all, reach });

/// For each group; empty for a technique that does no harm.
pub fn aimed(rom: &[u8], ram: &[u8], art: i32, caster: i32, names: &Names) -> Vec<Aimed> {
    if !reads(rom) || ram.u8(MODE) != MODE_BATTLE {
        return Vec::new();
    }
    let one = |(id, at): (i32, Vec<i32>)| {
        let foe = alive(ram, &at)?;
        let (all, reach) = technique(rom, ram, art, RECORDS + caster * RECORD_BYTES, foe)?;
        Some(Aimed { name: names.of(id).unwrap_or("Foe".into()), most: strongest(ram, foe), all, reach })
    };
    groups(ram).into_iter().filter_map(one).collect()
}
