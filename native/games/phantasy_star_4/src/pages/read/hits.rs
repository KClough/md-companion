// SPDX-License-Identifier: GPL-3.0-only
//! What the party finds out of its enemies: an element is known for a kind of enemy once it struck one.

use super::ram::{self, record, in_battle};
use super::rom::{item_at, skill_at, tech_at, Ability, WEAPONS_OWN};
use mdpages::Bytes;

/// The five places of the party, then the four of the enemies.
pub const FIGHTERS: usize = 0x4400;
pub const FIGHTER_BYTES: usize = 0x40;
pub const PARTY: usize = 5;
pub const FOES: usize = 4;
const FIGURES: usize = 0x06;
/// Whose command is asked for, 5 when all are given.
pub const ASKED: usize = 0x4106;
/// Whose turn it is, from 1.
pub const ACTOR: usize = 0x4142;
const COMMAND: usize = 0x4146;
const HIT_FLAGS: usize = 0x4150;
const KIND: usize = 0x68;

/// Where the figures of an enemy are, by its place, while there is one.
pub fn foe_at(ram: &[u8], n: usize) -> Option<usize> {
    let at = ram.u16(FIGHTERS + (PARTY + n) * FIGHTER_BYTES + FIGURES) as usize;
    (0x4200..0x4400).contains(&at).then_some(at)
}

/// The number under which it is noted that an element was tried on an enemy's kind.
pub fn fact(ram: &[u8], foe: usize, element: i32) -> u32 {
    (ram.u16(foe + KIND) * 16 + element) as u32
}

/// The elements of an attack with the weapons in hand, or of an ability.
pub fn strikes_with(rom: &[u8], ram: &[u8], base: usize, a: Option<Ability>) -> Vec<i32> {
    if let Some(a) = a.filter(|a| a.element != WEAPONS_OWN) {
        return vec![a.element];
    }
    let mut out = Vec::new();
    for id in [ram.u8(base + ram::WORN), ram.u8(base + ram::WORN + 1)] {
        let weapon = (id > 0).then(|| item_at(rom, id)).filter(|w| (1..=4).contains(&w.kind));
        out.extend(weapon.map(|w| w.element.max(1)).filter(|e| !out.contains(e)));
    }
    if out.is_empty() { vec![1] } else { out }
}

/// The one element the member whose turn it is strikes with, if it is only one.
fn acting(rom: &[u8], ram: &[u8]) -> Option<i32> {
    let actor = (ram.u16(ACTOR) as usize).checked_sub(1).filter(|&a| a < PARTY)?;
    let base = ram.u16(FIGHTERS + actor * FIGHTER_BYTES + FIGURES) as usize;
    if !(record(0)..record(ram::MEMBERS + 1)).contains(&base) {
        return None;
    }
    let a = match (ram.u8(COMMAND), ram.u8(COMMAND + 1)) {
        (1, _) => None,
        (2, id @ 1..=40) => Some(tech_at(rom, id)),
        (3, id @ 1..=54) => Some(skill_at(rom, id)),
        (4, id @ 1..=160) => Some(item_at(rom, id).works),
        _ => return None,
    };
    if a.is_some_and(|a| !a.is_damage()) {
        return None;
    }
    match strikes_with(rom, ram, base, a)[..] {
        [one] if (1..16).contains(&one) => Some(one),
        _ => None,
    }
}

/// Watches a battle frame by frame.
#[derive(Default)]
pub struct Hits {
    /// Each enemy's hit points a frame ago.
    hp: Option<[Option<i32>; FOES]>,
    flags: [i32; FOES],
    fighting: bool,
}

impl Hits {
    /// `jumped`: time did not go on from the frame before. What is found out goes to `learn`, by `fact`.
    pub fn after_frame(&mut self, rom: &[u8], ram: &[u8], jumped: bool, mut learn: impl FnMut(u32)) {
        let before = std::mem::take(self);
        if !in_battle(ram) {
            return;
        }
        self.fighting = ram.u16(ASKED) as usize >= PARTY;
        self.flags = std::array::from_fn(|n| ram.u8(HIT_FLAGS + PARTY + n));
        let stands = |n: &usize| ram.u16(FIGHTERS + (PARTY + n) * FIGHTER_BYTES) != 0;
        let foes: [Option<usize>; FOES] = std::array::from_fn(|n| foe_at(ram, n).filter(|_| stands(&n)));
        let hp = foes.map(|foe| foe.map(|foe| ram.s16(foe + ram::HP)));
        self.hp = Some(hp);
        let Some(was) = before.hp.filter(|_| !jumped) else { return };
        let Some(element) = acting(rom, ram) else { return };
        for n in 0..FOES {
            let (Some(foe), Some(now)) = (foes[n], hp[n]) else { continue };
            let dropped = was[n].is_some_and(|was| now < was);
            let hit = before.fighting && self.fighting && self.flags != before.flags && self.flags[n] != 0xff;
            if dropped || hit {
                learn(fact(ram, foe, element));
            }
        }
    }
}
