// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture of the stages that run along one floor: the ground on both sides from the tables the game
//! keeps unpacked in work RAM, the far picture (loaded once, 512 pixels, going round) from its plane, and every enemy at
//! its true place. The other stages (the train, the water, the falls and flights) turn, tilt or redraw their layers for
//! the console's picture only, and keep it.
//!
//! From the fourth stage on a guardian's body is drawn on the far layer itself, a small picture at the layer's left end
//! that the scroll moves about. The game leaves the whole scroll in the chip's table, more than the ten bits the chip
//! takes, so the body's one true place is known and it is never shown a second time at the other side. In the fourth
//! stage the far scenery moves to the near layer for the fight: rows 4 to 19 of it, with a scroll of their own.

use crate::memory::*;
use mdengine::m68k::M68k;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{is_dark, Layer, Machine, Margins, Panel, Place, Round, Scene, Sprite, To, BLACK};

const WIDTH: i32 = 320;
/// The status bar: four rows of the window plane over the top of the picture.
const BAR_ROWS: u8 = 4;
const BAR_LINES: i32 = BAR_ROWS as i32 * 8;
/// Stages drawn from their tables from start to end, as the game counts them (from 0): the first seven.
const WIDE_STAGES: i32 = 7;
/// The far scenery of this stage does not go round: its two ends are never on the picture together.
const OPEN_ENDED: i32 = 3;
/// In the stages after it the far layer holds a guardian's body and nothing else.
const BODY_ONLY: i32 = 4;
/// The rows of the near layer above this one hold the far scenery in the fourth stage's fight.
const BAND_END: i32 = 20;
/// That stage's floor ends two cells past its last picture: its last eight cells, one length of its pattern, go on.
const FLOOR_END: i32 = 904;
/// Cells across a guardian's body, at the left end of its layer.
const BODY: i32 = 12;
const PLANE: i32 = 64;
/// Cells of the picture that may differ from the tables: the column being drawn, and a word laid over the ground.
const DIFFERENT: i32 = 60;
/// Frames in a row that may differ by more: the seventh stage's last hall is redrawn as it opens.
const GRACE: i32 = 40;
/// The game lists a thing up to this far past the picture's edges (its builder's own test), so nothing wider is true.
const FARTHEST: i32 = 96;
const CELLS: i32 = 1024;
const SPRITES: usize = 80;
/// The list of pieces in work RAM, eight bytes each.
const LIST: u32 = 0xe000;

/// The start of a new list of pieces, and the two places where a piece's place across is cut to nine bits.
const LIST_START: [i32; 6] = [0x743f, 0x41f8, 0xbe04, 0x203c, 0x0000, 0xbe0a];
const CUT: [i32; 4] = [0x0240, 0x01ff, 0x6602, 0x7001];

/// The entry of the stage's cell, or 0 above and below the layout.
fn stage_entry(ram: &[u8], x: i32, y: i32) -> i32 {
    if !(0..CELLS).contains(&x) || !(0..CELLS).contains(&y) {
        return 0;
    }
    let chunk = ram.u8(LAYOUT + (y >> 5) * 32 + (x >> 5));
    let block = ram.u8(CHUNKS + chunk * 64 + ((y >> 2) & 7) * 8 + ((x >> 2) & 7));
    ram.u16(BLOCKS + block * 32 + (y & 3) * 8 + (x & 3) * 2)
}

fn stage(ram: &[u8]) -> i32 {
    ram.u16(STAGE) >> 1
}

/// What a plane holds.
fn plane(vdp: &Vdp, layer: usize, x: i32, y: i32) -> i32 {
    let table = if layer != 0 { i32::from(vdp.reg[4] & 7) << 13 } else { i32::from(vdp.reg[2] & 0x38) << 10 };
    vdp.vram[..].u16(table + (y & 31) * 128 + (x & (PLANE - 1)) * 2)
}

/// The whole sideways scroll the game wrote for a layer on a line of the picture.
fn scroll(vdp: &Vdp, layer: usize, line: i32) -> i32 {
    let line = if vdp.reg[11] & 3 == 0 { 0 } else { line * 4 };
    vdp.vram[..].s16((i32::from(vdp.reg[13] & 0x3f) << 10) + line + layer as i32 * 2)
}

/// The place the chip's scroll shows that is nearest to the camera's.
fn near(camera: i32, scroll: i32, page: i32) -> i32 {
    camera + (((scroll - camera + page / 2) & (page - 1)) - page / 2)
}

pub struct Stage {
    known: bool,
    wide: bool,
    /// A moment was loaded: the choice of size is made again.
    stale: bool,
    /// The near layer's upper rows hold the far scenery now.
    band: bool,
    misses: i32,
    /// Each layer's place in its map at the picture's top left.
    origin: [[i32; 2]; 2],
    /// Where the code of `LIST_START` and of `CUT` stands.
    starts: Vec<u32>,
    cuts: Vec<u32>,
    /// The whole place across of each piece past nine bits, in the list being made and the one before; 0 for none.
    making: [i32; SPRITES],
    made: [i32; SPRITES],
}

impl Default for Stage {
    fn default() -> Stage {
        Stage {
            known: false,
            wide: false,
            stale: false,
            band: false,
            misses: 0,
            origin: [[0; 2]; 2],
            starts: Vec::new(),
            cuts: Vec::new(),
            making: [0; SPRITES],
            made: [0; SPRITES],
        }
    }
}

impl Stage {
    /// Where each layer stands, by the chip's own scroll.
    fn place(&mut self, ram: &[u8], vdp: &Vdp) -> [Layer; 2] {
        let ground = scroll(vdp, 0, 200);
        self.band = scroll(vdp, 0, 100) != ground;
        // A bending body has a scroll for each line: from halfway between the outermost, each line finds its own place.
        let (mut least, mut most) = (scroll(vdp, 1, 0), scroll(vdp, 1, 0));
        if vdp.reg[11] & 3 != 0 {
            for line in (0..224).step_by(2) {
                let value = scroll(vdp, 1, line);
                (least, most) = (least.min(value), most.max(value));
            }
        }
        let far = (least + most) >> 1;
        let [down, far_down] = [0, 1].map(|layer| i32::from(vdp.vsram[layer]) & 0x3ff);
        self.origin = [[near(ram.u16(CAMERA_X), -ground, 512), near(ram.s16(CAMERA_Y), down, 256)], [-far, far_down & 255]];
        let [[x, y], [far_x, far_y]] = self.origin;
        [
            Layer { x, y, scroll_x: ground & 0x3ff, scroll_y: down },
            Layer { x: far_x, y: far_y, scroll_x: far & 0x3ff, scroll_y: far_down },
        ]
    }

    /// The chip shows the stage as expected (forty cells, planes of 64 by 32, no scroll by columns), and the ground on the
    /// picture is what the tables say.
    fn matches(&self, m: &Machine) -> bool {
        let reg = &m.vdp.reg;
        if reg[1] & 0x40 == 0 || reg[12] & 0x81 != 0x81 || reg[11] & 4 != 0 || reg[16] != 1 {
            return false;
        }
        let [x0, y0] = self.origin[0];
        let top = if self.band { BAND_END } else { (y0 + BAR_LINES + 7) >> 3 };
        let mut bad = 0;
        for y in top..(y0 + 224) >> 3 {
            for x in (x0 + 7) >> 3..(x0 + WIDTH) >> 3 {
                if stage_entry(m.ram, x, y) != plane(m.vdp, 0, x, y) {
                    bad += 1;
                    if bad > DIFFERENT {
                        return false;
                    }
                }
            }
        }
        true
    }

    /// Scenery with two ends: while neither is on the console's picture, it goes on past them as its own reflection.
    fn far(&self, vdp: &Vdp, layer: usize, x: i32, y: i32) -> i32 {
        let from = (-scroll(vdp, layer, if layer != 0 { 0 } else { 100 }) & 511) >> 3;
        if from + WIDTH / 8 > PLANE {
            return plane(vdp, layer, x, y);
        }
        let middle = from + WIDTH / 16;
        let at = middle + (((x - middle) & (PLANE - 1)) + PLANE / 2 & (PLANE - 1)) - PLANE / 2;
        match at {
            0.. if at < PLANE => plane(vdp, layer, at, y),
            _ => plane(vdp, layer, if at < 0 { -1 - at } else { 2 * PLANE - 1 - at }, y) ^ 0x0800,
        }
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !self.known {
            return None;
        }
        round.layers = self.place(m.ram, m.vdp);
        round.parked = Some(0);
        // The size changes only while nothing is shown. A loaded state may begin in the middle of a stage.
        let loaded = std::mem::take(&mut self.stale);
        let dark = is_dark(m.vdp);
        if loaded || dark {
            self.misses = 0;
            let played = m.ram.u16(SCENE) == STAGE_PLAY && stage(m.ram) < WIDE_STAGES;
            self.wide = played && (dark || self.matches(m));
        }
        let spare = round.asked.width - WIDTH;
        let wide = self.wide && spare > 0;
        // The bar stays whole, on a strip as wide as the picture: what lies behind it is not the stage.
        let bar = Panel { lines: BAR_LINES, bottom: false, to: To::Across };
        round.panel = (wide && m.vdp.reg[18] == BAR_ROWS).then_some(bar);
        wide.then(|| {
            let room = spare.min(FARTHEST * 2);
            // At a stage's start all the room lies ahead.
            let left = self.origin[0][0].min(room >> 1).max(0);
            Margins { left, right: room - left, top: 0, bottom: 0 }
        })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.layers = self.place(m.ram, m.vdp);
        self.misses = if self.matches(m) { 0 } else { self.misses + 1 };
        if self.misses > GRACE {
            return false;
        }
        let vram = &m.vdp.vram[..];
        let table = i32::from(m.vdp.reg[5] & 0x7e) << 9;
        for (n, place) in round.sprites.iter_mut().enumerate() {
            let at = table + n as i32 * 8;
            let held = vram.u16(at + 6) & 511;
            // The chip has the list before the one being made, or that one when the game is quick.
            let across = [self.made[n], self.making[n]].into_iter().find(|&x| x != 0 && (x & 511).max(1) == held);
            *place = across.map_or(Place::Game, |x| {
                let y = (vram.u16(at) & 511) - 128;
                Place::Round(Sprite { x: x - 128, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false })
            });
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let stage = stage(m.ram);
        let body = |x: i32, end: i32| if (0..end).contains(&x) { plane(m.vdp, 1, x, y) } else { 0 };
        for (mut x, cell) in (x..).zip(row) {
            *cell = if layer == 0 {
                if self.band && y < BAND_END {
                    self.far(m.vdp, 0, x, y)
                } else {
                    if x >= FLOOR_END && y >= BAND_END && stage == OPEN_ENDED {
                        x = FLOOR_END - 8 + (x & 7);
                    }
                    stage_entry(m.ram, x, y)
                }
            } else if self.band {
                body(x, BODY)
            } else if stage >= BODY_ONLY {
                body(x, if m.ram.u16(BOSS_HEALTH) != 0 { PLANE } else { 0 })
            } else if stage == OPEN_ENDED {
                self.far(m.vdp, 1, x, y)
            } else {
                plane(m.vdp, 1, x, y)
            };
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if !(0..CELLS).contains(&x) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Stage::default();
        let rom = mem.rom();
        self.known = known_code(rom);
        if !self.known {
            return;
        }
        let stands = |code| find(rom, code, 0x2000, 0x2800).map(|at| at as u32).collect::<Vec<_>>();
        (self.starts, self.cuts) = (stands(&LIST_START), stands(&CUT));
        self.starts.iter().chain(&self.cuts).for_each(|&at| watches.code(at));
    }

    fn reached(&mut self, cpu: &M68k, _board: &Board) {
        if self.starts.contains(&cpu.pc) {
            self.made = std::mem::replace(&mut self.making, [0; SPRITES]);
        } else if self.cuts.contains(&cpu.pc) {
            // D0 is the place across, A3 the piece's entry in the list.
            let across = i32::from(cpu.r[0] as i16);
            let index = ((cpu.r[11] & 0xffff).wrapping_sub(LIST) >> 3) as usize;
            if across > 511 && index < SPRITES {
                self.making[index] = across;
            }
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.stale = true;
        }
    }
}
