// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: the status, and where Mickey is on the map of the room.

use crate::waiting::DIFFICULTY;
use crate::wideview::{bounds, has_map, map_entry, CAMERA_X, CAMERA_Y, FIELD_LINES, PHASE, PLAYED, ROOM, UPSIDE_DOWN};
use shared::{Bytes, View};

const MICKEY_X: i32 = 0xdc10;
const MICKEY_Y: i32 = 0xdc14;
const STAGE: i32 = 0xff44;

#[derive(Clone, Debug, PartialEq)]
pub struct Status {
    pub stage: i32,
    pub lives: i32,
    pub power: i32,
    /// None in Practice, which has none.
    pub gems: Option<i32>,
}
say::fields!(Status { stage, lives, power, gems });

/// None outside a stage. The gems are told by the way that has been come: the Library returns from room 21 to 14, and the
/// castle's first gem comes before the rooms of the clock.
pub fn status(ram: &[u8]) -> Option<Status> {
    let (room, stage) = (ram.u16(ROOM), ram.u16(STAGE));
    if ram.u16(PHASE) != PLAYED || room > 27 || stage > 5 || ram.u8(0xf40a) != 0 {
        return None;
    }
    let gems = match (stage, room) {
        (0..=2, _) => stage,
        (3, 13 | 21) => 3,
        (3, _) => 4,
        (4, 23) => 5,
        (4, _) => 6,
        _ => 7,
    };
    let gems = (ram.u8(DIFFICULTY) != 2).then_some(gems);
    Some(Status { stage: stage + 1, lives: ram.u16(0xf324), power: ram.u16(0xf322), gems })
}

/// The part of the map that is the room, in cells.
pub struct Room {
    left: i32,
    top: i32,
    pub across: i32,
    pub down: i32,
    pub key: String,
}

pub fn room(ram: &[u8]) -> Room {
    let b = bounds(ram, 0);
    let (left, top) = (b.min_x >> 3, b.min_y >> 3);
    let turned = if ram.u8(UPSIDE_DOWN) != 0 { " turned" } else { "" };
    Room {
        left,
        top,
        across: ((b.max_x + 320) >> 3) - left,
        down: ((b.max_y + 224) >> 3) - top,
        key: format!("room {} {}-{} {}-{}{turned}", ram.u16(ROOM), b.min_x, b.max_x, b.min_y, b.max_y),
    }
}

impl Room {
    pub fn entry(&self, ram: &[u8], x: i32, y: i32) -> i32 {
        map_entry(ram, 0, self.left + x, self.top + y)
    }
}

/// In pixels of the room.
#[derive(Clone, Debug, PartialEq)]
pub struct Place {
    /// The room's.
    pub key: String,
    /// The middle of Mickey.
    pub x: i32,
    pub y: i32,
    /// The corner of the console's picture.
    pub screen_x: i32,
    pub screen_y: i32,
}
say::fields!(Place { key, x, y, screen_x, screen_y });

/// None outside a stage, and in a room of one screen.
fn place(ram: &[u8]) -> Option<Place> {
    if !has_map(ram, 0) {
        return None;
    }
    let Room { left, top, key, .. } = room(ram);
    let camera_y = ram.s16(CAMERA_Y);
    // The game has the place of his feet.
    let y = ram.u16(MICKEY_Y) - 16;
    // A room upside down is shown as it is on the screen.
    let y = if ram.u8(UPSIDE_DOWN) != 0 { camera_y + FIELD_LINES - (y - camera_y) } else { y };
    Some(Place {
        key,
        x: ram.u16(MICKEY_X) - left * 8,
        y: y - top * 8,
        screen_x: ram.s16(CAMERA_X) - left * 8,
        screen_y: camera_y - top * 8,
    })
}

pub struct Seen {
    pub status: Option<Status>,
    pub at: Option<Place>,
}
say::fields!(Seen { status, at });

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let status = status(ram);
        let at = status.as_ref().and_then(|_| place(ram));
        Seen { status, at }
    }
}
