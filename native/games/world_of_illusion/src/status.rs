// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: the stage, lives and health of one player, and where they are in the room.

use crate::level::{is_filled, is_one_screen, room, CAMERA, MODE};
use crate::things::is_record;
use shared::stagemap::Place;
use shared::{Bytes, View};

const GAME_MODE: i32 = 0xffd0;
const STAGE: i32 = 0xffda;
const LIVES: i32 = 0xfd52;
const HEALTH: i32 = 0xa038;
/// The addresses of the two players' records.
const PLAYERS: [i32; 2] = [0xf280, 0xf282];

pub struct Status {
    pub stage: i32,
    pub lives: i32,
    pub cards: i32,
}
say::fields!(Status { stage, lives, cards });

pub struct Views {
    /// None outside a stage for one player.
    pub status: Option<Status>,
    /// None in a room of one screen.
    pub at: Option<Place>,
}
say::fields!(Views { status, at });

fn status(ram: &[u8]) -> Option<Status> {
    let stage = ram.u16(STAGE);
    let playing = matches!(ram.u16(GAME_MODE), 3 | 0x800c) && ram.u8(MODE) & 2 == 0 && (1..=5).contains(&stage);
    playing.then(|| Status { stage, lives: ram.u16(LIVES), cards: ram.u8(HEALTH) })
}

pub fn has_map(ram: &[u8]) -> bool {
    status(ram).is_some() && is_filled(ram, 0) && !is_one_screen(ram)
}

/// The room's name, from its number and the part of it the camera can show.
pub fn room_key(ram: &[u8]) -> String {
    let [left, right, top, bottom] = [0x08, 0x0c, 0x30, 0x34].map(|at| ram.s16(CAMERA[0] + at));
    format!("room {}.{} {left}-{right} {top}-{bottom}", ram.u16(STAGE), ram.u16(STAGE + 2))
}

fn place(ram: &[u8]) -> Option<Place> {
    let mut players = PLAYERS.iter().map(|&at| ram.u16(at));
    let player = players.find(|&at| has_map(ram) && is_record(at) && ram.u16(at) != 0)?;
    let [left, _, top, _] = room(ram).map(|cells| cells * 8);
    Some(Place {
        key: room_key(ram),
        x: ram.s16(player + 16) - left,
        // The game keeps the feet.
        y: ram.s16(player + 20) - 16 - top,
        screen_x: ram.s16(CAMERA[0]) - left,
        screen_y: ram.s16(CAMERA[1]) - top,
    })
}

pub struct Reader;

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Views {
        Views { status: status(ram), at: place(ram) }
    }
}
