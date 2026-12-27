// SPDX-License-Identifier: GPL-3.0-only
//! Golden Axe's widescreen: in a scrolling stage, plane B (the ground and what stands on it) is continued past the console's
//! picture from the stage's map, unpacked in work RAM, and the blocks in the cartridge. Plane A holds the counters, which
//! move to the edges. The title, the menus, the choice of a hero, the map of the world, the duel and the ending keep the
//! console's size.
//!
//! The camp after Stage 1 is that stage's last screen and is drawn wide like the rest of it. The map ends where the camera
//! stops, so at a stage's ends, its boss included, the picture stops at the map's edge and the extra width shows the stage
//! on the other side.

use shared::Bytes;
use widescreen::{
    before, front, h_scroll, is_dark, nearest, plane_cell, plane_row, v_scroll, Grow, Layer, Line, Machine, Margins, Round, Scene, BLACK,
};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// Cells of plane B on the console's picture that may differ from the map.
const MISMATCH_LIMIT: i32 = 24;
/// The stage's map in work RAM: a byte for each block of 16 x 16 pixels, 128 bytes a row.
const MAP: i32 = 0x4000;
const MAP_STRIDE: i32 = 128;
/// The map's width in blocks.
const MAP_WIDTH: i32 = 0xc202;
/// The camera, in pixels, and how far it goes.
const CAM_X: i32 = 0xc210;
const CAM_Y: i32 = 0xc21c;
const MAX_X: i32 = 0xc228;
const MAX_Y: i32 = 0xc226;
/// The address of the stage's blocks in the cartridge, 8 bytes each: four name-table entries.
const BLOCKS: i32 = 0xc214;
/// The number of the stage, from 0.
const STAGE: i32 = 0xfe2c;
/// The solid black tile the game closes and opens a scene with, from the border inwards, on plane A.
const WIPE_TILE: i32 = 0x55e;
/// The counters' own tiles on plane A: bars, faces, digits and letters.
const COUNTERS: std::ops::RangeInclusive<i32> = 0x55f..=0x5a0;
/// Their letters, A to Y.
const LETTERS: std::ops::RangeInclusive<i32> = 0x58b..=0x599;

/// A stage's map. Cells are 8 x 8 pixels.
struct Map<'a> {
    rom: &'a [u8],
    ram: &'a [u8],
    blocks: i32,
    /// In cells.
    width: i32,
    height: i32,
}

impl<'a> Map<'a> {
    fn of(m: &Machine<'a>) -> Self {
        let height = (m.ram.u16(MAX_Y) + SCREEN_HEIGHT) >> 4;
        Map { rom: m.rom, ram: m.ram, blocks: m.ram.address(BLOCKS), width: m.ram.u16(MAP_WIDTH) * 2, height: height * 2 }
    }

    /// Whether this can be the map of a scrolling stage: wider than one screen.
    fn sane(&self) -> bool {
        let (width, max_y) = (self.width >> 1, self.ram.u16(MAX_Y));
        (21..=MAP_STRIDE).contains(&width)
            && self.ram.u16(MAX_X) == width * 16 - SCREEN_WIDTH
            && max_y <= 288
            && max_y & 15 == 0
            && self.blocks >= 0x200
            && self.blocks & 1 == 0
            && self.blocks + 0x800 <= self.rom.len() as i32
    }

    /// The entries of plane B from cell `x` of row `y` on, 0 outside the map.
    fn row(&self, x: i32, y: i32, row: &mut [i32]) {
        if !(0..self.height).contains(&y) {
            return;
        }
        let line = MAP + (y >> 1) * MAP_STRIDE;
        for (x, cell) in (x..self.width).zip(row).filter(|(x, _)| *x >= 0) {
            let block = self.ram.u8(line + (x >> 1));
            *cell = self.rom.u16(self.blocks + block * 8 + (y & 1) * 4 + (x & 1) * 2);
        }
    }
}

/// The map as the game shows it, row by row like `Map::row`.
fn ground(m: &Machine, map: &Map, x: i32, y: i32, row: &mut [i32]) {
    if y >= map.height {
        return below(m, map, x, row);
    }
    map.row(x, y, row);
    // The two patches of ground in Stage 5 are written on the plane, not into the map. They have tiles of their own.
    if m.ram.u16(STAGE) != 4 || !(14..22).contains(&y) {
        return;
    }
    let patch = if y < 18 { 16..22 } else { 19..25 };
    for (x, cell) in (x..).zip(row).filter(|(x, _)| patch.contains(x)) {
        let entry = plane_cell(m.vdp, 1, x, y);
        if (0x6001..=0x6011).contains(&(entry & 0xf7ff)) {
            *cell = entry;
        }
    }
}

/// The row just below the map, which a spell shows by shaking the picture 4 pixels past the bottom. The plane holds the
/// game's own ground there, but only for the 64 columns round the camera. A wider picture shows more: a column whose last
/// map row is not the plane's repeats the map's last block.
fn below(m: &Machine, map: &Map, x: i32, row: &mut [i32]) {
    let (end, count) = (map.height, row.len());
    let (mut last, mut above, mut shown) = (vec![0; count], vec![0; count], vec![0; count]);
    map.row(x, end - 1, &mut last);
    map.row(x, end - 2, &mut above);
    plane_row(m.vdp, 1, x, end - 1, &mut shown);
    plane_row(m.vdp, 1, x, end, row);
    for (n, cell) in row.iter_mut().enumerate() {
        if *cell != 0 && shown[n] != last[n] {
            *cell = above[n];
        }
    }
}

/// The map position nearest to the camera that the chip shows on plane B.
fn position(m: &Machine) -> (i32, i32) {
    (nearest(m.ram.u16(CAM_X), -h_scroll(m.vdp, 1, 0), 512), nearest(m.ram.u16(CAM_Y), v_scroll(m.vdp, 1), 512))
}

/// Whether the chip and work RAM are those of a scrolling stage, not of the title, a menu, the map of the world or a duel.
fn in_play(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    // 320 wide, scrolled as a whole, planes 64 cells wide.
    if reg[12] & 0x81 != 0x81 || reg[11] & 7 != 0 || reg[16] & 3 != 1 || !Map::of(m).sane() {
        return false;
    }
    let (x, y) = position(m);
    (x - m.ram.u16(CAM_X)).abs() <= 16 && (y - m.ram.u16(CAM_Y)).abs() <= 16
}

/// Whether plane B shows the map, with at most `MISMATCH_LIMIT` cells that differ.
fn map_shown(m: &Machine) -> bool {
    if !in_play(m) {
        return false;
    }
    let map = Map::of(m);
    let (x, y) = position(m);
    let (mut bad, mut drawn) = (0, false);
    for y in (y >> 3..).take(28) {
        let (mut cells, mut plane) = ([0; 40], [0; 40]);
        ground(m, &map, x >> 3, y, &mut cells);
        plane_row(m.vdp, 1, x >> 3, y, &mut plane);
        bad += plane.iter().zip(&cells).filter(|(a, b)| a != b).count() as i32;
        drawn |= plane.iter().chain(&cells).any(|c| c & 0x7ff != 0);
        if bad > MISMATCH_LIMIT {
            return false;
        }
    }
    drawn
}

/// The tile at a cell of plane A, which never scrolls in this game.
fn panel_tile(m: &Machine, x: i32, y: i32) -> i32 {
    plane_cell(m.vdp, 0, x, y) & 0x7ff
}

/// While a scene closes or opens: the wipe's outer ring is the first part to come and the last to go.
fn wiping(m: &Machine) -> bool {
    panel_tile(m, 0, 0) == WIPE_TILE && panel_tile(m, 39, 27) == WIPE_TILE
}

/// While the continue prompt is up: it writes its credits in the row above the lower counters. Magic draws there too, but
/// not with letters.
fn prompting(m: &Machine) -> bool {
    (0..40).any(|x| LETTERS.contains(&panel_tile(m, x, 24)))
}

/// Whether these rows of plane A hold counters and nothing else. A spell takes the counters away and draws its fire on the
/// same rows: that belongs where the console shows it.
fn counters_only(m: &Machine, mut rows: std::ops::RangeInclusive<i32>) -> bool {
    rows.all(|y| (0..40).map(|x| panel_tile(m, x, y)).all(|tile| tile == 0 || COUNTERS.contains(&tile)))
}

#[derive(Default)]
pub struct Stage {
    grow: Grow,
    /// The upper and the lower rows of plane A hold counters that can be moved.
    counters: (bool, bool),
    /// A spell's shaking shows the row below the map.
    past_map: bool,
}

impl Scene for Stage {
    const ROWS_OUTSIDE: bool = true;

    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let playing = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && in_play(m);
        if !self.grow.step(playing, is_dark(m.vdp), || map_shown(m)) {
            return None;
        }
        let (x, y) = position(m);
        round.primary = 1;
        round.layers[1] = Layer { x, y, scroll_x: h_scroll(m.vdp, 1, 0), scroll_y: v_scroll(m.vdp, 1) };
        let mut margins = round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT);
        let spare = margins.left + margins.right;
        margins.left = before(SCREEN_WIDTH, spare, Map::of(m).width * 8, x);
        margins.right = spare - margins.left;
        Some(margins)
    }

    fn ready(&mut self, m: &Machine, _round: &mut Round) -> bool {
        self.counters = (counters_only(m, 1..=3), counters_only(m, 25..=26) && !prompting(m));
        // The game writes a shake's scroll after `before_frame`.
        self.past_map = position(m).1 + SCREEN_HEIGHT > Map::of(m).height * 8;
        !is_dark(m.vdp) && !wiping(m) && map_shown(m)
    }

    /// Plane A stays empty beside the picture: it is a display.
    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 1 {
            ground(m, &Map::of(m), x, y, row);
        }
    }

    fn cover(&mut self, m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let map = Map::of(m);
        let inside = (0..map.height + self.past_map as i32).contains(&y);
        for (_, cell) in (x..).zip(row).filter(|(x, _)| !inside || !(0..map.width).contains(x)) {
            *cell = BLACK;
        }
    }

    fn lines(&self, m: &Machine) -> Option<u64> {
        Some(m.ram.u16(MAP_WIDTH) as u64 | (self.counters.0 as u64) << 16 | (self.counters.1 as u64) << 17)
    }

    /// Fighters past the map's ends still show, because the game keeps them in the chip's list at their real places. The
    /// counters are dots on plane A with the scenery and the fighters behind, so only those dots are moved.
    fn line(&mut self, m: &Machine, round: &Round, y: i32, line: &mut Line) {
        // The console shows only the top of the row below the map. The rest of it is black, as at any other time.
        if y >= SCREEN_HEIGHT && self.past_map {
            line.dots.fill(BLACK);
        }
        if !(0..SCREEN_HEIGHT).contains(&y) {
            return;
        }
        let width = line.dots.len() as i32;
        let left = round.margins.left;
        let start = left - round.at[1].x;
        let end = start + Map::of(m).width * 8;
        for x in (0..start.min(width)).chain(end.max(0)..width) {
            let sprite = line.sprites[x as usize];
            if sprite & 15 != 0 {
                line.dots[x as usize] = sprite & 63;
            }
        }
        let counters = (8..32).contains(&y) && self.counters.0 || (200..216).contains(&y) && self.counters.1;
        // To the edges, or to the middle: at a stage's end the console's picture is not there.
        let middle = (width - SCREEN_WIDTH) >> 1;
        let inset = if round.asked.displays_at_edges { middle.min(round.cut.0) } else { middle };
        let last = if inset < middle { width - SCREEN_WIDTH - inset } else { middle };
        if !counters || inset == left && last == left {
            return;
        }
        let plane_a = &line.plane_a[left as usize..][..SCREEN_WIDTH as usize];
        let dots = || (0..).zip(plane_a).filter(|(_, &dot)| dot & 15 != 0);
        for (x, _) in dots() {
            let at = (left + x) as usize;
            line.dots[at] = front(line.sprites[at], 0, line.plane_b[at]).unwrap_or(line.backdrop);
        }
        for (x, dot) in dots() {
            line.dots[(x + if x < 160 { inset } else { last }) as usize] = dot & 63;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_block_is_four_entries_and_the_map_has_ends() {
        let (mut rom, mut ram) = (vec![0; 0x1000], vec![0; 0x10000]);
        for (n, entry) in [0x2001u16, 0x2002, 0x2003, 0x2004].into_iter().enumerate() {
            rom[0x400 + 8 + n * 2..][..2].copy_from_slice(&entry.to_be_bytes());
        }
        ram[MAP as usize + 128 + 2] = 1;
        let map = Map { rom: &rom, ram: &ram, blocks: 0x400, width: 6, height: 4 };
        let row = |x: i32, y: i32| {
            let mut row = [7; 8];
            map.row(x, y, &mut row);
            row
        };
        // What lies outside the map stays as it was.
        assert_eq!(row(-1, 3), [7, 0, 0, 0, 0, 0x2003, 0x2004, 7]);
        assert_eq!(row(4, 2), [0x2001, 0x2002, 7, 7, 7, 7, 7, 7]);
        assert_eq!(row(0, 4), [7; 8]);
    }
}
