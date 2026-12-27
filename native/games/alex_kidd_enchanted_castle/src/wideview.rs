// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen of a stage: more of it on both sides, both layers from the plans the game draws them from, with every
//! thing the game keeps alive there. At an end of the stage the console's picture stands nearer that end, so that the
//! whole width shows the stage. The stages that go from room to room, the gambling houses and the menus keep the
//! console's picture.

use crate::map::{doing, same_code, Stage as Plans, CAMERA_Y, SCROLLS};
use crate::sprites::{Pieces, WATCHED};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// A stage, a stage played by the machine before the title, and the way back to a stage from a match or the items, all in
/// the dark.
const STAGES: [i32; 3] = [2, 3, 6];
/// Cells of the two planes that may differ from the plans: a box of talk stands over the ground.
const DIFFERENT: usize = 420;

#[derive(Default)]
pub struct Stage {
    /// The cartridge holds the code the addresses are of.
    known: bool,
    plans: Plans,
    pieces: Pieces,
    wide: bool,
    /// The picture began with the display off.
    dark: bool,
    /// Play has gone on from the last frame: no other moment was loaded.
    running: bool,
}

impl Stage {
    /// Compares both planes with the plans over the console's picture. The layers stand where the chip has them: the
    /// game's own words may be a picture ahead.
    fn matches(&self, m: &Machine) -> bool {
        let reg = &m.vdp.reg;
        if reg[12] & 0x81 != 0x81 || reg[16] != 0x11 || reg[11] & 7 != 0 || reg[2] != 0x30 {
            return false;
        }
        let near = |chip: i32, own: i32| own + ((((chip - own) & 1023) + 512) & 1023) - 512;
        let table = (i32::from(reg[13]) & 0x3f) << 10;
        let mut differed = 0;
        for (plane, &scroll) in SCROLLS.iter().enumerate() {
            let across = near(m.vdp.vram[..].u16(table + plane as i32 * 2), m.ram.u16(scroll));
            let down = near(i32::from(m.vdp.vsram[plane]), m.ram.u16(CAMERA_Y));
            let ox = self.plans.from - across;
            for y in (down + 7) >> 3..(down + HEIGHT) >> 3 {
                for x in (ox + 7) >> 3..(ox + WIDTH) >> 3 {
                    let shown = widescreen::plane_cell(m.vdp, plane, (x * 8 - ox - across) >> 3, y);
                    differed += usize::from(shown != self.entry(m, plane, x, y));
                }
            }
        }
        differed <= DIFFERENT
    }

    fn entry(&self, m: &Machine, plane: usize, x: i32, y: i32) -> i32 {
        // The far layer moves a little slower, so that the stage's first cells stand a few pixels before its own: it
        // goes on there as its reflection.
        if x < 0 && plane == 1 {
            self.plans.entry(m.rom, m.ram, 1, -1 - x, y) ^ 0x800
        } else {
            self.plans.entry(m.rom, m.ram, plane, x, y)
        }
    }

    /// The chip keeps nine bits of a place across: what stands far to the right would come out at the far left.
    fn place_sprites(&self, m: &Machine, round: &mut Round) {
        let vram = &m.vdp.vram[..];
        let table = (i32::from(m.vdp.reg[5]) & 0x7e) << 9;
        for (n, place) in round.sprites.iter_mut().enumerate() {
            let at = table + n as i32 * 8;
            let across = vram.u16(at + 6);
            let far = (512..1024).contains(&across);
            let y = (vram.u16(at) & 511) - 128;
            let sprite = Sprite { x: across - 128, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false };
            *place = if far { Place::Round(sprite) } else { Place::Game };
        }
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !self.known {
            return None;
        }
        let running = std::mem::replace(&mut self.running, true);
        if !running {
            self.pieces.forget();
        }
        self.plans = Plans::read(m.rom, m.ram);
        // The size changes only while nothing is shown. A loaded state may begin in the middle of a stage.
        if !running || m.vdp.reg[1] & 0x40 == 0 {
            self.wide = STAGES.contains(&doing(m.ram)) && self.plans.width > 0 && !self.plans.rooms;
        }
        if !self.wide || round.asked.width <= WIDTH {
            return None;
        }
        let y = m.ram.u16(CAMERA_Y);
        round.layers = SCROLLS.map(|at| {
            let scroll = m.ram.u16(at);
            Layer { x: self.plans.from - scroll, y, scroll_x: scroll, scroll_y: y }
        });
        let spare = round.asked.width - WIDTH;
        let left = widescreen::before(WIDTH, spare, self.plans.width * 8, self.plans.from - m.ram.u16(SCROLLS[0]));
        Some(Margins { left, right: spare - left, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        self.dark = m.vdp.reg[1] & 0x40 == 0;
        round.extras.clear();
        round.sprites.fill(Place::Game);
        if self.dark {
            return true;
        }
        if !self.matches(m) {
            return false;
        }
        self.place_sprites(m, round);
        round.extras.extend_from_slice(&self.pieces.shown);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = if self.dark { 0 } else { self.entry(m, layer, x, y) };
        }
    }

    /// Black past the stage's ends.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if !self.dark && !(0..self.plans.width).contains(&x) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Stage { known: same_code(mem.rom()), ..Stage::default() };
        if self.known {
            WATCHED.iter().for_each(|&at| watches.code(at));
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.pieces.reached(cpu, board.mem.rom(), &board.mem.ram[..]);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.running = false;
        }
    }
}
