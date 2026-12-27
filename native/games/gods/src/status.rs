// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: the player's figures, the shop, what the level waits for and where.

use crate::area;
use crate::puzzles::{puzzles, things, At, Spot, Thing};
use crate::shop::{carried, compare, known, pointed, price, shop, Held, Shop, WEAPON};
use widescreen::Machine;
use shared::comparetable::CompareTable;
use shared::{Bytes, View};
use std::collections::HashMap;

/// What the map tells, each at a tap of its own and kept.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Guide {
    pub puzzles: bool,
    pub secrets: bool,
}
say::fields!(Guide { puzzles, secrets });

/// Frames the map comes forward for after a shop.
const AFTER_SHOP: u64 = 300;

/// The score: four bytes of two decimal digits each, the highest address first ($3F48).
pub fn score(ram: &[u8]) -> u32 {
    (0..4).fold(0, |score, k| {
        let pair = ram.u8(0xef87 - 2 * k) as u32;
        score * 100 + 10 * (pair >> 4) + (pair & 15)
    })
}

pub struct Ladder {
    pub x: i32,
    pub top: i32,
    pub bottom: i32,
}
say::fields!(Ladder { x, top, bottom });

/// The repeated $22 blocks at the first climb are the City's ladders.
fn ladders(ram: &[u8]) -> Vec<Ladder> {
    let mut all = Vec::new();
    if area::level(ram) != 1 {
        return all;
    }
    let is = |x, y| ram.u8(area::LAYOUT + 128 * y + x) == 0x22;
    for x in 0..128 {
        let mut y = 0;
        while y < 64 {
            let top = y;
            while y < 64 && is(x, y) {
                y += 1;
            }
            if y - top >= 3 {
                all.push(Ladder { x: x * 32 + 16, top: top * 16, bottom: y * 16 });
            }
            y += 1;
        }
    }
    all
}

/// The price of the thing the shop's cursor is on ($8534, $85C6). Weapons have their own.
fn cursor_price(ram: &[u8]) -> Option<i32> {
    let id = pointed(ram);
    (0..WEAPON).contains(&id).then(|| price(ram, id))
}

/// A thing of the shop before and after, with its number.
pub struct Shown {
    pub id: i32,
    pub table: CompareTable,
}

impl say::Say for Shown {
    fn say(&self, at: &str, out: &mut String) {
        let mut fields = self.table.fields();
        fields.push(("id".into(), &self.id));
        say::named(fields, at, out);
    }
}

/// The game's own picture of a thing: width and height in tiles, then the tiles, column by column.
pub struct Art {
    pub width: usize,
    pub height: usize,
    pub tiles: Vec<u8>,
}

/// $18C8 and $8A1C: the picture of a thing has its number; a weapon's follow from $84 on.
fn art(rom: &[u8], id: i32) -> Option<Art> {
    let number = if id >= WEAPON { id - WEAPON + 0x84 } else { id };
    let frame = 0x66794 + rom.s16(0x19d2 + number * 2);
    let (at, length, size) = (rom.u32(frame) as usize, rom.u16(frame + 4), rom.u8(frame + 12));
    let (width, height) = ((size >> 2) + 1, (size & 3) + 1);
    if size >= 16 || length != width * height * 32 {
        return None;
    }
    let tiles = rom.get(at..at.checked_add(length as usize)?)?.to_vec();
    Some(Art { width: width as usize, height: height as usize, tiles })
}

pub struct Seen {
    /// The pictures of the things shown, by their numbers.
    pub art: HashMap<i32, Art>,
    pub camera_x: i32,
    pub camera_y: i32,
    /// The world in play, or 0.
    pub level: i32,
    pub score: u32,
    pub carried: i32,
    pub gold: u32,
    pub price: Option<i32>,
    pub energy: i32,
    pub lives: i32,
    pub x: i32,
    pub y: i32,
    pub ladders: Vec<Ladder>,
    pub shop: bool,
    pub shelf: Option<Shop>,
    pub bag: Vec<Held>,
    pub compare: Option<Shown>,
    /// The page that suits the moment, or none.
    pub wants: Option<&'static str>,
    pub guide: Guide,
    pub spots: Vec<Spot>,
    pub things: Vec<Thing>,
}
say::fields!(Seen {
    camera_x, camera_y, level, score, carried, gold, price, energy, lives, x, y, ladders, shop, shelf, bag, compare,
    wants, guide, spots, things
});

impl Seen {
    /// Where the hero stands.
    pub fn hero(&self) -> At {
        [self.x, self.y]
    }
}

/// The cursor as the shop opened and where it is, whether it has moved, and a thing tapped on the list.
struct Cursor {
    first: i32,
    at: i32,
    moved: bool,
    tapped: Option<i32>,
}

const NOWHERE: i32 = -2;

impl Default for Cursor {
    fn default() -> Self {
        Cursor { first: NOWHERE, at: NOWHERE, moved: false, tapped: None }
    }
}

#[derive(Default)]
pub struct Reader {
    /// The level's map is on the screen.
    pub playing: bool,
    pub guide: Guide,
    shop: bool,
    cursor: Cursor,
    /// A shop was open and the level has not come back yet.
    was_shop: bool,
    /// The frame the level came back after a shop.
    back: Option<u64>,
}

impl Reader {
    /// A shop is open.
    pub fn shopping(&self) -> bool {
        self.shop
    }

    /// A thing of the shop was tapped on the list.
    pub fn look_at(&mut self, id: i32) {
        self.cursor.tapped = Some(id);
    }
}

impl View for Reader {
    type Seen = Seen;

    fn after_frame(&mut self, m: &Machine) {
        self.shop = m.vdp.vram.u16(0xdc00) == 0xe781 && m.vdp.vram.u16(0xdc4e) == 0xe78a;
    }

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Seen {
        let shop_open = self.shop;
        if shop_open {
            (self.was_shop, self.back) = (true, None);
            let at = pointed(ram);
            let c = &mut self.cursor;
            if c.first == NOWHERE {
                c.first = at;
            } else if at != c.at {
                (c.moved, c.tapped) = (c.moved || at != c.first, None);
            }
            c.at = at;
        } else {
            self.cursor = Cursor::default();
        }
        let on = self.playing;
        let knows = known(rom);
        let shelf = (shop_open && knows).then(|| shop(rom, ram));
        let bag = if shelf.is_none() && on && knows { carried(rom, ram) } else { Vec::new() };
        let thing = self.cursor.tapped.unwrap_or(self.cursor.at);
        let told = on && !shop_open && knows && (self.guide.puzzles || self.guide.secrets);
        let wanted = |s: &Spot| if s.secret { self.guide.secrets } else { self.guide.puzzles };
        let spots = if told { puzzles(rom, ram).into_iter().filter(wanted).collect() } else { Vec::new() };
        if !shop_open && self.was_shop && on {
            (self.was_shop, self.back) = (false, Some(frame));
        }
        let wants = match &shelf {
            Some(_) if self.cursor.moved => Some("compare"),
            Some(_) => Some("shop"),
            None => self.back.filter(|&back| on && frame.saturating_sub(back) < AFTER_SHOP).map(|_| "map"),
        };
        let energy = ram.u16(0xef3c);
        let lying = if told { things(ram) } else { Vec::new() };
        let offered = shelf.iter().flat_map(|s| s.offers.iter().map(|o| o.id));
        let ids = offered.chain(bag.iter().map(|t| t.id)).chain(lying.iter().map(|t| t.id));
        Seen {
            art: ids.filter_map(|id| Some((id, art(rom, id)?))).collect(),
            camera_x: ram.u16(0xea38),
            camera_y: ram.u16(0xea3a),
            level: if on { area::level(ram) } else { 0 },
            score: score(ram),
            carried: (0..4).filter(|i| ram.u16(0xf22e + 2 * i) != 0xffff).count() as i32,
            gold: ram.u32(0xf296),
            price: cursor_price(ram),
            energy: if energy > 32767 { 0 } else { energy },
            lives: ram.u16(0xf1cc),
            x: ram.u16(0xf18c) + 16,
            y: ram.u16(0xf18e) + 24,
            ladders: ladders(ram),
            shop: shop_open,
            compare: shelf.as_ref().filter(|_| thing >= 0).and_then(|_| compare(rom, ram, thing).map(|table| Shown { id: thing, table })),
            shelf,
            bag,
            wants,
            guide: self.guide,
            spots,
            things: lying,
        }
    }
}
