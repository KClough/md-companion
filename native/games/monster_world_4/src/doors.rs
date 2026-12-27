// SPDX-License-Identifier: GPL-3.0-only
//! Watches for the moment Asha comes through into another room, and where she stood: the map marks that doorway.
//!
//! A door takes about a hundred frames. The room's number changes first, the layer leaves play while the room is redrawn,
//! and Asha is given back to the player in the new room at the place where she left the old one. What takes much longer,
//! such as the title, a continue or a ride with the genie, is not a door.

use crate::status::{chosen, Room};
use shared::Bytes;

const LONGEST: u32 = 240;

/// The room entered, and Asha's place there on the ground.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Entered {
    pub room: i32,
    pub at: [i32; 2],
}

#[derive(Default)]
pub struct Doors {
    /// The room in which she walked last, and the frames since.
    last: Option<i32>,
    away: u32,
    /// Since the last look: she has begun to change rooms, and is through.
    pub leaving: bool,
    pub entered: Option<Entered>,
}

/// Asha's height standing on the ground under her. In the air, after a jump across a road's edge, the doorway belongs on the
/// first solid block further down.
fn on_the_ground(ram: &[u8], r: &Room) -> i32 {
    let under = (r.y >> 4) + 1;
    let kind = |row: i32| r.block(ram, r.x >> 4, row);
    if under >= r.height || kind(under) != 0 {
        return r.y;
    }
    (under + 1..r.height).find(|&row| kind(row) == 1).map_or(r.y, |row| (row - 1) * 16)
}

impl Doors {
    /// To be called after every frame.
    pub fn after_frame(&mut self, ram: &[u8]) {
        let Some(r) = Room::read(ram).filter(|r| r.playing) else {
            let Some(last) = self.last else { return };
            // In the first frame a door shows as another number over the old layer, or as the layer leaving play. The
            // item screen keeps both.
            if self.away == 0 && ram.u8(0x96c1) == 0 && (chosen(ram) != last || ram.u8(0xc716) == 0x80) {
                self.leaving = true;
            }
            self.away += 1;
            if self.away > LONGEST {
                self.last = None;
            }
            return;
        };
        if self.last.is_some_and(|last| last != r.key) {
            self.entered = Some(Entered { room: r.key, at: [r.x, on_the_ground(ram, &r)] });
        }
        (self.last, self.away) = (Some(r.key), 0);
    }
}
