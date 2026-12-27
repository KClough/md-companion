// SPDX-License-Identifier: GPL-3.0-only
//! People and objects from the game's own table, and the sprites it would draw for them (ROM $A8EE, $5A56). The game keeps
//! every record's frame and graphics up to date, also of those it leaves out because they stand outside the console's
//! picture. The sprite format comes from the public "Shadowrealm" notes (okcmallrat, GitHub).

use crate::map::camera_units;
use shared::Bytes;
use widescreen::Sprite;

/// The party's three, then everyone else in the area.
pub const RECORDS: i32 = 0x0100;
pub const RECORD_BYTES: i32 = 0x100;
pub const RECORD_COUNT: i32 = 16;
/// Where it stands in the area, in 1/16 pixel.
pub const X: i32 = 0x00;
pub const Y: i32 = 0x04;
/// Added to the picture's y.
const HEIGHT: i32 = 0x08;
/// Where the game last placed it, plus 128; 0 when the game left it out.
const PLACED_Y: i32 = 0x0c;
/// Bit 0: the record is in use. Bit 2: it has a picture.
pub const FLAGS: i32 = 0x10;
pub const IN_USE: i32 = 0x01;
const HAS_PICTURE: i32 = 0x04;
/// The frame shown, in the ROM: perhaps $8002, a graphics address and a length, then pieces of four words (x, y, size, tile)
/// up to $8000.
const FRAME: i32 = 0x12;
const FIRST_TILE: i32 = 0x20;
/// The bits of the palette line, for every piece.
const COLOURS: i32 = 0x2c;
/// The game's own frames have one to a few pieces.
const MAX_PIECES: usize = 16;

/// Where the game places a point of the area in its picture: halved four times and rounded up at a half (ROM $5A56).
fn placed_at(units: i32, camera: i32) -> i32 {
    let d = (units - camera) as i16 as i32;
    (d >> 4) + (d >> 3 & 1)
}

/// The sprites of everyone the game left out of its table: whoever stands lowest first, as they are in front.
pub fn left_out(rom: &[u8], ram: &[u8]) -> Vec<Sprite> {
    let (camera_x, camera_y) = camera_units(ram);
    let mut all: Vec<Vec<Sprite>> = Vec::new();
    for at in (0..RECORD_COUNT).map(|n| RECORDS + n * RECORD_BYTES) {
        let shown = IN_USE | HAS_PICTURE;
        let mut p = ram.address(at + FRAME);
        let outside = p <= 0 || p as usize + 8 >= rom.len() || p & 1 != 0;
        if ram.u8(at + FLAGS) & shown != shown || ram.u16(at + PLACED_Y) != 0 || outside {
            continue;
        }
        if rom.u16(p) == 0x8002 {
            p += 8;
        }
        let x = placed_at(ram.u16(at + X), camera_x);
        let y = placed_at(ram.u16(at + Y), camera_y) + ram.s16(at + HEIGHT);
        let mut pieces = Vec::new();
        while p as usize + 7 < rom.len() && pieces.len() < MAX_PIECES && rom.u16(p) != 0x8000 {
            pieces.push(Sprite {
                x: x + rom.s16(p),
                y: y + rom.s16(p + 2),
                size: rom.u8(p + 5) & 0x0f,
                attr: ((rom.u16(p + 6) | ram.u16(at + COLOURS)) + ram.u16(at + FIRST_TILE)) & 0xffff,
                bank: false,
            });
            p += 8;
        }
        if !pieces.is_empty() {
            all.push(pieces);
        }
    }
    all.sort_by_key(|pieces| -pieces[0].y);
    all.concat()
}
