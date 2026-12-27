// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen of Rolo to the Rescue: in a level, plane A drawn past the console's picture from the level's blocks in work
//! RAM, and plane B, the far picture, as the chip holds it. Everything else keeps the console's size.
//!
//! The blocks are 16 by 16 pixels, a word each at $FF0000 in 64 rows of 64: bits 0 to 8 the number, bit 12 upside down, bit
//! 15 priority. They are a ring that the game fills as the camera goes: a column enters 41 blocks right of the camera or 22
//! left of it and is finished in the frames after, up to 26 and 11. Only finished ones are drawn. A block's four name-table
//! words are at $FFB2EC.
//!
//! Plane B is a ring of 512 pixels that the game leaves alone in play. It scrolls half as fast as the level and never up or
//! down, so above and below it its edge rows go on where they are of one plain tile.

use crate::pieces::{move_counters, Pieces, WATCHED};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use shared::{fnv, Bytes};
use widescreen::{h_scroll, is_dark, mirrored, nearest, plane_cell, plane_row, v_scroll, Grow, Layer, Machine, Margins, Place, Round, Scene};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;

/// The routine the game is in, and the one it goes back to. This one plays.
const ROUTINES: [i32; 2] = [0xc444, 0xc466];
pub const PLAYS: u32 = 0x1c6c;
pub const CAMERA_X: i32 = 0xf31c;
pub const CAMERA_Y: i32 = 0xf31e;
const BLOCKS: i32 = 0xb2ec;
/// Finished columns left and right of the camera's.
const LOADED: std::ops::RangeInclusive<i32> = -10..=28;

pub fn routines(ram: &[u8]) -> [u32; 2] {
    ROUTINES.map(|at| ram.u32(at))
}

/// The word of the block in this column and row of the level.
pub fn block(ram: &[u8], x: i32, y: i32) -> i32 {
    ram.u16(((y & 63) * 64 + (x & 63)) * 2)
}

/// The name-table entry of a cell of the level; `empty` outside what is loaded round the camera.
fn level_entry(ram: &[u8], x: i32, y: i32, camera_x: i32, empty: i32) -> i32 {
    if x < 0 || y < 0 || !LOADED.contains(&((x >> 1) - (camera_x >> 4))) {
        return empty;
    }
    let block = block(ram, x >> 1, y >> 1);
    let cell = ((y ^ block >> 12) & 1) << 1 | x & 1;
    // $74A2: the block's flip and priority go to each of its cells.
    ram.u16(BLOCKS + (block & 0x1ff) * 8 + cell * 2) | block & 0x9000
}

/// An entry that shows nothing. Tile 0 is solid green here: the first block mostly has a clear tile.
fn empty_entry(ram: &[u8], vram: &[u8]) -> i32 {
    let clear = |&tile: &i32| vram[tile as usize * 32..][..32].iter().all(|&b| b == 0);
    Some(ram.u16(BLOCKS) & 0x7ff).filter(clear).or_else(|| (1..2048).find(clear)).unwrap_or(0)
}

/// The level's pixel at the top-left of the console's picture. None when plane A does not scroll as a whole.
fn corner(m: &Machine) -> Option<(i32, i32)> {
    let scroll = h_scroll(m.vdp, 0, 0);
    if (1..SCREEN_HEIGHT).any(|line| h_scroll(m.vdp, 0, line) != scroll) {
        return None;
    }
    Some((nearest(m.ram.u16(CAMERA_X), -scroll, 512), nearest(m.ram.u16(CAMERA_Y), v_scroll(m.vdp, 0), 256)))
}

/// A level is played, and plane A shows its blocks in every cell.
fn in_play(m: &Machine) -> bool {
    let r = &m.vdp.reg;
    let laid_out = r[1] & 0x40 != 0 && r[12] & 0x87 == 0x81 && r[16] & 0x33 == 1 && r[2] & 0x38 == 0x30 && r[11] & 4 == 0;
    if routines(m.ram) != [PLAYS; 2] || !laid_out {
        return false;
    }
    let Some((x0, y0)) = corner(m) else { return false };
    let camera_x = m.ram.u16(CAMERA_X);
    let mut plane = [0; 40];
    (y0 >> 3..(y0 >> 3) + 28).all(|y| {
        plane_row(m.vdp, 0, x0 >> 3, y, &mut plane);
        (x0 >> 3..).zip(plane).all(|(x, entry)| entry == level_entry(m.ram, x, y, camera_x, 0))
    })
}

/// A sum of plane B's cells.
fn far_sum(m: &Machine) -> u32 {
    fnv(m.vdp.vram[(m.vdp.reg[4] as usize & 7) << 13..][..64 * 32 * 2].iter().copied())
}

/// A row of plane B that is one tile all across, however it is mirrored.
fn is_plain(m: &Machine, y: i32) -> bool {
    let tile = |x: i32| plane_cell(m.vdp, 1, x, y) & 0x67ff;
    (1..64).all(|x| tile(x) == tile(0))
}

#[derive(Default)]
pub struct Level {
    wide: Grow<60>,
    pieces: Pieces,
    camera_x: i32,
    empty: i32,
    /// Plane B is shown, until the game writes to it.
    far: bool,
    far_sum: u32,
    /// Its rows that the console shows, first and last, and whether these are plain.
    far_rows: [i32; 2],
    plain: [bool; 2],
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let good = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && in_play(m);
        let sum = if good { far_sum(m) } else { 0 };
        let was = self.wide.on;
        let on = self.wide.step(good, is_dark(m.vdp), || true);
        self.far = on && (!was || self.far && sum == self.far_sum);
        self.far_sum = sum;
        self.pieces.take(&mut round.extras);
        if !on {
            return None;
        }
        self.camera_x = m.ram.u16(CAMERA_X);
        self.empty = empty_entry(m.ram, &m.vdp.vram[..]);
        let (scroll_y, far_x, far_y) = (v_scroll(m.vdp, 0), h_scroll(m.vdp, 1, 0), v_scroll(m.vdp, 1));
        if let Some((x, y)) = corner(m) {
            round.layers[0] = Layer { x, y, scroll_x: h_scroll(m.vdp, 0, 0), scroll_y };
        }
        round.layers[1] = Layer { x: -far_x & 511, y: far_y, scroll_x: far_x, scroll_y: far_y };
        self.far_rows = [far_y >> 3, (far_y + SCREEN_HEIGHT - 1) >> 3];
        self.plain = self.far_rows.map(|y| is_plain(m, y));
        Some(round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites.fill(Place::Game);
        if round.asked.displays_at_edges {
            move_counters(m, round);
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 0 {
            for (x, cell) in (x..).zip(row) {
                let (x, turn) = mirrored(x, 0);
                *cell = level_entry(m.ram, x, y, self.camera_x, self.empty) ^ turn;
            }
            return;
        }
        let [first, last] = self.far_rows;
        let past = (y < first && !self.plain[0]) || (y > last && !self.plain[1]);
        if self.far && !past {
            plane_row(m.vdp, 1, x, y.clamp(first, last), row);
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        let rom = mem.rom();
        *self = Level::default();
        // cmpi.w #...,d0 and move.w d1,(a3)+
        if rom.u16(0x33f0) == 0x0c40 && rom.u16(0x3408) == 0x36c1 {
            WATCHED.iter().for_each(|&at| watches.code(at));
        }
    }

    fn reached(&mut self, cpu: &M68k, _board: &Board) {
        self.pieces.reached(cpu);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_finished_columns_round_the_camera_are_drawn() {
        let mut ram = vec![0; 0x10000];
        // Block 3 upside down in the ring's column 2, row 0.
        (ram[4], ram[5]) = (0x10, 3);
        for cell in 0..4 {
            ram[BLOCKS as usize + 24 + cell * 2 + 1] = 0x21 + cell as u8;
        }
        let at = |x, y| level_entry(&ram, x, y, 60 * 16, 7);
        assert_eq!([at(66 * 2, 0), at(66 * 2 + 1, 1)], [0x1023, 0x1022]);
        assert_eq!([at(49 * 2, 0), at(50 * 2, 0), at(88 * 2, 0), at(89 * 2, 0), at(100, -1)], [7, 0, 0, 7, 7]);
    }
}
