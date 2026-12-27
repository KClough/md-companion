// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture of a stage: more of it on every side, from the ground the game keeps in work RAM, with the
//! people and things that are there. The far layer is what its plane holds, going round. At an end of the stage the
//! console's picture stands nearer that end, so that the whole width shows the stage. The title, the story and the scores
//! keep the console's picture.

use crate::stage::*;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{before, is_dark, Change, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const WIDTH: i32 = 320;
const LINES: i32 = 224;
/// Cells of the picture that may differ from the ground: something blowing up is changed first in one, then the other.
const DIFFERENT: i32 = 80;

/// Where the game lists sprites for those near the picture, and where it types letters over a dark screen, as sprites:
/// the pause and the end of a life.
const LIST: u32 = 0xfa0be;
const TYPED: u32 = 0xfd9c0;
/// The energy bar in pixels, the score's digits up to a 0, and the grenades.
const ENERGY: i32 = 0x147c;
const SCORE: i32 = 0x14b9;
const GRENADES: i32 = 0xff20;
/// Not 0 where the game's things are not shown.
const NOBODY: i32 = 0xff21;
/// Set in a thing whose place is on the screen, not in the stage.
const ON_SCREEN: i32 = 0x20;
/// The game shows a thing up to so far from the chip's origin, down and across.
const DOWN: i32 = 0x15f;
const ACROSS: i32 = 0x1bf;
/// Three cells by four.
const SIZE: i32 = 0x0b;
/// The colours of the things of the first stage that are not made yet, as in the game's templates ($4550, $4570, $4620).
const COLOURS: i32 = 0x2000;
/// Big things that the game puts a little lower.
const LOWER: [i32; 2] = [0x18, 0x03];
/// The chip's tables as the game sets them: the sprites, the sideways scroll and plane B.
const SPRITE_TABLE: i32 = 0xb800;
const SCROLL_TABLE: i32 = 0xbc00;

/// The word of a plane's cell; the game keeps plane A at $C000 and plane B at $E000.
pub fn plane_word(vdp: &Vdp, plane: usize, x: i32, y: i32) -> i32 {
    vdp.vram[..].u16(if plane != 0 { 0xe000 } else { 0xc000 } + (y & 63) * 128 + (x & 63) * 2)
}

/// The console's picture is the stage's ground.
pub fn shows_stage(ram: &[u8], vdp: &Vdp) -> bool {
    let reg = &vdp.reg;
    let set = [(2, 0x30), (4, 7), (11, 0), (12, 0x81), (13, 0x2f), (16, 0x11)].iter().all(|&(n, v)| reg[n] == v);
    if number(ram).is_none() || !set {
        return false;
    }
    let [x0, y0] = camera(ram).map(|at| at >> 3);
    let (mut drawn, mut different) = (false, 0);
    for y in y0..y0 + 28 {
        for x in x0..x0 + 40 {
            let entry = ground(ram, x, y);
            drawn |= entry != 0;
            different += i32::from(entry != plane_word(vdp, 0, x, y));
        }
    }
    drawn && different <= DIFFERENT
}

/// The people and things beside the console's picture. The game keeps them with their places in the stage and lists
/// sprites only for those near the picture. At the moment it makes that list, the ones it leaves out are listed here by
/// the same sums. Their tiles are in video memory whether they are shown or not.
#[derive(Default)]
struct Things {
    /// Sprites of the status display, first in the game's list.
    display: usize,
    beside: Vec<Sprite>,
    /// Those the game has not made yet, with their places on the screen.
    waiting: Vec<Waiting>,
}

/// The sprites of a thing whose corner is at `x` and `y`: one, or four for a big one.
fn sprites(x: i32, y: i32, big: bool, look: i32, mirrored: bool, bank: bool) -> impl Iterator<Item = Sprite> {
    (0..if big { 4 } else { 1 }).map(move |n| {
        let attr = match () {
            _ if !big => look,
            _ if mirrored => look + (n ^ 1) * 12 + 0x800,
            _ => look + n * 12,
        };
        Sprite { x: x + (n & 1) * 24, y: y + (n >> 1) * 32, size: SIZE, attr, bank }
    })
}

impl Things {
    fn read(&mut self, ram: &[u8]) {
        let digits = (0..8).take_while(|&i| ram.u8(SCORE + i) != 0).count();
        let grenades = if ram.u8(GRENADES) != 0 { 2 } else { 0 };
        self.display = (ram.u8(ENERGY + 1) >> 3) as usize + 1 + digits + grenades;
        self.beside.clear();
        self.waiting.clear();
        if ram.u8(NOBODY) != 0 {
            return;
        }
        let [camera_x, camera_y] = camera(ram);
        for i in 0..ALL {
            let at = THINGS + i * THING_SIZE;
            let kind = ram.u8(at);
            if kind == 0 || ram.u8(at + 7) & ON_SCREEN != 0 {
                continue;
            }
            let big = i < BIG;
            let x = ram.u16(at + 2) - camera_x;
            let y = ram.u16(at + 4) - camera_y + if big && LOWER.contains(&kind) { 4 } else { 0 };
            if (0..DOWN).contains(&y) && (0..ACROSS).contains(&x) && (big || x != 0) {
                continue;
            }
            self.beside.extend(sprites(x - 128, y - 128, big, ram.u16(at + 10), ram.u8(at + 9) != 0, false));
        }
        for thing in waiting(ram) {
            let (x, y) = (thing.x - camera_x - 128, thing.y - camera_y - 128);
            let [across, down] = if thing.big { [48, 64] } else { [24, 32] };
            // Never in the console's own picture.
            if x + across <= 0 || x >= WIDTH || y + down <= 0 || y >= LINES {
                self.waiting.push(Waiting { x, y, ..thing });
            }
        }
    }
}

#[derive(Default)]
pub struct Stage {
    known: bool,
    things: Things,
    size: Change,
    /// A moment was loaded.
    stale: bool,
    stage: Option<i32>,
    /// The stage's width in cells.
    columns: i32,
}

fn layers(ram: &[u8], vdp: &Vdp) -> [Layer; 2] {
    let down = i32::from(vdp.vsram[0]) & 1023;
    [0, 1].map(|plane: i32| {
        let scroll = vdp.vram[..].u16(SCROLL_TABLE + plane * 2);
        let x = if plane != 0 { -scroll & 511 } else { camera(ram)[0] };
        Layer { x, y: down, scroll_x: scroll, scroll_y: down }
    })
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !self.known {
            return None;
        }
        let loaded = std::mem::take(&mut self.stale);
        let paused = paused(m.ram);
        if loaded && !paused {
            self.things.read(m.ram);
        }
        let dark = is_dark(m.vdp);
        let matches = shows_stage(m.ram, m.vdp);
        let want = matches || (paused && self.size.on);
        let stage = number(m.ram);
        if matches && (loaded || self.stage != stage || !self.size.on) {
            (self.stage, self.columns) = (stage, used_columns(m.ram));
        }
        if !self.size.step(want, dark, loaded) {
            return None;
        }
        let spare = [(round.asked.width - WIDTH).max(0), (round.asked.height - LINES).max(0)];
        let [camera_x, camera_y] = camera(m.ram);
        let left = before(WIDTH, spare[0], self.columns * 8, camera_x);
        let top = before(LINES, spare[1], HEIGHT, camera_y);
        round.layers = layers(m.ram, m.vdp);
        // A jump or a fall moves the picture up or down while it is being drawn.
        round.each_line = true;
        Some(Margins { left, right: spare[0] - left, top, bottom: spare[1] - top })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !shows_stage(m.ram, m.vdp) {
            return false;
        }
        round.layers = layers(m.ram, m.vdp);
        // Read while this picture's list was made, so it is taken as late as this.
        round.extras.clone_from(&self.things.beside);
        for thing in &self.things.waiting {
            let art = thing.art as usize;
            let load = || m.rom.get(art..art + if thing.big { 48 } else { 12 } * 32).map(<[u8]>::to_vec);
            if let Some(tile) = round.bank.place(thing.art as u32, load) {
                round.extras.extend(sprites(thing.x, thing.y, thing.big, tile | COLOURS, false, true));
            }
        }
        // The status display goes to the top left corner.
        round.sprites = [Place::Game; 80];
        if round.asked.displays_at_edges {
            let vram = &m.vdp.vram[..];
            let Margins { left, top, .. } = round.margins;
            for (n, place) in (0..).zip(round.sprites.iter_mut().take(self.things.display)) {
                let at = SPRITE_TABLE + n * 8;
                let (x, y) = ((vram.u16(at + 6) & 511) - 128 - left, (vram.u16(at) & 511) - 128 - top);
                *place = Place::Moved(Sprite { x, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false });
            }
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = if layer == 0 { scenery(m.ram, x, y) } else { plane_word(m.vdp, 1, x, y) };
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if !(0..self.columns).contains(&x) || !(0..ROWS).contains(&y) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Stage { known: same_code(mem.rom()), ..Stage::default() };
        if self.known {
            watches.code(LIST);
            watches.code(TYPED);
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        match cpu.pc {
            LIST => self.things.read(&board.mem.ram[..]),
            TYPED => {
                self.things.display = 0;
                self.things.beside.clear();
                self.things.waiting.clear();
            }
            _ => {}
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.stale = true;
        }
    }
}
