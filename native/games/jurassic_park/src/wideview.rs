// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen for a level: more of it on all sides, both layers from the maps the game keeps whole in work RAM, and every
//! thing that is there. Near an end of the level the console's picture stands nearer that end, so that the whole width
//! shows the level. The status display goes to the corner. The title, the story and the island keep the console's picture.

use crate::level::Layer;
use crate::memory::*;
use crate::things::{Things, LISTED, SENT};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{Layer as Placed, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// Cells of the picture that may differ from the maps, of some 2,100 compared.
const DIFFERENT: i32 = 40;
/// Frames the sides may go on after the last picture that matched.
const GRACE: u32 = 8;
/// In the first level the way goes down past the map's last row and in again at its first.
const GOES_ROUND: i32 = 0;
/// Pixels the console's picture may move inside the bigger one from frame to frame.
const STEP: i32 = 3;
/// The sprite table in video memory, and the horizontal scroll table.
const TABLE: i32 = 0x4800;
const SCROLLS: i32 = 0x4000;
/// The status display: the weapon, its number and three bars, all at one place across.
const DISPLAY_PIECES: i32 = 5;
const DISPLAY_X: i32 = 128 + 8;

/// A layer in one direction: its length, and where the console's picture is in it, in pixels.
#[derive(Clone, Copy)]
pub struct Run {
    pub length: i32,
    pub at: i32,
}

/// Pixels before the console's picture of `screen`, with `spare` more to show in all: half of them, but the picture stays
/// inside the near layer, and inside the far one where that can be.
pub fn before(spare: i32, screen: i32, near: Run, far: Run) -> i32 {
    let view = screen + spare;
    let within = |n: i32| n.min(spare).max(0);
    if near.length <= view {
        return within(((view - near.length) >> 1) + near.at);
    }
    let least = |run: Run| within(run.at + view - run.length);
    let mut left = spare >> 1;
    // The far layer moves at half the speed or so: at a level's start it has less to show before it than the near one.
    let enough = far.length >= view && far.at >= 0;
    if enough && least(far) <= far.at {
        left = left.max(least(far));
    }
    if enough {
        left = left.min(far.at);
    }
    within(near.at.min(left).max(least(near)))
}

fn toward(from: i32, to: i32) -> i32 {
    if (to - from).abs() <= STEP { to } else { from + (to - from).signum() * STEP }
}

/// The chip counts scrolls up to 1,024.
fn step(v: i32) -> i32 {
    ((v + 512) & 1023) - 512
}

#[derive(Default)]
pub struct Level {
    layers: [Layer; 2],
    things: Things,
    /// The margins the things are listed for.
    margins: Margins,
    level: Option<i32>,
    /// Frames since the last picture that matched the maps.
    unmatched: Option<u32>,
    jumped: bool,
    /// The cartridge's code is the one the addresses are of.
    known: bool,
}

impl Level {
    /// Whether the cells in the console's picture are those of the maps.
    fn matches(&self, m: &Machine) -> bool {
        let vram = &m.vdp.vram[..];
        let mut differed = 0;
        for (p, layer) in self.layers.iter().enumerate() {
            if layer.width == 0 {
                return false;
            }
            // What the chip shows now, which can be a step behind the camera.
            let x = layer.x - step(layer.x + vram.u16(SCROLLS + p as i32 * 2));
            let y = layer.y - step(layer.y - m.vdp.vsram[p] as i32);
            for cy in (y + 7) >> 3..((y + 7) >> 3) + 27 {
                for cx in (x + 7) >> 3..((x + 7) >> 3) + 39 {
                    let held = vram.u16(layer.plane + ((cy & 31) * 64 + (cx & 63)) * 2);
                    differed += i32::from(layer.entry(m.ram, cx, cy) != held);
                }
            }
        }
        differed <= DIFFERENT
    }

    /// The status display goes to the corner, and a piece the chip would wrap round gets its whole place.
    fn place_sprites(&self, m: &Machine, round: &mut Round) {
        let vram = &m.vdp.vram[..];
        round.sprites.fill(Place::Game);
        for n in 0..80 {
            let at = TABLE + n * 8;
            // The game lists the display before everything else.
            let display = round.asked.displays_at_edges && n < DISPLAY_PIECES && vram.s16(at + 6) == DISPLAY_X;
            let (mut x, mut y) = (vram.s16(at + 6), vram.u16(at) & 511);
            if display {
                x -= round.margins.left;
                y -= round.margins.top;
            } else if (0..512).contains(&x) {
                continue;
            }
            let s = Sprite { x: x - 128, y: y - 128, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false };
            round.sprites[n as usize] = if display { Place::Moved(s) } else { Place::Round(s) };
        }
    }
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        self.known = shift(m.rom).is_some();
        self.layers = [Layer::read(m.ram, 0), Layer::read(m.ram, 1)];
        let [near, far] = self.layers;
        let on = self.known && in_level(m.ram) && near.width > 0 && round.asked.beyond(WIDTH, HEIGHT);
        round.extras.clear();
        self.unmatched = self.unmatched.map(|n| n + 1);
        if !on {
            (self.level, self.margins) = (None, Margins::default());
            return None;
        }
        let across = (round.asked.width - WIDTH).max(0);
        let down = (round.asked.height - HEIGHT).max(0);
        let run = |length: i32, at: i32| Run { length: length * 8, at };
        let left = before(across, WIDTH, run(near.width, near.x), run(far.width, far.x));
        let level = m.ram.u8(LEVEL);
        let goes_round = level == GOES_ROUND && near.y > near.height * 8 - HEIGHT;
        let top = if goes_round { down >> 1 } else { before(down, HEIGHT, run(near.height, near.y), run(far.height, far.y)) };
        let jumped = std::mem::take(&mut self.jumped) || self.level != Some(level);
        self.level = Some(level);
        let [left, top] = if jumped { [left, top] } else { [toward(self.margins.left, left), toward(self.margins.top, top)] };
        self.margins = Margins { left, right: across - left, top, bottom: down - top };
        if jumped {
            self.unmatched = None;
            self.things.forget(m.rom, m.ram, self.margins);
        }
        Some(self.margins)
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let reg = &m.vdp.reg;
        let laid_out = [reg[2], reg[4], reg[11], reg[12], reg[13], reg[16]] == [0, 1, 0, 0x81, 0x10, 1];
        if !in_level(m.ram) || reg[1] & 0x40 == 0 || !laid_out {
            round.sprites.fill(Place::Game);
            return false;
        }
        self.layers = [Layer::read(m.ram, 0), Layer::read(m.ram, 1)];
        for (placed, layer) in round.layers.iter_mut().zip(self.layers) {
            *placed = Placed::at(layer.x, layer.y);
        }
        if self.matches(m) {
            self.unmatched = Some(0);
        } else if self.unmatched.is_none_or(|n| n > GRACE) {
            return false;
        }
        self.place_sprites(m, round);
        self.things.show(m.rom, &mut round.bank, &mut round.extras);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = self.layers[layer].entry(m.ram, x, y);
        }
    }

    /// Black past the level's ends.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let near = self.layers[0];
        let past = self.level != Some(GOES_ROUND) && !(0..near.height).contains(&y);
        for (_, cover) in (x..).zip(row).filter(|(x, _)| past || !(0..near.width).contains(x)) {
            *cover = BLACK;
        }
    }

    fn power_on(&mut self, _mem: &Mem, watches: &mut Watches) {
        *self = Level::default();
        watches.code(LISTED);
        watches.code(SENT);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        if !self.known {
            return;
        }
        match cpu.pc {
            LISTED => self.things.list(board.mem.rom(), &board.mem.ram[..], self.margins),
            SENT => self.things.sent(),
            _ => {}
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        self.jumped |= s.reading();
    }
}
