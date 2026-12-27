// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen of Bubsy II: more of the level on every side, from the level's own plan, with everything the game keeps
//! there. The far picture goes round and is taken from its plane. At an end of the level the console's picture stands
//! nearer that end, so that the whole width shows the level; the hub goes round and has no ends. The title, the cards, the
//! scores and the shop keep the console's picture, and so do the guardians' rooms and the pond, which are no bigger than
//! the screen.

use crate::map::{same_code, Ground, BOSS, CAMERA_X, CAMERA_Y, LEAST_X, MOST_X, POND, WORLD};
use crate::resting::Resting;
use crate::sprites::{Things, ENTRIES, SEND};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{is_dark, plane_cell, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// What waits to be sent to the chip with the next blank: the scroll across and down are among it.
const WAITING: i32 = 0x3a7;
const ACROSS_WAITS: i32 = 0x40;
const DOWN_WAITS: i32 = 0x80;
/// Not 0: the far picture is one plane high and moves in bands, and does not go round downwards.
const BANDS: i32 = 0x3a0;
/// The first entries of the chip's list: score, time, the item, orbs, lives.
const SHOWN_ALWAYS: usize = 20;
/// Frames for which the picture may differ from the plan.
const GRACE: u32 = 4;

/// One direction of the level.
#[derive(Default)]
struct Side {
    from: i32,
    to: i32,
    margin: i32,
    at: i32,
}

impl Side {
    fn place(&mut self, view: i32, size: i32, [from, to]: [i32; 2], at: i32, fresh: bool) {
        let moved = (at - self.at).abs();
        (self.from, self.to, self.at) = (from, to, at);
        let next = widescreen::before(size, (view - size).max(0), to - from, at - from);
        // A little at a time, also when an end moves.
        self.margin = if fresh || moved > 64 { next } else { self.margin + (next - self.margin).clamp(-moved - 2, moved + 2) };
    }

    fn shows(&self, at: i32) -> bool {
        at >= self.from && at < self.to
    }
}

#[derive(Default)]
pub struct Level {
    /// The cartridge holds the code the addresses are of.
    known: bool,
    things: Things,
    resting: Resting,
    ground: Ground,
    across: Side,
    down: Side,
    camera: [i32; 2],
    /// The level on the screen has a plan.
    wide: bool,
    misses: u32,
    /// Play has gone on from the last frame: no other moment was loaded.
    running: bool,
    /// What fills a far picture that does not go round, above and below its plane.
    edge: [i32; 2],
}

/// The cell most of a row of plane B is: the one that reaches that number first.
fn edge(m: &Machine, y: i32) -> i32 {
    let row: [i32; 64] = std::array::from_fn(|x| plane_cell(m.vdp, 1, x as i32, y));
    let (mut best, mut most) = (0, 0);
    for (x, &cell) in row.iter().enumerate() {
        let n = row[..=x].iter().filter(|&&c| c == cell).count();
        if n > most {
            (best, most) = (cell, n);
        }
    }
    best
}

impl Level {
    fn place_sprites(&mut self, m: &Machine, round: &mut Round) {
        let vram = &m.vdp.vram[..];
        let table = (i32::from(m.vdp.reg[5]) & 0x7f) << 9;
        let [camera_x, camera_y] = self.camera;
        let (left, top) = (camera_x - self.across.margin - 64, camera_y - self.down.margin - 64);
        round.extras.clear();
        let reach = [left, top, left + round.asked.width + 128, top + round.asked.height + 128];
        self.resting.draw(m.rom, m.ram, reach, &mut round.bank, &mut round.extras);
        for s in &mut round.extras {
            (s.x, s.y) = (s.x - camera_x, s.y - camera_y);
        }
        round.sprites.fill(Place::Game);
        let own = |n: usize, x: i32, y: i32| {
            let at = table + n as i32 * 8;
            Sprite { x, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false }
        };
        for n in SHOWN_ALWAYS..ENTRIES {
            if let Some((x, y)) = self.things.place[n] {
                round.sprites[n] = Place::Round(own(n, x, y));
            }
        }
        if !round.asked.displays_at_edges {
            return;
        }
        // The figures go to the corners, the item stays in the middle.
        let Margins { left, right, top, bottom } = round.margins;
        for n in 0..SHOWN_ALWAYS {
            let at = table + n as i32 * 8;
            if vram.u16(at) & 511 == 0 {
                continue;
            }
            let (x, y) = ((vram.u16(at + 6) & 511) - 128, (vram.u16(at) & 511) - 128);
            let aside = match x {
                ..100 => -left,
                ..220 => (right - left) >> 1,
                _ => right,
            };
            round.sprites[n] = Place::Moved(own(n, x + aside, y + if y < HEIGHT / 2 { -top } else { bottom }));
        }
    }
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !self.known {
            return None;
        }
        let running = std::mem::replace(&mut self.running, true);
        if !running {
            self.things = Things::default();
        }
        // Every level comes up from black: the size changes only there. A loaded state may begin in the middle of one.
        let fresh = !running || is_dark(m.vdp);
        // The chip gets the camera with the blank that begins this frame, unless the game is late.
        let waits = m.ram.u8(WAITING);
        if fresh || waits & ACROSS_WAITS != 0 {
            self.camera[0] = m.ram.s16(CAMERA_X);
        }
        if fresh || waits & DOWN_WAITS != 0 {
            self.camera[1] = m.ram.s16(CAMERA_Y);
        }
        if fresh {
            self.resting.forget();
            let ground = Ground::read(m.ram, m.rom);
            let room = ![BOSS, POND].contains(&m.ram.u16(WORLD));
            self.wide = room && ground.is_some_and(|g| g.on_screen(m.vdp, m.ram, m.rom, self.camera));
            self.ground = ground.unwrap_or_default();
            self.misses = 0;
        }
        if !self.wide || !round.asked.beyond(WIDTH, HEIGHT) {
            return None;
        }
        let [x, y] = self.camera;
        // The ground goes with the camera. The far picture's place is the chip's, line by line.
        round.layers = [Layer { x, y, scroll_x: -x, scroll_y: y }, Layer::at(0, 0)];
        round.each_line = true;
        let (width, height) = (round.asked.width, round.asked.height);
        if self.ground.ring {
            self.across.margin = (width - WIDTH) >> 1;
        } else {
            self.across.place(width, WIDTH, [m.ram.u16(LEAST_X), m.ram.u16(MOST_X) + WIDTH], x, fresh);
        }
        self.down.place(height, HEIGHT, [0, self.ground.height * 8], y, fresh);
        let (left, top) = (self.across.margin, self.down.margin);
        Some(Margins { left, right: width - WIDTH - left, top, bottom: height - HEIGHT - top })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        self.misses = if self.ground.on_screen(m.vdp, m.ram, m.rom, self.camera) { 0 } else { self.misses + 1 };
        // The page of scores comes up in the hub's place without a black picture between.
        if self.misses > GRACE || !self.ground.same(m.ram) {
            return false;
        }
        self.edge = [edge(m, 0), edge(m, 31)];
        self.place_sprites(m, round);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let past = layer == 1 && !(0..32).contains(&y) && m.ram.u16(BANDS) != 0;
        for (x, cell) in (x..).zip(row) {
            *cell = match layer {
                0 => self.ground.entry(m.ram, m.rom, x, y),
                _ if past => self.edge[usize::from(y >= 0)],
                _ => plane_cell(m.vdp, 1, x, y),
            };
        }
    }

    /// Black past the ends of the level.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if (!self.ground.ring && !self.across.shows(x * 8)) || !self.down.shows(y * 8) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Level { known: same_code(mem.rom()), ..Level::default() };
        if self.known {
            watches.code(SEND);
        }
    }

    fn reached(&mut self, _cpu: &M68k, board: &Board) {
        self.things.sent(board.mem.rom(), &board.mem.ram[..]);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.running = false;
        }
    }
}
