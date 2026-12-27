// SPDX-License-Identifier: GPL-3.0-only
//! Theme Park's widescreen: the park drawn past the console's sides, plane B's ground with its fixed shear and plane A's
//! buildings upright. The bottom lines beside the picture, under the icon strip, stay black.

use crate::objects::{self, Buildings};
use crate::park::{camera, in_park, Point, PLOT, SIDE};
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::{game::Watches, state::Stream};
use shared::Bytes;
use widescreen::{is_dark, Grow, Layer, Machine, Margins, Round, Scene, Sprite, BLACK};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// The cell rows above the icon strip.
const PARK_ROWS: i32 = 25;
/// The plot's squares in work RAM.
const PLOT_BYTES: usize = (SIDE * SIDE * 4) as usize;
/// The ground painter, at $3396, and the sprite upload, at $53B2.
const PAINT: u32 = 0x3396;
const UPLOAD: u32 = 0x53b2;

fn plot(ram: &[u8]) -> &[u8] {
    &ram[PLOT as usize..][..PLOT_BYTES]
}

/// Plane B's entry at tile `x`, `y` of the park, from the plot (`$3396`..`$3500` and `$3EE6`..`$3F80`). Each square
/// holds a stamp of 3 by 2 tiles; the two rows past the plot are a fixed fill.
pub fn ground(plot: &[u8], rom: &[u8], x: i32, y: i32) -> i32 {
    let (col, row) = (x.div_euclid(3), y >> 1);
    let sub = x - col * 3 + 3 * (y & 1);
    let code = if row >= 46 {
        241
    } else if !(0..SIDE).contains(&col) || row < 0 {
        match row {
            44 => 237,
            45 => 239,
            _ => 0,
        }
    } else {
        let a = 4 * (SIDE * row + col);
        let edges = plot.u8(a + 3);
        if sub < 3 && edges & [4, 1, 2][sub as usize] != 0 {
            242
        } else if edges & 32 != 0 {
            54 + (((edges >> 6) + 1) & 3)
        } else {
            plot.u8(a + 2)
        }
    };
    if code >= 243 {
        return 0;
    }
    (rom.u16(0x71194 + code * 12 + sub * 2) + 0x43e) & 0xffff
}

/// The chip is set up as the park sets it: plane B sheared by lines, plane A straight.
pub fn layout(m: &Machine) -> bool {
    let (reg, vram) = (&m.vdp.reg, &m.vdp.vram[..]);
    m.ram.u16(crate::park::SCREEN) == 0
        && in_park(m.ram)
        && (reg[2], reg[4], reg[5], reg[11], reg[12], reg[13], reg[16]) == (0x30, 7, 0x78, 3, 0x81, 0x3d, 1)
        && m.vdp.vsram[..2] == [0, 0]
        && vram.u16(0xf402) == 0xff98
        && vram.u16(0xf602) == 0xffd8
}

/// Whether plane B shows the park at camera `at`, whole cells compared with the half pixel of shear on each line. The
/// menu may have replaced cells in the middle of the plane, and at the first line a busy transfer may have replaced only
/// the first part of the plane: then all the rest must be as camera `old` had it.
fn matches(m: &Machine, at: Point, terrain: &[u8], old: Option<Point>) -> bool {
    let vram = &m.vdp.vram[..];
    let expected = |p: Point, i: i32, j: i32| ground(terrain, m.rom, (p.x - 8) * 3 + i, (p.y - 6) * 2 + j);
    let mut suffix = false;
    for j in 0..PARK_ROWS {
        let shift = 104 - 4 * j;
        for i in (shift + 7) >> 3..(SCREEN_WIDTH + shift) >> 3 {
            // A path tool previews its next square of 3 by 2 tiles right under the pointer.
            if (24..27).contains(&i) && (12..14).contains(&j) {
                continue;
            }
            let actual = vram.u16(0xe000 + 128 * j + 2 * i);
            if m.ram.u8(0xcda4) != 0 && actual == 0xe7fc {
                continue;
            }
            // A square can change to ground $6C..$6E before the game next streams it: a plain grass stamp there
            // still counts.
            let (col, row) = (i / 3 + at.x - 8, at.y - 6 + (j >> 1));
            if (0..SIDE).contains(&col)
                && (0..46).contains(&row)
                && (108..=110).contains(&terrain.u8(4 * (SIDE * row + col) + 2))
                && actual == 0x43e + i % 3 + 3 * (j & 1)
            {
                continue;
            }
            if !suffix && expected(at, i, j) == actual {
                continue;
            }
            if old.is_none_or(|old| expected(old, i, j) != actual) {
                return false;
            }
            suffix = true;
        }
    }
    true
}

#[derive(Default)]
pub struct Park {
    grow: Grow,
    /// The camera of the last sprite upload, and of the one before.
    shown: Option<Point>,
    previous: Option<Point>,
    /// The plot as the ground painter last saw it (`pending`), and as of the upload that followed (`painted`): the game
    /// changes a square before it paints it again.
    pending: Vec<u8>,
    painted: Vec<u8>,
    fresh: bool,
    /// The ground is taken from `painted` rather than from work RAM.
    use_painted: bool,
    sprites: Vec<Sprite>,
    buildings: Buildings,
}

impl Park {
    /// What was recorded belongs to other transfers than the ones now under way.
    fn forget(&mut self) {
        (self.shown, self.previous, self.fresh, self.use_painted) = (None, None, false, false);
        self.sprites.clear();
    }
}

impl Scene for Park {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let want = round.asked.width > SCREEN_WIDTH && layout(m);
        if !want {
            self.forget();
        }
        if !self.grow.step(want, is_dark(m.vdp), || true) {
            return None;
        }
        // The game defines the shear only for its own lines.
        let margins = Margins { top: 0, bottom: 0, ..round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT) };
        // Plane A stays where it is on the screen; plane B takes its place from the camera in `ready`.
        round.layers[0] = Layer::at(0, 0);
        round.each_line = true;
        Some(margins)
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !layout(m) || is_dark(m.vdp) {
            return false;
        }
        // The camera changes several frames before the new plane arrives.
        let current = camera(m.ram);
        let painted = self.use_painted.then_some(&self.painted[..]);
        let terrain = painted.unwrap_or_else(|| plot(m.ram));
        let shown = self.shown.unwrap_or(current);
        // On a busy pass the transfer of plane B and the sprite upload can straddle the first line.
        let at = if let Some(at) = [Some(shown), Some(current), self.previous].into_iter().flatten().find(|&p| matches(m, p, terrain, None)) {
            at
        } else if matches(m, current, plot(m.ram), Some(shown)) {
            self.use_painted = false;
            current
        } else {
            return false;
        };
        round.layers[1] = Layer { x: (at.x - 8) * 24, y: (at.y - 6) * 16, scroll_x: 0, scroll_y: 0 };
        round.extras.clone_from(&self.sprites);
        self.buildings.draw(m.ram, m.rom, at, &mut round.bank);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let painted = self.use_painted.then_some(&self.painted[..]);
        let terrain = painted.unwrap_or_else(|| plot(m.ram));
        for (x, cell) in (x..).zip(row) {
            *cell = if layer == 0 { self.buildings.read(x, y) } else { ground(terrain, m.rom, x, y) };
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, _x: i32, y: i32, row: &mut [u8]) {
        if !(0..PARK_ROWS).contains(&y) {
            row.fill(BLACK);
        }
    }

    fn power_on(&mut self, _mem: &Mem, watches: &mut Watches) {
        watches.code(PAINT);
        watches.code(UPLOAD);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        let m = Machine::new(&board.mem, &board.vdp);
        if !layout(&m) {
            return;
        }
        if cpu.pc == PAINT {
            self.pending.clear();
            self.pending.extend_from_slice(plot(m.ram));
            self.fresh = true;
        } else {
            self.previous = self.shown;
            self.shown = Some(camera(m.ram));
            if self.fresh {
                std::mem::swap(&mut self.painted, &mut self.pending);
                (self.use_painted, self.fresh) = (true, false);
            }
            if self.grow.on {
                objects::sprites(m.ram, m.rom, camera(m.ram), &mut self.sprites);
            }
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.forget();
        }
    }
}
