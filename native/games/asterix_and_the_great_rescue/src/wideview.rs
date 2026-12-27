// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen of Asterix and the Great Rescue: in a stage that scrolls, both planes drawn past the console's picture
//! from the stage's maps in work RAM. The title, the menus, the cut scenes, the world maps and the rooms of one screen
//! keep the console's size.
//!
//! Each plane has a map of blocks of two by two cells and, in the cartridge, the four name-table entries of each block.
//! Plane A's map is at $FF0000, a word for each block, with 112 pixels of padding at the top and left. Plane B's is at
//! $FF8000, a byte for each block, and repeats sideways; a stage without one repeats what the plane holds. The European
//! release keeps what describes them two bytes lower.

use crate::pieces;
use crate::status::{delta, CAMERA_X, CAMERA_Y};
use shared::Bytes;
use widescreen::{
    h_scroll, is_dark, mirrored, nearest, plane_row, v_scroll, Grow, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK,
};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// Cells of plane A on the console's picture that may differ from the map: pickups and blocks that change.
const DIFFERENT: usize = 24;
/// The padding of plane A's map, in pixels.
const BORDER: i32 = 112;

/// The stage in cells: what lies outside its map is black.
pub fn size(ram: &[u8], delta: i32) -> Option<[i32; 2]> {
    let (stride, rows) = (ram.u16(0xabb8 + delta), ram.u16(0xabbc + delta));
    let blocks = stride >> 1;
    let sane = stride & 1 == 0 && stride <= 1024 && blocks > 8 && (8..=256).contains(&rows) && rows & 1 == 0;
    // The camera and the table of rows count rows of cells, not of blocks.
    (sane && stride * (rows >> 1) <= 0x8000).then(|| [(blocks - 8) * 2, rows - BORDER / 8])
}

/// The address of a plane's blocks in the cartridge, if it is one.
fn blocks(rom: &[u8], ram: &[u8], at: i32) -> Option<i32> {
    let table = ram.u32(at);
    (table >= 0x200 && table as usize + 8 <= rom.len()).then_some(table as i32)
}

/// Whether plane B is brought in from a map of its own.
fn has_backdrop(rom: &[u8], ram: &[u8], delta: i32) -> bool {
    let (width, height) = (ram.u16(0xabc0 + delta), ram.u16(0xabc2 + delta));
    let sane = width != 0 && height != 0 && width <= 512 && height <= 128 && width * height <= 0x2000;
    ram.u32(0xabd0 + delta) != 0 && sane && blocks(rom, ram, 0xabc8 + delta).is_some()
}

/// The name-table entry of a cell of a plane's map, 0 outside it.
pub fn entry(rom: &[u8], ram: &[u8], delta: i32, layer: usize, x: i32, y: i32) -> i32 {
    let corner = (y & 1) * 4 + (x & 1) * 2;
    if layer == 0 {
        let (stride, rows) = (ram.u16(0xabb8 + delta), ram.u16(0xabbc + delta) >> 1);
        let (bx, by) = ((x * 8 + BORDER) >> 4, (y * 8 + BORDER) >> 4);
        let at = by * stride + bx * 2;
        if bx < 0 || by < 0 || bx * 2 >= stride || by >= rows || at + 1 >= 0x8000 {
            return 0;
        }
        // The game multiplies the block's number by 8 in a signed word.
        let block = ((ram.u16(at) << 3) as i16) as i32;
        return rom.u16((ram.u32(0xabc4 + delta) as i32).wrapping_add(block + corner));
    }
    let (width, height) = (ram.u16(0xabc0 + delta), ram.u16(0xabc2 + delta));
    let by = if height == 16 { y >> 1 & 15 } else { y >> 1 };
    if width == 0 || by < 0 || by >= height {
        return 0;
    }
    let at = 0x8000 + by * width + (x >> 1).rem_euclid(width);
    if at >= 0xa000 {
        return 0;
    }
    let block = ram.u8(at);
    let entry = rom.u16((ram.u32(0xabc8 + delta) as i32).wrapping_add(block * 8 + corner));
    (entry + ram.u16(0xabe8 + delta)) & 0xffff
}

/// Planes of 64 by 32 cells scrolled as a whole, no window, and a stage's map larger than the screen.
fn in_stage(m: &Machine, delta: i32) -> bool {
    let r = &m.vdp.reg;
    let screen = r[12] & 0x81 == 0x81 && r[16] & 0x33 == 1 && r[11] & 7 == 0 && r[17] & 0x1f == 0 && r[18] & 0x1f == 0;
    let larger = |[width, height]: [i32; 2]| width * 8 > SCREEN_WIDTH && height * 8 >= SCREEN_HEIGHT;
    screen && size(m.ram, delta).is_some_and(larger) && blocks(m.rom, m.ram, 0xabc4 + delta).is_some()
}

/// Where the planes are: the map's position nearest to the camera that the chip's scroll allows.
fn layer(m: &Machine, plane: usize, camera: [i32; 2]) -> Layer {
    let (x, y) = (h_scroll(m.vdp, plane, 0), v_scroll(m.vdp, plane));
    Layer { x: nearest(camera[0], -x, 512), y: nearest(camera[1], y, 256), scroll_x: x, scroll_y: y }
}

/// Whether plane A shows the stage's map.
pub fn shows_stage(m: &Machine, delta: i32) -> bool {
    if !in_stage(m, delta) {
        return false;
    }
    let at = layer(m, 0, [m.ram.u16(CAMERA_X + delta), m.ram.u16(CAMERA_Y + delta)]);
    let (first, end) = ((at.x + 7) >> 3, (at.x + SCREEN_WIDTH) >> 3);
    let (mut bad, mut drawn) = (0, false);
    let mut plane = [0; 40];
    for y in (at.y + 7) >> 3..(at.y + SCREEN_HEIGHT) >> 3 {
        let row = &mut plane[..(end - first) as usize];
        plane_row(m.vdp, 0, first, y, row);
        drawn |= row.iter().any(|&shown| shown != 0);
        bad += (first..).zip(row).filter(|(x, shown)| **shown != entry(m.rom, m.ram, delta, 0, *x, y)).count();
        if bad > DIFFERENT {
            return false;
        }
    }
    drawn
}

#[derive(Default)]
pub struct Stage {
    wide: Grow,
    delta: i32,
    size: [i32; 2],
    backdrop: bool,
}

/// The score and what is held are sprites, first in the table. The score stays in the middle at the top, the two groups
/// below go to the corners.
fn display(m: &Machine, round: &mut Round) {
    let table = (m.vdp.reg[5] as i32 & 0x7e) << 9;
    let wide = (round.asked.width - SCREEN_WIDTH).max(0);
    let high = (round.asked.height - SCREEN_HEIGHT).max(0);
    let vram = &m.vdp.vram[..];
    for (n, place) in round.sprites.iter_mut().enumerate().take(17) {
        let at = table + n as i32 * 8;
        let attr = vram.u16(at + 4);
        if !(0x8780..=0x87ff).contains(&attr) {
            break;
        }
        let x = (vram.u16(at + 6) & 511) - 128;
        let y = (vram.u16(at) & 511) - 128;
        let dx = if x < 96 {
            -(wide >> 1)
        } else if x >= 224 {
            wide - (wide >> 1)
        } else {
            0
        };
        let dy = if y < 112 { -(high >> 1) } else { high - (high >> 1) };
        *place = Place::Moved(Sprite { x: x + dx, y: y + dy, size: vram.u8(at + 2), attr, bank: false });
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let delta = delta(m.ram);
        let asked = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT);
        let good = asked && delta.is_some_and(|delta| shows_stage(m, delta));
        if !self.wide.step(good, is_dark(m.vdp), || true) {
            return None;
        }
        let delta = delta?;
        (self.delta, self.size) = (delta, size(m.ram, delta)?);
        self.backdrop = has_backdrop(m.rom, m.ram, delta);
        let camera = |x, y| [m.ram.u16(x + delta), m.ram.u16(y + delta)];
        round.layers = [layer(m, 0, camera(CAMERA_X, CAMERA_Y)), layer(m, 1, camera(0xaba2, 0xaba6))];
        round.sprites = [Place::Game; 80];
        if round.asked.displays_at_edges {
            display(m, round);
        }
        round.extras.clear();
        let margin = ((round.asked.width - SCREEN_WIDTH).max(0) + 1) / 2;
        pieces::add(m.rom, m.ram, delta, margin, round);
        Some(round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, _round: &mut Round) -> bool {
        !is_dark(m.vdp) && shows_stage(m, self.delta)
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 1 && !self.backdrop {
            return plane_row(m.vdp, 1, x, y, row);
        }
        for (x, cell) in (x..).zip(row) {
            let (x, turn) = if layer == 0 { mirrored(x, 0) } else { (x, 0) };
            *cell = entry(m.rom, m.ram, self.delta, layer, x, y) ^ turn;
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let [width, height] = self.size;
        for (x, cell) in (x..).zip(row) {
            if y < 0 || x >= width || y >= height {
                *cell = BLACK;
            }
        }
    }
}
