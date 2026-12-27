// SPDX-License-Identifier: GPL-3.0-only
//! What the game leaves out of its sprite list because the console's picture ends there. All three builders have taken
//! the camera off the position when they clip ($1174, $128C, $18D8), and the next transfer ($1098) shows the list.

use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::{Bank, Sprite};

/// The builders' clips, each with the table of its pictures' offsets; $128C has the picture's address at hand.
const CLIPS: [(u32, i32); 3] = [(0x18d8, 0x19d2), (0x1174, 0x11e6), (0x128c, 0)];
const SHOWS: u32 = 0x1098;
pub const WATCHED: [u32; 4] = [CLIPS[0].0, CLIPS[1].0, CLIPS[2].0, SHOWS];
/// The offsets of the pictures a table points at are counted from here.
const PICTURES: i32 = 0x66794;
const MOST: usize = 80;

/// A piece of the list, relative to the console's picture.
#[derive(Clone, Copy)]
struct Piece {
    x: i32,
    y: i32,
    picture: i32,
    flags: i32,
}

#[derive(Default)]
pub struct Pieces {
    building: Vec<Piece>,
    finished: Vec<Piece>,
}

/// The piece a builder is about to clip, from the registers: D0 and D1 the position, D2 or D3 the number with bit 15 to
/// mirror it, D4 or D5 the further attributes, A0 the picture.
fn decode(rom: &[u8], r: &[u32; 16], table: i32) -> Piece {
    let code = r[if table != 0 { 2 } else { 3 }] as i32;
    let picture = if table != 0 { PICTURES + rom.s16(table + ((code << 17) >> 16)) } else { r[8] as i32 };
    let attr = match table {
        0x11e6 => 0x2000 | rom.u16(picture + 14),
        0 => r[4] as i32,
        _ => r[5] as i32,
    };
    let flip = code & 0x8000 != 0;
    Piece {
        x: r[0] as i16 as i32 + rom.s16(picture + if flip { 8 } else { 6 }) - 128,
        y: r[1] as i16 as i32 + rom.s16(picture + 10) - 128,
        picture,
        flags: attr & 0xf800 | if flip { 0x800 } else { 0 },
    }
}

/// The size field and the tiles of a picture, if it is one.
fn tiles(rom: &[u8], picture: i32) -> Option<(i32, &[u8])> {
    let size = rom.u16(picture + 12) >> 8;
    let length = 32 * ((size >> 2) + 1) * ((size & 3) + 1);
    if size > 15 || length != rom.u16(picture + 4) {
        return None;
    }
    let at = rom.u32(picture) as usize;
    Some((size, rom.get(at..at.checked_add(length as usize)?)?))
}

impl Pieces {
    pub fn reached(&mut self, cpu: &M68k, board: &Board) {
        if cpu.pc == SHOWS {
            self.finished = std::mem::take(&mut self.building);
            return;
        }
        let Some(&(_, table)) = CLIPS.iter().find(|c| c.0 == cpu.pc) else { return };
        let (x, y) = (cpu.r[0] as i16, cpu.r[1] as i16);
        // What the chip can place it places itself.
        if (-32..=320).contains(&x) && y >= -32 || y > 192 || self.building.len() >= MOST {
            return;
        }
        self.building.push(decode(board.mem.rom(), &cpu.r, table));
    }

    /// The finished list as sprites with their tiles in the bank.
    pub fn put(&self, rom: &[u8], bank: &mut Bank, extras: &mut Vec<Sprite>) {
        for p in &self.finished {
            let Some((size, dots)) = tiles(rom, p.picture) else { continue };
            let Some(tile) = bank.place(p.picture as u32, || Some(dots.to_vec())) else { continue };
            extras.push(Sprite { x: p.x, y: p.y, size, attr: tile | p.flags, bank: true });
        }
    }
}
