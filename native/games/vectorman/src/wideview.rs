// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture of a day: the two layouts drawn around the console's picture, the pieces the game leaves
//! out, and the two rules of the status bar taken to the edges. Titles, stories and bonus rounds stay as they are.

use crate::facts::DAY;
use crate::far::{Far, CLOSE, DRAW};
use crate::map::{Layer, BLANK, FIELD, LAYERS};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{Line, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

/// The low word of the pointer to the layer the player is on ($BE5C).
const PLAYER_LAYER: i32 = 0xbe5e;
const SCROLL: i32 = 0x4000;
const SPRITES: i32 = 0x4800;
/// The tile word of the black strip the game lays over its left seam ($66FA0).
const SEAM: i32 = 0xe7f0;
/// Cells of the picture that may differ from the layouts: a floor being knocked about, a column on its way.
const DIFFERENT: i32 = 160;

/// The sea: beams of light under water. The game picks columns by lot and turns over the priority bit of 16 rows from
/// here ($28792).
const SEA: i32 = 2;
const BEAMS_TOP: i32 = 28;
const BEAMS: i32 = 16;
const BEAM_COLUMNS: i32 = 34;
/// The floor of lights: a turning arm on plane A, always whole in the console's picture, and squares changed on plane B
/// only.
const LIGHTS: i32 = 10;
/// The rails: plane A is the enemy alone, over land that goes round.
const RAILS: i32 = 1;
/// The tower of wind, one picture and a half wide, in front of clouds that go round.
const WIND: i32 = 15;

#[derive(Default)]
pub struct Day {
    far: Far,
    layers: [Layer; 2],
    day: i32,
    primary: usize,
    /// The size changes only while the screen is off.
    wide: bool,
}

/// The chip is set up as every day has it.
fn shown(vdp: &Vdp) -> bool {
    let reg = &vdp.reg;
    reg[1] & 0x40 != 0 && reg[12] & 0x81 == 0x81 && reg[2] == 0 && reg[4] == 1 && reg[13] == 0x10 && reg[18] == 0x97
}

fn plane(vdp: &Vdp, layer: usize, x: i32, y: i32) -> i32 {
    let rows = if vdp.reg[16] & 0x10 != 0 { 63 } else { 31 };
    vdp.vram[..].u16(layer as i32 * 0x2000 + (y & rows) * 128 + (x & 63) * 2)
}

impl Day {
    fn read(&mut self, m: &Machine) -> bool {
        self.day = m.ram.u8(DAY);
        self.primary = usize::from(m.ram.u16(PLAYER_LAYER) == LAYERS[1]);
        let rows = if m.vdp.reg[16] & 0x10 != 0 { 64 } else { 32 };
        for (layer, at) in self.layers.iter_mut().zip(LAYERS) {
            let Some(read) = Layer::read(m.rom, m.ram, at, rows) else { return false };
            *layer = read;
        }
        true
    }

    fn entry(&self, m: &Machine, layer: usize, x: i32, y: i32) -> i32 {
        self.layers[layer].entry(m.rom, m.ram, x, y)
    }

    /// The first day is shown mirrored before its beginning.
    fn mirrors(&self, layer: usize) -> bool {
        self.day == 0 && layer == self.primary && !self.layers[layer].endless
    }

    fn tile(&self, m: &Machine, layer: usize, x: i32, y: i32) -> i32 {
        let map = &self.layers[layer];
        let end = map.width * 4;
        if x < 0 || x >= end {
            let mirrored = if x < 0 { -1 - x } else { 2 * end - 1 - x };
            // Nothing there, but the edge's priority goes on: it lights the land behind.
            if layer == 0 && self.day == RAILS {
                return BLANK | self.entry(m, 0, if x < 0 { 0 } else { end - 1 }, y) & 0x8000;
            }
            if x < 0 && self.mirrors(layer) {
                let (x, turn) = widescreen::mirrored(x, 0);
                return self.tile(m, layer, x, y) ^ turn;
            }
            // The wind, and a far view of one or two pictures that moves slower than the level, end too soon for a
            // wider picture: they go on as their own reflection.
            if if layer == self.primary { self.day == WIND } else { !map.repeats() && map.width <= 32 } {
                return map.direct(m.rom, m.ram, mirrored, map.row_of(y)) ^ 0x800;
            }
        }
        let entry = self.entry(m, layer, x, y);
        if self.day == SEA && layer == 0 && (BEAMS_TOP..BEAMS_TOP + BEAMS).contains(&y) {
            return self.beam(m, entry, x, y);
        }
        if self.day == LIGHTS {
            if layer == 0 {
                return BLANK;
            }
            let shown = plane(m.vdp, layer, x, y);
            let near = shown == self.entry(m, layer, x, y - 32) || shown == self.entry(m, layer, x, y + 32);
            return if near { entry } else { shown };
        }
        // A plane that is filled once and then streamed by whole columns still holds rows from further down where
        // nothing has been streamed yet.
        if map.columns_only && y >= 32 {
            let lower = map.direct(m.rom, m.ram, x, y);
            if lower != entry && plane(m.vdp, layer, x, y) == lower {
                return lower;
            }
        }
        entry
    }

    /// The light beams go on at the sides: behind the player as they were left, elsewhere as the same columns of the
    /// picture.
    fn beam(&self, m: &Machine, entry: i32, x: i32, y: i32) -> i32 {
        let first = (self.layers[0].camera_x + 32) >> 3;
        if x < first + BEAM_COLUMNS {
            let shown = plane(m.vdp, 0, x, y);
            if (shown ^ entry) & 0x7ffc == 0 {
                return shown;
            }
        }
        let from = first + (x - first).rem_euclid(BEAM_COLUMNS);
        entry ^ (plane(m.vdp, 0, from, y) ^ self.entry(m, 0, from, y)) & 0x8000
    }

    /// Compares the cells in the console's picture with the layouts, on one line in eight.
    fn matches(&self, m: &Machine) -> bool {
        let vdp = m.vdp;
        let tall = if vdp.reg[16] & 0x10 != 0 { 256 } else { 128 };
        let mut bad = 0;
        for (i, layer) in self.layers.iter().enumerate() {
            for y in (4..FIELD).step_by(8) {
                let line = if vdp.reg[11] & 3 != 0 { y * 4 } else { 0 };
                let h = vdp.vram[..].u16(SCROLL + i as i32 * 2 + line);
                let x0 = layer.camera_x + (((-h - layer.camera_x + 256) & 511) - 256);
                for x in (0..320).step_by(8) {
                    let column = if vdp.reg[11] & 4 != 0 { (x >> 4) * 2 } else { 0 };
                    let v = vdp.vsram[column as usize + i] as i32;
                    let cy = (layer.camera_y + (((v - layer.camera_y + tall) & (tall * 2 - 1)) - tall) + y) >> 3;
                    let cx = (x0 + x) >> 3;
                    // Past an end the chip shows the plane's other end.
                    if (i == 0 && self.day == LIGHTS) || cx < 0 || (cx >= layer.width * 4 && !layer.endless) {
                        continue;
                    }
                    if self.tile(m, i, cx, cy) != plane(vdp, i, cx, cy) {
                        bad += 1;
                        if bad > DIFFERENT {
                            return false;
                        }
                    }
                }
            }
        }
        true
    }

    /// The black sprites over the left seam go, and the columns under them are drawn. Every other sprite small enough
    /// to lie there is named, so that it still shows.
    fn sprites(&self, vdp: &Vdp, round: &mut Round) {
        let vram = &vdp.vram[..];
        round.sprites = [Place::Game; 80];
        round.hidden_left = 0;
        let mut i = 0;
        for _ in 0..80 {
            let at = SPRITES + i * 8;
            let (x, attr) = (vram.u16(at + 6), vram.u16(at + 4));
            if attr == SEAM && x == 0x80 {
                round.hidden_left = 16;
            } else if round.hidden_left > 0 || x >= 0x400 {
                // The cart on the rails has one piece whose place still holds the layout's start, $400: the chip drops
                // that part, and so does this.
                let y = (vram.u16(at) & 511) - 128;
                let s = Sprite { x: (x & 511) - 128, y, size: vram.u8(at + 2), attr, bank: false };
                round.sprites[i as usize] = if x >= 0x400 { Place::Moved(s) } else { Place::Round(s) };
            }
            i = vram.u8(at + 3) & 127;
            if i == 0 || i >= 80 {
                break;
            }
        }
    }
}

impl Scene for Day {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let off = m.vdp.reg[1] & 0x40 == 0;
        let tall = m.vdp.reg[18] == 0x97;
        if m.ram.u8(DAY) < 16 {
            // A loaded state may begin in the middle of a day.
            self.wide |= tall && (off || (shown(m.vdp) && self.read(m) && self.matches(m)));
        } else {
            self.wide &= !off && tall;
        }
        let extra = if self.wide { (round.asked.width - 320).max(0) } else { 0 };
        (self.far.left, self.far.right) = (extra >> 1, extra - (extra >> 1));
        round.column_scroll = true;
        round.parked = Some(0);
        if extra == 0 {
            round.extras.clear();
            return None;
        }
        if self.far.step(m.ram) {
            round.extras.clear();
            round.extras.extend_from_slice(self.far.sprites());
            let tiles = self.far.tiles();
            round.bank.tiles_mut()[..tiles.len()].copy_from_slice(tiles);
        }
        Some(Margins { left: self.far.left, right: self.far.right, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !shown(m.vdp) || !self.read(m) || !self.matches(m) {
            return false;
        }
        self.sprites(m.vdp, round);
        round.layers = self.layers.map(|l| widescreen::Layer::at(l.camera_x, l.camera_y));
        round.primary = self.primary;
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = self.tile(m, layer, x, y);
        }
    }

    /// Black past the ends of the layout the player is on.
    fn cover(&mut self, _m: &Machine, round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        let layer = &self.layers[round.primary];
        if layer.endless || self.day == RAILS || self.day == WIND {
            return;
        }
        for (x, cell) in (x..).zip(row) {
            if x >= layer.width * 4 || (x < 0 && !self.mirrors(round.primary)) {
                *cell = BLACK;
            }
        }
    }

    fn lines(&self, _m: &Machine) -> Option<u64> {
        Some(0)
    }

    /// Beside the status bar its two rules go on to the picture's edges.
    fn line(&mut self, _m: &Machine, round: &Round, y: i32, line: &mut Line) {
        if y < FIELD {
            return;
        }
        let left = round.margins.left as usize;
        let end = line.dots[left + 319];
        line.dots[..left + round.hidden_left as usize].fill(end);
        line.dots[left + 320..].fill(end);
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        if self.far.power_on(mem.rom()) {
            watches.code(DRAW);
            watches.code(CLOSE);
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        if self.far.left + self.far.right == 0 {
            return;
        }
        if cpu.pc == DRAW {
            self.far.ask(board.mem.rom(), &board.mem.ram, cpu.r[15]);
        } else {
            self.far.sift(&board.mem.ram[..]);
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.far.forget();
        }
    }
}
