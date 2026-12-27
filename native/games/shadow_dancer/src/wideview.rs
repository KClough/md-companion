// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture of a stage: more of it on both sides, both layers from the pages the game draws them from, with every
//! thing the game keeps alive there. At an end of the stage the console's picture stands nearer that end. The title, the
//! cards, the story and the falling bonus stage keep the console's picture.

use crate::map::{self, Plan};
use crate::pieces::Pieces;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{plane_row, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const WIDTH: i32 = 320;
/// 3 while the stage itself is shown, 1 for the round's map and the stage's card, 0 while the screen is black.
const SHOWN: i32 = 0xcb0;
/// By round: the routine that moves the layers in each stage.
const MOVERS: i32 = 0x11048;
/// Those that never draw the far layer anew: it is what the plane holds, going round.
const STILL: [i32; 5] = [0x1133a, 0x11334, 0x111aa, 0x11150, 0x11240];
/// Cells of the picture that may differ from the pages: a crate that breaks, a door that opens.
const DIFFERENT: i32 = 80;
/// Frames the sides may go on after the last picture that matched.
const GRACE: u32 = 4;

#[derive(Default)]
pub struct Stage {
    layers: [Plan; 2],
    pieces: Pieces,
    /// The far layer is what the plane holds.
    still: bool,
    /// The stage's ends, in pixels of the near layer.
    ends: [i32; 2],
    /// The stage the wide size was chosen for.
    wide: Option<i32>,
    jumped: bool,
    frame: u32,
    matched: Option<u32>,
    /// The tiles already handed to the picture's bank.
    copies: u32,
}

impl Stage {
    /// Compares the cells in the console's picture with the pages.
    fn matches(&self, rom: &[u8], vdp: &Vdp) -> bool {
        let mut different = 0;
        for (p, layer) in self.layers.iter().enumerate().take(if self.still { 1 } else { 2 }) {
            if layer.width == 0 || layer.height == 0 {
                return false;
            }
            let (x0, y0) = ((layer.x + 7) >> 3, (layer.y + 7) >> 3);
            let (dx, dy) = ((layer.x + layer.scroll_x) >> 3, (layer.scroll_y - layer.y) >> 3);
            for y in y0..y0 + 27 {
                let mut held = [0; 39];
                plane_row(vdp, p, x0 - dx, y + dy, &mut held);
                for (x, cell) in (x0..).zip(held) {
                    different += i32::from(layer.entry(rom, x, y) != cell);
                }
            }
        }
        different <= DIFFERENT
    }

    /// The status display goes to the sides, and a piece the chip would wrap round gets its whole place.
    fn place_sprites(&self, m: &Machine, round: &mut Round) {
        let vram = &m.vdp.vram[..];
        let table = (i32::from(m.vdp.reg[5]) & 0x7e) << 9;
        let Margins { left, right, .. } = round.margins;
        round.sprites.fill(Place::Game);
        for n in 0..80 {
            let at = table + n as i32 * 8;
            let size = vram.u8(at + 2);
            let mut x = (vram.u16(at + 6) & 511) - 128;
            let display = self.pieces.shown.display[n];
            if display {
                if !round.asked.displays_at_edges {
                    continue;
                }
                let middle = x + ((size >> 2 & 3) + 1) * 4;
                x += match middle {
                    _ if middle < WIDTH / 3 => -left,
                    _ if middle >= WIDTH * 2 / 3 => right,
                    _ => (right - left) >> 1,
                };
            } else {
                let across = self.pieces.shown.across[n];
                if (0..512).contains(&across) {
                    continue;
                }
                x = across - 128;
            }
            let sprite = Sprite { x, y: (vram.u16(at) & 511) - 128, size, attr: vram.u16(at + 4), bank: false };
            round.sprites[n] = if display { Place::Moved(sprite) } else { Place::Round(sprite) };
        }
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        self.frame = self.frame.wrapping_add(1);
        round.extras.clear();
        if !map::same_code(m.rom) {
            return None;
        }
        if std::mem::take(&mut self.jumped) || self.wide.is_none() {
            self.pieces.forget(m.rom, m.ram);
        }
        self.layers = [0, 1].map(|p| Plan::read(m.rom, m.ram, p));
        let stage = map::stage(m.ram).filter(|_| m.ram.u8(SHOWN) & 3 != 1);
        if stage != self.wide {
            self.wide = None;
        }
        // The size is chosen once the stage's ground stands in the plane, before it lights up, and kept until the stage
        // is over.
        if let Some(stage) = stage.filter(|_| self.wide.is_none() && self.layers[0].width != 0) {
            let list = MOVERS + m.rom.u16(MOVERS + (stage >> 3) * 2);
            self.still = STILL.contains(&(list + m.rom.u16(list + (stage & 7) * 2)));
            self.ends = map::ends(m.rom, stage);
            if self.matches(m.rom, m.vdp) {
                self.wide = Some(stage);
            }
        }
        let on = self.wide.is_some() && round.asked.width > WIDTH;
        let spare = if on { round.asked.width - WIDTH } else { 0 };
        let [start, end] = self.ends;
        let left = widescreen::before(WIDTH, spare, end - start, self.layers[0].x - start);
        (self.pieces.left, self.pieces.right) = (left, spare - left);
        on.then(|| Margins { left, right: spare - left, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let reg = &m.vdp.reg;
        let play = [reg[2], reg[4], reg[11], reg[12], reg[13], reg[16]] == [0x30, 7, 3, 0x81, 0x3c, 1];
        if reg[1] & 0x40 == 0 || !play {
            return false;
        }
        for (p, (to, layer)) in round.layers.iter_mut().zip(self.layers).enumerate() {
            *to = if p == 1 && self.still {
                let v = i32::from(m.vdp.vsram[p]) & 255;
                Layer { x: 0, y: v, scroll_x: 0, scroll_y: v }
            } else {
                Layer { x: layer.x, y: layer.y, scroll_x: layer.scroll_x, scroll_y: layer.scroll_y }
            };
        }
        if self.matches(m.rom, m.vdp) {
            self.matched = Some(self.frame);
        }
        if !self.matched.is_some_and(|at| self.frame.wrapping_sub(at) <= GRACE) {
            return false;
        }
        self.place_sprites(m, round);
        // The list the game sent in this frame.
        if self.copies != self.pieces.tiles.copies {
            self.copies = self.pieces.tiles.copies;
            round.bank.tiles_mut().copy_from_slice(&self.pieces.tiles.bytes);
        }
        round.extras.clear();
        round.extras.extend_from_slice(&self.pieces.shown.sprites);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 1 && self.still {
            return plane_row(m.vdp, 1, x, y, row);
        }
        for (x, cell) in (x..).zip(row) {
            *cell = self.layers[layer].entry(m.rom, x, y);
        }
    }

    /// Black past the stage's ends.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        let [start, end] = self.ends;
        for (_, cover) in (x..).zip(row).filter(|(x, _)| x * 8 < start || x * 8 >= end) {
            *cover = BLACK;
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        if map::same_code(mem.rom()) {
            Pieces::watch(watches);
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.pieces.reached(cpu, board);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.jumped = true;
            self.matched = None;
        }
    }
}
