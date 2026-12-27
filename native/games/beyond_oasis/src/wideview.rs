// SPDX-License-Identifier: GPL-3.0-only
//! Beyond Oasis's widescreen: the room goes on past the console's picture from its whole name table, which the game keeps
//! unpacked in work RAM.
//!
//! The game keeps a record for each plane at $FF1716 and $FF173E: +0 and +4 the camera, +$0E and +$10 the scroll words that
//! go with it, +$16 the address of the room's name table, +$20 and +$22 the room's size in cells, +$24 the shift from one row
//! to the next, and bit 0 of +$27 while it is in use. Most rooms use only the first; plane B is blank then.
//!
//! It builds a sprite list every second frame from objects that live in the whole room, and each of its 18 loops leaves out
//! a piece more than 32 pixels outside the picture. The tiles of such a piece are loaded all the same. So the routine is run
//! once more on the side, from the same work RAM but with tests that never fail. The list it makes is the game's own with the
//! missing pieces between.
//!
//! The bars (health, spirit points, an enemy's health) and the weapon in hand's picture are sprites too, at the side the
//! game slides them to. They go to the edges of the bigger picture.

use crate::bench::Bench;
use crate::builds::{Build, BUILDS};
use crate::status::{MAP_FLAGS, MENU_HOLD, MODE, OBJECTS, STATES};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, plane_cell, v_scroll, Change, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const SCREEN_WIDTH: i32 = 320;
/// The planes' size in pixels in every room.
const PLANE: [i32; 2] = [512, 256];
/// Of the 1,120 cells on the screen, so many may differ from the room's.
const MOST_WRONG: usize = 24;
/// The sprite list as the game builds it, eight bytes a sprite as the chip has them, and their number.
const LIST: i32 = 0x13cc;
const COUNT: i32 = 0x188a;
/// How many range tests the sprite loops hold, and the last place across that they allow, counted from 32 pixels outside.
const TESTS: usize = 18;
const ACROSS: i32 = 0x160;
/// Instructions the sprite routine takes at most.
const LONGEST: u32 = 60_000;

/// The bars' pieces in the cartridge, counted from the sprite routine and written as in the sprite table: six for Ali's bars
/// and three for an enemy's. The game adds a side word to their places across: 32 with Ali's bars at rest on the left, 312
/// on the right.
const BARS: i32 = 0x2a2;
const SIDE_MOST: i32 = 344;
/// An enemy's bar has this less the side word, so it is on the other side.
const MIRROR: i32 = 0x158;
/// The weapon's picture: down, size, attribute, and its place across without the side word.
const ICON: [i32; 4] = [0x118, 0x0a, 0x85c7, 0x68];
/// The bars end this many pixels from the edge of the console's picture: a margin as wide holds them whole.
const BAR_ROOM: i32 = 32;

#[derive(Default)]
pub struct Island {
    build: Option<&'static Build>,
    /// The cartridge with sprite loops that leave nothing out.
    bench: Option<Bench>,
    /// Something is asked for around the console's picture.
    wanted: bool,
    /// The bench built a list in the last frame.
    built: bool,
    size: Change,
    /// Plane B shows a room of its own; otherwise it is full of the entry `blank`.
    second: bool,
    blank: i32,
}

/// A plane's record is in use, and its table and size are such as a room can have.
fn is_live(ram: &[u8], plane: usize) -> bool {
    let at = STATES[plane];
    let [columns, rows, shift] = [0x20, 0x22, 0x24].map(|field| ram.u16(at + field));
    let sizes = (40..=256).contains(&columns) && (28..=256).contains(&rows) && shift <= 9 && columns * 2 <= 1 << shift;
    let table = ram.u32(at + 0x16);
    ram.u8(at + 0x27) & 1 != 0 && sizes && table >> 16 == 0xff && (table as i32 & 0xffff) + ((rows - 1) << shift) + columns * 2 <= 0x10000
}

/// The place in work RAM of a room's row, and its length in cells; none outside the room.
fn row_of(ram: &[u8], plane: usize, y: i32) -> Option<(i32, i32)> {
    let at = STATES[plane];
    let inside = (0..ram.u16(at + 0x22)).contains(&y);
    inside.then(|| ((ram.address(at + 0x16) & 0xffff) + (y << ram.u16(at + 0x24)), ram.u16(at + 0x20)))
}

/// In a room, or paused over it, with the chip set up as in play.
fn in_room(m: &Machine) -> bool {
    let (ram, reg) = (m.ram, &m.vdp.reg);
    // With bit 7 of the map's flags the two records change their parts. No room does that.
    let playing = [8, 12].contains(&(ram.u16(MODE) & 0x7c)) && (ram.u16(OBJECTS) != 0 || ram.u8(MENU_HOLD) != 0) && ram.u8(MAP_FLAGS) & 0x80 == 0;
    playing && reg[12] & 0x81 == 0x81 && reg[16] & 0x33 == 1 && reg[11] & 7 == 0 && is_live(ram, 0)
}

/// Pieces lower than this, counted from 32 lines above the picture, are left out.
fn lowest(build: &Build) -> i32 {
    build.lines + 32
}

/// The cartridge with every range test of the sprite loops changed so that it cannot fail.
fn without_tests(rom: &[u8], build: &Build) -> Option<Vec<u8>> {
    let mut all = rom.to_vec();
    let mut found = 0;
    let moved = build.sprites - BUILDS[0].sprites;
    for at in (0xa000 + moved..0xb800 + moved).step_by(2) {
        // cmpi.w #most, dn and then bhi.
        let is_test = rom.u16(at) & 0xfff8 == 0x0c40 && rom.u8(at + 4) == 0x62;
        if is_test && [lowest(build), ACROSS].contains(&rom.u16(at + 2)) {
            all[at as usize + 2..][..2].fill(0xff);
            found += 1;
        }
    }
    (found == TESTS).then_some(all)
}

/// The pieces that the game left out: those of the list `all` that are not in its `own`. None at all when the two do not
/// belong together.
fn left_out(all: &[u8], own: &[u8], build: &Build, out: &mut Vec<Sprite>) {
    let count = |ram: &[u8]| ram.u16(COUNT).min(80);
    let mut own = (0..count(own)).map(|n| LIST + n * 8).map(|at| [own.u16(at), own.u8(at + 2) & 15, own.u16(at + 4), own.u16(at + 6)]).peekable();
    out.clear();
    for at in (0..count(all)).map(|n| LIST + n * 8) {
        let piece = [all.u16(at), all.u8(at + 2) & 15, all.u16(at + 4), all.u16(at + 6)];
        if own.next_if_eq(&piece).is_some() {
            continue;
        }
        let [y, size, attr, x] = piece;
        if (y - 0x60) & 0xffff <= lowest(build) && (x - 0x60) & 0xffff <= ACROSS {
            return out.clear();
        }
        let place = |n: i32| i32::from(n as i16) - 128;
        out.push(Sprite { x: place(x), y: place(y), size, attr, bank: false });
    }
    // A list that is full may lack the game's last ones.
    if own.next().is_some() && count(all) < 80 {
        out.clear();
    }
}

/// Finds the bars in the chip's sprites, first Ali's six, then an enemy's three and the weapon, and moves them outwards.
fn move_bars(rom: &[u8], vdp: &Vdp, bars: i32, [dx, dy]: [i32; 2], sprites: &mut [Place; 80]) {
    let table = (i32::from(vdp.reg[5]) & 0x7e) << 9;
    let piece = |bytes: &[u8], at: i32| [bytes.u16(at), bytes.u8(at + 2), bytes.u16(at + 4), bytes.u16(at + 6)];
    let shown = |n: i32| piece(&vdp.vram[..], table + n * 8);
    let is_bar = |n: i32, part: i32, side: i32| {
        let [y, size, attr, x] = piece(rom, bars + part * 8);
        shown(n) == [y, size, attr, (x + side) & 0xffff]
    };
    let side_of = |n: i32| (shown(n)[3] - rom.u16(bars + 6)) & 0xffff;
    let Some(first) = (0..=74).find(|&n| side_of(n) <= SIDE_MOST && (0..6).all(|i| is_bar(n + i, i, side_of(n)))) else { return };
    let side = side_of(first);
    // To the edge of the half they are in; an enemy's bar to the other.
    let shift = if side * 2 < SIDE_MOST { -dx } else { dx };
    let mut put = |n: i32, shift: i32| {
        let [y, size, attr, x] = shown(n);
        sprites[n as usize] = Place::Moved(Sprite { x: i32::from(x as i16) - 128 + shift, y: (y & 0x1ff) - 128 - dy, size, attr, bank: false });
    };
    (first..first + 6).for_each(|n| put(n, shift));
    let mut next = first + 6;
    if next <= 77 && (0..3).all(|i| is_bar(next + i, 6 + i, MIRROR - side)) {
        (next..next + 3).for_each(|n| put(n, -shift));
        next += 3;
    }
    let [y, size, attr, x] = ICON;
    if next < 80 && shown(next) == [y, size, attr, (x + side) & 0xffff] {
        put(next, shift);
    }
}

impl Island {
    /// Where the room lies when the planes show it.
    fn matches(&mut self, m: &Machine) -> Option<[Layer; 2]> {
        if !in_room(m) {
            return None;
        }
        self.second = is_live(m.ram, 1);
        self.blank = plane_cell(m.vdp, 1, 0, 0);
        let layers = [0, usize::from(self.second)].map(|record| {
            let at = STATES[record];
            let [x, y] = [m.ram.s16(at), m.ram.s16(at + 4)];
            Layer { x, y, scroll_x: m.ram.u16(at + 0x0e) & 0x3ff, scroll_y: m.ram.u16(at + 0x10) & 0x3ff }
        });
        let planes = if self.second { 0..2 } else { 0..1 };
        planes.into_iter().all(|plane| self.shows(m, plane, &layers[plane])).then_some(layers)
    }

    /// Whether the chip's picture of a plane is the room's.
    fn shows(&self, m: &Machine, plane: usize, layer: &Layer) -> bool {
        let way = |from: i32, to: i32, size: i32| ((to - from + size / 2) & (size - 1)) - size / 2;
        let (h, v) = (h_scroll(m.vdp, plane, 0), v_scroll(m.vdp, plane));
        let (x, y) = (layer.x + way(h, layer.scroll_x, PLANE[0]), layer.y + way(layer.scroll_y, v, PLANE[1]));
        let whole = |from: i32, size: i32| (from + 7) >> 3..(from + size) >> 3;
        let across = whole(x, SCREEN_WIDTH);
        let mut row = vec![0; across.len()];
        let mut wrong = 0;
        for cy in whole(y, m.vdp.picture_lines) {
            self.fill(m.ram, plane, across.start, cy, &mut row);
            let shown = across.clone().map(|cx| plane_cell(m.vdp, plane, (cx * 8 - x - h) >> 3, (cy * 8 - y + v) >> 3));
            wrong += shown.zip(&row).filter(|(shown, room)| shown != *room).count();
        }
        wrong <= MOST_WRONG
    }

    fn fill(&self, ram: &[u8], plane: usize, x: i32, y: i32, row: &mut [i32]) {
        let table = if plane == 1 && !self.second { None } else { row_of(ram, plane, y) };
        for (x, cell) in (x..).zip(row) {
            *cell = match table {
                Some((at, columns)) if (0..columns).contains(&x) => ram.u16(at + x * 2),
                _ => self.blank,
            };
        }
    }
}

impl Scene for Island {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let lines = m.vdp.picture_lines;
        self.wanted = self.bench.is_some() && round.asked.beyond(SCREEN_WIDTH, lines);
        let layers = if self.wanted { self.matches(m) } else { None };
        let shown = self.size.step(layers.is_some(), is_dark(m.vdp), false);
        // A list built in the last frame is on the chip from this one until the next is built.
        if let (true, Some(bench), Some(build)) = (std::mem::take(&mut self.built), &self.bench, self.build) {
            left_out(&bench.memory.ram[..], m.ram, build, &mut round.extras);
        }
        match layers {
            Some(layers) if shown => round.layers = layers,
            _ => round.extras.clear(),
        }
        shown.then(|| round.asked.centred(SCREEN_WIDTH, lines))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites = [Place::Game; 80];
        let (Some(build), false) = (self.build, is_dark(m.vdp)) else { return false };
        let Some(layers) = self.matches(m) else { return false };
        round.layers = layers;
        // With a zoom that cuts the picture the bars are moved even without a margin, so that they are kept inside.
        let margin = round.asked.centred(SCREEN_WIDTH, m.vdp.picture_lines);
        let wide = margin.left >= BAR_ROOM;
        if round.asked.displays_at_edges && (wide || round.cut != (0, 0)) {
            let by = [if wide { margin.left } else { 0 }, margin.top];
            move_bars(m.rom, m.vdp, build.sprites + BARS, by, &mut round.sprites);
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        self.fill(m.ram, layer, x, y, row);
    }

    fn cover(&mut self, m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let columns = row_of(m.ram, 0, y).map_or(0, |(_, columns)| columns);
        for (x, cell) in (x..).zip(row) {
            if !(0..columns).contains(&x) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Island { build: Build::of(mem.rom()), ..Island::default() };
        if let Some((build, rom)) = self.build.and_then(|build| Some((build, without_tests(mem.rom(), build)?))) {
            self.bench = Some(Bench::new(rom));
            watches.code(build.sprites as u32);
        }
    }

    /// The game is about to build its sprite list.
    fn reached(&mut self, cpu: &M68k, board: &Board) {
        if let (true, Some(bench)) = (self.wanted, &mut self.bench) {
            *bench.memory.ram = *board.mem.ram;
            // Below the game's own stack.
            let stack = (cpu.r[15] as usize & 0xffff).wrapping_sub(0x104) & 0xfffc;
            self.built = bench.run(cpu.pc, stack, LONGEST);
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.built = false;
        }
    }
}
