// SPDX-License-Identifier: GPL-3.0-only
//! The far picture, as it goes with the frame sent to the chip. It is made of rows of 8 pixels, each with a speed of its
//! own from a list per level. Half of the themes lay it out whole in a buffer of tile bytes; the others choose each row
//! from three stored pictures of 64 cells.

use crate::wideview::{CAMERA_Y, FAR_STILL, HEADER, LEVEL, MAP_ORDER};
use shared::Bytes;

const WIDTH: i32 = 0xf8a6;
const HEIGHT: i32 = 0xf8a8;
const THEME: i32 = 0xf8ac;
const DESERT: i32 = 5;
/// Not 0: one of the themes with stored pictures.
const STORED: i32 = 0xfb48;
const BUFFER: i32 = 0x87b2;
const SPEEDS: i32 = 0x7392;
/// The tile bytes' name-table words, and the list of row speeds per map.
const ENTRIES: i32 = 0x309b8;
const ROWS: i32 = 0x7b1ec;
const MOST_ROWS: i32 = 160;

#[derive(Default)]
pub struct Far {
    /// Right in this frame; otherwise its plane is repeated.
    pub known: bool,
    pub y: i32,
    stored: bool,
    width: i32,
    height: i32,
    /// Which stored row each row shows, in the cartridge.
    list: i32,
    /// Per row: whole planes (64 cells) its scroll has gone past what the chip's nine bits hold.
    turns: Vec<i32>,
}

impl Far {
    pub fn take(&mut self, rom: &[u8], ram: &[u8]) {
        let still = ram.u8(FAR_STILL) != 0;
        self.known = false;
        self.y = if still { 0 } else { ram.s16(CAMERA_Y) >> 2 };
        self.stored = ram.u8(STORED) != 0;
        self.width = if self.stored { 64 } else { ram.u16(WIDTH) };
        self.height = ram.u16(HEIGHT).min(MOST_ROWS);
        let header = ram.address(HEADER);
        if still || self.width == 0 || self.height == 0 || header < 0x200 || header + 28 > rom.len() as i32 {
            return;
        }
        self.list = rom.address(header + 0x14) + if ram.u16(THEME) == DESERT { 2 } else { 1 };
        let speeds = rom.address(ROWS + rom.u8(MAP_ORDER + ram.u16(LEVEL)) * 4);
        let inside = |list: i32| list >= 0 && list + self.height <= rom.len() as i32;
        if speeds < 0x200 || !inside(speeds) || !inside(self.list) {
            return;
        }
        // The list ends where the console's picture can no longer reach.
        let speeds = (0..self.height).map(|row| rom.u8(speeds + row)).take_while(|&speed| speed != 0xff);
        self.turns.clear();
        self.turns.extend(speeds.map(|speed| (ram.u16(SPEEDS + 4 + speed) + 256) >> 9));
        self.height = self.turns.len() as i32;
        self.known = self.height > 27;
    }

    /// Column `x` counts from the row's own scroll on the chip, so that a row's cells need no more than that.
    pub fn entry(&self, rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
        let first = self.y >> 3;
        let row = y.min(self.height - 1).max(0);
        if self.stored {
            let which = rom.u8(self.list + row);
            let column = x & 63;
            let at = if which >= 28 {
                0x700 + (column & 31) * 2
            } else {
                column * 2 + if column < 32 { 0 } else { 0x700 - 64 }
            };
            return ram.u16(BUFFER + which * 64 + at);
        }
        // Rows past the picture go at the speed of its first and last.
        let turns = self.turns[(first + 27).min(row).max(first).clamp(0, self.height - 1) as usize];
        let column = (x + turns * 64).rem_euclid(self.width);
        rom.u16(ENTRIES + ram.u8(BUFFER + row * self.width + column) * 2)
    }
}
