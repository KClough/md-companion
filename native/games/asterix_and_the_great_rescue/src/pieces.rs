// SPDX-License-Identifier: GPL-3.0-only
//! Sprites the game leaves out. Its object builder ($2DA0, in Europe $2D42) skips an object marked as out of sight
//! before loading its tiles, so they are read from the cartridge here, for each object that reaches past the console's
//! picture.

use crate::status::{CAMERA_X, CAMERA_Y};
use shared::Bytes;
use widescreen::{Round, Sprite};

/// The objects in work RAM, $C0 bytes each, up to a negative kind.
const OBJECTS: i32 = 0xacb8;
const OBJECT: usize = 0xc0;
/// Frames are numbered through two tables, the second from this number on.
const SECOND: i32 = 0x154;

/// Adds to `round` the parts of objects that lie within `margin` pixels of the console's picture and reach out of it.
pub fn add(rom: &[u8], ram: &[u8], delta: i32, margin: i32, round: &mut Round) {
    let europe = delta != 0;
    let (camera_x, camera_y) = (ram.u16(CAMERA_X + delta), ram.u16(CAMERA_Y + delta));
    for n in 0..if europe { 36 } else { 38 } {
        let at = OBJECTS + delta + (n * OBJECT) as i32;
        let kind = ram.s16(at);
        if kind < 0 {
            break;
        }
        let frame = ram.u16(at + 0x4a);
        // $3A: not 0 when the object is near enough for the game to draw it.
        if kind == 0 || ram.u16(at + 0x3a) != 0 || frame == 0xffff {
            continue;
        }
        let x = ram.s16(at + 4) - camera_x - 112;
        let y = ram.s16(at + 8) - camera_y - 112;
        let flip = frame & 0x8000 != 0;
        let id = frame & 0x7fff;
        let (first, table, tiles) = if id >= SECOND { (SECOND, 0x34b7a, 0x12ca48) } else { (0, 0x32c22, 0xf4788) };
        let table = table - if europe { 0x260 } else { 0 };
        let index = (id - first) * 2;
        if index >= rom.u16(table) {
            continue;
        }
        let start = table + rom.s16(table + index);
        let count = rom.u16(start) + 1;
        if count > 80 || start < table || start + 2 + count * 8 > rom.len() as i32 {
            continue;
        }
        let mut source = tiles - if europe { 0xc2e } else { 0 } + rom.u16(start + 6) * 32;
        for piece in 0..count {
            let p = start + 2 + piece * 8;
            let size = rom.u8(p + 2);
            if size > 15 {
                break;
            }
            let shape = Sprite { size, ..Sprite::default() };
            let (width, height) = (shape.width(), shape.height());
            let dx = rom.s16(p + 6);
            // A mirrored piece turns on its first tile, not on its left edge.
            let left = x + if flip { 8 - width - dx } else { dx };
            let end = source + width * height / 2;
            if end as usize > rom.len() {
                break;
            }
            if left < 320 + margin && left + width > -margin && (left < 0 || left + width > 320) {
                let load = || Some(rom[source as usize..end as usize].to_vec());
                if let Some(tile) = round.bank.place((source | size << 24) as u32, load) {
                    let attr = rom.u8(p + 3) << 8 | if flip { 0x800 } else { 0 } | tile;
                    round.extras.push(Sprite { x: left, y: y + rom.s16(p), size, attr, bank: true });
                }
            }
            source = end;
        }
    }
}
