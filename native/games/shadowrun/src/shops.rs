// SPDX-License-Identifier: GPL-3.0-only
//! The twelve shops: what each sells and for how much, from the tables of the shops' own code.
//!
//! Guns ($56E3A): three lists for each gun shop, of 3-byte entries: the item, how many come with it, and the price in tenths
//! of the item's own (0: the item's own). Magic ($56E96) has the same, with a rating as the second byte, and spells of 4
//! bytes: the spell, the highest level and the price of a level. Decks ($57400): 14 bytes each, the price as a long at +2.
//! Cyberware ($57F40): eight prices for each shop. Some shops also lower their prices for favours in the story, which is
//! not shown.

use crate::names::{district, trimmed, words, DISTRICTS};
use shared::Bytes;

/// Addresses of the names, each behind two words that say where it is drawn.
const SHOP_NAMES: i32 = 0x1aab50;
pub const SHOP_COUNT: i32 = 12;
/// The items: name and kind, then numbers. 0 to 14 are guns and grenades, 15 to 49 kit and armour, from 50 on spells.
pub const ITEMS: i32 = 0xd4540;
pub const ITEM_BYTES: i32 = 0x30;
const ITEM_PRICE: i32 = 0x22;
pub const SPELL_FIRST: i32 = 50;
/// Guns, kit and armour: 24 bytes for each of shops 0 to 2.
pub const GUN_LISTS: [i32; 3] = [0x1aac86, 0x1aad77, 0x1aadbf];
/// 24 bytes for each of shops 3 to 5.
pub const MAGIC_FOCI: i32 = 0x1aaeb0;
pub const MAGIC_ITEMS: i32 = 0x1aaef8;
/// 32 bytes for each of them.
pub const MAGIC_SPELLS: i32 = 0x1aaf40;
/// $70 bytes for shop 6, then as many for the Crime Mall.
pub const DECKS: i32 = 0x1ab196;
/// 24 bytes each. The name before the first is the deck no shop sells.
pub const DECK_NAMES: i32 = 0x1ab118;
/// $30 bytes for each of the two, of 2-byte entries.
pub const PROGRAMS: i32 = 0x1ab276;
/// 10 bytes each.
pub const PROGRAM_NAMES: i32 = 0x1ab378;
/// Eight longs for each of shops 7 to 11.
const CYBER_PRICES: i32 = 0x1ab060;
/// 24 bytes each.
pub const CYBER_NAMES: i32 = 0x1aafa0;
/// For each shop the Negotiation above which each point takes 1/32 off, up to ten points ($57B04).
const NEGOTIATION_FLOOR: i32 = 0x1aac6e;
/// The Negotiation of the player's character.
const NEGOTIATION: i32 = 0x018c;
/// In a list: the third byte is the price of one clip.
pub const GUN_CLIP: i32 = 0x45;
/// The maglock passkey, whose second byte is its rating.
const MAGLOCK: i32 = 19;

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Guns,
    Magic,
    Decks,
    Cyberware,
}
use Kind::*;

/// District, way in, what it sells and what the pages call it.
static PLACES: [(i32, i32, &[Kind], &str); SHOP_COUNT as usize] = [
    (5, 5, &[Guns], "Gun shop"),
    (2, 11, &[Guns], "Gun shop"),
    (1, 5, &[Guns, Decks], "Guns and decks"),
    (4, 3, &[Magic], "Talismonger"),
    (1, 3, &[Magic], "Talismonger"),
    (5, 3, &[Magic], "Talismonger"),
    (5, 4, &[Decks], "Deck shop"),
    (5, 2, &[Cyberware], "Cyberware"),
    (2, 1, &[Cyberware], "Cyberware"),
    (1, 6, &[Cyberware], "Street doc"),
    (4, 4, &[Cyberware], "Hospital"),
    (0, 0, &[Cyberware], "Hospital"),
];

#[derive(Clone, Debug, PartialEq)]
pub struct Item {
    pub capacity: Option<i32>,
    pub name: String,
    pub price: i64,
    pub note: String,
}
say::fields!(Item { capacity, name, price, note });

#[derive(Clone, Debug, PartialEq)]
pub struct Section {
    pub title: &'static str,
    pub items: Vec<Item>,
}
say::fields!(Section { title, items });

#[derive(Clone, Debug, PartialEq)]
pub struct Shop {
    pub n: i32,
    pub name: String,
    pub district: i32,
    pub place: i32,
    pub what: &'static str,
    pub sections: Vec<Section>,
}
say::fields!(Shop { n, name, district, place, what, sections });

pub fn item_name(rom: &[u8], n: i32) -> String {
    let parts = trimmed(rom, ITEMS + n * ITEM_BYTES, 26).unwrap_or_default();
    let part = |n: usize| parts.get(n).map_or("", |p| p);
    match (part(0), part(1)) {
        (name, "") => name.into(),
        ("", kind) => kind.into(),
        (name, kind) if n <= 14 => format!("{name} ({})", kind.to_lowercase()),
        (name, kind) => format!("{name} {kind}"),
    }
}

/// The entries of a table with `bytes` for each, up to one with bit 7 set.
fn entries(rom: &[u8], table: i32, bytes: i32) -> impl Iterator<Item = i32> + '_ {
    (0..8).map(move |n| table + n * bytes).take_while(|&at| (at as usize) < rom.len() && rom.u8(at) & 0x80 == 0)
}

fn list(rom: &[u8], table: i32, rated: bool) -> Vec<Item> {
    let item = |at| {
        let [item, second, tenths] = [0, 1, 2].map(|n| rom.u8(at + n));
        if item == GUN_CLIP {
            return Item { capacity: None, name: "Gun clips".into(), price: tenths.into(), note: "each".into() };
        }
        let own = rom.u16(ITEMS + item * ITEM_BYTES + ITEM_PRICE);
        let note = match second {
            0 => String::new(),
            _ if rated || item == MAGLOCK => format!("rating {second}"),
            _ if (12..=14).contains(&item) => format!("{second} to a box"),
            _ => String::new(),
        };
        Item {
            capacity: (item < 12).then(|| rom.u8(ITEMS + item * ITEM_BYTES + 0x24)),
            name: item_name(rom, item),
            price: if tenths != 0 { own * tenths / 10 } else { own }.into(),
            note,
        }
    };
    entries(rom, table, 3).map(item).collect()
}

fn sections(rom: &[u8], shop: i32, kind: Kind) -> Vec<Section> {
    let plain = |name, price: u32| Item { capacity: None, name, price: price.into(), note: String::new() };
    match kind {
        Guns => {
            let [guns, kit, armour] = GUN_LISTS.map(|table| list(rom, table + shop * 24, false));
            vec![Section { title: "Guns", items: guns }, Section { title: "Kit", items: kit }, Section { title: "Armour", items: armour }]
        }
        Magic => {
            let spell = |at| Item {
                capacity: None,
                name: item_name(rom, SPELL_FIRST + rom.u8(at)),
                price: rom.u16(at + 2).into(),
                note: format!("a level, to level {}", rom.u8(at + 1)),
            };
            let n = shop - 3;
            vec![
                Section { title: "Spells", items: entries(rom, MAGIC_SPELLS + n * 32, 4).map(spell).collect() },
                Section { title: "Magic items", items: list(rom, MAGIC_ITEMS + n * 24, true) },
                Section { title: "Foci", items: list(rom, MAGIC_FOCI + n * 24, true) },
            ]
        }
        Decks => {
            let n = i32::from(shop != 6);
            let deck = |at| plain(words(rom, DECK_NAMES + rom.u8(at) * 24, 24), rom.u32(at + 2));
            let mut programs: Vec<Item> = Vec::new();
            for program in (0..24).map(|e| rom.u8(PROGRAMS + n * 0x30 + e * 2)).filter(|p| p & 0x80 == 0) {
                let name = trimmed(rom, PROGRAM_NAMES + program * 10, 10).and_then(|parts| parts.into_iter().next()).unwrap_or_default();
                if !name.is_empty() && programs.iter().all(|p| p.name != name) {
                    programs.push(plain(name, 0));
                }
            }
            vec![
                Section { title: "Cyberdecks", items: entries(rom, DECKS + n * 0x70, 14).map(deck).collect() },
                Section { title: "Programs (the price is by level, in the shop)", items: programs },
            ]
        }
        Cyberware => {
            let ware = |e| plain(words(rom, CYBER_NAMES + e * 24, 24), rom.u32(CYBER_PRICES + (shop - 7) * 32 + e * 4));
            vec![Section { title: "Cyberware", items: (0..8).map(ware).collect() }]
        }
    }
}

/// Every shop; empty when the cartridge does not hold the tables.
pub fn shops(rom: &[u8]) -> Vec<Shop> {
    let shop = |n: i32| {
        let mut name = trimmed(rom, rom.address(SHOP_NAMES + n * 4).checked_add(4)?, 40)?;
        if name.len() != 1 || name[0].is_empty() {
            return None;
        }
        let (district, place, kinds, what) = PLACES[n as usize];
        let mut sections: Vec<Section> = kinds.iter().flat_map(|&kind| sections(rom, n, kind)).collect();
        sections.retain(|s| !s.items.is_empty());
        Some(Shop { n, name: name.remove(0), district, place, what, sections })
    };
    (0..SHOP_COUNT).map(shop).collect::<Option<_>>().unwrap_or_default()
}

/// Which section of `Shop::sections` the list `list` of the open shop is ($FFF0B8), and the row in it. None for the lists
/// that sell for the player, fit a gun or work on the deck itself. `kind` is that of $FFF0B7. The programs' three lists are
/// one section.
pub fn shop_row(shop: i32, kind: i32, list: i32, row: i32) -> Option<(i32, i32)> {
    let section = match kind {
        // The counter's order is guns, armour, kit.
        0xff if shop < 3 => *[0, 2, 1].get(list as usize)?,
        0 if list < 3 => list,
        1 => 0,
        2 if list <= 3 => i32::from(list != 3) + if shop == 2 { 3 } else { 0 },
        _ => return None,
    };
    Some((section, row))
}

#[derive(Clone, Debug, PartialEq)]
pub struct ShopsView {
    pub on: bool,
    /// The district whose street is on show, or -1.
    pub here: i32,
    pub negotiation: i32,
    /// The share it takes off the prices.
    pub off: f64,
}
say::fields!(ShopsView { on, here, negotiation, off });

impl ShopsView {
    pub fn read(rom: &[u8], ram: &[u8], here: i32) -> ShopsView {
        let negotiation = ram.u8(NEGOTIATION);
        let points = (negotiation - rom.u8(NEGOTIATION_FLOOR)).clamp(0, 10);
        ShopsView { on: true, here, negotiation, off: points as f64 / 32.0 }
    }
}

/// The districts' names by number.
pub fn districts(rom: &[u8]) -> Vec<String> {
    (0..DISTRICTS).map(|area| district(rom, area)).collect()
}
