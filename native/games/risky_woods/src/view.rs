// SPDX-License-Identifier: GPL-3.0-only
//! What the Map page shows: the player's place on the stage.

use crate::level::playing;
use shared::{Bytes, View};

/// The address of the player's record: x at +0 counted along the stage, y at +4 down the picture, at the head.
const PLAYER: i32 = 0x1106;
/// From the record's y down to the middle of the figure.
const BODY: i32 = 28;

#[derive(Clone, Default, PartialEq)]
pub struct Place {
    /// The game's own number of the stage, 1 to 12.
    pub stage: i32,
    /// The player, and the left edge of the console's picture, in pixels of the stage.
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
}
say::fields!(Place { stage, x, y, screen_x });

fn place(ram: &[u8]) -> Option<Place> {
    let stage = playing(ram)?.number;
    let at = ram.u16(PLAYER + 2);
    Some(Place { stage, x: ram.s16(at), y: ram.s16(at + 4) + BODY, screen_x: ram.u16(0x11d2) })
}

#[derive(Clone, Default)]
pub struct Seen {
    pub at: Option<Place>,
}
say::fields!(Seen { at });

pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { at: place(ram) }
    }
}
