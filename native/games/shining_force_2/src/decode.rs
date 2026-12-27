// SPDX-License-Identifier: GPL-3.0-only
//! Turns work RAM into a picture of the game. Things are given by number (member 2, item 71, map 3).
//!
//! The cartridge fills in every member's record when a new game starts, long before that member is met; only those whose
//! "joined" flag is set are read.

use crate::mapcopy::{map_plane, view_pixels};
use crate::ram::{self, record, ALLY_COUNT, BLOCK_PIXELS, ENEMY_BIT, ENTITY_COUNT, ENTITY_SIZE, NO_BATTLE, RECORD_COUNT, RECORD_SIZE};
use serde::{Deserialize, Serialize};
use shared::Bytes;

/// An item word: its number in the low seven bits, 127 for none, and a bit each for equipped and broken.
const NO_ITEM: i32 = 0x7f;
/// A spell byte: its number in the low six bits, 63 for none, and the level less one above.
const NO_SPELL: i32 = 0x3f;

// The names in the log are those of earlier versions.

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct ItemSlot {
    pub index: i32,
    pub equipped: bool,
    pub broken: bool,
}
say::fields!(ItemSlot { index, equipped, broken });

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct SpellSlot {
    pub index: i32,
    /// 1 to 4.
    pub level: i32,
}
say::fields!(SpellSlot { index, level });

/// The conditions of a status word. Counters run down from 3 to 0.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Condition {
    pub stunned: bool,
    pub poisoned: bool,
    pub cursed: bool,
    pub confused: bool,
    pub asleep: i32,
    pub silenced: i32,
    pub slowed: i32,
    pub defence_up: i32,
    pub attack_up: i32,
    pub raw: i32,
}
say::fields!(Condition { stunned, poisoned, cursed, confused, asleep, silenced, slowed, defence_up, attack_up, raw });

impl Condition {
    fn of(word: i32) -> Condition {
        let count = |shift: i32| word >> shift & 3;
        Condition {
            stunned: word & 1 != 0,
            poisoned: word & 2 != 0,
            cursed: word & 4 != 0,
            confused: word & 0x38 != 0,
            asleep: count(6),
            silenced: count(8),
            slowed: count(10),
            defence_up: count(12),
            attack_up: count(14),
            raw: word,
        }
    }

    pub fn words(&self) -> String {
        let all = [
            (self.poisoned, "poisoned"),
            (self.asleep != 0, "asleep"),
            (self.confused, "confused"),
            (self.silenced != 0, "silenced"),
            (self.stunned, "stunned"),
            (self.slowed != 0, "slowed"),
            (self.cursed, "cursed"),
            (self.attack_up != 0, "attack up"),
            (self.defence_up != 0, "defence up"),
        ];
        all.iter().filter(|(on, _)| *on).map(|(_, word)| *word).collect::<Vec<_>>().join(", ")
    }
}

/// Figures without equipment.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Base {
    pub attack: i32,
    pub defence: i32,
    pub agility: i32,
    pub r#move: i32,
}
say::fields!(Base { attack, defence, agility, r#move });

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Member {
    /// 0 is the leader.
    pub index: i32,
    pub name: String,
    pub class: i32,
    pub level: i32,
    pub hp: i32,
    pub hp_max: i32,
    pub mp: i32,
    pub mp_max: i32,
    /// These four with equipment, as the status screen shows them.
    pub attack: i32,
    pub defence: i32,
    pub agility: i32,
    pub r#move: i32,
    pub base: Base,
    pub items: Vec<ItemSlot>,
    pub spells: Vec<SpellSlot>,
    pub condition: Condition,
    pub experience: i32,
    pub kills: i32,
    pub defeats: i32,
    /// In the group that fights, not waiting in reserve.
    pub active: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Square {
    pub x: f64,
    pub y: f64,
}
say::fields!(Square { x, y });

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Position {
    pub x: f64,
    pub y: f64,
    /// Right, up, left, down.
    pub facing: i32,
}
say::fields!(Position { x, y, facing });

/// A unit in a battle.
#[derive(Clone, Debug, PartialEq)]
pub struct Unit {
    /// Members from 0, enemies from 128.
    pub combatant: i32,
    /// "ally" or "enemy".
    pub side: &'static str,
    /// The class of a member, the type of an enemy.
    pub kind: i32,
    /// Its square, counted from the corner of the battle's area.
    pub x: i32,
    pub y: i32,
    pub hp: i32,
    pub hp_max: i32,
    pub mp: i32,
    pub mp_max: i32,
    pub level: i32,
    pub attack: i32,
    pub defence: i32,
    pub agility: i32,
    pub r#move: i32,
    pub items: Vec<ItemSlot>,
    pub spells: Vec<SpellSlot>,
    pub condition: Condition,
    /// The entity that draws it.
    pub entity: Option<i32>,
    pub on_screen: bool,
    /// The nearest and farthest square its attack reaches, and its picture on the map; `live` fills these in.
    pub attack_reach: [i32; 2],
    pub sprite: i32,
}
say::fields!(Unit {
    combatant, side, kind, x, y, hp, hp_max, mp, mp_max, level, attack, defence, agility, r#move, items, spells, condition,
    attack_reach, sprite,
});

impl Unit {
    pub fn is_enemy(&self) -> bool {
        self.combatant & ENEMY_BIT != 0
    }
}

/// A rectangle of the map, in squares.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}
say::fields!(Area { x, y, width, height });

#[derive(Clone, Debug)]
pub struct Battle {
    pub index: i32,
    /// The part of the map the battle uses.
    pub area: Area,
    pub units: Vec<Unit>,
    /// This round's order of combatants.
    pub order: Vec<i32>,
    /// Whose turn it is: the place in the order, and the combatant.
    pub turn: Option<(usize, i32)>,
    pub cursor: Option<Square>,
}

impl Battle {
    pub fn unit(&self, combatant: i32) -> Option<&Unit> {
        self.units.iter().find(|u| u.combatant == combatant)
    }
}

#[derive(Clone, Debug)]
pub struct State {
    /// Those who have joined, by number.
    pub party: Vec<Member>,
    pub money: i32,
    /// The items in the Caravan.
    pub storage: Vec<i32>,
    pub map: i32,
    /// Where the leader is on the map, with fractions while walking.
    pub position: Option<Position>,
    /// The top-left corner of the screen, in pixels of the map.
    pub camera: (i32, i32),
    pub battle: Option<Battle>,
}

/// Whether progress flag n is set.
pub fn flag(ram: &[u8], n: i32) -> bool {
    ram.u8(ram::FLAGS + (n >> 3)) & 0x80 >> (n & 7) != 0
}

fn name_at(ram: &[u8], at: i32) -> String {
    let letters = (0..ram::NAME_LENGTH).map(|i| ram.u8(at + i)).take_while(|&c| c != 0);
    letters.map(|c| if (32..127).contains(&c) { c as u8 as char } else { '?' }).collect()
}

fn items(ram: &[u8], at: i32) -> Vec<ItemSlot> {
    let words = (0..4).map(|i| ram.u16(at + record::ITEMS + i * 2)).filter(|w| w & NO_ITEM != NO_ITEM);
    words.map(|w| ItemSlot { index: w & NO_ITEM, equipped: w & 0x80 != 0, broken: w & 0x8000 != 0 }).collect()
}

fn spells(ram: &[u8], at: i32) -> Vec<SpellSlot> {
    let bytes = (0..4).map(|i| ram.u8(at + record::SPELLS + i)).filter(|b| b & NO_SPELL != NO_SPELL);
    bytes.map(|b| SpellSlot { index: b & NO_SPELL, level: (b >> 6) + 1 }).collect()
}

fn member(ram: &[u8], index: i32) -> Member {
    let at = ram::ALLIES + index * RECORD_SIZE;
    let byte = |field: i32| ram.u8(at + field);
    let word = |field: i32| ram.u16(at + field);
    Member {
        index,
        name: name_at(ram, at + record::NAME),
        class: byte(record::CLASS),
        level: byte(record::LEVEL),
        hp: word(record::HP),
        hp_max: word(record::HP_MAX),
        mp: byte(record::MP),
        mp_max: byte(record::MP_MAX),
        attack: byte(record::ATTACK),
        defence: byte(record::DEFENCE),
        agility: byte(record::AGILITY) & 0x7f,
        r#move: byte(record::MOVE),
        base: Base {
            attack: byte(record::ATTACK_BASE),
            defence: byte(record::DEFENCE_BASE),
            agility: byte(record::AGILITY_BASE) & 0x7f,
            r#move: byte(record::MOVE_BASE),
        },
        items: items(ram, at),
        spells: spells(ram, at),
        condition: Condition::of(word(record::STATUS)),
        experience: byte(record::EXPERIENCE),
        kills: word(record::KILLS),
        defeats: word(record::DEFEATS),
        active: flag(ram, ram::ACTIVE + index),
    }
}

/// An entity's square of the map, or None when it is parked off the map.
pub fn entity_square(ram: &[u8], entity: i32) -> Option<Square> {
    let at = if entity == ENTITY_COUNT { ram::CURSOR } else { ram::ENTITIES + entity * ENTITY_SIZE };
    let [x, y] = [at, at + 2].map(|at| ram.u16(at) as f64 / ram::UNITS_PER_BLOCK as f64);
    (x < ram::OFF_MAP && y < ram::OFF_MAP).then_some(Square { x, y })
}

fn unit(ram: &[u8], n: i32, enemy: bool, camera: (i32, i32)) -> Option<Unit> {
    let at = if enemy { ram::ENEMIES } else { ram::ALLIES } + n * RECORD_SIZE;
    let byte = |field: i32| ram.u8(at + field);
    let word = |field: i32| ram.u16(at + field);
    let (x, y, hp_max) = (byte(record::X), byte(record::Y), word(record::HP_MAX));
    // Off the field, or a bystander that the battle only places on the map.
    if x == 0xff || hp_max == 0 || !enemy && !flag(ram, ram::JOINED + n) {
        return None;
    }
    let entity = ram.u8(if enemy { ram::ENEMY_ENTITY } else { ram::ALLY_ENTITY } + n);
    let inside = |at: i32, from: i32, size: i32| at * BLOCK_PIXELS + BLOCK_PIXELS > from && at * BLOCK_PIXELS < from + size;
    Some(Unit {
        combatant: if enemy { ENEMY_BIT | n } else { n },
        side: if enemy { "enemy" } else { "ally" },
        kind: byte(if enemy { record::ENEMY_TYPE } else { record::CLASS }),
        x,
        y,
        hp: word(record::HP),
        hp_max,
        mp: byte(record::MP),
        mp_max: byte(record::MP_MAX),
        level: byte(record::LEVEL),
        attack: byte(record::ATTACK),
        defence: byte(record::DEFENCE),
        agility: byte(record::AGILITY) & 0x7f,
        r#move: byte(record::MOVE),
        items: items(ram, at),
        spells: spells(ram, at),
        condition: Condition::of(word(record::STATUS)),
        entity: Some(entity).filter(|&e| e != 0xff),
        on_screen: inside(x, camera.0, 256) && inside(y, camera.1, 224),
        attack_reach: [1, 1],
        sprite: 0,
    })
}

fn battle(ram: &[u8], camera: (i32, i32)) -> Option<Battle> {
    let index = ram.u8(ram::BATTLE);
    let [x, y, width, height] = std::array::from_fn(|i| ram.u8(ram::BATTLE_AREA + i as i32));
    // Before a game starts the memory is blank, which reads as battle 0; a battle has an area.
    if index == NO_BATTLE || width == 0 || height == 0 {
        return None;
    }
    let allies = (0..ALLY_COUNT).filter_map(|n| unit(ram, n, false, camera));
    let units = allies.chain((0..RECORD_COUNT).filter_map(|n| unit(ram, n, true, camera))).collect();
    let order: Vec<i32> = (0..64).map(|i| ram.u8(ram::TURN_ORDER + i * 2)).take_while(|&c| c != 0xff).collect();
    // The position is the place in the order times two.
    let place = (ram.u8(ram::TURN_POSITION) >> 1) as usize;
    let turn = order.get(place).map(|&c| (place, c));
    Some(Battle { index, area: Area { x, y, width, height }, units, order, turn, cursor: entity_square(ram, ENTITY_COUNT) })
}

pub fn decode(ram: &[u8]) -> State {
    let (x, y) = view_pixels(ram, map_plane(ram));
    let camera = (x, y + ram::SCREEN_TOP);
    let stored = ram.u16(ram::STORAGE_COUNT).min(64);
    let facing = ram.u8(ram::ENTITIES + 16) & 3;
    State {
        party: (0..ALLY_COUNT).filter(|i| flag(ram, ram::JOINED + i)).map(|i| member(ram, i)).collect(),
        money: ram.u32(ram::MONEY) as i32,
        storage: (0..stored).map(|i| ram.u8(ram::STORAGE + i) & NO_ITEM).collect(),
        map: ram.u8(ram::MAP),
        position: entity_square(ram, 0).map(|Square { x, y }| Position { x, y, facing }),
        camera,
        battle: battle(ram, camera),
    }
}

/// The list a shop shows, and the shop's number. The same memory holds other lists, so it counts only in the scenes "shop
/// (buy list)" and "shop (deals list)".
pub fn shop_list(ram: &[u8]) -> (i32, Vec<i32>) {
    let length = ram.u16(ram::LIST_LENGTH).min(128);
    (ram.u8(ram::SHOP), (0..length).map(|i| ram.u8(ram::LIST + i) & NO_ITEM).collect())
}
