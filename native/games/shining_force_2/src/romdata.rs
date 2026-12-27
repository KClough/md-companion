// SPDX-License-Identifier: GPL-3.0-only
//! What the cartridge says about items, spells, classes, battles and places, read from the player's own ROM, with plain names
//! of our own for places and battles.
//!
//! Where things are and what each byte means comes from the public disassembly SF2DISASM and was checked in the running game:
//!
//!   items     $16EA6, 128 of 16 bytes: long of classes that may equip it, longest and shortest reach, (byte), price word,
//!             type, use-spell, three (effect, value) pairs at the end
//!   spells    $176A6, 89 of 8 bytes: number and level, magic cost, animation, properties, longest and shortest reach,
//!             radius, power
//!   elements  $C24E, 44 bytes: how far a target's resistance word is turned for this spell
//!   battles   $7A36, 45 of 7 bytes: map, x, y, width, height, and the square that starts it
//!   leaders   $47C8E, 45 bytes: $FF when the battle is won by defeating enemy number 0
//!   chests    $94B8A, a long per map to its header; the header's long at +34 lists its chests

use crate::ram::{BATTLE_COUNT, ENEMY_BIT, MAP_COUNT};
use shared::Bytes;


pub const ITEMS: i32 = 0x16ea6;
pub const ITEM_BYTES: i32 = 16;
pub const SPELLS: i32 = 0x176a6;
pub const SPELL_ENTRIES: i32 = 89;
pub const ELEMENTS: i32 = 0xc24e;
pub const CRITICALS: i32 = 0xacca;
pub const BATTLE_AREAS: i32 = 0x7a36;
pub const LEADERS: i32 = 0x47c8e;
pub const MAP_DATA: i32 = 0x94b8a;
pub const GOLD: i32 = 0x239ae;
pub static SETTING: &[&str] = &["Critical hits", "Double attacks", "Counters"];
/// Classes in full, by number (the game's menus show four letters).
pub static CLASS_NAMES: &[&str] = &[
    "Swordsman",
    "Knight",
    "Warrior",
    "Mage",
    "Priest",
    "Archer",
    "Birdman",
    "Wolfman",
    "Ranger",
    "Phoenik",
    "Thief",
    "Tortoise",
    "Hero",
    "Paladin",
    "Pegasus Knight",
    "Gladiator",
    "Baron",
    "Wizard",
    "Sorcerer",
    "Vicar",
    "Master Monk",
    "Sniper",
    "Brass Gunner",
    "Bird Battler",
    "Wolf Baron",
    "Bow Knight",
    "Phoenix",
    "Ninja",
    "Monster",
    "Robot",
    "Golem",
    "Red Baron",
];
/// Classes from this number on are promoted ones; the rest may be promoted from level 20.
pub const FIRST_PROMOTED: i32 = 12;
pub const PROMOTION_LEVEL: i32 = 20;
/// Battles by number.
pub static BATTLE_NAMES: &[&str] = &[
    "All the bosses",
    "Inside the Ancient Tower",
    "Road to Yeel",
    "Road to Hawel's house",
    "Galam ambush",
    "Galam Castle",
    "Road to Granseal",
    "Dark Smokes",
    "North Cliff",
    "Road to Ribble",
    "Road east",
    "Cave of Darkness",
    "Mt. Volcano",
    "Polca",
    "Southeast desert",
    "Shrine south of Ribble",
    "Kraken",
    "Road to Taros's shrine",
    "Taros",
    "Outside the Elven Village",
    "Harpies' Pond",
    "Devil's Tail",
    "Chessboard",
    "Willard",
    "Road to North Parmecia",
    "North cave",
    "Outside Ketto",
    "Road to Tristan",
    "Pangoat Valley bridge",
    "Outside Mitula's Shrine",
    "Zalbard",
    "Pacalon",
    "Road to Moun",
    "Inside Moun",
    "Cameela",
    "Road to Roft",
    "Prism Flowers",
    "Red Baron",
    "Geshp",
    "Road to the Ancient Shrine",
    "Odd Eye",
    "Outside the Ancient Tower",
    "Galam",
    "Zeon",
    "Fairy Woods",
];
/// Places by map number.
pub static PLACE_NAMES: &[&str] = &[
    "Mitula Shrine, outside",
    "Mitula Shrine",
    "Pacalon",
    "Granseal",
    "Granseal (earthquake)",
    "Yeel",
    "New Granseal",
    "New Granseal Castle",
    "Ribble",
    "Hassan",
    "Bedoe",
    "Volcanon Shrine",
    "Taros Shrine",
    "Polca",
    "Damaged ship",
    "Tristan",
    "Galam Castle",
    "Galam, indoors",
    "Galam drawbridge",
    "Granseal Castle, 2nd floor",
    "Granseal Castle, 1st floor",
    "Granseal Castle, 3rd floor",
    "Desktop Kingdom",
    "Elven Village",
    "Elven Village battlefield",
    "Ketto",
    "Floor World",
    "Willard's burrow",
    "Devil's Head labyrinth",
    "Dwarven Village",
    "Dwarven Village, indoors",
    "Moun",
    "Fairy Cave",
    "Creed's Mansion",
    "Evil Spirit Shrine",
    "Tristan caves",
    "Pacalon Castle",
    "Nazca Ship",
    "Roft",
    "Moun, underground",
    "Ancient Tower, outside",
    "Devil's Head",
    "Force Sword Shrine",
    "Hawel's house",
    "Granseal docks",
    "Dojo",
    "Headquarters",
    "Pangoat Valley bridge",
    "Dark caves",
    "Kraken battlefield",
    "Achilles shrines",
    "Harpies' Pond",
    "Mt. Volcano",
    "Prism Flowers battlefield",
    "Odd Eye battlefield",
    "Nazca battlefield",
    "Ancient Tower, climb",
    "Ancient Tower, entrance",
    "Ancient Tower, below",
    "Zeon battlefield",
    "Ancient Tower, stairway",
    "Ribble Shrine",
    "East Shrine",
    "Magic tunnel hub",
    "Magic tunnel",
    "Granseal Castle",
    "Granseal Kingdom",
    "Devil's Tail",
    "Southwest Parmecia",
    "South Parmecia",
    "Southeast Parmecia",
    "Pacalon (drought)",
    "Bedoe Kingdom",
    "New Granseal Kingdom",
    "North Parmecia",
    "Nazca region",
    "Roft region",
    "Galam Kingdom",
    "Pacalon Kingdom",
];

/// Whether the tables are where this file expects them.
pub fn tables_fit(rom: &[u8]) -> bool {
    rom.len() >= 0x100000 && rom.u8(SPELLS) == 0 && rom.u8(SPELLS + (SPELL_ENTRIES - 1) * 8) < 0xff && rom.address(MAP_DATA) > MAP_DATA
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Use {
    pub spell: i32,
    pub level: i32,
}
say::fields!(Use { spell, level });

#[derive(Clone, Debug, PartialEq)]
pub struct ItemInfo {
    /// "weapon", "ring" or "item".
    pub kind: &'static str,
    pub price: i32,
    /// What it adds while equipped.
    pub attack: i32,
    pub defence: i32,
    pub agility: i32,
    pub r#move: i32,
    /// Other things it does while equipped, in words.
    pub also: Vec<String>,
    /// The nearest and the farthest square a weapon reaches.
    pub reach: [i32; 2],
    /// The spell it casts when used.
    pub r#use: Option<Use>,
    /// Bit n: class n may equip it.
    pub classes: u32,
    pub cursed: bool,
    /// Shops do not buy it, or it cannot be dropped.
    pub keep: bool,
}
say::fields!(ItemInfo { kind, price, attack, defence, agility, r#move, also, reach, r#use, classes, cursed, keep });

impl ItemInfo {
    pub fn worn_by(&self, class: i32) -> bool {
        self.classes >> class & 1 != 0
    }

    /// What it adds: attack, defence, agility, move.
    pub fn adds(&self) -> [i32; 4] {
        [self.attack, self.defence, self.agility, self.r#move]
    }
}

pub fn item_info(rom: &[u8], n: i32) -> Option<ItemInfo> {
    if !tables_fit(rom) || !(0..127).contains(&n) {
        return None;
    }
    let at = ITEMS + n * ITEM_BYTES;
    let kind = rom.u8(at + 8);
    let mut add = [0; 4];
    let mut also = Vec::new();
    for i in 0..3 {
        let (effect, value) = (rom.u8(at + 10 + i * 2), rom.u8(at + 11 + i * 2));
        match effect {
            6..=9 => add[effect as usize - 6] += value,
            10..=13 => add[effect as usize - 10] -= value,
            2..=4 => also.push(format!("{} more often", SETTING[effect as usize - 2])),
            14..=16 => also.push(format!("{} changed", SETTING[effect as usize - 14])),
            _ => {}
        }
    }
    let spell = rom.u8(at + 9);
    Some(ItemInfo {
        kind: if kind & 2 != 0 { "weapon" } else if kind & 4 != 0 { "ring" } else { "item" },
        price: rom.u16(at + 6),
        attack: add[0],
        defence: add[1],
        agility: add[2],
        r#move: add[3],
        also,
        reach: [rom.u8(at + 5), rom.u8(at + 4)],
        r#use: (spell & 63 != 63).then_some(Use { spell: spell & 63, level: (spell >> 6) + 1 }),
        classes: rom.u32(at),
        cursed: kind & 0x40 != 0,
        keep: kind & 0x10 != 0,
    })
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SpellInfo {
    pub cost: i32,
    /// "attack", "heal", "support" or "other".
    pub kind: &'static str,
    /// Cast on the caster's own side.
    pub friends: bool,
    pub reach: [i32; 2],
    /// Squares round the target that it covers too.
    pub radius: i32,
    /// 255 heals everything.
    pub power: i32,
}
say::fields!(SpellInfo { cost, kind, friends, reach, radius, power });

pub fn spell_info(rom: &[u8], n: i32, level: i32) -> Option<SpellInfo> {
    let id = n & 63 | (level - 1) << 6;
    let at = (0..SPELL_ENTRIES).map(|i| SPELLS + i * 8).find(|&at| rom.u8(at) == id).filter(|_| tables_fit(rom))?;
    let kind = rom.u8(at + 3);
    Some(SpellInfo {
        cost: rom.u8(at + 1),
        kind: ["attack", "heal", "support", "other"][kind as usize & 3],
        friends: kind & 0x40 != 0,
        reach: [rom.u8(at + 5), rom.u8(at + 4)],
        radius: rom.u8(at + 6),
        power: rom.u8(at + 7),
    })
}

/// How a combatant takes a spell's element: 0 as it is, 1 a quarter less, 2 half, 3 a quarter more.
pub fn resistance(rom: &[u8], word: i32, spell: i32) -> i32 {
    let turn = rom.u8(ELEMENTS + (spell & 63)) & 15;
    (word as u16).rotate_right(turn as u32) as i32 & 3
}

/// One chance in `one`, and the damage it adds in percent.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Critical {
    pub one: i32,
    pub more: i32,
}
say::fields!(Critical { one, more });

/// A setting of critical hits, the low four bits of the prowess byte. From 9 on they bring a condition instead.
pub fn critical(rom: &[u8], setting: i32) -> Option<Critical> {
    let at = CRITICALS + (setting & 15) * 2;
    (setting & 15 < 8).then(|| Critical { one: rom.u8(at), more: (100.0 / 2f64.powi(rom.u8(at + 1))).round() as i32 })
}

/// The part of a map that battle n is fought on: x, y, width, height. The game copies it to the layout's corner, and
/// everything in a battle counts from there.
pub fn battle_area(rom: &[u8], n: i32) -> Option<[i32; 4]> {
    let there = tables_fit(rom) && (0..BATTLE_COUNT).contains(&n);
    there.then(|| std::array::from_fn(|i| rom.u8(BATTLE_AREAS + n * 7 + 1 + i as i32)))
}

/// The enemy whose fall wins battle n, or None when every enemy must fall.
pub fn battle_leader(rom: &[u8], n: i32) -> Option<i32> {
    (tables_fit(rom) && (0..BATTLE_COUNT).contains(&n) && rom.u8(LEADERS + n) == 0xff).then_some(ENEMY_BIT)
}

/// The entries of a list of a map's header, x, y, flag, item: at +34 its chests, at +38 places to search.
pub fn lies_on(rom: &[u8], map: i32, list: i32) -> Vec<[i32; 4]> {
    if !tables_fit(rom) || !(0..MAP_COUNT).contains(&map) {
        return Vec::new();
    }
    let first = rom.address(rom.address(MAP_DATA + map * 4) + list);
    let there = (0..32).map(|i| first + i * 4).take_while(|&at| at + 4 <= rom.len() as i32 && rom.u16(at) != 0xffff);
    there.map(|at| [rom.u8(at), rom.u8(at + 1), 128 + (rom.u8(at + 2) & 127), rom.u8(at + 3)]).collect()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Chest {
    pub x: i32,
    pub y: i32,
    /// Set once it was emptied.
    pub flag: i32,
    /// None for gold, `gold` coins.
    pub item: Option<i32>,
    pub gold: i32,
    pub taken: bool,
}
say::fields!(Chest { x, y, flag, item, gold, taken });

/// The chests of a map without the empty ones, as if none was taken.
pub fn chests(rom: &[u8], map: i32) -> Vec<Chest> {
    let all = lies_on(rom, map, 34).into_iter().filter(|c| c[3] != 127);
    all.map(|[x, y, flag, item]| {
        let gold = if item >= 128 { rom.u16(GOLD + (item - 128) * 2) } else { 0 };
        Chest { x, y, flag, item: Some(item).filter(|&i| i < 127), gold, taken: false }
    })
    .collect()
}

pub fn class_name(class: i32) -> String {
    CLASS_NAMES.get(class as usize).map_or_else(|| format!("Class {class}"), |n| n.to_string())
}

pub fn place_name(map: i32) -> String {
    PLACE_NAMES.get(map as usize).map_or_else(|| format!("Map {map}"), |n| n.to_string())
}

pub fn battle_name(battle: i32) -> String {
    BATTLE_NAMES.get(battle as usize).map_or_else(|| format!("Battle {battle}"), |n| n.to_string())
}

/// "HUGE RAT" as "Huge Rat". What has a small letter stays as it is.
pub fn titled(name: &str) -> String {
    if name.contains(|c: char| c.is_ascii_lowercase()) {
        return name.into();
    }
    let mut begins = true;
    let letter = |c: char| {
        let was = std::mem::replace(&mut begins, c.is_whitespace() || ".(-".contains(c));
        if was { c.to_ascii_uppercase() } else { c.to_ascii_lowercase() }
    };
    name.chars().map(letter).collect()
}
