// SPDX-License-Identifier: GPL-3.0-only
//! A level's ground and what lies in it, read from work RAM. A level is one sheet of 240 by 96 blocks of 16 pixels.
//! Most have two parts on the same sheet, the open country and the caves behind a door, each with tiles of its own:
//! only the part the player is in can be drawn, so each part is known by its place on the sheet.

use crate::facts::Table;
use crate::memory::{level, A_PART, CAMERA_X, CAMERA_Y, KEY, LEVEL, PACKED, PART, THING, THINGS};
use mdpages::ui::thousands;
use shared::Bytes;

pub const ACROSS: i32 = 240;
pub const DOWN: i32 = 96;
pub const SHEET: i32 = 0x3000;
/// Where the pairs of blocks are, four bytes each, in the levels that are held that way.
pub const PAIRS: i32 = 0x51c0;
/// The first tile of block 0, in the last colours, before the sprites that ask for it.
pub const FIRST: i32 = 0x6020;
/// By level: from a column on, the second part is above this row (96: all of the column). No line: one part only.
pub static SECOND: Table<i32, &'static [[i32; 2]]> = Table(&[
    (1, &[[0, 31]]),
    (2, &[[0, 48], [57, 53], [121, 48], [205, 0]]),
    (3, &[[91, 40], [169, 96]]),
    (4, &[[150, 43], [180, 51]]),
    (5, &[[133, 45]]),
    (6, &[[179, 96]]),
    (7, &[[98, 96]]),
    (8, &[[160, 96]]),
    (9, &[[117, 30]]),
    (10, &[[119, 96]]),
    (11, &[[155, 22], [162, 96]]),
    (12, &[[162, 96]]),
    (13, &[[176, 72]]),
    (15, &[[159, 84], [176, 96]]),
    (16, &[[146, 96]]),
    (17, &[[184, 96]]),
    (18, &[[120, 32], [131, 96]]),
    (19, &[[168, 96]]),
]);
pub static ROOMS: Table<i32, &'static [[i32; 4]]> = Table(&[
    (1, &[[0, 46, 205, 93], [178, 1, 231, 28]]),
    (2, &[[0, 28, 240, 96], [11, 0, 186, 53]]),
    (3, &[[0, 0, 158, 96], [91, 0, 230, 96]]),
    (4, &[[0, 0, 240, 96], [150, 0, 229, 44]]),
    (5, &[[0, 0, 240, 96], [133, 2, 221, 41]]),
    (6, &[[0, 0, 167, 96], [179, 0, 240, 96]]),
    (7, &[[0, 0, 75, 94], [98, 4, 222, 90]]),
    (8, &[[0, 0, 159, 96], [168, 1, 239, 96]]),
    (9, &[[3, 0, 240, 96], [117, 0, 237, 28]]),
    (10, &[[0, 0, 119, 96], [119, 0, 239, 95]]),
    (11, &[[0, 1, 161, 96], [155, 0, 237, 95]]),
    (12, &[[1, 0, 161, 96], [162, 0, 238, 95]]),
    (13, &[[0, 0, 180, 96], [176, 1, 239, 66]]),
    (14, &[[5, 0, 105, 96]]),
    (15, &[[0, 0, 159, 96], [159, 7, 240, 84]]),
    (16, &[[0, 0, 136, 91], [146, 9, 239, 68]]),
    (17, &[[3, 0, 177, 95], [184, 11, 240, 49]]),
    (18, &[[1, 0, 131, 96], [120, 0, 240, 96]]),
    (19, &[[0, 0, 168, 94], [168, 0, 238, 92]]),
    (20, &[[18, 6, 189, 95]]),
    (21, &[[25, 27, 139, 95]]),
]);
/// What a chest or an enemy leaves, by number ($26B22).
pub static COINS: &[i32] = &[0, 2, 10, 50, 100, 500, 1000, 0, 0, 0, 0, 0, 100, 500];
pub const KEY_THING: i32 = 14;
pub static FINDS: Table<i32, [&'static str; 2]> = Table(&[
    (7, ["A", "Armour, 1 hit point"]),
    (8, ["F", "Daggers fly farther"]),
    (9, ["L", "Extra life"]),
    (10, ["X", "Deadly: costs a life"]),
    (11, ["B", "Rune bomb"]),
]);
pub const SHOP: i32 = 0x01;
pub const CHEST: i32 = 0x20;
pub const LOOSE: i32 = 0x0e;
pub const PORTAL: i32 = 0x21;
pub static HURT_KINDS: &[i32] = &[2, 3, 4];
/// Doors between the parts: the camera's place, in blocks across and rows, where Down goes through.
pub static DOORS: &[[i32; 2]] = &[[0x0f68, 0x0f6c], [0x0f70, 0x0f74]];
/// The player's middle in the picture.
pub const PLAYER_X: i32 = 160;
pub const PLAYER_Y: i32 = 100;

/// The block at a place, without looking whether the place is on the sheet.
pub fn block(ram: &[u8], x: i32, y: i32) -> i32 {
    if ram.u8(PACKED) != 1 {
        return ram.u8(SHEET + y * ACROSS + x);
    }
    let at = SHEET + (y >> 1) * 180 + (x >> 2) * 3;
    let pair = if x & 2 != 0 { ram.u16(at + 1) & 0xfff } else { ram.u16(at) >> 4 };
    ram.u8(PAIRS + pair * 4 + (y & 1) * 2 + (x & 1))
}

/// The chip's entry for a cell of 8 pixels of the sheet.
pub fn entry(ram: &[u8], x: i32, y: i32) -> i32 {
    FIRST + block(ram, x >> 1, y >> 1) * 4 + (y & 1) * 2 + (x & 1)
}

/// The part a block belongs to: 0 or 1.
pub fn part_at(level: i32, x: i32, y: i32) -> i32 {
    let above = SECOND.get(level).map_or(0, |lines| lines.iter().filter(|line| x >= line[0]).last().map_or(0, |line| line[1]));
    i32::from(y < above)
}

/// Where the part the player is in lies on the sheet: left, top, and the first column and row past it, in blocks.
pub fn room(ram: &[u8]) -> Option<[i32; 4]> {
    ROOMS.get(level(ram))?.get((ram.u8(PART) & 1) as usize).copied()
}

/// The name of the part's picture.
pub fn area_key(ram: &[u8]) -> String {
    format!("level {}.{}", ram.u16(LEVEL), ram.u8(PART) & 1)
}

#[derive(Clone)]
pub struct Mark {
    pub letter: &'static str,
    pub x: i32,
    pub y: i32,
}
say::fields!(Mark { letter, x, y });

#[derive(Clone)]
pub struct Line {
    pub letter: &'static str,
    pub text: String,
}
say::fields!(Line { letter, text });

#[derive(Clone)]
pub struct Place {
    /// The level, and the part of it: the picture's name.
    pub key: String,
    pub level: i32,
    /// All in pixels of the part's picture.
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
    /// The portal key is in hand.
    pub has_key: bool,
    /// The key is in the level's other part.
    pub key_past: bool,
    pub shop: Option<Mark>,
    /// Shown only once asked for: the key, the portal, the doors, what the chests hold.
    pub marks: Vec<Mark>,
    pub lines: Vec<Line>,
}
say::fields!(Place { key, level, x, y, screen_x, screen_y, has_key, key_past, shop, marks, lines });

/// The marks of a part, and how many there are of each letter: its words, how many, and their coins.
#[derive(Default)]
struct Found {
    marks: Vec<Mark>,
    counts: Vec<(&'static str, &'static str, i32, i32)>,
    size: (i32, i32),
}

impl Found {
    fn count(&mut self, letter: &'static str, text: &'static str, coins: i32) {
        match self.counts.iter_mut().find(|line| line.0 == letter) {
            Some(line) => (line.2, line.3) = (line.2 + 1, line.3 + coins),
            None => self.counts.push((letter, text, 1, coins)),
        }
    }

    fn add(&mut self, letter: &'static str, text: &'static str, x: i32, y: i32, coins: i32) {
        // Some wait outside the ground until something in the level brings them in.
        let outside = x < 0 || y < 0 || x > self.size.0 || y > self.size.1;
        if outside && letter != "K" {
            return;
        }
        if !outside {
            self.marks.push(Mark { letter, x, y });
        }
        self.count(letter, text, coins);
    }
}

pub fn place(ram: &[u8]) -> Option<Place> {
    let at = room(ram)?;
    let now = level(ram);
    let part = ram.u8(PART) & 1;
    let (left, top) = (at[0] * 16, at[1] * 16);
    let has_key = ram.u8(KEY) == 1;
    let screen_x = ram.u16(CAMERA_X) - left;
    let screen_y = ram.u16(CAMERA_Y) - top;
    let mut found = Found { size: ((at[2] - at[0]) * 16, (at[3] - at[1]) * 16), ..Found::default() };
    let (mut shop, mut elsewhere) = (None, false);
    for i in 0..2 * A_PART {
        let thing = THINGS + i * THING;
        let kind = ram.u16(thing + 0x28);
        let holds = ram.u16(thing + 0x3c);
        if ram.u16(thing) == 0 || kind == 0 {
            continue;
        }
        let does = ram.u16(thing + 0x2a);
        let chest = (kind == CHEST && does == 6) || (kind == LOOSE && holds > 6);
        let key = holds == KEY_THING && (chest || HURT_KINDS.contains(&does));
        if i / A_PART != part {
            elsewhere |= key;
            continue;
        }
        let x = ram.s16(thing) - 16 - left + (ram.u16(thing + 4) >> 1);
        let y = ram.s16(thing + 2) - top + (ram.u16(thing + 6) >> 1);
        let coins = COINS.get(holds as usize).copied().unwrap_or(0);
        if kind == SHOP {
            shop = Some(Mark { letter: "S", x, y });
            found.counts.retain(|line| line.0 != "S");
            found.count("S", "Shop: press Down", 0);
        } else if kind == PORTAL {
            found.add("P", if has_key { "Portal: press Down" } else { "Portal, needs the key" }, x, y, 0);
        } else if key {
            found.add("K", if chest { "The key" } else { "An enemy has the key" }, x, y, 0);
        } else if chest && coins != 0 {
            found.add("C", "coins", x, y, coins);
        } else if let Some(&[letter, text]) = FINDS.get(holds).filter(|_| chest) {
            found.add(letter, text, x, y, 0);
        }
    }
    if SECOND.get(now).is_some() {
        let [column, row] = DOORS[part as usize];
        let x = (ram.u16(column) + 1) * 16 + PLAYER_X - left;
        let y = (ram.u32(row - 2) / ACROSS as u32) as i32 * 16 + PLAYER_Y - top;
        found.add("D", if part != 0 { "Door back: press Down" } else { "Door in: press Down" }, x, y, 0);
    }
    let order = "KPDSALBFCX";
    found.counts.sort_by_key(|line| order.find(line.0));
    let lines = found
        .counts
        .into_iter()
        .map(|(letter, text, count, coins)| {
            let text = if coins != 0 {
                format!("{} {text}", thousands(coins))
            } else if count > 1 {
                format!("{text} ({count})")
            } else {
                text.to_string()
            };
            Line { letter, text }
        })
        .collect();
    Some(Place {
        key: area_key(ram),
        level: now,
        x: screen_x + PLAYER_X,
        y: screen_y + PLAYER_Y,
        screen_x,
        screen_y,
        has_key,
        key_past: elsewhere && !has_key,
        shop,
        marks: found.marks,
        lines,
    })
}
