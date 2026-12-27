// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture of a stage: the sides (and what a tall screen shows above and below) from the stage's own
//! map, with everything the game is keeping there. At an end of the stage the console's picture stands nearer that end,
//! so that the whole width shows the stage and the way ahead is seen sooner.

use crate::map::{self, BACK, FRONT};
use crate::sprites::{builder, Sprites};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{before, Machine, Margins, Place, Round, Scene, BLACK};

const MODE: i32 = 0xea00;
const STAGE: i32 = 0x0c;
const STEP: i32 = 0xea02;
const STAGE_NUMBER: i32 = 0xe57d;
/// Round 5-1 opens with a slide down a slope that comes round every 512 pixels both ways, until this runs out.
const SLIDE_ROUND: i32 = 12;
const SLIDE: i32 = 0xff2e;

fn towards(from: i32, to: i32, step: i32) -> i32 {
    from + (to - from).clamp(-step, step)
}

/// `a - b` in a world that goes round after `size`.
fn near(a: i32, b: i32, size: i32) -> i32 {
    (a - b + size / 2).rem_euclid(size) - size / 2
}

#[derive(Default)]
pub struct Stage {
    sprites: Sprites,
    on: bool,
    /// The last frame was a stage's.
    was_on: bool,
    /// The lists are to be worked out from memory again, after a jump in time.
    stale: bool,
    /// The camera's widest range in this stage: left, top, and the ends of the picture right and down.
    limits: [i32; 4],
    /// Columns and rows before the console's picture.
    left: i32,
    top: i32,
    stage: i32,
    camera: [i32; 2],
    sliding: bool,
    /// The far layer's height in cells.
    back_rows: i32,
    back_y: i32,
    /// Rows of the front plane that do not go with the camera.
    apart: u32,
}

impl Stage {
    fn in_stage(&self, m: &Machine) -> bool {
        let r = &m.vdp.reg;
        // The demonstration runs under a mode of its own and keeps the console's picture. The step is 2 for the card
        // with the round's name, 3 for black or a fall being faded out, 4 while the stage comes up.
        m.ram.u16(MODE) == STAGE
            && m.ram.u16(STEP) > if self.on { 2 } else { 3 }
            && r[12] & 0x81 == 0x81
            && r[2] == 0x30
            && r[4] == 7
            && (r[11] == 3 || r[11] == 7)
            && r[16] == 1
    }

    /// Big enemies are drawn on the front plane, which then scrolls on its own, whole or in bands. Those rows are the
    /// plane's own.
    fn find_apart(&mut self, vdp: &Vdp) {
        let [x, y] = self.camera;
        let moved = near(vdp.vsram[0] as i32, y, 256);
        self.apart = 0;
        for line in (4..224).step_by(8) {
            if moved.abs() > 16 || near(-vdp.vram[..].u16(0xac00 + line * 4), x, 512).abs() > 24 {
                self.apart |= 1 << ((vdp.vsram[0] as i32 + line) >> 3 & 31);
            }
        }
    }

    fn is_apart(&self, row: i32) -> bool {
        self.apart >> (row & 31) & 1 != 0
    }

    /// Where the console's picture stands in the bigger one, `spare` columns and rows larger.
    fn place(&mut self, ram: &[u8], [x, y]: [i32; 2], spare: [i32; 2]) {
        let stage = ram.u8(STAGE_NUMBER);
        self.sliding = stage == SLIDE_ROUND && ram.u8(SLIDE) != 0;
        let [camera_x, camera_y] = self.camera;
        let fresh = !self.was_on || stage != self.stage || (x - camera_x).abs() > 64 || (y - camera_y).abs() > 64;
        if fresh {
            self.limits = [0x7fff, 0x7fff, -0x7fff, -0x7fff];
        }
        // A fight narrows the camera's range for a while; the stage beside it is still there.
        let [l, t, r, b] = self.limits;
        self.limits = [
            l.min(ram.s16(FRONT + 4)).min(x),
            t.min(ram.s16(FRONT + 0xc)).min(y),
            r.max(ram.s16(FRONT) + 320).max(x + 320),
            b.max(ram.s16(FRONT + 8) + 224).max(y + 224),
        ];
        let [l, t, r, b] = self.limits;
        let (left, top) = if self.sliding {
            (spare[0] >> 1, spare[1] >> 1)
        } else {
            (before(320, spare[0], r - l, x - l), before(224, spare[1], b - t, y - t))
        };
        // It goes with the camera, or slowly when the range itself changes.
        self.left = if fresh { left } else { towards(self.left, left, (x - camera_x).abs() + 2) };
        self.top = if fresh { top } else { towards(self.top, top, (y - camera_y).abs() + 2) };
        (self.stage, self.camera, self.was_on) = (stage, [x, y], true);
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if std::mem::take(&mut self.stale) {
            self.sprites.reread(m.rom, m.ram);
            self.was_on = false;
        }
        let spare = [(round.asked.width - 320).max(0), (round.asked.height - 224).max(0)];
        // Every stage comes up from black: the size is chosen there and kept until the game leaves the stage.
        self.on = spare != [0, 0] && self.in_stage(m);
        (round.edge_palettes, round.column_scroll) = (true, true);
        self.sprites.step();
        if !self.on {
            self.was_on = false;
            round.extras.clear();
            return None;
        }
        let at = |layer: i32| [m.ram.s16(layer + 0x20), m.ram.s16(layer + 0x24)];
        let (front, back) = (at(FRONT), at(BACK));
        round.layers = [front, back].map(|[x, y]| widescreen::Layer::at(x, y));
        self.back_y = back[1];
        self.back_rows = map::rows(m.ram, BACK);
        self.place(m.ram, front, spare);
        let margins = Margins { left: self.left, right: spare[0] - self.left, top: self.top, bottom: spare[1] - self.top };
        let list = &self.sprites.list;
        round.extras.clear();
        round.extras.extend_from_slice(&list.far);
        list.snow(m.ram, [margins.left, margins.top, margins.right, margins.bottom], &mut round.extras);
        round.sprites = [Place::Game; 80];
        for (place, &(sprite, status)) in round.sprites.iter_mut().zip(&list.own) {
            *place = if status && round.asked.displays_at_edges {
                let x = sprite.x + if sprite.x < 160 { -margins.left } else { margins.right };
                let y = sprite.y + if sprite.y < 112 { -margins.top } else { margins.bottom };
                Place::Moved(widescreen::Sprite { x, y, ..sprite })
            } else {
                Place::Round(sprite)
            };
        }
        Some(margins)
    }

    fn ready(&mut self, m: &Machine, _round: &mut Round) -> bool {
        if self.on {
            self.find_apart(m.vdp);
        }
        self.on
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let vram = &m.vdp.vram[..];
        for (x, cell) in (x..).zip(row) {
            *cell = if layer == 0 {
                if self.is_apart(y) {
                    vram.u16(0xc000 + (y & 31) * 128 + (x & 63) * 2)
                } else if self.sliding && (x < 0 || y < 0) {
                    map::entry(m.ram, FRONT, x + 64, y + 64)
                } else {
                    map::entry(m.ram, FRONT, x, y)
                }
            } else if (0..=224 / 8).contains(&(y - (self.back_y >> 3))) {
                // The far layer is 512 pixels that go round; every band of it scrolls at its own pace. The plane holds
                // all of the rows on screen, with what moves in them (the theatre's audience).
                vram.u16(0xe000 + (y & 31) * 128 + (x & 63) * 2)
            } else {
                // A tall picture can reach past the far layer's top and bottom: it goes on mirrored.
                let over = y < 0 || y >= self.back_rows;
                let row = if y < 0 { -1 - y } else if over { 2 * self.back_rows - 1 - y } else { y };
                map::entry(m.ram, BACK, x & 63, row) ^ if over { 0x1000 } else { 0 }
            };
        }
    }

    /// Black before the map begins, beside a room narrower than the picture: the far layer has only its other end
    /// there.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        if !self.sliding && !self.is_apart(y) {
            for (_, cell) in (x..).zip(row).take_while(|(x, _)| *x < 0) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Stage::default();
        if let Some(at) = builder(mem.rom()) {
            watches.code(at);
        }
    }

    fn reached(&mut self, _cpu: &M68k, board: &Board) {
        self.sprites.build(board.mem.rom(), &board.mem.ram[..]);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.stale = true;
        }
    }
}
