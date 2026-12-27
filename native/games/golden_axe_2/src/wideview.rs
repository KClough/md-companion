// SPDX-License-Identifier: GPL-3.0-only
//! Golden Axe II's widescreen: in a scrolling stage, plane A (the ground and what stands on it) is continued past the
//! console's picture from the stage's map in the cartridge. Plane B holds the counters on rows 24 to 26, which stay out of
//! the margins, and Stage 4's lava, which is continued there. The camp after a stage is that stage's last screen and is
//! drawn wide too. The title, the menus, the map of the world and the ending keep the console's size.
//!
//! The map is a grid of chunks, 160 x 224 pixels each; a chunk is 10 x 14 blocks of 16 x 16 pixels, a byte each; a block is
//! four name-table entries. The camera's stops end 0 to 32 pixels short of the map's end, so at a stage's ends, its boss
//! included, the picture stops at the map's edge and the extra width shows the stage on the other side.

use shared::Bytes;
use widescreen::{
    before, front, h_scroll, is_dark, nearest, plane_cell, plane_row, v_scroll, Grow, Layer, Line, Machine, Margins, Round, Scene, BLACK,
};

pub const SCREEN_WIDTH: i32 = 320;
pub const SCREEN_HEIGHT: i32 = 224;
/// Cells of plane A on the console's picture that may differ from the ROM map.
pub const MISMATCH_LIMIT: i32 = 24;
/// Chunk dimensions in 16x16 metatiles (160x224 px per chunk).
pub const CHUNK_W_META: i32 = 10;
pub const CHUNK_H_META: i32 = 14;
/// Work-RAM camera and stage-layout addresses.
pub const CAM_Y: i32 = 0x1fd8;
/// The camera's place plus 160: the first column of the grid is an empty border.
pub const WORLD_X: i32 = 0x1fde;
pub const WORLD_Y: i32 = 0x1fe0;
/// The grid, a byte for each chunk (0: empty), and its width with the empty columns at both ends.
pub const GRID_PTR: i32 = 0x1fe2;
pub const CHUNK_TABLE: i32 = 0x1fe6;
pub const GRID_W: i32 = 0x1fec;
/// The sets of blocks, 8 bytes each: the blocks' address, their first tile, and bits set in every entry.
pub const META_HEADER: i32 = 0x1fee;

/// A stage's map in the cartridge, as work RAM points to it. Cells are counted from the first chunk after the border.
struct Map<'a> {
    rom: &'a [u8],
    grid: i32,
    width: i32,
    chunks: i32,
    sets: i32,
}

impl<'a> Map<'a> {
    fn of(m: &Machine<'a>) -> Self {
        let ram = m.ram;
        Map {
            rom: m.rom,
            grid: ram.address(GRID_PTR),
            width: ram.u16(GRID_W),
            chunks: ram.address(CHUNK_TABLE),
            sets: ram.address(META_HEADER),
        }
    }

    /// Whether this can be the map of a scrolling stage: wider than one screen, with every pointer inside the cartridge.
    fn sane(&self, world_x: i32) -> bool {
        let inside = |at: i32, bytes: i32| at >= 0x200 && at + bytes < self.rom.len() as i32;
        (5..=64).contains(&self.width)
            && (159..=self.width * 160).contains(&world_x)
            && inside(self.grid, self.width * 2)
            && inside(self.chunks, 8)
            && inside(self.sets, 8)
            && (self.chunks | self.sets) & 1 == 0
    }

    /// The number of the chunk a cell lies in, 0 outside the stage.
    fn chunk(&self, x: i32, y: i32) -> i32 {
        let column = (x >> 1).div_euclid(CHUNK_W_META) + 1;
        let row = (y >> 1).div_euclid(CHUNK_H_META) + 1;
        if column < 1 || column >= self.width - 1 || !(1..=2).contains(&row) {
            return 0;
        }
        self.rom.u8(self.grid + row * self.width + column)
    }

    /// Where the ground begins and ends, in pixels. A scene can use the last screen of a longer map with nothing before
    /// it, so the empty chunks at both ends are left out.
    fn ground(&self) -> (i32, i32) {
        let empty = |n: &i32| self.chunk(n * 20, 0) == 0 && self.chunk(n * 20, 28) == 0;
        let columns = 0..self.width - 2;
        let full = |n: &i32| !empty(n);
        match (columns.clone().find(full), columns.clone().rev().find(full)) {
            (Some(first), Some(last)) => (first * 160, (last + 1) * 160),
            _ => (0, columns.end * 160),
        }
    }

    /// True for the one row of cells just above or below the map. A spell can shake the picture a pixel past the map
    /// there, and the console then shows what the plane holds, which the map cannot say.
    fn beside(&self, x: i32, y: i32) -> bool {
        self.chunk(x, y) == 0 && (self.chunk(x, y - 1) != 0 || self.chunk(x, y + 1) != 0)
    }

    /// The entries of plane A from cell `x` of row `y` on, 0 outside the map.
    fn row(&self, x: i32, y: i32, row: &mut [i32]) {
        let rom = self.rom;
        let line = (y >> 1).rem_euclid(CHUNK_H_META) * CHUNK_W_META;
        let mut column = None;
        let (mut blocks, mut entries, mut tile, mut attr) = (0, 0, 0, 0);
        for (x, cell) in (x..).zip(row) {
            let block = x >> 1;
            let chunk = block.div_euclid(CHUNK_W_META);
            if column != Some(chunk) {
                column = Some(chunk);
                let number = self.chunk(x, y);
                // The low bits are the chunk's address, the highest four its set of blocks.
                let pointer = rom.u32(self.chunks + number * 4);
                let set = self.sets + (pointer >> 28) as i32 * 8;
                blocks = if number == 0 { 0 } else { (pointer & 0x7ffff) as i32 + line };
                (entries, tile, attr) = (rom.address(set), rom.u16(set + 4), rom.u16(set + 6));
            }
            if blocks != 0 {
                let kind = rom.u8(blocks + block.rem_euclid(CHUNK_W_META));
                *cell = (rom.u16(entries + kind * 8 + (y & 1) * 4 + (x & 1) * 2) + tile) | attr;
            }
        }
    }
}

/// Cells from the plane's row 0 to the map's. The chip's scroll wraps on its own, and each stage starts at a different
/// height within its first chunk.
fn map_offset_y(ram: &[u8]) -> i32 {
    (ram.u16(WORLD_Y) - 480 - ram.s16(CAM_Y)) >> 3
}

/// In pixels.
fn plane_height(m: &Machine) -> i32 {
    [256, 512, 256, 1024][m.vdp.reg[16] as usize >> 4 & 3]
}

/// Whether the video chip and the pointers are those of a scrolling stage, not of the title, a menu, the map of the world
/// or the ending.
fn in_play(m: &Machine) -> bool {
    let (reg, ram) = (&m.vdp.reg, m.ram);
    // 320 wide, planes 64 cells wide, whole-screen vertical scroll.
    if reg[12] & 0x81 != 0x81 || reg[11] & 4 != 0 || reg[16] & 3 != 1 || !Map::of(m).sane(ram.u16(WORLD_X)) {
        return false;
    }
    let near = |camera: i32, plane: i32, page: i32| (nearest(camera, plane, page) - camera).abs() <= 16;
    near(ram.u16(WORLD_X) - 160, -h_scroll(m.vdp, 0, 100), 512) && near(ram.u16(CAM_Y), v_scroll(m.vdp, 0), 256)
}

/// Whether plane A shows the map, with at most `MISMATCH_LIMIT` cells that differ.
fn map_shown(m: &Machine) -> bool {
    if !in_play(m) {
        return false;
    }
    let map = Map::of(m);
    let x0 = nearest(m.ram.u16(WORLD_X) - 160, -h_scroll(m.vdp, 0, 100), 512) >> 3;
    let y0 = nearest(m.ram.s16(CAM_Y), v_scroll(m.vdp, 0), plane_height(m)) >> 3;
    let offset_y = map_offset_y(m.ram);
    let (mut bad, mut drawn) = (0, false);
    for y in y0..y0 + 28 {
        let mut cells = [0; 40];
        map.row(x0, y + offset_y, &mut cells);
        let mut plane = [0; 40];
        plane_row(m.vdp, 0, x0, y, &mut plane);
        for ((x, cell), plane) in (x0..).zip(cells).zip(plane) {
            // Stages 3 and 4 begin one pixel before column zero, on border art.
            if x < 0 || cell == 0 && map.beside(x, y + offset_y) {
                continue;
            }
            drawn |= (plane | cell) & 0x7ff != 0;
            bad += (plane != cell) as i32;
            if bad > MISMATCH_LIMIT {
                return false;
            }
        }
    }
    drawn
}

/// The column where a line of the counters is split between the two edges: the middle, or past the end of a text that
/// crosses it (the credits of the continue prompt), which then stays with the left part.
fn counters_split(m: &Machine, y: i32) -> i32 {
    let row = (y + v_scroll(m.vdp, 1)) >> 3;
    let ink = |x: i32| {
        let entry = plane_cell(m.vdp, 1, x, row);
        entry & 0xe000 == 0x8000 && entry & 0x7ff != 0
    };
    let mut x = 20;
    // Cells up to one blank apart are one text. The two players' counters are further apart.
    while x < 40 && (ink(x - 1) && (ink(x) || ink(x + 1)) || ink(x - 2) && ink(x)) {
        x += 1;
    }
    x * 8
}

#[derive(Default)]
pub struct Stage {
    grow: Grow,
}

/// A shake can bring just one pixel of a tile row into the console's picture.
fn on_screen(round: &Round, row: i32) -> bool {
    let top = row * 8 - round.at[0].y;
    top < SCREEN_HEIGHT && top + 8 > 0
}

impl Scene for Stage {
    const ROWS_OUTSIDE: bool = true;

    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let playing = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && in_play(m);
        if !self.grow.step(playing, is_dark(m.vdp), || map_shown(m)) {
            return None;
        }
        let ram = m.ram;
        let (h, v) = (h_scroll(m.vdp, 0, 100), v_scroll(m.vdp, 0));
        let plane_y = ram.u16(CAM_Y);
        let x = nearest(ram.u16(WORLD_X) - 160, -h, 512);
        let y = ram.u16(WORLD_Y) - 480 + nearest(plane_y, v, plane_height(m)) - plane_y;
        // Plane B is placed by its own scroll: its cells come from the plane, not from a map.
        let (far_h, far_v) = (h_scroll(m.vdp, 1, 100), v_scroll(m.vdp, 1));
        round.layers = [Layer { x, y, scroll_x: h, scroll_y: v }, Layer { x: -far_h, y: far_v, scroll_x: far_h, scroll_y: far_v }];
        let (first, end) = Map::of(m).ground();
        let mut margins = round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT);
        let spare = margins.left + margins.right;
        margins.left = before(SCREEN_WIDTH, spare, end - first, x - first);
        margins.right = spare - margins.left;
        Some(margins)
    }

    fn ready(&mut self, m: &Machine, _round: &mut Round) -> bool {
        !is_dark(m.vdp) && map_shown(m)
    }

    fn cells(&mut self, m: &Machine, round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 0 {
            let map = Map::of(m);
            map.row(x, y, row);
            if on_screen(round, y) {
                for (x, cell) in (x..).zip(row).filter(|(x, _)| map.beside(*x, y)) {
                    *cell = plane_cell(m.vdp, 0, x, y - map_offset_y(m.ram));
                }
            }
            return;
        }
        // The lava behind Stage 4, repeated over the whole plane, or a spell's whirlwind. The counters' rows and the unused
        // ones below stay empty.
        if (24..30).contains(&(y & 31)) {
            return;
        }
        plane_row(m.vdp, 1, x, y, row);
        // A picture wider than the plane comes round to the same cells: the lava may, a spell (in front, by its priority
        // bit) not.
        let first = round.layers[1].x >> 3;
        for (_, cell) in (x - first..).zip(row).filter(|(x, cell)| **cell & 0x8000 != 0 && !(-12..52).contains(x)) {
            *cell = 0;
        }
    }

    fn cover(&mut self, m: &Machine, round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let map = Map::of(m);
        let mut first = 0;
        while first < row.len() {
            // To the end of this chunk.
            let x = x + first as i32;
            let end = row.len().min(first + (CHUNK_W_META * 2 - x.rem_euclid(CHUNK_W_META * 2)) as usize);
            if map.chunk(x, y) == 0 && !(on_screen(round, y) && map.beside(x, y)) {
                row[first..end].fill(BLACK);
            }
            first = end;
        }
    }

    fn lines(&self, m: &Machine) -> Option<u64> {
        Some(m.ram.u16(GRID_W) as u64)
    }

    /// Fighters past the map's ends still show, because the game keeps them in the chip's list at their real places. The
    /// counters move from the middle to the picture's edges. They are dots on plane B, behind plane A, so only those dots
    /// are moved, and the fighters and the ground stay.
    fn line(&mut self, m: &Machine, round: &Round, y: i32, line: &mut Line) {
        let width = line.dots.len() as i32;
        let left = round.margins.left;
        if !(0..SCREEN_HEIGHT).contains(&y) {
            // The cover works in whole tiles. Hide the rest of a partly visible row.
            let row = (round.at[0].y + y) >> 3;
            if on_screen(round, row) {
                let map = Map::of(m);
                let mut from = 0;
                while from < width {
                    let x = round.at[0].x - left + from;
                    let end = width.min(from + 160 - x.rem_euclid(160));
                    if map.chunk(x >> 3, row) == 0 {
                        line.dots[from as usize..end as usize].fill(BLACK);
                    }
                    from = end;
                }
            }
            return;
        }
        let start = left - nearest(round.layers[0].x, -h_scroll(m.vdp, 0, y), 512);
        let end = start + (m.ram.u16(GRID_W) - 2) * 160;
        for x in (0..start.min(width)).chain(end.max(0)..width) {
            let sprite = line.sprites[x as usize];
            if sprite & 15 != 0 {
                line.dots[x as usize] = sprite & 63;
            }
        }
        if !(192..216).contains(&y) {
            return;
        }
        let middle = (width - SCREEN_WIDTH) >> 1;
        let inset = if round.asked.displays_at_edges { middle.min(round.cut.0) } else { middle };
        let last = if inset < middle { width - SCREEN_WIDTH - inset } else { middle };
        if inset == left && last == left {
            return;
        }
        let split = counters_split(m, y);
        let plane_b = &line.plane_b[left as usize..][..SCREEN_WIDTH as usize];
        let counters: Vec<_> = (0..).zip(plane_b).filter(|(_, &dot)| dot & 15 != 0).collect();
        for (x, _) in &counters {
            let at = (left + x) as usize;
            line.dots[at] = front(line.sprites[at], line.plane_a[at], 0).unwrap_or(line.backdrop);
        }
        for (x, dot) in counters {
            line.dots[(x + if x < split { inset } else { last }) as usize] = dot & 63;
        }
    }
}
