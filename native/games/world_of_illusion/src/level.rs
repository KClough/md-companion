// SPDX-License-Identifier: GPL-3.0-only
//! Where World of Illusion has the rooms of its stages, and their widescreen.
//!
//! Each plane has a record of 96 bytes, read by the routine that draws new rows and columns ($AB20): at +0 the address of
//! the layout (rows of 32 bytes, one for each chunk of 256 x 256 pixels), at +4 of the chunks (512 bytes each: 16 x 16
//! words with a block's number in the low 9 bits, the others for collisions), at +8 of the blocks (2 x 2 entries of the name
//! table); and as whole pixels the camera's x at +$20, its least and greatest x at +$28 and +$2C, its y at +$38, and the
//! least and greatest y at +$50 and +$54.

use crate::things::{self, Reach};
use crate::waiting::Waiting;
use shared::chunked::{blank, is_set_for_an_act, listed, near, Land, Level, HELD_FOR, SCREEN_HEIGHT, SCREEN_WIDTH};
use shared::Bytes;
use std::collections::{HashMap, HashSet};
use widescreen::{h_scroll, plane_cell, v_scroll, Machine, Margins, Place, Round, Sprite, BLACK};

const PLANES: [i32; 2] = [0x8500, 0x8560];
pub const CAMERA: [i32; 2] = [PLANES[0] + 0x20, PLANES[0] + 0x38];
/// Bit 1 is set in a game for two.
pub const MODE: i32 = 0xffd8;
/// 1 once the game has finished a picture and waits for the vertical blank ($7C76).
const FINISHED: i32 = 0xfc60;
/// Chunks in a row of the layout, and rows.
const ACROSS: i32 = 32;
const DOWN: i32 = 8;
/// Cells along a chunk.
const CHUNK: i32 = 32;
/// Rows of the background under water sway this far from the camera at most, in pixels.
const WAVE: i32 = 32;
/// The least and the greatest width of a message's window in cells.
const WINDOW: [i32; 2] = [16, 38];

/// The camera's least and greatest x, then y.
fn bounds(ram: &[u8], plane: usize) -> [i32; 4] {
    [0x28, 0x2c, 0x50, 0x54].map(|at| ram.s16(PLANES[plane] + at))
}

/// The part of the foreground the camera can show, in cells: left, right, top and bottom.
pub fn room(ram: &[u8]) -> [i32; 4] {
    let [left, right, top, bottom] = bounds(ram, 0);
    [left >> 3, (right + SCREEN_WIDTH) >> 3, top >> 3, (bottom + SCREEN_HEIGHT) >> 3]
}

/// A plane's record holds addresses in work RAM and a room the camera can move in.
pub fn is_filled(ram: &[u8], plane: usize) -> bool {
    let addresses = [0, 4, 8].iter().all(|at| ram.u32(PLANES[plane] + at) >> 16 & 0xff == 0xff);
    let [left, right, top, bottom] = bounds(ram, plane);
    let size = left >= 0 && top >= 0 && right >= left && bottom >= top && right < 0x4000 && bottom < 0x4000;
    addresses && size && (plane == 1 || right > left)
}

fn layout_address(ram: &[u8], plane: usize) -> i32 {
    ram.u16(PLANES[plane] + 2)
}

fn cell(ram: &[u8], plane: usize, x: i32, y: i32) -> i32 {
    let mut row = [0];
    Rooms::layout(ram, plane, x, y, &mut row);
    row[0]
}

/// A room no wider than the console's picture whose record says otherwise: the small sea beds of Stage 3 have a camera that
/// never moves, and to the right of one screen the same clear cell everywhere.
pub fn is_one_screen(ram: &[u8]) -> bool {
    let [left, right, top, _] = bounds(ram, 0);
    if left != 0 || right > SCREEN_WIDTH {
        return false;
    }
    let first = SCREEN_WIDTH >> 3;
    let [_, end, _, bottom] = room(ram);
    let clear = cell(ram, 0, first, top >> 3);
    let mut row = vec![0; (end - first).max(0) as usize];
    (top >> 3..bottom).all(|y| {
        row.fill(0);
        Rooms::layout(ram, 0, first, y, &mut row);
        row.iter().all(|&cell| cell == clear)
    })
}

/// The row of cells at which the background of another place stands on this one's, or 0. The first forest is the lower part
/// of a layout whose upper part is the inside of the hollow tree further on: on the two sides of that joint of two rows of
/// chunks no palette is the same, which is so in no other room.
fn joint(ram: &[u8]) -> i32 {
    let chunk = |x: i32, y: i32| ram.u8((layout_address(ram, 1) + y * ACROSS + x) & 0xffff);
    let palettes = |x: i32, y: i32| {
        let mut row = [0; CHUNK as usize];
        Rooms::layout(ram, 1, x * CHUNK, y, &mut row);
        row.iter().filter(|&&cell| cell != 0).fold(0, |all, cell| all | 1 << (cell >> 13 & 3))
    };
    let is_joint = |y: &i32| {
        let (mut above, mut below) = (0, 0);
        for x in (0..ACROSS).take_while(|&x| chunk(x, y - 1) != 0 && chunk(x, *y) != 0) {
            above |= palettes(x, y * CHUNK - 1);
            below |= palettes(x, y * CHUNK);
            if above & below != 0 {
                return false;
            }
        }
        above != 0 && below != 0
    };
    (1..DOWN).find(is_joint).unwrap_or(0) * CHUNK
}

#[derive(Default)]
pub struct Rooms {
    waiting: Waiting,
    /// `room`, `joint`, and the columns of chunks in which the foreground has nothing at all above the joint.
    room: [i32; 4],
    joint: i32,
    open: Vec<bool>,
    /// The background's camera.
    back: [i32; 2],
    /// For each row of the background the pictures since it last was its layout.
    since: HashMap<i32, u32>,
    /// The rows that do not scroll with the background's camera, over a plane the game fills by that camera.
    bands: HashSet<i32>,
}

impl Level for Rooms {
    const CAMERA: [i32; 2] = CAMERA;
    const BACK_X: &'static [i32] = &[PLANES[1] + 0x20];
    const BACK_Y: i32 = PLANES[1] + 0x38;
    const BACK_FOLLOWS_CAMERA: bool = false;

    /// Only for one player: with two, both have to stay in the picture.
    fn in_act(m: &Machine) -> bool {
        is_set_for_an_act(m, true) && m.ram.u8(MODE) & 2 == 0 && is_filled(m.ram, 0) && !is_one_screen(m.ram)
    }

    /// A place on the background is a 16-bit word for the game, and one past the end of a row of the layout runs on into the
    /// next ($807A, $80DC): the sky of the cloud ride is longer than a row.
    fn layout(ram: &[u8], layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let [left, right, top, bottom] = if layer == 0 { room(ram) } else { [i32::MIN, i32::MAX, 0, i32::MAX] };
        if y < 0 || y < top || y >= bottom {
            return;
        }
        let [layout, chunks, blocks] = [2, 6, 10].map(|at| ram.u16(PLANES[layer] + at));
        let block_row = (y >> 1 & 15) * 16;
        for (x, cell) in (x..).zip(row).filter(|(x, _)| (left..right).contains(x)) {
            let x = x & 0x1fff;
            let at = (y >> 5) * ACROSS + (x >> 5);
            if at >= DOWN * ACROSS || layer == 0 && x >> 5 >= ACROSS {
                continue;
            }
            let chunk = chunks + ram.u8((layout + at) & 0xffff) * 512;
            let block = ram.u16((chunk + (block_row + (x >> 1 & 15)) * 2) & 0xffff) & 0x1ff;
            *cell = blank(ram.u16((blocks + block * 8 + (y & 1) * 4 + (x & 1) * 2) & 0xffff));
        }
    }

    fn background(ram: &[u8]) -> Option<[i32; 2]> {
        if !is_filled(ram, 1) {
            return None;
        }
        let layout = layout_address(ram, 1);
        let filled = (0..DOWN * ACROSS).filter(|at| ram.u8((layout + at) & 0xffff) != 0);
        let [columns, rows] = filled.fold([0, 0], |[x, y], at| [x.max(at % ACROSS + 1), y.max(at / ACROSS + 1)]);
        Some([columns * CHUNK, rows * CHUNK])
    }

    /// Messages are drawn into the foreground in a framed window. Taken for one is only lettering and frame with priority,
    /// between two sides that match.
    fn is_window(m: &Machine, x: i32, y: i32, entry: i32) -> bool {
        let side = |x: i32| Some(plane_cell(m.vdp, 0, x, y)).filter(|side| matches!(side, 0x8030 | 0x8032 | 0x9030));
        let left = (0..WINDOW[1]).find_map(|n| Some((x - n, side(x - n)?)));
        entry & 0xe000 == 0x8000
            && left.is_some_and(|(left, side)| {
                let mut ends = x.max(left + WINDOW[0] - 1)..left + WINDOW[1];
                ends.any(|right| plane_cell(m.vdp, 0, right, y) == side ^ 0x800)
            })
    }

    fn updated(&mut self, m: &Machine, land: &mut Land<Self>) {
        let ram = m.ram;
        self.room = room(ram);
        self.joint = joint(ram);
        let layout = layout_address(ram, 0);
        let is_open = |x: i32| (0..self.joint / CHUNK).all(|y| ram.u8((layout + y * ACROSS + x) & 0xffff) == 0);
        self.open = (0..ACROSS).map(|x| self.joint != 0 && is_open(x)).collect();
        // A row that scrolls with the background's camera is its layout, also in the frame or two the game takes to draw a new
        // column. Any other row is the plane itself.
        self.back = [Self::BACK_X[0], Self::BACK_Y].map(|at| ram.u16(at));
        let [x, y] = self.back;
        let top = y + near(v_scroll(m.vdp, 1), y, 256);
        self.bands.clear();
        for (row, shift) in (land.first..).zip(&mut land.shifts) {
            let line = (row * 8 + 4 - top).clamp(0, SCREEN_HEIGHT - 1);
            if near(-h_scroll(m.vdp, 1, line), x, 512).abs() > WAVE {
                self.bands.insert(row);
                *shift = None;
                continue;
            }
            let since = self.since.entry(row).or_insert(HELD_FOR);
            if shift.is_some() {
                *since = 0;
                continue;
            }
            *since += 1;
            if *since < HELD_FOR {
                *shift = Some(0);
            }
        }
    }

    fn cells(&self, m: &Machine, land: &Land<Self>, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 1 {
            let [camera, top] = self.back;
            let known = land.first + land.nearest(y) as i32;
            // The rows were read where the camera was at the last picture, and the game may have drawn over one that has left
            // the screen since.
            let shown = y >= top >> 3 && y <= (top + SCREEN_HEIGHT - 1) >> 3 && y == known;
            if !shown && self.bands.contains(&known) {
                // Above and below the picture a band goes on with the columns the plane holds, from the layout.
                let from = ((camera - 0x60).max(0) >> 4) << 1;
                for (x, entry) in (x..).zip(row) {
                    *entry = cell(m.ram, 1, from + (x - from & 63), y);
                }
                return;
            }
        }
        land.cells(m, layer, x, y, row);
    }

    /// Black past the places the camera can show. It never climbs where the foreground ends at the joint: there the room's
    /// top is, as far as the first thing that does stand above it.
    fn cover(&self, m: &Machine, x: i32, y: i32, row: &mut [u8]) {
        let [left, right, top, bottom] = self.room;
        for (x, cover) in (x..).zip(row) {
            let outside = x < left || x >= right || y < top || y >= bottom;
            if outside || y < self.joint && self.is_clear(m.ram, x, y) {
                *cover = BLACK;
            }
        }
    }

    fn extras(&mut self, m: &Machine, round: &mut Round) {
        // While the game is still busy with a picture the chip keeps the last one, sprites and all.
        if m.ram.u8(FINISHED) != 1 {
            return;
        }
        let Margins { left, right, top, bottom } = round.margins;
        let view = Reach { left: -left, right: SCREEN_WIDTH + right, top: -top, bottom: SCREEN_HEIGHT + bottom };
        round.extras.clear();
        things::left_out(m.rom, m.ram, &view, &mut round.extras);
        self.waiting.add(m, Some(&view), &mut round.extras);
    }

    fn at_rest(&mut self, m: &Machine) {
        if !Self::in_act(m) {
            self.since.clear();
        }
        // What the game starts is followed all the time.
        self.waiting.add(m, None, &mut Vec::new());
    }

    /// The stage's display is at fixed places in the sprite list; numbers 2 and 3 belong to the pause message.
    fn move_display(&self, m: &Machine, round: &mut Round) {
        let Margins { left, top, .. } = round.margins;
        for (n, x, y) in [(0, 120, 12), (1, 156, 8), (4, 16, 8), (5, 36, 8), (6, 68, 8)] {
            let (s, _) = listed(m, n);
            if (s.x, s.y) == (x, y) {
                let x = if n < 2 { x + 132 + left } else { x - left };
                round.sprites[n as usize] = Place::Moved(Sprite { x, y: y - top, ..s });
            }
        }
    }

    fn power_on(&mut self, rom: &[u8]) {
        self.waiting = Waiting::new(rom);
    }

    fn forget(&mut self) {
        self.waiting.forget();
        self.since.clear();
    }
}

impl Rooms {
    /// Nothing of the foreground is here or to the left as far as a column of chunks that is open.
    fn is_clear(&self, ram: &[u8], x: i32, y: i32) -> bool {
        let is_open = |column: i32| self.open.get(column as usize).is_some_and(|&open| open);
        let column = x >> 5;
        if is_open(column) {
            return true;
        }
        let clear = cell(ram, 0, column * CHUNK - 1, y);
        is_open(column - 1) && (column * CHUNK..=x).all(|x| cell(ram, 0, x, y) == clear)
    }
}
