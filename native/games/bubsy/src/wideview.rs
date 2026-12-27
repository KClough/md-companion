// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen of Bubsy: more of the chapter on both sides, and above and below on a tall screen, from the chapter's own
//! plan, with everything the game keeps there. The far picture goes round and is taken from its plane. At an end of the
//! chapter the console's picture stands nearer that end, so that the whole width shows the chapter. The title, the chapter
//! cards, bonus pictures and the end keep the console's picture.

use crate::map::{same_code, Ground, CAMERA_X, CAMERA_Y, CHAPTER, LEAST_X, LEAST_Y, MOST_X, MOST_Y};
use crate::resting::Resting;
use crate::sprites::{Round as List, Things, ENTRIES, WATCHED};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{is_dark, plane_cell, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

/// The game uses the console's narrower picture.
pub const WIDTH: i32 = 256;
const HEIGHT: i32 = 224;
/// The far picture's place down. It is one plane high, but for the last chapter's stars, which go round.
const STARS: i32 = 18;
/// Frames for which the picture may differ from the plan.
const GRACE: u32 = 4;

/// One direction of the room: the widest range the camera has had. A fight narrows it, and the chapter beside it is still
/// there.
#[derive(Default)]
struct Range {
    from: i32,
    to: i32,
    margin: i32,
    at: i32,
}

impl Range {
    /// `whole` is the chapter's length, for a picture that begins inside such a fight.
    fn place(&mut self, view: i32, size: i32, [least, most]: [i32; 2], at: i32, whole: i32, fresh: bool) {
        let moved = (at - self.at).abs();
        let margin = |from: i32, to: i32| widescreen::before(size, (view - size).max(0), to - from, at - from);
        if fresh || moved > 64 {
            let fight = most - least < size;
            (self.from, self.to) = if fight { (0, whole) } else { (least, most + size) };
            self.margin = margin(self.from, self.to);
        } else {
            self.from = self.from.min(least).min(at);
            self.to = self.to.max(most + size).max(at + size);
            self.margin += (margin(self.from, self.to) - self.margin).clamp(-moved - 2, moved + 2);
        }
        self.at = at;
    }

    fn shows(&self, at: i32) -> bool {
        at >= self.from && at < self.to
    }
}

#[derive(Default)]
pub struct Chapter {
    /// The cartridge holds the code the addresses are of.
    known: bool,
    things: Things,
    /// The things' round that goes with the picture being drawn.
    list: List,
    resting: Resting,
    ground: Ground,
    across: Range,
    down: Range,
    camera: [i32; 2],
    /// The chapter on the screen has a plan.
    wide: bool,
    misses: u32,
    /// Play has gone on from the last frame: no other moment was loaded.
    running: bool,
    /// What fills the far picture above and below its plane: the cell most of its first and last row is.
    edge: [i32; 2],
}

/// The cell that most of a row of plane B is; of equals the first.
fn edge(m: &Machine, y: i32) -> i32 {
    let row: [i32; 64] = std::array::from_fn(|x| plane_cell(m.vdp, 1, x as i32, y));
    let count = |cell| row.iter().filter(|&&c| c == cell).count();
    row.into_iter().rev().max_by_key(|&cell| count(cell)).unwrap_or(0)
}

impl Chapter {
    fn place_sprites(&mut self, m: &Machine, round: &mut Round) {
        let vram = &m.vdp.vram[..];
        let table = (i32::from(m.vdp.reg[5]) & 0x7f) << 9;
        let [camera_x, camera_y] = self.camera;
        round.extras.clear();
        round.extras.extend_from_slice(&self.list.extra);
        let range = [-self.across.margin - 64, round.asked.width - self.across.margin + 64];
        self.resting.draw(m.rom, m.ram, range, &mut round.bank, &mut round.extras);
        for s in &mut round.extras {
            (s.x, s.y) = (s.x - camera_x, s.y - camera_y);
        }
        round.sprites.fill(Place::Game);
        let own = |n: usize, x: i32, y: i32| {
            let at = table + n as i32 * 8;
            Sprite { x, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false }
        };
        for n in self.list.counters..ENTRIES {
            let at = table + n as i32 * 8;
            let Some((x, y)) = self.list.place[n] else { continue };
            // Only while the chip still has the list these places were read for.
            if (x + 128) & 511 == vram.u16(at + 6) & 511 && (y + 128) & 511 == vram.u16(at) & 511 {
                round.sprites[n] = Place::Round(own(n, x, y));
            }
        }
        if !round.asked.displays_at_edges {
            return;
        }
        // The counters go to the corners, the time stays in the middle.
        let Margins { left, right, top, bottom } = round.margins;
        for n in 0..self.list.counters {
            let at = table + n as i32 * 8;
            let (x, y) = ((vram.u16(at + 6) & 511) - 128, (vram.u16(at) & 511) - 128);
            let high = y < HEIGHT / 2;
            let aside = match x {
                _ if high || x < 80 => -left,
                ..176 => (right - left) >> 1,
                _ => right,
            };
            round.sprites[n] = Place::Moved(own(n, x + aside, y + if high { -top } else { bottom }));
        }
    }
}

impl Scene for Chapter {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !self.known {
            return None;
        }
        let running = std::mem::replace(&mut self.running, true);
        if !running {
            self.things.forget();
        }
        // Before the frame: the game may have the next round ready before the first line is drawn.
        self.list = self.things.ready.clone();
        self.camera = [m.ram.s16(CAMERA_X), m.ram.s16(CAMERA_Y)];
        // Every chapter comes up from black: the size changes only there. A loaded state may begin in the middle of one.
        let fresh = !running || is_dark(m.vdp);
        if fresh {
            self.resting.forget();
            let ground = Ground::read(m.ram);
            self.wide = ground.is_some_and(|g| g.on_screen(m.vdp, m.ram, m.rom, self.camera));
            self.ground = ground.unwrap_or_default();
            self.misses = 0;
        }
        if !self.wide || !round.asked.beyond(WIDTH, HEIGHT) {
            return None;
        }
        let [x, y] = self.camera;
        // The ground goes with the camera. The far picture's place is the chip's, line by line.
        round.layers = [Layer { x, y, scroll_x: -x, scroll_y: y }, Layer::at(0, 0)];
        (round.each_line, round.edge_palettes) = (true, true);
        let (width, height) = (round.asked.width, round.asked.height);
        let [length, depth] = self.ground.size();
        self.across.place(width, WIDTH, [m.ram.u16(LEAST_X), m.ram.u16(MOST_X)], x, length, fresh);
        self.down.place(height, HEIGHT, [m.ram.u16(LEAST_Y), m.ram.u16(MOST_Y)], y, depth, fresh);
        let (left, top) = (self.across.margin, self.down.margin);
        Some(Margins { left, right: width - WIDTH - left, top, bottom: height - HEIGHT - top })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        self.misses = if self.ground.on_screen(m.vdp, m.ram, m.rom, self.camera) { 0 } else { self.misses + 1 };
        if self.misses > GRACE {
            return false;
        }
        self.edge = [edge(m, 0), edge(m, 31)];
        self.place_sprites(m, round);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let past = layer == 1 && !(0..32).contains(&y) && m.ram.u16(CHAPTER) != STARS;
        for (x, cell) in (x..).zip(row) {
            *cell = match layer {
                0 => self.ground.entry(m.ram, m.rom, x, y),
                _ if past => self.edge[usize::from(y >= 0)],
                _ => plane_cell(m.vdp, 1, x, y),
            };
        }
    }

    /// Black past the ends of the room.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if !self.across.shows(x * 8) || !self.down.shows(y * 8) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Chapter { known: same_code(mem.rom()), ..Chapter::default() };
        if self.known {
            WATCHED.iter().for_each(|&at| watches.code(at));
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.things.reached(cpu, board.mem.rom(), &board.mem.ram[..]);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.running = false;
        }
    }
}
