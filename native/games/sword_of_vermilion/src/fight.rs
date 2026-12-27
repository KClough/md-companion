// SPDX-License-Identifier: GPL-3.0-only
//! The fight now, or the foes of this stretch of road or cave: their strength against the hero's, as the game reckons a hit
//! either way.

use crate::atlas::Atlas;
use crate::automap::{is_playing, CAVE_ROOM, FIRST_PERSON, IN_CAVE, STATE};
use crate::books::{self, Way};
use crate::kit::*;
use shared::Bytes;

/// RAM. The kind of foe, how many are left less one, and the pointer in the list of objects to the first.
const FOE_KIND: i32 = 0xc68a;
const FOES_LEFT: i32 = 0xc682;
const FOE_LIST: i32 = 0xcc14;
const BOSS_KIND: i32 = 0xc534;
/// The states of a fight with one of the great foes.
const BOSS: [i32; 2] = [0x21, 0x22];
/// HP in the record of an object, whose first byte has two marks and whose second is its length.
const OBJECT_HP: i32 = 0x28;

struct Boss {
    name: &'static str,
    hp: i32,
    hit: i32,
    /// Pointers to the records that hold their HP ($B7C4).
    at: &'static [i32],
}

const fn boss(name: &'static str, hp: i32, hit: i32, at: &'static [i32]) -> Boss {
    Boss { name, hp, hit, at }
}

const ONE: &[i32] = &[0xcc14];
const TWO: &[i32] = &[0xcc1c, 0xcc20];
/// By the game's number.
static BOSSES: [Boss; 14] = [
    boss("Blue Dragon", 1000, 50, ONE),
    boss("Grey Cyclops", 1500, 72, ONE),
    boss("Blue Demon", 2800, 60, TWO),
    boss("Demon of Asti's Cave", 3500, 100, TWO),
    boss("Necromancer", 2500, 100, ONE),
    boss("Dark Demon", 6500, 180, ONE),
    boss("Blood Demon", 7000, 200, ONE),
    boss("Gray Demon", 7000, 200, ONE),
    boss("Gold Dragon", 5000, 390, ONE),
    boss("Red Dragon", 5000, 470, ONE),
    boss("Red Cyclops", 9999, 200, ONE),
    boss("Red Demon", 7500, 180, TWO),
    boss("Tsarkon", 5000, 120, ONE),
    boss("Tsarkon's true form", 0, 140, &[]),
];

#[derive(Clone, Debug, PartialEq)]
pub struct FoeLine {
    pub name: &'static str,
    pub hp: i32,
    /// Hits of the sword to fell it from full; none without a sword.
    pub hits: Option<i32>,
    /// What its hit takes from him now.
    pub takes: i32,
    pub exp: i32,
    pub kims: i32,
}
say::fields!(FoeLine { name, hp, hits, takes, exp, kims });

#[derive(Clone, Debug, PartialEq)]
pub struct SpellLine {
    pub name: String,
    pub damage: i32,
    pub what: &'static str,
    pub mp: i32,
    pub resisted: bool,
    /// It asks more MP than he has.
    pub short: bool,
    pub readied: bool,
}
say::fields!(SpellLine { name, damage, what, mp, resisted, short, readied });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Fight {
    pub now: bool,
    pub boss: bool,
    pub foe: Option<FoeLine>,
    /// HP of each one still standing.
    pub standing: Vec<i32>,
    pub spells: Vec<SpellLine>,
    pub around: Vec<FoeLine>,
    pub hp: i32,
    pub max_hp: i32,
    pub mp: i32,
    pub max_mp: i32,
    pub cursed: bool,
}
say::fields!(Fight { now, boss, foe, standing, spells, around, hp, max_hp, mp, max_mp, cursed });

impl Fight {
    pub fn read(ram: &[u8], rom: &[u8], t: &Tables, atlas: &Atlas) -> Option<Fight> {
        if !is_playing(ram) {
            return None;
        }
        let line = |name: &'static str, hp: i32, hit: i32, exp: i32, kims: i32| {
            // Rounded up.
            let hits = |_: Piece| (hp + ram.u16(STR).max(1) - 1) / ram.u16(STR).max(1);
            FoeLine { name, hp, hits: t.worn(ram, SWORD).map(hits), takes: (hit - blocks(ram.u16(AC))).max(1), exp, kims }
        };
        let fight = Fight {
            hp: ram.u16(HP),
            max_hp: ram.u16(MAX_HP),
            mp: ram.u16(MP),
            max_mp: ram.u16(MAX_MP),
            cursed: !t.cursed(ram).is_empty(),
            ..Fight::default()
        };
        let state = ram.u16(STATE);
        if BOSS.contains(&state) {
            let Boss { name, hp, hit, at } = *BOSSES.get(ram.u16(BOSS_KIND) as usize).unwrap_or(&BOSSES[0]);
            // Before its first frame the figures of the fight are not set.
            let left = |at: &i32| Some(ram.u16(ram.u16(at + 2) + OBJECT_HP)).filter(|&left| left <= hp).unwrap_or(0);
            let standing = at.iter().map(left).collect();
            return Some(Fight { now: true, boss: true, foe: Some(line(name, hp, hit, 0, 0)), standing, ..fight });
        }
        if FIGHT.contains(&state) {
            let foe = atlas.foes.get(ram.u16(FOE_KIND) as usize)?;
            let mut standing = Vec::new();
            // Eight places of three records each. A foe stands while both marks and its HP last ($1A0A8).
            let mut at = ram.u16(FOE_LIST + 2);
            for _ in 0..8 {
                let hp = ram.u16(at + OBJECT_HP);
                if ram.u8(at) & 0xc0 == 0xc0 && (1..=foe.hp).contains(&hp) {
                    standing.push(hp);
                }
                (0..3).for_each(|_| at = (at + ram.u8(at + 1)) & 0xffff);
            }
            standing.truncate(ram.u16(FOES_LEFT) as usize + 1);
            let spell = |word: i32| {
                let book = t.book(word)?;
                let way = Way::of(book.id).filter(|&way| way != Way::Still)?;
                let resisted = books::is_resisted(rom, book.id, foe.resists);
                Some(SpellLine {
                    name: book.name.clone(),
                    damage: books::damage(ram, rom, book.id) >> if resisted { 3 } else { 0 },
                    what: way.words(),
                    mp: book.mp,
                    resisted,
                    short: book.mp > fight.mp,
                    readied: word & WORN != 0,
                })
            };
            let mut spells: Vec<SpellLine> = bag(ram, BOOK).into_iter().filter_map(spell).collect();
            spells.sort_by_key(|spell| -spell.damage);
            return Some(Fight { now: true, foe: Some(line(foe.name, foe.hp, foe.hit, foe.exp, foe.kims)), standing, spells, ..fight });
        }
        let ids = match () {
            _ if ram.u8(FIRST_PERSON) == 0 => None,
            _ if ram.u8(IN_CAVE) != 0 => atlas.caves.get(ram.u16(CAVE_ROOM) as usize),
            _ => atlas.roads.get((ram.u16(0xc668) * 16 + ram.u16(0xc666)) as usize),
        };
        let foes = ids.into_iter().flatten().filter_map(|&id| atlas.foes.get(id));
        Some(Fight { around: foes.map(|f| line(f.name, f.hp, f.hit, f.exp, f.kims)).collect(), ..fight })
    }
}
