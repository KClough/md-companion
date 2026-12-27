// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen of Tiny Toon Adventures: in rounds and on the world map, plane A drawn past the console's picture from the
//! round's whole layout, and plane B, one picture of 512 by 512 pixels, repeated as the chip holds it. Everything else keeps
//! the console's size.
//!
//! The game brings plane A in a column or a row at a time ($8706), from three tables. A layout in the cartridge has a byte
//! for each chunk of 256 pixels: bits 0 to 5 the chunk, bit 6 upside down, bit 7 mirrored. A chunk, at $FF4000, has 8 by 8
//! blocks: bits 0 to 6 the block, bit 7 mirrored. A block, at $FF6000, has 4 by 4 name-table entries.

use crate::pieces::left_out;
use crate::waiting::Waiting;
use mdengine::game::Watches;
use mdengine::genesis::Mem;
use shared::Bytes;
use widescreen::{
    h_scroll, is_dark, nearest, plane_row, v_scroll, Grow, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK,
};

pub const SCREEN_WIDTH: i32 = 320;
pub const SCREEN_HEIGHT: i32 = 224;
/// Cells on the screen that may differ from the layout, as a column that is being brought in does.
const DIFFERENT: usize = 40;

/// The round being played.
pub const ROUND: i32 = 0xf940;
const WORLD_MAP: i32 = 40;
/// The camera of a round and that of the world map. The chip shows the pixel after its x at the left.
pub const CAMERA_X: i32 = 0xbcc6;
pub const CAMERA_Y: i32 = 0xbcc8;
const MAP_CAMERA_X: i32 = 0xf700;
const MAP_CAMERA_Y: i32 = 0xf708;
/// The rounds that are open, on the world map ($14900).
const OPENED: std::ops::Range<usize> = 0xc800..0xc821;

/// By round: the layout's address, its height and its width in chunks.
const LAYOUTS: i32 = 0x17826;
const HEIGHTS: i32 = 0x17bfe;
const WIDTHS: i32 = 0x17c28;
const ROUNDS: i32 = 41;
const CHUNKS: i32 = 0x4000;
const BLOCKS: i32 = 0x6000;
/// Code that says that these addresses are right.
static KNOWN: [(usize, &[u8]); 2] = [
    (0x8706, &[0x26, 0x78, 0xf9, 0x34, 0x30, 0x38, 0xf9, 0x40, 0xe5, 0x48, 0x28, 0x74]),
    (0x8402, &[0x49, 0xf9, 0x00, 0x01, 0x78, 0x26, 0x47, 0xf9, 0x00, 0x01, 0x7c, 0x28, 0x45, 0xf9, 0x00, 0x01, 0x7b, 0xfe]),
];

pub fn known(rom: &[u8]) -> bool {
    KNOWN.iter().all(|(at, code)| rom.get(*at..).is_some_and(|rom| rom.starts_with(code)))
}

pub fn on_world_map(ram: &[u8]) -> bool {
    ram.u16(ROUND) == WORLD_MAP
}

/// Where a round's layout is in the cartridge, and its size in chunks.
#[derive(Clone, Copy)]
pub struct Layout {
    at: i32,
    pub width: i32,
    pub height: i32,
}

pub fn layout(rom: &[u8], ram: &[u8]) -> Option<Layout> {
    let round = ram.u16(ROUND);
    if round >= ROUNDS {
        return None;
    }
    let (at, width, height) = (rom.address(LAYOUTS + round * 4), rom.u8(WIDTHS + round), rom.u8(HEIGHTS + round));
    let inside = at >= 0 && at as i64 + (width * height) as i64 <= rom.len() as i64;
    (width > 0 && height > 0 && inside).then_some(Layout { at, width, height })
}

impl Layout {
    /// The name-table entry of a cell of plane A, 0 outside the layout.
    fn entry(&self, rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
        if !(0..self.width * 32).contains(&x) || !(0..self.height * 32).contains(&y) {
            return 0;
        }
        let chunk = rom.u8(self.at + (y >> 5) * self.width + (x >> 5));
        let column = (x >> 2) & 7 ^ if chunk & 0x80 != 0 { 7 } else { 0 };
        let row = (y >> 2) & 7 ^ if chunk & 0x40 != 0 { 7 } else { 0 };
        let block = ram.u8(CHUNKS + (chunk & 0x3f) * 64 + row * 8 + column);
        let (mirrored, upside_down) = ((chunk ^ block) & 0x80 != 0, chunk & 0x40 != 0);
        let cell_x = x & 3 ^ if mirrored { 3 } else { 0 };
        let cell_y = y & 3 ^ if upside_down { 3 } else { 0 };
        let entry = ram.u16(BLOCKS + (block & 0x7f) * 32 + cell_y * 8 + cell_x * 2);
        entry ^ (mirrored as i32) << 11 ^ (upside_down as i32) << 12
    }
}

pub fn cell_entry(rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
    layout(rom, ram).map_or(0, |l| l.entry(rom, ram, x, y))
}

/// The layout's pixel at the top-left of the console's picture: the camera, put on the chip's scroll.
fn corner(m: &Machine) -> (i32, i32) {
    let (x, y) = if on_world_map(m.ram) { (MAP_CAMERA_X, MAP_CAMERA_Y) } else { (CAMERA_X, CAMERA_Y) };
    (nearest(m.ram.u16(x) + 1, -h_scroll(m.vdp, 0, 0), 512), nearest(m.ram.u16(y), v_scroll(m.vdp, 0), 512))
}

/// The chip is laid out as in a round, and plane A shows the round's layout.
pub fn shows_round(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    if reg[12] & 0x81 != 0x81 || reg[1] & 8 != 0 || reg[16] & 0x33 != 0x11 || reg[11] & 4 != 0 {
        return false;
    }
    let Some(layout) = layout(m.rom, m.ram) else { return false };
    let (corner_x, corner_y) = corner(m);
    let (mut bad, mut drawn) = (0, false);
    let mut plane = [0; 40];
    for y in (corner_y + 7) >> 3..(corner_y + SCREEN_HEIGHT) >> 3 {
        let line = y * 8 - corner_y;
        let scroll = h_scroll(m.vdp, 0, line);
        // A row that waves is left out.
        if h_scroll(m.vdp, 0, line + 7) != scroll {
            continue;
        }
        let left = nearest(corner_x, -scroll, 512);
        let (first, end) = ((left + 7) >> 3, (left + SCREEN_WIDTH) >> 3);
        let row = &mut plane[..(end - first) as usize];
        plane_row(m.vdp, 0, first, y, row);
        drawn |= row.iter().any(|&entry| entry != 0);
        bad += (first..).zip(row).filter(|(x, entry)| **entry != layout.entry(m.rom, m.ram, *x, y)).count();
        if bad > DIFFERENT {
            return false;
        }
    }
    drawn
}

/// Whether a sprite of the chip's list is of the status display: the score and the counts at the top left, the hearts and the
/// lives at the bottom. They come first, in front of the planes, on palette line 0, with the items' tiles ($47C to $4FF, 16
/// by 16 pixels) or the letters' ($580 to $5BF). The points that rise after a hit have single tiles of the items'.
fn is_display(s: &Sprite) -> bool {
    let tile = s.attr & 0x7ff;
    s.attr & 0xe000 == 0x8000
        && ((0x47c..0x500).contains(&tile) && s.size == 5 || (0x580..0x5c0).contains(&tile))
        && (s.x < 136 && s.y < 64 || s.y >= 192)
}

/// Moves the display's groups, one in each corner, as far from the edges of the bigger picture in proportion as they are from
/// those of the console's.
fn move_displays(m: &Machine, round: &mut Round) {
    let vram = &m.vdp.vram[..];
    let table = (m.vdp.reg[5] as i32 & 0x7e) << 9;
    let mut corners: [Vec<(usize, Sprite)>; 4] = Default::default();
    let mut n = 0;
    for _ in 0..80 {
        let at = (table + n * 8) & 0xffff;
        let place = |at: i32| (vram.u16(at) & 0x1ff) - 128;
        let s = Sprite { x: place(at + 6), y: place(at), size: vram.u8(at + 2) & 15, attr: vram.u16(at + 4), bank: false };
        if n >= 80 || !is_display(&s) {
            break;
        }
        let right = 2 * s.x + s.width() >= SCREEN_WIDTH;
        let low = 2 * s.y + s.height() >= SCREEN_HEIGHT;
        corners[right as usize + 2 * low as usize].push((n as usize, s));
        n = vram.u8(at + 3) & 0x7f;
        if n == 0 {
            break;
        }
    }
    let grown = |gap: i32, from: i32, to: i32| (gap as f64 * to as f64 / from as f64 + 0.5).floor() as i32;
    let (width, height, margins) = (round.asked.width, round.asked.height, round.margins);
    for (corner, group) in corners.iter().enumerate() {
        let least = |of: fn(&Sprite) -> i32| group.iter().map(|(_, s)| of(s)).min().unwrap_or(0);
        let most = |of: fn(&Sprite) -> i32| group.iter().map(|(_, s)| of(s)).max().unwrap_or(0);
        let dx = if corner & 1 != 0 {
            let end = most(|s| s.x + s.width());
            width - grown(SCREEN_WIDTH - end, SCREEN_WIDTH, width) - margins.left - end
        } else {
            let start = least(|s| s.x);
            grown(start, SCREEN_WIDTH, width) - margins.left - start
        };
        let dy = if corner & 2 != 0 {
            let end = most(|s| s.y + s.height());
            height - grown(SCREEN_HEIGHT - end, SCREEN_HEIGHT, height) - margins.top - end
        } else {
            let start = least(|s| s.y);
            grown(start, SCREEN_HEIGHT, height) - margins.top - start
        };
        for &(n, s) in group {
            round.sprites[n] = Place::Moved(Sprite { x: s.x + dx, y: s.y + dy, ..s });
        }
    }
}

#[derive(Default)]
pub struct Level {
    known: bool,
    wide: Grow,
    layout: Option<Layout>,
    waiting: Waiting,
}

impl Level {
    fn place(&mut self, m: &Machine, round: &mut Round) {
        self.layout = layout(m.rom, m.ram);
        let (x, y) = corner(m);
        round.layers = [Layer::at(x, y), Layer::at(0, 0)];
    }
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let map = on_world_map(m.ram);
        // The world map with no round open yet is a short scene.
        let good = self.known
            && round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT)
            && (!map || m.ram[OPENED].iter().any(|&open| open != 0))
            && shows_round(m);
        if !self.wide.step(good, is_dark(m.vdp), || true) {
            return None;
        }
        round.extras.clear();
        left_out(m.rom, m.ram, &mut round.extras);
        if !map {
            self.waiting.add(m.rom, m.ram, (round.asked.width, round.asked.height), &mut round.extras);
        }
        self.place(m, round);
        Some(round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if is_dark(m.vdp) || !shows_round(m) {
            return false;
        }
        self.place(m, round);
        round.sprites.fill(Place::Game);
        if round.asked.displays_at_edges && !on_world_map(m.ram) {
            move_displays(m, round);
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 1 {
            return plane_row(m.vdp, 1, x, y, row);
        }
        let Some(layout) = self.layout else { return };
        for (x, cell) in (x..).zip(row) {
            *cell = layout.entry(m.rom, m.ram, x, y);
        }
    }

    /// Black past the ends of the layout.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let (columns, rows) = self.layout.map_or((0, 0), |l| (l.width * 32, l.height * 32));
        for (x, cell) in (x..).zip(row) {
            if !(0..columns).contains(&x) || !(0..rows).contains(&y) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, _watches: &mut Watches) {
        *self = Level { known: known(mem.rom()), ..Level::default() };
        if self.known {
            self.waiting.power_on(mem.rom());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A block's flips and those of its chunk together, on one chunk with one block.
    #[test]
    fn a_mirrored_block_in_a_mirrored_chunk_lies_as_it_was_drawn() {
        let (mut rom, mut ram) = (vec![0; 0x20000], vec![0; 0x10000]);
        rom[LAYOUTS as usize + 1] = 1;
        (rom[HEIGHTS as usize], rom[WIDTHS as usize]) = (1, 1);
        let chunk = CHUNKS as usize + 64;
        (ram[chunk], ram[chunk + 7]) = (0x82, 2);
        for cell in 0..16 {
            ram[BLOCKS as usize + 64 + cell * 2 + 1] = cell as u8 + 1;
        }
        let mut at = |chunk: u8, x, y| {
            rom[0x10000] = chunk;
            cell_entry(&rom, &ram, x, y)
        };
        assert_eq!([at(1, 0, 0), at(1, 28, 0), at(1, 31, 3)], [0x804, 1, 16]);
        assert_eq!([at(0x81, 31, 0), at(0x81, 0, 0)], [4, 0x804]);
        assert_eq!([at(0x41, 28, 31), at(0x41, 28, 28), at(1, 32, 0)], [0x1001, 0x100d, 0]);
    }
}
