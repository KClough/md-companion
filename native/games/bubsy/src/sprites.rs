// SPDX-License-Identifier: GPL-3.0-only
//! The things beside the console's picture. The game keeps every thing alive up to 112 pixels past the picture's sides and
//! lists its pieces for the chip, but with nine bits for the place across: what stands more than 127 pixels past an edge
//! comes out at the other side. The routine that lists a thing is watched, so that each entry gets its whole place, and what
//! the routine leaves out, for being too far or for want of room in the list, is listed here.

use crate::map::{CAMERA_X, CAMERA_Y};
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::Sprite;

/// The things' turns begin and are over; a thing (A5) is drawn.
const BEGIN: u32 = 0x140742;
const OVER: u32 = 0x140768;
pub const DRAW: u32 = 0xf3464;
pub const WATCHED: [u32; 3] = [BEGIN, OVER, DRAW];
/// The list the chip gets, and where its next entry goes. Before the things come the counters.
pub const LIST: i32 = 0x2524;
pub const NEXT: i32 = 0xd4;
/// Bit 1: the list is full.
const FULL: i32 = 0xce;
/// Entries in the chip's list, and pieces listed here at most.
pub const ENTRIES: usize = 64;
const MOST: usize = 160;
const STEP: [i32; 4] = [0, 8, 16, 32];

/// The things, one after the other.
pub const THINGS: i32 = 0x1f84;
pub const THINGS_END: i32 = LIST;
pub const THING_SIZE: usize = 0x24;
/// A thing: its number (below 0: none), its place, its entry (tile, flips, colours), its table of pictures and which of
/// them it shows.
pub const TYPE: i32 = 0x08;
pub const X: i32 = 0x00;
pub const Y: i32 = 0x04;
pub const ENTRY: i32 = 0x0c;
pub const PICTURES: i32 = 0x16;
pub const PICTURE: i32 = 0x23;

/// Gives each piece of a picture, with its own entry. `pictures` is the table, `entry` the thing's.
pub fn pieces(read: impl Fn(i32) -> i32, pictures: i32, picture: i32, [x, y]: [i32; 2], entry: i32, mut give: impl FnMut(Sprite)) {
    let word = |at: i32| i32::from((read(at) << 8 | read(at + 1)) as i16);
    let flip_x = if entry & 0x800 != 0 { -1 } else { 1 };
    let flip_y = if entry & 0x1000 != 0 { -1 } else { 1 };
    let at = pictures + picture * 32;
    let first = x + flip_x * word(at);
    let (mut across, mut down) = (first, y + flip_y * word(at + 2));
    let mut from = (word(at + 4) & 0xff) << 16 | (word(at + 6) & 0xffff);
    for _ in 0..128 {
        match read(from) {
            0xff => return,
            0xfe => {
                across = first;
                from += 1;
            }
            a => {
                let b = read(from + 1);
                if a & 0x9f != 0x80 {
                    let (wide, high) = (((b & 12) << 1) + 8, ((b & 3) << 3) + 8);
                    let x = if flip_x < 0 { across - wide } else { across };
                    let y = if flip_y < 0 { down - high } else { down };
                    give(Sprite { x, y, size: b & 15, attr: (entry + (a & 31)) & 0xffff, bank: false });
                }
                across += flip_x * if a & 0x40 != 0 { -1 } else { 1 } * STEP[(b >> 6) as usize & 3];
                down += flip_y * if a & 0x20 != 0 { -1 } else { 1 } * STEP[(b >> 4) as usize & 3];
                from += 2;
            }
        }
    }
}

#[derive(Clone)]
pub struct Round {
    /// Entries of the chip's list that are the counters.
    pub counters: usize,
    /// The whole place of each entry of the chip's list, from the picture's corner, where it is known.
    pub place: [Option<(i32, i32)>; ENTRIES],
    /// What the list lacks, with places in the chapter.
    pub extra: Vec<Sprite>,
}

impl Default for Round {
    fn default() -> Self {
        Round { counters: 0, place: [None; ENTRIES], extra: Vec::new() }
    }
}

#[derive(Default)]
pub struct Things {
    /// The last full round of turns, for the picture the chip shows next.
    pub ready: Round,
    filling: Round,
    open: bool,
}

impl Things {
    /// After a load: nothing is known until the game has listed once.
    pub fn forget(&mut self) {
        self.ready = Round::default();
        self.open = false;
    }

    pub fn reached(&mut self, cpu: &M68k, rom: &[u8], ram: &[u8]) {
        let next = || ((ram.u16(NEXT + 2) - LIST) >> 3).max(0) as usize;
        match cpu.pc {
            BEGIN => {
                self.filling.extra.clear();
                self.filling.place = [None; ENTRIES];
                self.filling.counters = next().min(ENTRIES);
                self.open = true;
            }
            OVER if self.open => {
                std::mem::swap(&mut self.ready, &mut self.filling);
                self.open = false;
            }
            DRAW => {
                let thing = (cpu.r[13] & 0xffff) as i32;
                if !self.open || thing > 0xffdc {
                    return;
                }
                let (camera_x, camera_y) = (ram.u16(CAMERA_X), ram.u16(CAMERA_Y));
                let (x, y) = (ram.s16(thing + X), ram.s16(thing + Y));
                let near = x > camera_x - 0x80
                    && x <= camera_x + 0x180
                    && y > camera_y - 0x40
                    && y <= camera_y + 0x120
                    && ram.u8(FULL) & 2 == 0;
                let read = |at: i32| if at >= 0xff0000 { ram.u8(at & 0xffff) } else { rom.get(at as usize).map_or(0xff, |&b| i32::from(b)) };
                let pictures = (ram.u32(thing + PICTURES) & 0xff_ffff) as i32;
                let mut n = if near { next() } else { ENTRIES };
                let filling = &mut self.filling;
                pieces(read, pictures, ram.u8(thing + PICTURE), [x, y], ram.u16(thing + ENTRY), |piece| {
                    if n < ENTRIES {
                        filling.place[n] = Some((piece.x - camera_x, piece.y - camera_y));
                        n += 1;
                    } else if filling.extra.len() < MOST {
                        filling.extra.push(piece);
                    }
                });
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_lists_its_pieces_and_turns_round() {
        let mut rom = vec![0u8; 0x100];
        // One picture of the table: from (-8, -16), its pieces at $40.
        rom[0..8].copy_from_slice(&[0xff, 0xf8, 0xff, 0xf0, 0, 0, 0, 0x40]);
        // Two pieces of 16 x 16, the second 16 pixels to the right.
        rom[0x40..0x45].copy_from_slice(&[0x00, 0x85, 0x04, 0x05, 0xff]);
        let listed = |entry| {
            let mut all = Vec::new();
            pieces(|at| i32::from(rom[at as usize]), 0, 0, [100, 50], entry, |s| all.push((s.x, s.y, s.size, s.attr)));
            all
        };
        assert_eq!(listed(0x200), [(92, 34, 5, 0x200), (108, 34, 5, 0x204)]);
        // Mirrored, it runs to the left of the thing's other side.
        assert_eq!(listed(0xa00), [(92, 34, 5, 0xa00), (76, 34, 5, 0xa04)]);
    }
}
