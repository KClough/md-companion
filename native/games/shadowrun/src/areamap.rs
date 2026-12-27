// SPDX-License-Identifier: GPL-3.0-only
//! The area in play for the second screen: a small picture of it from its own tiles, and the game's list of ways in and
//! public terminals. Checked against video memory in the first area and inside a building.

use crate::map::{cells, number, Bounds, GRID_BYTES, RECORD, ROW_BYTES};
use crate::party::FIXED_COLOURS;
use shared::Bytes;
use std::collections::HashMap;

/// The address of the area's rectangles: left, right, top and bottom in pixels, both ends included, then a kind; up to
/// $FFFF.
const RECTANGLES: i32 = RECORD + 0x26;
/// The address of the area's graphics: at +4 the address of 16 colours, from +16 on sets of three longs (tiles in the ROM,
/// their place in video memory, how many bytes) up to an address of 0.
const GRAPHICS: i32 = RECORD + 0x34;
const WAY_OUT: i32 = 0x80;
/// A way in, plus its number.
const WAY_IN: i32 = 0xc0;
const TERMINAL: i32 = 0xdf;
/// The first area has 107.
const MOST_RECTANGLES: i32 = 400;
/// The picture's dots for each cell, across and down.
pub const DOTS: usize = 2;

/// A way in or out, or a public terminal (taxi, phone, Matrix), by the middle of its rectangle.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Door {
    pub x: i32,
    pub y: i32,
    pub terminal: bool,
    /// The number of a way in.
    pub way_in: Option<i32>,
}

pub fn doors(rom: &[u8], ram: &[u8]) -> Vec<Door> {
    let list = ram.address(RECTANGLES);
    let mut out = Vec::new();
    if list <= 0 || list & 1 != 0 {
        return out;
    }
    for at in (0..MOST_RECTANGLES).map(|n| list + n * 10) {
        let [left, right, top, bottom, kind] = [0, 2, 4, 6, 8].map(|n| rom.u16(at + n));
        if at as usize + 10 > rom.len() || left == 0xffff || right < left || bottom < top {
            break;
        }
        let terminal = kind == TERMINAL;
        let way_in = (WAY_IN..TERMINAL).contains(&kind).then_some(kind - WAY_IN);
        if terminal || kind == WAY_OUT || way_in.is_some() {
            out.push(Door { x: (left + right + 1) >> 1, y: (top + bottom + 1) >> 1, terminal, way_in });
        }
    }
    out
}

/// The area's size in cells, or None when nothing fits.
pub fn size(ram: &[u8]) -> Option<(usize, usize)> {
    let row = ram.u16(ROW_BYTES);
    let bounds = Bounds::of(ram);
    let width = (row * 2).min(bounds.right >> 3);
    let height = if row > 0 { (GRID_BYTES / row * 4).min(bounds.bottom >> 3) } else { 0 };
    let good = |n| (1..=1024).contains(&n);
    (good(width) && good(height)).then_some((width as usize, height as usize))
}

/// The area's 64 colours.
fn colours(rom: &[u8], ram: &[u8]) -> [u16; 64] {
    let first = rom.address(ram.address(GRAPHICS) + 4);
    std::array::from_fn(|n| {
        let n = n as i32;
        let at = if n < 16 { first + n * 2 } else { FIXED_COLOURS + (n - 16) * 2 };
        (rom.u16(at) & 0x0eee) as u16
    })
}

/// Video memory as the area's record fills it.
fn tiles(rom: &[u8], ram: &[u8]) -> Vec<u8> {
    let mut out = vec![0; 0x10000];
    let graphics = ram.address(GRAPHICS);
    for at in (0..8).map(|n| graphics + 0x10 + n * 12) {
        let [from, to, bytes] = [0, 4, 8].map(|n| rom.u32(at + n) as usize);
        let set = rom.get(from..).and_then(|rest| rest.get(..bytes));
        let (Some(set), Some(place), true) = (set, out.get_mut(to..).and_then(|rest| rest.get_mut(..bytes)), from != 0) else { break };
        place.copy_from_slice(set);
    }
    out
}

/// The whole area in cells of `DOTS` by `DOTS` dots, each the mean of the 16 pixels it stands for.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Art {
    /// In cells.
    pub width: usize,
    /// Row by row, the cell's place in `kinds`.
    pub cells: Vec<u16>,
    /// Red, green and blue, 0 to 15 each.
    pub kinds: Vec<[[u8; 3]; DOTS * DOTS]>,
}

impl Art {
    pub fn read(rom: &[u8], ram: &[u8]) -> Art {
        let Some((wide, high)) = size(ram) else { return Art::default() };
        let (tiles, colours) = (tiles(rom, ram), colours(rom, ram));
        let pixel = |entry: i32, x: i32, y: i32| {
            let x = if entry & 0x800 != 0 { 7 - x } else { x };
            let y = if entry & 0x1000 != 0 { 7 - y } else { y };
            let two = tiles[((entry & 0x7ff) * 32 + y * 4 + (x >> 1)) as usize] as i32;
            let c = if x & 1 != 0 { two & 15 } else { two >> 4 };
            (c != 0).then_some((entry >> 9 & 0x30 | c) as usize)
        };
        let side = 8 / DOTS as i32;
        let mean = |upper: i32, ground: i32, dot: i32| {
            let (left, top) = (dot % DOTS as i32 * side, dot / DOTS as i32 * side);
            let mut sum = [0; 3];
            for (x, y) in (0..side * side).map(|n| (left + n % side, top + n / side)) {
                let colour = colours[pixel(upper, x, y).or(pixel(ground, x, y)).unwrap_or(0)];
                (0..3).for_each(|part| sum[part] += (colour >> (part * 4) & 15) as u32);
            }
            // The chip's parts are even numbers up to 14.
            let all = (side * side) as u32 * 14;
            sum.map(|part| ((part * 15 * 2 + all) / (all * 2)) as u8)
        };
        let mut known = HashMap::new();
        let mut art = Art { width: wide, ..Art::default() };
        let (mut upper, mut ground) = (vec![0; wide], vec![0; wide]);
        for y in 0..high as i32 {
            upper.fill(0);
            ground.fill(0);
            cells(rom, ram, 0, 0, y, &mut upper);
            cells(rom, ram, 1, 0, y, &mut ground);
            for (upper, &ground) in upper.iter().map(|upper| upper & 0x7fff).zip(&ground) {
                art.cells.push(*known.entry((upper, ground)).or_insert_with(|| {
                    art.kinds.push(std::array::from_fn(|dot| mean(upper, ground, dot as i32)));
                    (art.kinds.len() - 1) as u16
                }));
            }
        }
        art
    }
}

/// Changes when either grid does, or the area's number or record, except for the camera's place.
pub fn stamp(ram: &[u8]) -> u32 {
    let part = |from: i32, bytes: i32| ram[from as usize..(from + bytes) as usize].iter().copied();
    shared::fnv(part(RECORD - 2, 2).chain(part(RECORD + 4, 0x5c)).chain(part(0x2700, GRID_BYTES)).chain(part(0x4700, GRID_BYTES)))
}

/// The name of the area's record in the views.
pub fn stamp_text(ram: &[u8], stamp: u32) -> String {
    format!("{}:{stamp:x}", number(ram))
}
