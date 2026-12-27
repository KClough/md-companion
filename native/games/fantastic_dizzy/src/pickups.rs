// SPDX-License-Identifier: GPL-3.0-only
//! The stars and fruit of an area, and the game's small pictures (routines at $371C and $21E2).

use crate::area::{part, COUNT};
use shared::Bytes;
use widescreen::Sprite;

/// The kind that is a star to be found.
pub const STAR: i32 = 2;
/// A pair of rings that turn, wider than the others.
const RINGS: i32 = 3;
/// Work RAM: a bit for each one taken.
const TAKEN: i32 = 0xa31a;
/// Work RAM: 16 bytes for each small picture: its first tile, width and height in tiles, and palette line.
const PICTURES: i32 = 0xbcca;

#[derive(Clone, Copy, Debug)]
pub struct Pickup {
    pub id: i32,
    pub kind: i32,
    pub x: i32,
    pub y: i32,
    frame: i32,
}

/// Those of an area as the cartridge lists them: 10 bytes each, up to $FFFF. The longest list has 14.
pub fn pickups(rom: &[u8], area: i32) -> Vec<Pickup> {
    if !(0..COUNT).contains(&area) {
        return Vec::new();
    }
    let from = part(rom, area, 0x24);
    let ids = (0..32).map(|n| from + n * 10).take_while(|&at| rom.u16(at) != 0xffff);
    ids.map(|at| Pickup { id: rom.u16(at), kind: rom.u16(at + 2), x: rom.u16(at + 4), y: rom.u16(at + 6), frame: rom.u16(at + 8) }).collect()
}

pub fn remains(ram: &[u8], id: i32) -> bool {
    ram.u8(TAKEN + (id >> 3)) & 1 << (id & 7) == 0
}

/// The small picture it has now ($3774, $37CC, $38F4, $397A, $3A62). Kind 4 belongs to a challenge that scrolls down, and is
/// not shown.
fn picture(ram: &[u8], p: &Pickup) -> Option<i32> {
    let turning = ram.u16(0xa06c + 2 * p.frame);
    match p.kind {
        0 => Some(40 + turning),
        1 => Some(p.frame),
        STAR => Some(ram.u16(0xa074)),
        RINGS => match ram.u16(0x80de) {
            0 | 1 => None,
            phase => Some(ram.u16(0x805a) + (turning & 1) + if phase == 2 { 2 } else { 0 }),
        },
        5 => Some(ram.u16(0xa074 + 2 * p.frame) - 52 + ram.u16(0x8076)),
        _ => None,
    }
}

/// A small picture as the one sprite the game makes of it ($2388).
pub fn sprite(ram: &[u8], picture: i32, x: i32, y: i32) -> Option<Sprite> {
    let at = PICTURES + 16 * picture;
    let (width, height) = (ram.u16(at + 2), ram.u16(at + 4));
    let known = (0..256).contains(&picture) && (1..=4).contains(&width) && (1..=4).contains(&height);
    known.then(|| Sprite { x, y, size: (width - 1) << 2 | (height - 1), attr: ram.u16(at) | (ram.u16(at + 6) & 3) << 13, bank: false })
}

/// Where one that still lies there is in a picture whose left edge is at `camera`.
pub fn placed(ram: &[u8], p: &Pickup, camera: i32) -> Option<Sprite> {
    let s = sprite(ram, picture(ram, p).filter(|_| remains(ram, p.id))?, p.x - camera, p.y)?;
    Some(if p.kind == STAR { Sprite { attr: s.attr | 0x8000, ..s } } else { s })
}

/// Whether the game itself leaves it out of the console's picture.
pub fn is_left_out(p: &Pickup, camera: i32) -> bool {
    let wide = if p.kind == RINGS { 48 } else { 16 };
    !(-wide..320).contains(&(p.x - camera))
}
