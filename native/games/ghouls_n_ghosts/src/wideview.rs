// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture of a stage: more of it on both sides, both layers from the game's own plan, with every thing the game
//! keeps alive there. At an end of the stage the console's picture stands nearer that end. The title, the map between the
//! stages and the story keep the console's picture.

use crate::code::{self, Code};
use crate::map::{Plan, CAMERA};
use crate::sprites::Things;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{plane_row, Layer, Line, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// What the program is doing: $C in the game itself.
const DOING: i32 = 0xf600;
/// Cells of the picture that may differ from the plan: a wall that breaks, a door that opens.
const DIFFERENT: i32 = 300;
/// The status display hides the scenery's plane in these lines of the picture: 3 rows at the top, 4 at the bottom.
const TOP: i32 = 24;
const BOTTOM: i32 = 192;
/// The first stage's storm: every fifth picture the game lays the window plane over the whole screen ($3FC), and the
/// window then holds the rain, a block of 4 x 4 cells repeated from the chip's $8000 ($3AAA). That picture has the rain
/// where the scenery behind was, and no status display. These are the chip's registers 3 and 18 for it.
const RAIN_WINDOW: u8 = 0x20;
const RAIN_DOWN: u8 = 0x1f;

#[derive(Default)]
pub struct Stage {
    plan: Plan,
    things: Things,
    wide: bool,
    /// The display is off: the whole picture has the colour of the background.
    dark: bool,
    /// This picture is one of the rain's.
    raining: bool,
    jumped: bool,
    begun: bool,
}

/// The chip is set as it is in a stage.
fn stage_picture(ram: &[u8], vdp: &Vdp) -> bool {
    let reg = &vdp.reg;
    ram.u8(DOING) & 0x1c == 0xc && reg[2] == 0x30 && reg[4] == 7 && reg[13] == 0x37 && reg[16] == 1
}

impl Stage {
    /// Whether no more cells of the console's picture differ from the plan than a stage does of itself.
    fn matches(&self, m: &Machine, code: &Code, layers: &[Layer; 2]) -> bool {
        if m.vdp.reg[11] & 7 != 0 {
            return false;
        }
        let mut different = 0;
        for (p, layer) in layers.iter().enumerate() {
            let x0 = (layer.x + 7) >> 3;
            let mut held = [0; 40];
            let held = &mut held[..(((layer.x + WIDTH) >> 3) - x0) as usize];
            for y in (layer.y + 7) >> 3..(layer.y + HEIGHT) >> 3 {
                plane_row(m.vdp, p, x0, y, held);
                for (x, &cell) in (x0..).zip(held.iter()) {
                    different += i32::from(self.plan.entry(m.rom, m.ram, code, p, x, y) != cell);
                }
            }
        }
        different <= DIFFERENT
    }

    /// The chip keeps nine bits of a place across: what stands far to one side would come out at the other.
    fn whole_places(&self, m: &Machine, round: &mut Round) {
        let vram = &m.vdp.vram[..];
        let table = (i32::from(m.vdp.reg[5]) & 0x7e) << 9;
        round.sprites.fill(Place::Game);
        for (n, &x) in self.things.shown().whole.iter().enumerate().filter(|(_, &x)| x != 0) {
            let at = table + n as i32 * 8;
            let y = (vram.u16(at) & 1023) - 128;
            round.sprites[n] = Place::Round(Sprite { x, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false });
        }
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        round.extras.clear();
        code::of(m.rom)?;
        let loaded = std::mem::take(&mut self.jumped) || !std::mem::replace(&mut self.begun, true);
        if loaded {
            self.things.forget();
        }
        self.plan.read(m.rom, m.ram);
        // The size changes only while nothing is shown. A loaded state may begin in the middle of a stage.
        if loaded || m.vdp.reg[1] & 0x40 == 0 {
            self.wide = stage_picture(m.ram, m.vdp) && self.plan.width > 0;
        }
        if !self.wide || round.asked.width <= WIDTH {
            return None;
        }
        let spare = round.asked.width - WIDTH;
        let left = widescreen::before(WIDTH, spare, self.plan.width * 8, m.ram.u16(CAMERA[1][0]));
        Some(Margins { left, right: spare - left, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let Some(code) = code::of(m.rom) else { return false };
        let reg = &m.vdp.reg;
        round.primary = 1;
        round.each_line = false;
        round.sprites.fill(Place::Game);
        self.dark = reg[1] & 0x40 == 0;
        if self.dark {
            return true;
        }
        if !stage_picture(m.ram, m.vdp) {
            return false;
        }
        // Where the layers stand, by the chip: the game's own words may be a picture ahead.
        let near = |chip: i32, own: i32| own + (((chip - own) & 1023) + 512 & 1023) - 512;
        let table = (i32::from(reg[13]) & 0x3f) << 10;
        let vram = &m.vdp.vram[..];
        let layers: [Layer; 2] = std::array::from_fn(|p| {
            let x = near(-vram.u16(table + p as i32 * 2), m.ram.u16(CAMERA[p][0]));
            let y = near(i32::from(m.vdp.vsram[p]), m.ram.u16(CAMERA[p][1]));
            Layer { x, y, scroll_x: -x, scroll_y: y }
        });
        self.plan.read_moving(m.ram);
        round.each_line = self.plan.floor.is_some();
        if !self.matches(m, code, &layers) {
            return false;
        }
        round.layers = layers;
        self.raining = reg[3] == RAIN_WINDOW && reg[18] == RAIN_DOWN;
        // The window does not scroll: its cells stand where the console's picture has them.
        if self.raining {
            round.layers[0] = Layer { x: 0, y: 0, scroll_x: vram.u16(table), scroll_y: i32::from(m.vdp.vsram[0]) };
        }
        self.whole_places(m, round);
        // The list the game sent in this frame.
        round.extras.clear();
        round.extras.extend_from_slice(&self.things.shown().extras);
        true
    }

    /// The scenery is left out where the console hides it, so that nothing in the sides stops at the picture's edge.
    fn cells(&mut self, m: &Machine, round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let Some(code) = code::of(m.rom) else { return };
        if layer == 0 {
            if self.raining {
                for (x, cell) in (x..).zip(row) {
                    *cell = m.vdp.vram.u16((i32::from(RAIN_WINDOW) << 10) + ((y & 3) * 64 + (x & 3)) * 2);
                }
                return;
            }
            let line = y * 8 + 4 - round.layers[0].y;
            if !(TOP..BOTTOM).contains(&line) {
                return;
            }
        }
        for (x, cell) in (x..).zip(row) {
            *cell = self.plan.entry(m.rom, m.ram, code, layer, x, y);
        }
    }

    /// Black past the stage's ends.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        if !self.dark {
            for (_, cover) in (x..).zip(row).filter(|(x, _)| *x < 0 || *x >= self.plan.width) {
                *cover = BLACK;
            }
        }
    }

    fn lines(&self, _m: &Machine) -> Option<u64> {
        self.dark.then_some(1)
    }

    fn line(&mut self, _m: &Machine, _round: &Round, _y: i32, line: &mut Line) {
        if self.dark {
            line.dots.fill(line.backdrop);
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        if let Some(code) = code::of(mem.rom()) {
            self.things.watch(code, mem.rom(), watches);
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.things.reached(cpu, board);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.jumped = true;
        }
    }
}
