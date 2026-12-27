// SPDX-License-Identifier: GPL-3.0-only
//! What David has and wears, from work RAM. It is laid out the same in all four releases.

use crate::names::Names;
use mdpages::say;
use shared::Bytes;

pub const HERO: i32 = 0xd020;
pub const HERO_X: i32 = 0xd02a;
pub const HERO_Y: i32 = 0xd02e;
pub const HERO_LIFE: i32 = 0xd058;
/// What the program does: `BOOT` for the logos, the title and loading, `PLAY`, `MENU` for the pause menu.
pub const GAME_STATE: i32 = 0xea06;
pub const BOOT: i32 = 0x04;
pub const PLAY: i32 = 0x12;
pub const MENU: i32 = 0x1a;
/// The most life, in tens.
pub const MOST_LIFE: i32 = 0xeb00;
const ATTACK: i32 = 0xeb06;
const DEFENCE: i32 = 0xeb07;
/// The floor in the high byte: 0 for the castle and the town, then B1 to B6.
pub const ROOM: i32 = 0xf016;
/// The mix of elements chosen, a bit for each.
pub const SPELL: i32 = 0xf022;
pub const GOLD: i32 = 0xf028;
/// How far the story is.
pub const STORY: i32 = 0xf040;
/// The gear worn, 0 to 7: a sword, armour and gloves.
pub const WORN: i32 = 0xf0e0;
/// The first item of each kind of gear.
pub const FIRST: [i32; 3] = [0x40, 0x48, 0x50];
/// The bag, an item in each byte, 0 for an empty place.
pub const ITEMS: i32 = 0xf100;
pub const ITEMS_LONG: i32 = 48;
/// The uses left of Air, Fire, Earth and Water, whose items are 1 to 4.
pub const ELEMENTS: i32 = 0xf130;
/// The gear owned: a byte for each kind, a bit for each piece.
pub const OWNED: i32 = 0xf134;

/// In play or in the pause menu, with David there.
pub fn in_play(ram: &[u8]) -> bool {
    let most = ram.u8(MOST_LIFE);
    [PLAY, MENU].contains(&ram.u16(GAME_STATE))
        && ram.u16(HERO) & 0x8000 != 0
        && (1..=40).contains(&most)
        && ram.u16(HERO_LIFE) <= most * 10 + 10
}

pub fn room_label(room: i32) -> String {
    match room >> 8 {
        0 => "Castle and town".into(),
        floor => format!("Floor B{floor}"),
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Held {
    pub id: i32,
    pub name: String,
    pub count: i32,
}
say::fields!(Held { id, name, count });

#[derive(Clone, Debug, PartialEq)]
pub struct StatusView {
    pub floor: i32,
    pub room: i32,
    pub room_code: String,
    pub hp: i32,
    pub hp_max: i32,
    pub gold: i32,
    pub attack: i32,
    pub defence: i32,
    pub sword: String,
    pub armour: String,
    pub gloves: String,
    pub elements: [i32; 4],
    pub element_names: [String; 4],
    pub spell_mask: i32,
    pub spell_name: String,
    pub spell_casts: i32,
    pub items: Vec<Held>,
    pub item_count: i32,
    pub paused: bool,
}
say::fields!(StatusView {
    floor, room, room_code, hp, hp_max, gold, attack, defence, sword, armour, gloves, elements, element_names, spell_mask,
    spell_name, spell_casts, items, item_count, paused
});

pub fn elements(ram: &[u8]) -> [i32; 4] {
    std::array::from_fn(|i| ram.u8(ELEMENTS + i as i32))
}

/// How often a mix of elements can be cast.
pub fn casts(uses: [i32; 4], mix: i32) -> i32 {
    (0..4).filter(|i| mix & 1 << i != 0).map(|i| uses[i]).min().unwrap_or(0)
}

impl StatusView {
    pub fn read(ram: &[u8], names: &Names) -> StatusView {
        let label = |id: i32, kind: &str| match names.item(id) {
            "" => format!("{kind} #{id}"),
            name => name.to_string(),
        };
        let worn = |kind: usize, word| label(FIRST[kind] + ram.u8(WORN + kind as i32), word);
        let (room, hp_max) = (ram.u16(ROOM), ram.u8(MOST_LIFE) * 10);
        let uses = elements(ram);
        let mix = ram.u16(SPELL) & 15;
        let mut items: Vec<Held> = Vec::new();
        let mut item_count = 0;
        for id in (ITEMS..ITEMS + ITEMS_LONG).map(|at| ram.u8(at)).filter(|&id| id != 0) {
            item_count += 1;
            match items.iter_mut().find(|held| held.id == id) {
                Some(held) => held.count += 1,
                None => items.push(Held { id, name: label(id, "Item"), count: 1 }),
            }
        }
        StatusView {
            floor: room >> 8,
            room,
            room_code: room_label(room),
            hp: ram.u16(HERO_LIFE).min(hp_max),
            hp_max,
            gold: ram.u16(GOLD),
            attack: ram.u8(ATTACK),
            defence: ram.u8(DEFENCE),
            sword: worn(0, "Sword"),
            armour: worn(1, "Armour"),
            gloves: worn(2, "Gloves"),
            elements: uses,
            element_names: std::array::from_fn(|i| match names.item(i as i32 + 1) {
                "" => format!("Elem {}", i + 1),
                name => name.into(),
            }),
            spell_mask: mix,
            spell_name: match (names.spell(mix), mix) {
                ("", 0) => "None".into(),
                ("", _) => format!("Spell #{mix}"),
                (name, _) => name.into(),
            },
            spell_casts: casts(uses, mix),
            items,
            item_count,
            paused: ram.u16(GAME_STATE) == MENU,
        }
    }
}
