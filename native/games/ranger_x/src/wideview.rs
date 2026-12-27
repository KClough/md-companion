// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen in the stages with a map. The game unpacks the near layer's whole map into work RAM and reads the far one's
//! from the cartridge (or draws it once, 512 pixels, going round), so the sides are the game's own ground. Some rows of a
//! layer scroll slower or faster than the rest: those repeat every 512 pixels, as the chip's plane does.

use crate::memory::*;
use crate::sprites::Pieces;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{before, is_dark, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// Not 0 when the near layer, or the far one, is drawn from a map as the camera moves.
const NEAR_MAP: i32 = 0xe314;
const FAR_MAP: i32 = 0xdb0e;
/// The near map: 256 blocks of four entries from the start of work RAM, its size in sixteens of blocks, then a byte a
/// block.
const NEAR_SIZE: i32 = 0x0a00;
const NEAR_LAYOUT: i32 = 0x0a04;
/// The far map: where its layout and blocks lie in the cartridge, and its width and all of it, less one.
const FAR_LAYOUT: i32 = 0xc836;
const FAR_BLOCKS: i32 = 0xc83a;
const FAR_SHIFT: i32 = 0xc83e;
const FAR_WIDTH: i32 = 0xc842;
const FAR_ALL: i32 = 0xc844;
const FAR_X: i32 = 0xc80a;
/// How far left and right the camera may go.
const LEAST_X: i32 = 0xc84a;
const MOST_X: i32 = 0xc84e;
/// Cells that may differ from the maps: ground being blown up, a word laid over it. For so many frames in a row more may.
const DIFFERENT: i32 = 60;
const GRACE: i32 = 40;
/// The camera moves this far between two pictures at most.
const MOST_STEP: i32 = 16;
/// Farther than any picture reaches.
const ROUND: i32 = 4096;
/// The heat gauge's place, as the chip counts.
const GAUGE: [i32; 2] = [0x198, 0x13e];

#[derive(Default)]
pub struct Stage {
    pieces: Pieces,
    /// The stage is shown wide. Decided while nothing is shown.
    wide: bool,
    /// The console was switched on or a moment loaded: a stage may be under way.
    stale: bool,
    layers: [Layer; 2],
    /// Per layer, by row of the plane: the row scrolls at another speed than its map.
    own_speed: [[bool; 32]; 2],
    /// The camera of the picture shown.
    camera: i32,
    misses: i32,
}

/// The first and the last pixel across, plus one, that the stage's picture may show.
fn ends(ram: &[u8]) -> [i32; 2] {
    let start = ram.u16(LEAST_X);
    let end = ram.u16(MOST_X) + WIDTH;
    // A room whose camera stands still at 0, in a map longer than the picture: its wall goes round with the plane.
    if start == 0 && end == WIDTH && ram.u16(NEAR_MAP) != 0 && ram.u8(NEAR_SIZE) == 2 {
        [-ROUND, ROUND]
    } else {
        [start, end]
    }
}

/// The chip's sideways scroll of a layer on a line of the picture.
fn scroll(vdp: &Vdp, layer: usize, line: i32) -> i32 {
    let line = match vdp.reg[11] & 3 {
        0 => 0,
        3 => line,
        _ => line & !7,
    };
    vdp.vram[..].u16((i32::from(vdp.reg[13] & 0x3f) << 10) + line * 4 + layer as i32 * 2) & 0x3ff
}

impl Stage {
    fn tile(&self, m: &Machine, layer: usize, x: i32, y: i32) -> i32 {
        let (ram, rom) = (m.ram, m.rom);
        if ram.u16(if layer != 0 { FAR_MAP } else { NEAR_MAP }) == 0 {
            let reg = |n: usize| i32::from(m.vdp.reg[n]);
            let base = if layer != 0 { (reg(4) & 7) << 13 } else { (reg(2) & 0x38) << 10 };
            return m.vdp.vram[..].u16(base + (y & 31) * 128 + (x & 63) * 2);
        }
        // Rows with a speed of their own repeat every 64 cells: from the second stretch of their map, as big things of the
        // ground stand in the first. Far scenery left of its map's start, which only the sides ever show, repeats too.
        let x = match () {
            _ if self.own_speed[layer][(y & 31) as usize] => (x & 63) + 64,
            _ if x < 0 => x & 63,
            _ => x,
        };
        let cell = (y & 1) * 4 + (x & 1) * 2;
        if layer == 0 {
            let across = ram.u8(NEAR_SIZE) * 16;
            let down = ram.u8(NEAR_SIZE + 1) * 16;
            let at = ((y >> 1) & (down - 1)) * across + ((x >> 1) & (across - 1));
            return ram.u16(ram.u8(NEAR_LAYOUT + at) * 8 + cell);
        }
        let size = rom.len() as u32;
        let at = (((y >> 1) << (ram.u16(FAR_SHIFT) & 31)) + ((x >> 1) & ram.u16(FAR_WIDTH))) & ram.u16(FAR_ALL);
        let block = rom.u8((ram.u32(FAR_LAYOUT).wrapping_add(at as u32) % size) as i32);
        rom.u16((ram.u32(FAR_BLOCKS).wrapping_add((block * 8 + cell) as u32) % size) as i32)
    }

    /// Where each layer stands: the place nearest the camera that the chip's own scroll allows, on the lines that go with
    /// the camera.
    fn place(&mut self, m: &Machine) {
        let ram = m.ram;
        let near = |camera: i32, scroll: i32, page: i32| camera + (((scroll - camera + page / 2) & (page - 1)) - page / 2);
        for layer in 0..2 {
            let map = ram.u16(if layer != 0 { FAR_MAP } else { NEAR_MAP }) != 0;
            let across = if map { ram.s16(if layer != 0 { FAR_X } else { CAMERA_X }) } else { 0 };
            let down = if map { ram.s16(if layer != 0 { FAR_X + 2 } else { CAMERA_Y }) } else { 0 };
            let scroll_y = i32::from(m.vdp.vsram[layer]) & 0x3ff;
            let mut at = Layer { x: self.layers[layer].x, y: near(down, scroll_y, 256), scroll_x: self.layers[layer].scroll_x, scroll_y };
            let mut off = i32::MAX;
            for line in (1..=HEIGHT - 4).rev().step_by(8) {
                let scroll_x = scroll(m.vdp, layer, line);
                let x = near(across, -scroll_x, 512);
                if (x - across).abs() >= off {
                    continue;
                }
                off = (x - across).abs();
                (at.x, at.scroll_x) = (x, scroll_x);
            }
            for row in 0..=HEIGHT / 8 {
                let y = (at.y >> 3) + row;
                let line = (y * 8 + 4 - at.y).clamp(0, HEIGHT - 1);
                self.own_speed[layer][(y & 31) as usize] = map && scroll(m.vdp, layer, line) != at.scroll_x;
            }
            // The near layer that goes with the camera says where the picture shown stands; one stage's runs ahead of it.
            if layer == 0 {
                self.camera = if off <= MOST_STEP { at.x } else { across };
            }
            self.layers[layer] = at;
        }
    }

    /// The chip shows a stage as this scene expects it, and its two layers hold what the maps say.
    fn matches(&mut self, m: &Machine) -> bool {
        let (ram, vdp) = (m.ram, m.vdp);
        let reg = &vdp.reg;
        let set = reg[1] & 0x40 != 0 && reg[2] == 0x30 && reg[4] == 7 && reg[11] & 4 == 0 && reg[12] & 0x81 == 0x81 && reg[16] == 1;
        if !set || ram.u16(NEAR_MAP) == 0 || ram.u8(NEAR_SIZE) == 0 || ram.u8(NEAR_SIZE + 1) == 0 {
            return false;
        }
        self.place(m);
        let mut differed = 0;
        for layer in 0..2 {
            if layer != 0 && ram.u16(FAR_MAP) == 0 {
                continue;
            }
            let base = if layer != 0 { 0xe000 } else { 0xc000 };
            let at = self.layers[layer];
            for row in (at.y + 7) >> 3.. {
                if row * 8 + 8 > at.y + HEIGHT {
                    break;
                }
                if self.own_speed[layer][(row & 31) as usize] {
                    continue;
                }
                let scroll_x = scroll(vdp, layer, row * 8 - at.y + 3);
                let from = at.x + (((at.scroll_x - scroll_x + 256) & 511) - 256);
                for x in (from + 7) >> 3.. {
                    if x * 8 + 8 > from + WIDTH {
                        break;
                    }
                    let shown = vdp.vram[..].u16(base + (row & 31) * 128 + (((x * 8 - from - scroll_x) >> 3) & 63) * 2);
                    differed += i32::from(self.tile(m, layer, x, row) != shown);
                }
            }
        }
        differed <= DIFFERENT
    }

    /// The status display goes to the corners of the stage's picture; its radar and any words stay over the middle.
    fn display(&self, m: &Machine, round: &mut Round) {
        let vram = &m.vdp.vram[..];
        let table = i32::from(m.vdp.reg[5] & 0x7e) << 9;
        round.sprites = [Place::Game; 80];
        let Margins { left, right, .. } = round.margins;
        let middle = (right - left) >> 1;
        let [start, end] = ends(m.ram);
        let at_edges = round.asked.displays_at_edges;
        let far_left = if at_edges { left.min(self.camera - start) } else { -middle };
        let far_right = if at_edges { right.min(end - self.camera - WIDTH) } else { middle };
        let is_at = |entry: i32, [x, y]: [i32; 2]| vram.u16(entry + 6) & 511 == x && vram.u16(entry) & 511 == y;
        // The game makes the display first, always in one order; the heat gauge ends it.
        let Some(last) = (1..80).find(|&n| is_at(table + n * 8, GAUGE)) else { return };
        // Pieces of the display that other parts of the game add: marks and arrows of the radar, PAUSE, a guardian's bar.
        let added = |entry: i32| {
            let look = vram.u16(entry + 4) & 0xe7ff;
            (0xc5cf..=0xc5d4).contains(&look)
                || [0xc5b7, 0xc5bb].contains(&look)
                || (vram.u8(entry + 2) == 0x0c && [[0x160, 0x90], [0x160, 0x98], [0x180, 0x98]].iter().any(|&at| is_at(entry, at)))
        };
        for (n, place) in (0..).zip(round.sprites.iter_mut()).skip(1) {
            let at = table + n * 8;
            if n > last && !added(at) {
                continue;
            }
            let (x, y) = ((vram.u16(at + 6) & 511) - 128, (vram.u16(at) & 511) - 128);
            let moved = match () {
                _ if x < 112 && !(80..=180).contains(&y) => -far_left,
                _ if y > 180 || (x > 208 && y < 80) => far_right,
                _ => middle,
            };
            *place = Place::Moved(Sprite { x: x + moved, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false });
        }
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !self.pieces.known() {
            return None;
        }
        // The size changes only while nothing is shown.
        if std::mem::take(&mut self.stale) || is_dark(m.vdp) {
            self.misses = 0;
            self.wide = m.ram.u8(SCENE) == STAGE_PLAY && self.matches(m);
        }
        if !self.wide || round.asked.width <= WIDTH {
            return None;
        }
        self.place(m);
        round.layers = self.layers;
        let spare = round.asked.width - WIDTH;
        let [start, end] = ends(m.ram);
        let left = before(WIDTH, spare, end - start, self.camera - start);
        Some(Margins { left, right: spare - left, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        self.misses = if self.matches(m) { 0 } else { self.misses + 1 };
        if self.misses > GRACE {
            return false;
        }
        round.layers = self.layers;
        self.pieces.show(m.ram, m.vdp, &mut round.extras);
        self.display(m, round);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = self.tile(m, layer, x, y);
        }
    }

    /// Black past the ends of a room smaller than the picture. In a longer stage the picture stops at the ends.
    fn cover(&mut self, m: &Machine, round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        let [start, end] = ends(m.ram);
        if end - start > round.asked.width {
            return;
        }
        for (x, cell) in (x..).zip(row) {
            let at = x * 8 - self.layers[0].x + self.camera;
            if at < start || at >= end {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Stage { stale: true, ..Stage::default() };
        self.pieces.power_on(mem.rom(), watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.pieces.reached(cpu, board.mem.rom(), &board.mem.ram[..]);
    }

    fn keep(&mut self, s: &mut Stream) {
        self.pieces.keep(s);
        if s.reading() {
            self.stale = true;
        }
    }
}
