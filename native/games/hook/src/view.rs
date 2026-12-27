// SPDX-License-Identifier: GPL-3.0-only
//! What the Map page shows: the room the player is in with their place, how long they can still fly and how far that
//! carries, and where the level ends, where Tinker Bell waits, what lies about and which part of a cave a door leads to.

use crate::buttons::{DOES, FLIES, FLYING};
use crate::level::*;
use crate::sprites::USED;
use shared::{Bytes, View};

/// How fast the player goes across and down, in 256ths of a pixel a frame ($1A4A).
const SPEED: i32 = 0x8764;
const FALL: i32 = 0x87e4;
/// The most the FLY bar holds, in frames ($149B0).
pub const FULL: i32 = 0x180;
/// The place each thing in play has in the room's list.
const FROM: i32 = 0x8722;
/// What the lists call the things a player looks for.
const ITEM: i32 = 0x4f;
const TINKER_BELL: i32 = 0x0f;
const DOOR: i32 = 0x48;
/// The Lost Boys who wait where a level ends, the line that ends the fifth level, and the last fight in the ship.
const FRIENDS: i32 = 0x0a;
const LINE: i32 = 0x4e;
const FIGHT: i32 = 0x60;
/// The end line is a stretch of the level's top page, not the thing's own place ($1A0F8).
const LINE_END: [i32; 2] = [0x71c, 0x80];
/// Parts of the levels made of rooms, each room's description with its place on the map ($6F66).
const ROOMS: i32 = 0x7774;
const DESCRIPTIONS: i32 = 0x20acc;

#[derive(Clone, Default, PartialEq)]
pub struct Spot {
    /// In pixels of the picture of the room.
    pub x: i32,
    pub y: i32,
    /// "end", "bell", "door", "power", "allPower", "morePower", "sword", "life", "lives" or "points".
    pub kind: &'static str,
    /// For a door: the letter of the part it leads to.
    pub to: String,
}
say::fields!(Spot { x, y, kind, to });

#[derive(Clone, Default, PartialEq)]
pub struct Place {
    /// From 1.
    pub level: i32,
    /// The letter of the part of a cave, or "".
    pub part: String,
    pub key: String,
    /// The player's middle, in pixels of the picture of the room.
    pub x: i32,
    pub y: i32,
    /// Frames of flying left, and how far they carry across and up or down with the run held.
    pub frames: i32,
    pub across: i32,
    pub down: i32,
    pub spots: Vec<Spot>,
}
say::fields!(Place { level, part, key, x, y, frames, across, down, spots });

/// How far so many frames carry from a speed: the run adds a sixteenth of a pixel a frame, up to two pixels ($1B2E).
fn carries(frames: i32, mut speed: i32) -> i32 {
    let mut far = 0;
    for _ in 0..frames {
        speed = (speed + 0x10).min(0x200);
        far += speed;
    }
    far >> 8
}

/// The part of the map a room of a cave has, as two words, and the letter it gets: in the order the doors first number them.
fn part_of(rom: &[u8], level: i32, place: i32) -> String {
    let rooms = if level == 8 { 14 } else { 19 };
    let mut seen: Vec<(i32, i32)> = Vec::new();
    for n in 0..=place.max(rooms - 1) {
        let at = DESCRIPTIONS + rom.u8(rom.u32(ROOMS + level * 4) as i32 + n) * 64;
        let bounds = (rom.u16(at + 6), rom.u16(at + 8));
        if !seen.contains(&bounds) {
            seen.push(bounds);
        }
        if n == place {
            let letter = seen.iter().position(|&b| b == bounds).unwrap_or(0) as u8;
            return char::from(b'A' + letter).to_string();
        }
    }
    String::new()
}

fn spots(rom: &[u8], ram: &[u8], level: i32, part: Part) -> Vec<Spot> {
    let mut found = Vec::new();
    let mut add = |x: i32, y: i32, kind: &'static str, to: String| {
        if (part.left..part.right).contains(&x) && (part.top..part.bottom).contains(&y) {
            found.push(Spot { x: x - part.left, y: y - part.top, kind, to });
        }
    };
    let in_play: Vec<i32> = (16..64).filter(|&n| ram.u8(USED + n) != 0).map(|n| ram.u8(FROM + n)).collect();
    let mut friends = Vec::new();
    for t in things(rom, level, ram.u8(ROOM)) {
        match t.kind {
            FRIENDS => friends.push([t.x, t.y]),
            LINE => add(LINE_END[0], LINE_END[1], "end", String::new()),
            FIGHT => add(t.x, t.y - 24, "end", String::new()),
            TINKER_BELL => add(t.x, t.y - 8, "bell", String::new()),
            DOOR if is_cave(ram) => add(t.x, t.y - 16, "door", part_of(rom, level, t.value)),
            ITEM => {
                let kind = match t.value {
                    0 => "allPower",
                    1 => "power",
                    2 => "morePower",
                    3 => "sword",
                    4 => "life",
                    5 => "lives",
                    9 => "points",
                    _ => continue,
                };
                // Out of the list and not in play: the player has it.
                if ram.u8(TAKEN + t.index) == 0 || in_play.contains(&t.index) {
                    add(t.x, t.y - 8, kind, String::new());
                }
            }
            _ => {}
        }
    }
    if let Some(&[x, _]) = friends.get(friends.len() / 2) {
        add(x, friends[0][1] - 24, "end", String::new());
    }
    found
}

/// What begins the name of a room's picture, and names the room.
pub fn area(level: i32, part: Part) -> String {
    format!("level {level}: {}-{}, {}-{}", part.left, part.right, part.top, part.bottom)
}

fn place(rom: &[u8], ram: &[u8]) -> Option<Place> {
    let level = ram.u8(LEVEL);
    let part = room(ram).filter(|_| same_code(rom) && level < LEVELS)?;
    let frames = ram.u16(FLYING).min(FULL);
    let flies = ram.u8(DOES) == FLIES;
    Some(Place {
        level: level + 1,
        part: if is_cave(ram) { part_of(rom, level, ram.u8(ROOM)) } else { String::new() },
        key: area(level, part),
        x: (ram.u16(PLAYER_X) - part.left).clamp(0, part.right - part.left),
        y: (ram.u16(PLAYER_Y) - 20 - part.top).clamp(0, part.bottom - part.top),
        frames,
        across: carries(frames, if flies { ram.u16(SPEED) } else { 0x100 }),
        down: carries(frames, if flies { ram.u16(FALL) } else { 0x100 }),
        spots: spots(rom, ram, level, part),
    })
}

#[derive(Clone, Default)]
pub struct Seen {
    pub at: Option<Place>,
}
say::fields!(Seen { at });

pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { at: place(rom, ram) }
    }
}
