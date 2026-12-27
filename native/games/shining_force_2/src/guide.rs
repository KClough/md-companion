// SPDX-License-Identifier: GPL-3.0-only
//! What the cartridge says about choices that last: what a promotion makes of a member, now or later; what the blacksmith may
//! forge for whom; and where everything lies that must be found. The public disassembly SF2DISASM has the tables (its level,
//! church and blacksmith code); the growth was compared with the game's own routine.
//!
//!   growth      $1EE004 points at a long per member: blocks of a class byte, five (curve, first, last) triples (HP, MP,
//!               attack, defence, agility), then (level, spell) pairs; $FF ends a list, $FE goes on with the first block's
//!   curves      $1EE000 points at six curves, two words (share so far, share of a level) a level
//!   classes     $1EE00C points at five bytes a class: move, resistances (word), move type, prowess
//!   promotion   $21046: six runs, a count and its bytes: classes, what they become, classes with a second way, what that is,
//!               and the item it takes
//!   blacksmith  $21EB6 the classes served (count first), $21F62 the classes of each kind of weapon, $21F92 its four weapons,
//!               each with one chance in so many
//!   finds       a map's header at +34 (chests) and +38 (places to search): x, y, flag, item

use crate::decode::{Member, SpellSlot};
use crate::ram::MAP_COUNT;
use crate::romdata::{critical, item_info, lies_on, tables_fit, Critical, FIRST_PROMOTED, PROMOTION_LEVEL};
use shared::Bytes;
use std::collections::BTreeMap;

pub const CURVES: i32 = 0x1ee000;
pub const GROWTH: i32 = 0x1ee004;
pub const CLASSES: i32 = 0x1ee00c;
pub const PROMOTIONS: i32 = 0x21046;
pub const SMITH_CLASSES: i32 = 0x21eb6;
pub const SMITH_KINDS: i32 = 0x21f62;
pub const SMITH_WEAPONS: i32 = 0x21f92;
pub const LEVEL_CAP: i32 = 40;
/// From this level on a level gives one or two of each, and one more while behind the class's last figure.
pub const STEADY: i32 = 30;
pub const MOST: i32 = 200;
/// Promoted classes count this many levels more for their spells.
pub const EXTRA: i32 = 20;
/// The class whose spells the priest wipes: it begins again with one of its own.
pub const SORCERER: i32 = 18;
pub static FIRST_OF_SORCERER: SpellSlot = SpellSlot { index: 29, level: 1 };
/// The levels of the new class the page looks ahead to.
pub const LOOK_AHEAD: i32 = 20;

pub const MITHRIL: i32 = 123;
pub const SMITH_PRICE: i32 = 5000;
/// Work RAM: the weapons ordered (four words, 0 none).
pub const ORDERS: i32 = 0xf7a8;
/// The kinds a class with none of its own is given at random: swords, or axes.
pub static EITHER: &[i32] = &[0, 2];

/// HP, MP, attack, defence, agility: the figures that grow, in the game's order.
pub type Five = [f64; 5];

fn rounded(five: Five) -> Five {
    five.map(|n| (n + 0.5).floor())
}

/// Where a member's figures for a class begin (the byte after the class).
fn growth_of(rom: &[u8], member: i32, class: i32) -> Option<i32> {
    let mut at = rom.address(rom.address(GROWTH) + member * 4);
    // A member has four classes at the most.
    for _ in 0..4 {
        if at + 20 >= rom.len() as i32 || rom.u8(at) & 0x80 != 0 {
            return None;
        }
        if rom.u8(at) == class {
            return Some(at + 1);
        }
        while rom.u8(at) < 0xfe {
            at += 1;
        }
        at += 1;
    }
    None
}

/// The chances of each value of a figure after one level. `now` has a chance for each value from 0 to `MOST`.
fn level_up(rom: &[u8], now: &[f64], curve: i32, first: i32, last: i32, level: i32) -> Vec<f64> {
    let (mut share, mut each) = (256, 384);
    if level < STEADY {
        let at = rom.address(CURVES) + ((curve & 7) - 1) * 116 + (level - 1) * 4;
        (share, each) = (rom.u16(at), (last - first) * rom.u16(at + 2));
    }
    let due = first + (((last - first) * share + 128) >> 8);
    // Two draws of 0 to 127 differ by d in this many of 16,384 cases.
    let mut gains = BTreeMap::new();
    for d in -127..128i32 {
        *gains.entry((each + d + 128) >> 8).or_insert(0.0) += f64::from(128 - d.abs()) / 16384.0;
    }
    let mut out = vec![0.0; MOST as usize + 1];
    for (value, chance) in (0..).zip(now).filter(|(_, c)| **c > 0.0) {
        for (gain, share) in &gains {
            let to = value + gain + (value + gain < due) as i32;
            out[to.clamp(0, MOST) as usize] += chance * share;
        }
    }
    out
}

/// A member's figures after the levels from `from` to `to` in a class: the average, as the levels are partly luck.
fn grown(rom: &[u8], member: i32, class: i32, five: Five, from: i32, to: i32) -> Five {
    let Some(at) = growth_of(rom, member, class) else { return five };
    std::array::from_fn(|i| {
        let [curve, first, last] = std::array::from_fn(|n| rom.u8(at + i as i32 * 3 + n as i32));
        if curve == 0 {
            return five[i];
        }
        let whole = five[i].clamp(0.0, f64::from(MOST));
        let mut now = vec![0.0; MOST as usize + 1];
        now[whole as usize] = 1.0;
        for level in from..to {
            now = level_up(rom, &now, curve, first, last, level);
        }
        let average: f64 = (0..).zip(&now).map(|(value, chance)| f64::from(value) * chance).sum();
        average + whole.fract()
    })
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Lesson {
    pub level: i32,
    pub spell: SpellSlot,
}
say::fields!(Lesson { level, spell });

/// The spells a class teaches a member, with the class's own level for each.
fn lessons(rom: &[u8], member: i32, class: i32) -> Vec<Lesson> {
    let Some(mut at) = growth_of(rom, member, class).map(|at| at + 15) else { return Vec::new() };
    if rom.u8(at) == 0xfe {
        at = rom.address(rom.address(GROWTH) + member * 4) + 16;
    }
    let more = if class >= FIRST_PROMOTED { EXTRA } else { 0 };
    let pairs = (0..).map(|i| at + i * 2).take_while(|&at| at < rom.len() as i32 && rom.u8(at) < 0xfe);
    pairs
        .map(|at| {
            let spell = rom.u8(at + 1);
            Lesson { level: rom.u8(at) - more, spell: SpellSlot { index: spell & 63, level: (spell >> 6) + 1 } }
        })
        .collect()
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ClassFacts {
    pub r#move: i32,
    pub flies: bool,
    pub critical: Option<Critical>,
    /// One chance in so many of a second attack, and of striking back.
    pub twice: i32,
    pub back: i32,
}
say::fields!(ClassFacts { r#move, flies, critical, twice, back });

fn class_facts(rom: &[u8], class: i32) -> ClassFacts {
    let at = rom.address(CLASSES) + class * 5;
    let prowess = rom.u8(at + 4);
    let chance = |setting: i32| [32, 16, 8, 4][setting as usize & 3];
    ClassFacts {
        r#move: rom.u8(at),
        flies: matches!(rom.u8(at + 3) >> 4, 5 | 6),
        critical: critical(rom, prowess),
        twice: chance(prowess >> 4),
        back: chance(prowess >> 6),
    }
}

/// What a class may become, with the item it takes: the plain way, then the other.
fn ways_up(rom: &[u8], class: i32) -> Vec<(i32, Option<i32>)> {
    // The six runs of the church's list.
    let run = |n: i32| {
        let at = (0..n).fold(PROMOTIONS, |at, _| at + rom.u8(at) + 1);
        (1..=rom.u8(at)).map(|i| rom.u8(at + i)).collect::<Vec<_>>()
    };
    let place = |n: i32| run(n).iter().position(|&c| c == class);
    let Some(plain) = place(0).filter(|_| tables_fit(rom)) else { return Vec::new() };
    let special = place(2).map(|at| (run(3)[at], Some(run(4)[at])));
    std::iter::once((run(1)[plain], None)).chain(special).collect()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Way {
    pub to: i32,
    pub item: Option<i32>,
    /// Who carries the item now, and whether the Caravan holds it.
    pub holder: Option<i32>,
    pub stored: bool,
    pub facts: ClassFacts,
    /// What is worn now that the new class cannot wear.
    pub off: Vec<i32>,
    /// All spells are lost.
    pub forgets: bool,
    /// The spells to come, with the new class's level for each.
    pub spells: Vec<Lesson>,
    /// At `LOOK_AHEAD` of the new class, promoted at each level of `Promotion::at`.
    pub later: Vec<Five>,
}
say::fields!(Way { to, item, holder, stored, facts, off, forgets, spells, later });

#[derive(Clone, Debug, PartialEq)]
pub struct Promotion {
    pub member: i32,
    pub ready: bool,
    /// Without gear.
    pub now: Five,
    pub facts: ClassFacts,
    pub r#move: i32,
    /// The levels to choose from: as soon as it may be, then waiting.
    pub at: Vec<i32>,
    /// The figures just before each of those.
    pub before: Vec<Five>,
    pub ways: Vec<Way>,
}
say::fields!(Promotion { member, ready, now, facts, r#move, at, before, ways });

/// Everything a promotion would change for each member who has none yet.
pub fn promotions(rom: &[u8], roster: &[Member], storage: &[i32]) -> Vec<Promotion> {
    let mut all = Vec::new();
    for m in roster {
        let ways = ways_up(rom, m.class);
        if ways.is_empty() {
            continue;
        }
        let soon = PROMOTION_LEVEL.max(m.level);
        let at: Vec<i32> = std::iter::once(soon).chain([30, LEVEL_CAP].into_iter().filter(|&l| l > soon + 2)).collect();
        let now = [m.hp_max, m.mp_max, m.base.attack, m.base.defence, m.base.agility].map(f64::from);
        let before: Vec<Five> = at.iter().map(|&l| grown(rom, m.index, m.class, now, m.level, l)).map(rounded).collect();
        let known = |s: &SpellSlot| m.spells.iter().any(|k| k.index == s.index && k.level >= s.level);
        let way = |(to, item): (i32, Option<i32>)| {
            let forgets = to == SORCERER;
            let begins = Lesson { level: 1, spell: SpellSlot { ..FIRST_OF_SORCERER } };
            let new = |l: &Lesson| l.level > 1 && l.level <= LOOK_AHEAD && (forgets || !known(&l.spell));
            let taught = lessons(rom, m.index, to).into_iter().filter(new);
            let worn = m.items.iter().filter(|i| i.equipped).map(|i| i.index);
            Way {
                to,
                item,
                holder: item.and_then(|item| roster.iter().find(|q| q.items.iter().any(|i| i.index == item))).map(|q| q.index),
                stored: item.is_some_and(|item| storage.contains(&item)),
                facts: class_facts(rom, to),
                off: worn.filter(|&i| !item_info(rom, i).is_some_and(|i| i.worn_by(to))).collect(),
                forgets,
                spells: forgets.then_some(begins).into_iter().chain(taught).collect(),
                // The priest changes none of these figures; they grow by the new class from its level 1.
                later: before.iter().map(|&f| rounded(grown(rom, m.index, to, f, 1, LOOK_AHEAD))).collect(),
            }
        };
        all.push(Promotion {
            member: m.index,
            ready: m.level >= PROMOTION_LEVEL,
            now,
            facts: class_facts(rom, m.class),
            r#move: m.base.r#move,
            at,
            ways: ways.into_iter().map(way).collect(),
            before,
        });
    }
    all
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Likely {
    pub item: i32,
    pub percent: i32,
}
say::fields!(Likely { item, percent });

/// The weapons a member's order may become, the likeliest first.
#[derive(Clone, Debug, PartialEq)]
pub struct Forging {
    pub member: i32,
    pub weapons: Vec<Likely>,
}
say::fields!(Forging { member, weapons });

fn forged_for(rom: &[u8], class: i32) -> Vec<Likely> {
    let words = |at: i32| (1..=rom.u16(at)).map(move |i| rom.u16(at + i * 2));
    if !tables_fit(rom) || !words(SMITH_CLASSES).any(|c| c == class) {
        return Vec::new();
    }
    let (mut kinds, mut at) = (EITHER.to_vec(), SMITH_KINDS);
    for kind in 0..8 {
        if words(at).any(|c| c == class) {
            kinds = vec![kind];
        }
        at += 2 + rom.u16(at) * 2;
    }
    let mut chances: Vec<(i32, f64)> = Vec::new();
    for kind in &kinds {
        let mut left = 1.0 / kinds.len() as f64;
        for i in 0..4 {
            let at = SMITH_WEAPONS + kind * 8 + i * 2;
            let (one, item) = (rom.u8(at), rom.u8(at + 1));
            let chance = if i == 3 { left } else { left / f64::from(one) };
            left -= chance;
            match chances.iter_mut().find(|(have, _)| *have == item) {
                Some((_, all)) => *all += chance,
                None => chances.push((item, chance)),
            }
        }
    }
    let mut likely: Vec<Likely> =
        chances.into_iter().map(|(item, chance)| Likely { item, percent: (chance * 100.0 + 0.5).floor() as i32 }).collect();
    likely.sort_by_key(|l| -l.percent);
    likely
}

#[derive(Clone, Debug, PartialEq)]
pub struct Smith {
    /// Who carries mithril, once for each piece, and how many the Caravan has.
    pub carried: Vec<i32>,
    pub stored: usize,
    /// Weapons ordered and not yet handed over.
    pub orders: Vec<i32>,
    pub forgings: Vec<Forging>,
}
say::fields!(Smith { carried, stored, orders, forgings });

pub fn smith_orders(ram: &[u8]) -> Vec<i32> {
    (0..4).map(|i| ram.u16(ORDERS + i * 2) & 127).filter(|&n| n != 0).collect()
}

pub fn smith(rom: &[u8], roster: &[Member], storage: &[i32], orders: &[i32]) -> Smith {
    let pieces = |m: &Member| std::iter::repeat_n(m.index, m.items.iter().filter(|i| i.index == MITHRIL).count());
    let forging = |m: &Member| Forging { member: m.index, weapons: forged_for(rom, m.class) };
    Smith {
        carried: roster.iter().flat_map(pieces).collect(),
        stored: storage.iter().filter(|&&i| i == MITHRIL).count(),
        orders: orders.into(),
        forgings: roster.iter().map(forging).filter(|f| !f.weapons.is_empty()).collect(),
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Find {
    pub map: i32,
    pub x: i32,
    pub y: i32,
    pub flag: i32,
    pub item: i32,
    /// Seen on the map as a chest; otherwise a place to search.
    pub chest: bool,
}
say::fields!(Find { map, x, y, flag, item, chest });

/// Every chest and hidden place with a thing in it, gold and empty ones left out.
pub fn finds(rom: &[u8]) -> Vec<Find> {
    let lists = (0..MAP_COUNT).flat_map(|map| [(map, 34), (map, 38)]);
    let find = |(map, list): (i32, i32)| {
        let things = lies_on(rom, map, list).into_iter().filter(|l| l[3] < 127);
        things.map(move |[x, y, flag, item]| Find { map, x, y, flag, item, chest: list == 34 })
    };
    lists.flat_map(find).collect()
}
