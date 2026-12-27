// SPDX-License-Identifier: GPL-3.0-only
//! The land above ground, wider than the console's picture. ROM $BD22 reads a grid of 32 by 32 chunks of 24 cells, then
//! eight by eight blocks in each chunk, then three by three name words for each block. The two planes share the tables.
//! Only plane B gives its top bit to the walking test ($C2EA).

use crate::people::People;
use crate::told;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{is_dark, plane_row, Change, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const CHUNKS_A: i32 = 0x6f3ea;
const CHUNKS_B: i32 = 0x6fbea;
const BLOCKS: i32 = 0x78d18;
const WORDS: i32 = 0x703ea;
/// The land's side in cells.
pub const SIDE: i32 = 32 * 24;
/// The camera, across and down.
const CAMERA: i32 = 0x8648;
/// The console's picture.
const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// The columns of the portraits, at the right of the console's picture.
const PORTRAITS: i32 = 96;
/// The arrow at the portraits; it blinks by standing 32 pixels left of the console's picture.
const ARROW: i32 = 0x85fc;
const ARROW_AT: [i32; 2] = [224, -32];

/// Whether the game shows the land above ground.
pub fn overhead(ram: &[u8]) -> bool {
    let tables = [(0x8640, BLOCKS), (0x8644, WORDS), (0x8660, CHUNKS_A), (0x874e, CHUNKS_B)];
    tables.iter().all(|&(at, table)| ram.address(at) == table) && ram.u16(0xc6ca) != 0xe234 && ram.u8(0x8f4b) == 0
}

/// The word of a cell inside the land, with the walking test's bit.
pub fn land_word(rom: &[u8], layer: usize, x: i32, y: i32) -> i32 {
    let chunk = rom.u16([CHUNKS_A, CHUNKS_B][layer] + 2 * (y / 24 * 32 + x / 24));
    let block = rom.u16(BLOCKS + 128 * chunk + 16 * (y % 24 / 3) + 2 * (x % 24 / 3));
    rom.u16(WORDS + 18 * block + 6 * (y % 3) + 2 * (x % 3))
}

pub fn is_land(x: i32, y: i32) -> bool {
    (0..SIDE).contains(&x) && (0..SIDE).contains(&y)
}

/// The name-table entry of a cell of the land; 0 beyond its edge.
pub fn land_tile(rom: &[u8], layer: usize, x: i32, y: i32) -> i32 {
    let mask = if layer == 0 { 0xffff } else { 0x7fff };
    if is_land(x, y) { land_word(rom, layer, x, y) & mask } else { 0 }
}

/// The chip is set as the land leaves it.
fn is_set(m: &Machine) -> bool {
    let set = [(2, 0x30), (4, 7), (11, 0), (12, 0x81), (16, 1), (17, 0x8e), (18, 0)];
    set.iter().all(|&(n, value): &(usize, i32)| m.vdp.reg[n] as i32 == value) && overhead(m.ram)
}

/// Whether the console's picture shows a plane of the land, cell for cell.
fn shows(m: &Machine, round: &Round, layer: usize) -> bool {
    let at = round.at[layer];
    let first = (at.x + 7) >> 3;
    let mut held = [0; 40];
    let held = &mut held[..(((at.x + WIDTH) >> 3) - first) as usize];
    ((at.y + 7) >> 3..(at.y + m.vdp.picture_lines) >> 3).all(|y| {
        plane_row(m.vdp, layer, first, y, held);
        (first..).zip(&*held).all(|(x, &entry)| entry == land_tile(m.rom, layer, x, y))
    })
}

#[derive(Default)]
pub struct Land {
    wide: Change,
    people: People,
}

impl Scene for Land {
    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.people.power_on(mem.rom(), watches);
        told::power_on(watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        told::reached(cpu, board);
        self.people.reached(cpu, board.mem.rom(), &board.mem.ram[..]);
    }

    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let beyond = round.asked.beyond(WIDTH, HEIGHT);
        let wide = self.wide.step(beyond && is_set(m), is_dark(m.vdp), !beyond);
        round.right_panel = if wide && round.asked.displays_at_edges { PORTRAITS } else { 0 };
        self.people.step(wide, m.rom, m.ram);
        round.layers = [Layer::at(m.ram.u16(CAMERA), m.ram.u16(CAMERA + 2)); 2];
        wide.then(|| round.asked.centred(WIDTH, HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !is_set(m) || is_dark(m.vdp) || !shows(m, round, 1) || !shows(m, round, 0) {
            return false;
        }
        let vram = &m.vdp.vram[..];
        let table = (m.vdp.reg[5] as i32 & 0x7e) << 9;
        self.people.settle(vram, table, &mut round.extras, &mut round.bank);
        // Everybody in the world is drawn round the console's picture from the whole list, so the game's own go.
        let nowhere = Place::Round(Sprite { x: -512, ..Sprite::default() });
        for (i, place) in round.sprites.iter_mut().enumerate() {
            *place = if self.people.covers(i) { nowhere } else { Place::Game };
        }
        // The arrow is already in the columns copied from the console: its duplicate in the map that takes their place goes.
        if vram.u16(table + 4) == ARROW && ARROW_AT.contains(&(vram.u16(table + 6) - 128)) {
            round.sprites[0] = nowhere;
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = land_tile(m.rom, layer, x, y);
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (_, cover) in (x..).zip(row).filter(|(x, _)| !is_land(*x, y)) {
            *cover = BLACK;
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.people.jump();
        }
    }
}
