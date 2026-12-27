// SPDX-License-Identifier: GPL-3.0-only
//! The sprites of things in a stage that the console leaves out of its picture, as the routine at $BA34 makes them ($BBC6 for
//! up and down, $BBE4 for sideways).
//!
//! A thing's record has 64 bytes: at +4 the sequence and at +6 the frame in it, at +$A the tile, at +$C flags (bit 3: placed
//! by the picture's corner, bit 5: shown wherever it lies), at +$10 and +$14 its x and y, at +$20 the address of its
//! sequences, at +$2C and +$2D what is added to its place.

use shared::Bytes;
use widescreen::Sprite;

/// An area, counted from the top-left corner of the console's picture.
pub struct Reach {
    pub left: i32,
    pub right: i32,
    pub top: i32,
    pub bottom: i32,
}

/// The console shows a sprite whose corner is in here.
const SHOWN: Reach = Reach { left: -32, right: 320, top: -32, bottom: 224 };

/// The records' addresses, in the order in which they are drawn: where each list starts, the word that holds its end, and how
/// far it can reach. The two players stand between the others.
const LISTS: [(i32, Option<i32>, i32); 3] = [(0xf200, Some(0xfc9e), 0xf280), (0xf280, None, 0xf284), (0xf284, Some(0xfca0), 0xf300)];

pub const CAMERA: [i32; 2] = [0x8510, 0x8538];
/// How far the picture is shaken.
pub const SHAKE: [i32; 2] = [0xfccc, 0xfcce];

pub fn is_record(at: i32) -> bool {
    (0x9000..0xa680).contains(&at) && at & 63 == 0
}

/// Adds the sprites that the console leaves out and `view` shows.
pub fn left_out(rom: &[u8], ram: &[u8], view: &Reach, out: &mut Vec<Sprite>) {
    for (from, end, limit) in LISTS {
        let to = end.map_or(limit, |at| ram.u16(at));
        if (from..=limit).contains(&to) {
            let records = (from..to).step_by(2).map(|at| ram.u16(at)).filter(|&at| is_record(at));
            // The others are in the console's own list, wherever they lie.
            for record in records.filter(|at| ram.u8(at + 12) & 0x20 == 0) {
                out.extend(sprites(rom, ram, record).filter(|s| is_left_out(s) && is_in(s, view)));
            }
        }
    }
}

fn is_left_out(s: &Sprite) -> bool {
    !(s.x >= SHOWN.left && s.x < SHOWN.right && s.y >= SHOWN.top && s.y < SHOWN.bottom)
}

fn is_in(s: &Sprite, view: &Reach) -> bool {
    s.x + s.width() > view.left && s.x < view.right && s.y + s.height() > view.top && s.y < view.bottom
}

/// The sprites of the thing with this record, each of five bytes in the cartridge: y, size, two for the tile, x.
pub fn sprites<'a>(rom: &'a [u8], ram: &'a [u8], record: i32) -> impl Iterator<Item = Sprite> + 'a {
    let length = rom.len() as i32;
    let table = ram.u32(record + 32).min(length as u32) as i32;
    let sequence = table + rom.u16(table + 2 * ram.u16(record + 4));
    let frame = sequence + 2 + ram.u16(record + 6) * 2;
    let offset = rom.u16(frame);
    let is_mirrored = offset & 0x8000 != 0;
    let data = sequence + (offset & 0x7fff);
    let known = ram.u16(record) != 0 && table != 0 && frame < length && data < length && rom.u8(data) < 80;
    let count = if known { rom.u8(data) + 1 } else { 0 };
    let tile = ram.u16(record + 10) | (is_mirrored as i32) << 11;
    let is_fixed = ram.u8(record + 12) & 8 != 0;
    let place = [0, 1].map(|n| {
        let corner = if is_fixed { 128 } else { ram.s16(CAMERA[n]) };
        ram.s16(record + 16 + n as i32 * 4) - corner + ram.u8(record + 44 + n as i32) as i8 as i32 + ram.s16(SHAKE[n])
    });
    (0..count).map(move |n| data + 6 + n * 5).take_while(move |at| at + 4 < length).map(move |at| {
        let size = rom.u8(at + 1);
        let x = rom.u8(at + 4) as i8 as i32;
        // The game works the mirrored place out in a byte, from the whole size, though the chip reads four bits of it.
        let x = if is_mirrored { (-x - (size * 2 + 8 & 0xf8)) as i8 as i32 } else { x };
        Sprite {
            x: place[0] + x,
            y: place[1] + rom.u8(at) as i8 as i32,
            size: size & 15,
            attr: tile + rom.u16(at + 2) & 0xffff,
            bank: false,
        }
    })
}
