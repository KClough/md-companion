// SPDX-License-Identifier: GPL-3.0-only
//! The sprites an object is made of, as the game's sprite builder ($147E) makes them, for the objects it skips because they
//! are outside the console's picture.

use crate::wideview::on_world_map;
use shared::Bytes;
use std::ops::Range;
use widescreen::Sprite;

/// Addresses of the objects to draw, four bytes each, up to the first that is not in work RAM.
const DRAW_LIST: i32 = 0xb800;
const DRAW_LIST_END: i32 = 0xb900;
/// The status display's objects are from here on; on the world map, scenery and the walking figure.
const DISPLAYS: i32 = 0xb000;
/// For each frame the offset of its sprites from here, a word.
const FRAMES: i32 = 0x17d46;
/// The places at which the builder draws an object ($1484), counted as the chip does.
const DRAWN_X: Range<i32> = 0x40..0x1f0;
const DRAWN_Y: Range<i32> = 0x40..0x1c0;
/// At most so many extra sprites.
pub const MOST: usize = 1024;

/// An object: +0 its frame, +2 and +6 its place, +$12 its flips (bits 11, 12), palette and priority (bits 13 to 15).
pub fn left_out(rom: &[u8], ram: &[u8], out: &mut Vec<Sprite>) {
    let list = (DRAW_LIST..DRAW_LIST_END).step_by(4).take_while(|&at| ram.u16(at) == 0xffff);
    for object in list.map(|at| ram.u16(at + 2)) {
        if object >= DISPLAYS && !on_world_map(ram) {
            continue;
        }
        let (frame, x, y) = (ram.u16(object), ram.s16(object + 2), ram.s16(object + 6));
        if frame != 0 && !(DRAWN_X.contains(&x) && DRAWN_Y.contains(&y)) {
            frame_at(rom, frame, ram.u16(object + 0x12), x - 128, y - 128, out);
        }
    }
}

/// Adds the sprites of a frame (one less than their count, then eight bytes each) for an object at this place.
pub fn frame_at(rom: &[u8], frame: i32, attr: i32, x: i32, y: i32, out: &mut Vec<Sprite>) {
    let flips = attr & 0x1800;
    let from = FRAMES + rom.s16(FRAMES + frame * 2 - 2);
    for at in (0..=rom.u16(from)).map(|n| from + 2 + n * 8).take(MOST.saturating_sub(out.len())) {
        let mut s = Sprite { size: rom.u8(at + 2) & 15, attr: (rom.u16(at + 4) | attr & 0xe000) ^ flips, ..Sprite::default() };
        let (dx, dy) = (rom.s16(at + 6), rom.s16(at));
        s.x = x + if flips & 0x800 != 0 { -dx - s.width() } else { dx };
        s.y = y + if flips & 0x1000 != 0 { -dy - s.height() } else { dy };
        out.push(s);
    }
}
