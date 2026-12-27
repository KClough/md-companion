// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: lives, energy and the stage clock, and the player's place in the stage.

use shared::stagemap::Place;
use shared::{Bytes, View};

/// The player's position, with 112 pixels of padding as the game's objects have.
const PLAYER_X: i32 = 0xac6c;
const PLAYER_Y: i32 = 0xac70;
const PADDING: i32 = 112;
/// From the height the game keeps (the top of the head) to the middle of the body.
const TO_MIDDLE: i32 = 24;
pub const CAMERA_X: i32 = 0xab96;
pub const CAMERA_Y: i32 = 0xab9c;

/// What to add to a US address from $FFAB00 on: 0, or -2 in the European release. Told apart by the frames in a second
/// of the stage clock, 60 or 50, which no Tweak changes. None outside a stage.
pub fn delta(ram: &[u8]) -> Option<i32> {
    match (ram.u16(0xabb2), ram.u16(0xabb0)) {
        (60, _) => Some(0),
        (_, 50) => Some(-2),
        _ => None,
    }
}

pub struct Status {
    pub lives: i32,
    pub energy: i32,
    pub timer: String,
}
say::fields!(Status { lives, energy, timer });

pub fn status(ram: &[u8]) -> Option<Status> {
    let delta = delta(ram)?;
    let (lives, energy) = (ram.u16(0xaac6), ram.u16(0xaac8));
    // Minutes and seconds, a decimal digit in each four bits.
    let time = ram.u16(0xabae + delta);
    let odd = time > 0x959 || time & 0xff > 0x59 || time & 15 > 9;
    if ram.u16(0xabb8 + delta) == 0 || lives > 9 || energy > 6 || odd {
        return None;
    }
    Some(Status { lives, energy, timer: format!("{}:{:02x}", time >> 8, time & 0xff) })
}

/// The name of the stage, from the world and the stage in it.
pub fn stage(ram: &[u8]) -> String {
    let world = if delta(ram) == Some(0) { 0xcc34 } else { 0xcab2 };
    format!("room {}-{}", ram.u16(world) + 1, ram.u16(world + 2) + 1)
}

fn place(ram: &[u8]) -> Option<Place> {
    let delta = delta(ram)?;
    Some(Place {
        key: stage(ram),
        x: ram.u16(PLAYER_X + delta) - PADDING,
        y: ram.u16(PLAYER_Y + delta) - PADDING + TO_MIDDLE,
        screen_x: ram.u16(CAMERA_X + delta),
        screen_y: ram.u16(CAMERA_Y + delta),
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
