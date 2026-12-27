// SPDX-License-Identifier: GPL-3.0-only
//! What the pages make of the moment: the room's name and landmark, the boss, the Start menu's cursor, the goods on a
//! shop's counter and the things' pictures. Holds spoilers. The room names and landmarks come from the route; a room not
//! named keeps its number.
//!
//! Work RAM is given as the US/Europe build has it.

use crate::builds::Build;
use crate::status::{cheaper_price, owns, price, stats_of, worn, Records, Stats, Status, THINGS};
use crate::story::{self, AREA, ITEMS, ROOM};
use shared::Bytes;

/// The counter's goods are live objects.
const OBJECTS: usize = 0xc000;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Landmark {
    pub label: &'static str,
    pub x: i32,
    pub y: i32,
}
say::fields!(Landmark { label, x, y });

#[derive(Clone, Debug, PartialEq)]
pub struct Battle {
    pub name: &'static str,
    pub full: i32,
    pub health: Vec<i32>,
}
say::fields!(Battle { name, full, health });

/// The Start menu: the list shown, and the cursor in a gear list.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Menu {
    pub tab: i32,
    pub choice: Option<i32>,
}
say::fields!(Menu { tab, choice });

#[derive(Clone, Debug, PartialEq)]
pub struct Gear {
    pub name: String,
    pub stats: Stats,
    pub worn: bool,
    pub pygmy: bool,
    pub spear: bool,
}
say::fields!(Gear { name, stats, worn, pygmy, spear });

#[derive(Clone, Debug, PartialEq)]
pub struct Stock {
    pub house: i32,
    pub name: String,
    pub price: i32,
    pub stats: Option<Stats>,
    pub owned: bool,
    pub kind: Option<usize>,
}
say::fields!(Stock { house, name, price, stats, owned, kind });

#[derive(Clone, Debug, PartialEq)]
pub struct Guide {
    pub place: String,
    pub menu: Option<Menu>,
    pub ocarina_side: Option<&'static str>,
    pub target: Option<Landmark>,
    pub battle: Option<Battle>,
    pub gear: Vec<Vec<Gear>>,
    pub shops: Vec<Stock>,
    pub counter: Vec<Stock>,
    pub elixir: bool,
    pub two_hands: bool,
    pub small: bool,
}
say::fields!(Guide { place, menu, ocarina_side, target, battle, gear, shops, counter, elixir, two_hands, small });

pub fn area_name(area: i32) -> Option<&'static str> {
    let areas = [
        "Home", "Coast", "Alsedo", "Alsedo Cave", "Purapril sewers", "Purapril", "Jungle", "Ruins", "Open sea",
        "Poseidon's shrine", "Maugham Desert", "Pyramid", "Begonia",
    ];
    areas.get(area as usize).copied()
}

pub fn place_name(area: i32, room: i32) -> String {
    let name = match (area, room) {
        (1, 0) => "Cliff",
        (1, 1) => "Castle wall",
        (1, 2) => "Beach",
        (1, 3) => "Wooden roof",
        (1, 4) => "Alsedo shore",
        (3, 1) => "Myconid",
        (4, 1) => "Sewer knight",
        (4, 2) => "Castle",
        (4, 5) => "Purapril Tower",
        (5, 1) => "West gate",
        (6, 1) => "Lilypad",
        (6, 5) => "Hotta's fire",
        (6, 8) => "Axe throwers",
        (7, 6) => "Four torches",
        (7, 10) => "Gragg and Glagg",
        (8, 8) => "Four palms",
        (10, 2) => "Desert well",
        (11, 6) => "Sphinx",
        _ => return area_name(area).map_or_else(|| format!("Area {area}"), str::to_string),
    };
    name.into()
}

/// The 128 bytes of a thing's picture, four tiles in columns, from the cartridge: the shop counter ($12D92) has one
/// reference per thing, and $22C0 takes the page from its upper bits.
pub fn icon<'a>(build: &Build, rom: &'a [u8], thing: usize) -> Option<&'a [u8]> {
    if thing >= 0x3c {
        return None;
    }
    let [references, pages] = build.icons;
    let reference = rom.u16(references + 2 * thing as i32);
    // An empty quick slot.
    if reference == 0 || reference == 0x2034 {
        return None;
    }
    let page = rom.u32(pages + ((reference & 0xffe0) >> 3));
    if page >> 24 != 1 {
        return None;
    }
    let at = (page & 0xff_ffff) as usize + (reference & 31) as usize * 32;
    rom.get(at..at + 128)
}

/// The fight with a boss. The same object slots hold ordinary monsters elsewhere.
fn boss(ram: &[u8]) -> Option<Battle> {
    let first = ram.u16(story::TWINS);
    match (i32::from(ram[AREA]), i32::from(ram[ROOM])) {
        (7, 10) => {
            let second = ram.u16(story::TWINS + 4);
            let health = vec![first, second];
            (first + second > 0 && first <= 512 && second <= 512).then_some(Battle { name: "Gragg and Glagg", full: 512, health })
        }
        (4, 1) if ram[story::PURAPRIL] & 2 == 0 && (1..=192).contains(&first) => {
            Some(Battle { name: "Sewer knight", full: 192, health: vec![first] })
        }
        (3, 1) if ram[story::MYCONID] & 128 == 0 && (1..=256).contains(&first) => {
            Some(Battle { name: "Myconid", full: 256, health: vec![first] })
        }
        _ => None,
    }
}

fn landmark(build: &Build, rom: &[u8], ram: &[u8], status: &Status) -> Option<Landmark> {
    if status.shop.inside {
        return None;
    }
    let pin = |label, x, y| Some(Landmark { label, x, y });
    let flags = |at: usize, mask: u8| ram[at] & mask != 0;
    match (status.area, status.room) {
        (3, 0) => match story::music_door(build, rom, ram)? {
            0 => pin("Boss door", 48, 304),
            door if ram[story::OCARINA] != 0 => {
                [pin("First tune", 432, 80), pin("Second tune", 928, 160), pin("Third tune", 353, 304)][door - 1]
            }
            _ => None,
        },
        (5, 0) => pin("Inn", 656, 112),
        (6, 1) => pin("Inn", 320, 128),
        (6, 2) if flags(story::HOTTA, 0x20) => pin("Hidden entrance", 168, 88),
        (7, 4) if !flags(story::CHESTS, 8) => pin("Heart door", 248, 152),
        (7, 8) if !flags(story::MYCONID, 0x10) => pin("Refill chest", 432, 160),
        (7, 8) if !flags(story::MYCONID, 0x20) => pin("Shield door", 232, 296),
        (1, 3) if !flags(story::OWNED + 1, 128) => pin("Armour chest", 1152, 128),
        (8, 8) if ram[ITEMS + 2] == 0 => pin("Secret door", 144, 112),
        (11, 1) if !flags(story::PYRAMID_CHESTS, 1) => pin("Refill chest", 377, 144),
        _ => None,
    }
}

/// $805A saves the return address while the Start menu waits. The cursor means a category on the first page and an index
/// into $9608 in a gear list.
fn menu(build: &Build, ram: &[u8]) -> Option<Menu> {
    let [first, gear, item, magic] = build.menu_waits;
    if ram.u16(0x8ae4) != 224 {
        return None;
    }
    let (at, cursor) = (ram.u32(0x9634) as i32, ram.u16(0x9606));
    let tab = ram.u16(0x95fa) - 1;
    if at == first && cursor < 6 {
        Some(Menu { tab: cursor, choice: None })
    } else if at == gear && (0..4).contains(&tab) && cursor < 8 {
        Some(Menu { tab, choice: Some(cursor) })
    } else {
        ((at == item && tab == 4) || (at == magic && tab == 5)).then_some(Menu { tab, choice: None })
    }
}

/// The goods on a shop's counter, from the left. $12D22 reads six-byte stock records. A thing owned may never appear, and
/// buying one can clear its record without clearing its picture, so each live object on the counter is matched to its
/// record by place and script.
fn counter_goods(build: &Build, rom: &[u8], ram: &[u8]) -> Vec<usize> {
    if ram[story::PLACE] & 16 == 0 || ram[0x9995] & 128 == 0 {
        return Vec::new();
    }
    let at = |base: usize, slot: usize| (OBJECTS + base + slot) as i32;
    let mut goods: Vec<(i32, usize)> = (0x40..0x100).step_by(4).filter_map(|slot| {
        let tile = ram.u16(at(0x202, slot));
        let source = ram.u16(at(0x1500, slot));
        if ram.u8(at(0, slot)) & 128 == 0 || ram.u16(at(0x1402, slot)) != 0x600 {
            return None;
        }
        if !(0x7f0..=0x7fc).contains(&tile) || tile & 3 != 0 || source > 0x100 {
            return None;
        }
        let base = ram.u32(0xa2ec + source) as i32;
        if base <= 0 || base + 6 > rom.len() as i32 {
            return None;
        }
        let (x, y) = (ram.u16(at(0x800, slot)), ram.u16(at(0x900, slot)));
        let record = (base..base + 24)
            .step_by(6)
            .take_while(|&record| record + 6 <= rom.len() as i32 && rom.u8(record) != 255)
            .find(|&r| rom.u8(r + 1) == ram.u8(at(0x1800, slot)) && rom.u16(r + 2) == x && rom.u16(r + 4) == y)?;
        let code = (rom.u8(record) >> 1) as usize;
        let thing = if (0x60..0x66).contains(&code) { code - 0x40 } else { code };
        (thing < 0x3c && price(build, rom, thing) > 0).then_some((x, thing))
    }).collect();
    goods.sort_by_key(|&(x, _)| x);
    goods.into_iter().map(|(_, thing)| thing).collect()
}

/// The guide to this moment. What stands on a counter is noted in `records`.
pub fn read(build: &Build, rom: &[u8], ram: &[u8], names: &[String], status: &Status, records: &mut Records) -> Guide {
    let worn = worn(ram);
    let small = ram[story::FORM] & 16 != 0;
    let try_on = |thing: usize| {
        let mut tried = worn;
        tried[thing >> 3] = (thing & 7) as u8;
        stats_of(build, rom, tried, small)
    };
    // $7DB2 refuses the last entry of each set on this menu: those four work as a set when Shion shrinks.
    let gear = status.slots.iter().map(|slot| {
        let things = slot.owned.iter().map(|name| {
            let thing = names.iter().position(|n| n == name).unwrap_or(0);
            let pygmy = thing & 7 == 7;
            let stats = if pygmy { status.stats } else { try_on(thing) };
            let worn = if small { pygmy } else { slot.worn.as_ref() == Some(name) };
            Gear { name: name.clone(), stats, worn, pygmy, spear: (4..=6).contains(&thing) }
        });
        things.collect()
    });
    let stock = |house: i32, thing: usize, discount: bool| {
        let cost = price(build, rom, thing);
        let kind = (thing < 0x20).then_some(thing >> 3);
        Stock {
            house,
            name: names[thing].clone(),
            price: if discount { cheaper_price(cost) } else { cost },
            stats: kind.map(|_| try_on(thing)),
            kind,
            owned: kind.is_some() && owns(ram, thing),
        }
    };
    let house = status.shop.house;
    let counter = counter_goods(build, rom, ram).into_iter().map(|thing| {
        records.offered(house, thing);
        stock(house, thing, status.shop.cheaper)
    });
    let counter = counter.collect();
    let shops = records.shops.iter().flat_map(|(&house, things)| {
        things.iter().filter(|&&t| (t as usize) < THINGS).map(move |&t| (house, t as usize))
    });
    let slot = |i: usize| ram[story::SLOTS + i] == 12;
    Guide {
        place: place_name(status.area, status.room),
        menu: menu(build, ram),
        ocarina_side: if slot(0) { Some("Left") } else { slot(1).then_some("Right") },
        target: landmark(build, rom, ram, status),
        battle: boss(ram),
        gear: gear.collect(),
        shops: shops.map(|(house, thing)| stock(house, thing, false)).collect(),
        counter,
        elixir: ram[0x959d] != 0,
        two_hands: !small && (4..0x80).contains(&worn[0]),
        small,
    }
}
