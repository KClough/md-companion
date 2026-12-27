// SPDX-License-Identifier: GPL-3.0-only
//! More of the stage to the left and right: the foreground from the stage's grid, the background as video memory holds it
//! whole, and the things the game leaves out of its sprite list.

use crate::level::*;
use crate::objects::{build, Piece};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::{fnv, Bytes};
use widescreen::{mirrored, Layer, Machine, Margins, Round, Scene, Sprite, BLACK};

/// The game has just placed its objects and is about to send the sprite list: ours changes with it.
const PLACED: u32 = 0xaed7a;
/// Frames the sides may go on after the last one that matched: a restart jumps the camera, then redraws the plane.
const GRACE: u64 = 4;
/// Cells of the console's picture that may differ from the map: a message is a few letters over it.
const DIFFERENT: i32 = 24;

#[derive(Default)]
pub struct Woods {
    stage: Stage,
    wide: bool,
    frame: u64,
    matched: Option<u64>,
    beside: [i32; 2],
    jumped: bool,
    pieces: Vec<Piece>,
}

fn in_stage(m: &Machine) -> Option<Stage> {
    playing(m.ram).filter(|_| m.vdp.reg[12] == 0x81)
}

/// The chip is set up as the stages have it. After "time out" the window is off for a frame.
fn shown(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    let set = [(2, 8), (4, 0), (5, 8), (11, 2), (13, 5), (16, 1), (18, 0x96)];
    reg[1] & 0x40 != 0
        && set.iter().all(|&(n, value)| reg[n] == value)
        // A shake moves the foreground by 2 pixels each way (the table at $B4A56).
        && (i32::from(m.vdp.vsram[0]) + 2) & 0x7ff <= 4
        && m.vdp.vsram[1] == 0
}

/// Compares every foreground cell in the console's picture with the map.
fn matches(m: &Machine, stage: &Stage) -> bool {
    let vram = &m.vdp.vram[..];
    let x = camera(m.ram, vram);
    if x < 0 || x + 320 > stage.width * 16 {
        return false;
    }
    let mut differed = 0;
    for y in 0..FIELD / 8 {
        if -vram.u16(0x1400 + y * 32) & 511 != x & 511 {
            return false;
        }
        for i in x >> 3..=(x + 319) >> 3 {
            differed += i32::from(stage.foreground(m.ram, i, y) != vram.u16(0x2000 + y * 128 + (i & 63) * 2));
        }
    }
    differed <= DIFFERENT
}

impl Scene for Woods {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        self.frame += 1;
        let jumped = std::mem::take(&mut self.jumped);
        if jumped {
            self.matched = None;
        }
        // The size is chosen when a stage comes up and kept until the game leaves it. Should the picture stop fitting the
        // map in between, the sides go black and the size stays.
        let stage = in_stage(m);
        self.wide = stage.is_some_and(|stage| self.wide || shown(m) && matches(m, &stage));
        let extra = if self.wide { (round.asked.width - 320).max(0) } else { 0 };
        self.beside = [extra >> 1, extra - (extra >> 1)];
        // After a loaded state the list belongs to another moment.
        if jumped {
            self.pieces = build(m.rom, m.ram, &m.vdp.vram, self.beside[0], self.beside[1]);
        }
        let [left, right] = self.beside;
        (extra > 0).then_some(Margins { left, right, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let Some(stage) = in_stage(m).filter(|_| shown(m)) else { return false };
        if matches(m, &stage) {
            self.matched = Some(self.frame);
        } else if !self.matched.is_some_and(|at| self.frame <= at + GRACE) {
            return false;
        }
        self.stage = stage;
        let x = camera(m.ram, &m.vdp.vram);
        // The background's lines keep their own scroll.
        round.layers = [Layer::at(x, 0), Layer::default()];
        round.extras.clear();
        for piece in &self.pieces {
            let Some(first) = round.bank.place(fnv(piece.tiles.iter().copied()), || Some(piece.tiles.clone())) else { continue };
            round.extras.push(Sprite { x: piece.x, y: piece.y, size: piece.size, attr: piece.attr | first, bank: true });
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, entry) in (x..).zip(row) {
            let (first, turn) = mirrored(x, 0);
            *entry = if layer == 0 { self.stage.foreground(m.ram, first, y) ^ turn } else { backdrop(&m.vdp.vram, x, y) };
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let ours = |x: i32| x < self.stage.end() && (-1..FIELD / 8).contains(&y);
        for (_, cover) in (x..).zip(row).filter(|(x, _)| !ours(*x)) {
            *cover = BLACK;
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Woods::default();
        if mem.rom().u16(PLACED as i32) == 0x41f9 {
            watches.code(PLACED);
        }
    }

    fn reached(&mut self, _cpu: &M68k, board: &Board) {
        self.pieces = build(board.mem.rom(), &board.mem.ram[..], &board.vdp.vram, self.beside[0], self.beside[1]);
    }

    fn keep(&mut self, s: &mut Stream) {
        self.jumped |= s.reading();
    }
}
