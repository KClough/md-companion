// SPDX-License-Identifier: GPL-3.0-only
//! In a match, more of the pitch to the left and right of the console's own picture. The pitch is 640 pixels wide and
//! the console shows 320.
//!
//! Plane B is the pitch: the game keeps all 80 x 144 cells in work RAM ($FF1106) and copies the 41 x 24 round the camera
//! ($FF00A8, $FF00AA) to the plane's second row; the chip scrolls by the last three bits. The window covers the whole
//! screen in front of it: a black row on top, the status bar in rows 24 and 25, two black rows, and the television in
//! the corner. The sides carry on its black rows. Every man, the ball, coins and power-ups have their place in work RAM
//! all the time, but the routine that draws them ($D852) leaves out what lies outside the console's picture. So a copy of
//! that routine, whose edge is wider, is run on a processor of its own over a copy of work RAM, and what the console left
//! out is drawn in the sides with the tiles it asks for. Work RAM is read at the moment the game sends the finished
//! picture to the chip ($D68C), which is every other frame or later. A replay holds only what the console showed: the
//! sides are black while one runs.

use crate::facts::{known_cartridge, CAMERA_X, CAMERA_Y};
use crate::screen::{self, Screen};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::{Bus, M68k};
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::Place;
use widescreen::*;

const WIDTH: i32 = 320;
const CELLS_X: i32 = 80;
const CELLS_Y: i32 = 144;
/// The pitch's cells in work RAM, and the plane the chip shows them from.
const PITCH_CELLS: i32 = 0x1106;
const PLANE: i32 = 0xe000;
/// Black in front of everything, as the window has it.
const BLACK_CELL: i32 = 0xc6e3;
/// The see-through tile the window is filled with: tile 0 is a piece of the wall.
const EMPTY_CELL: i32 = 0x06e2;
/// Tiles from here on are loaded for what is in the picture (domes, coins, the ball): the sides take them from the bank.
const LOADED_FROM: i32 = 0x608;
/// The men's tiles, always in video memory: 73 pictures of 16 tiles.
const MEN_ROM: usize = 0x35dca;
const MEN_VRAM: usize = 0x2f00;
const MEN_BYTES: usize = 0x490 * 32;
/// The routine that lists what to draw, and the places changed in the copy.
const DRAW: u32 = 0xd852;
const LIST: i32 = 0x7000;
const LIST_MOST: i32 = 0x50;
const STACK: usize = 0x7ff0;
const COUNT: i32 = 0xe8de;
const TILE_JOBS: i32 = 0xe8e0;
const TILE_JOBS_END: i32 = 0xe9e0;
const REPLAY_ON: i32 = 0x1084;
/// The routine that sends the finished picture to the chip, and where the replay calls it from.
const SEND: u32 = 0xd68c;
const REPLAY_BACK: u32 = 0xdb9a;
/// The picture grows at a dark frame, or after this many frames of a match in a row.
const GROW_AFTER: u32 = 30;
/// Cells of the plane that may differ from the pitch: one overlay the game draws late.
const GRACE: i32 = 16;
/// Sides of the picture at most, so that the routine's sums stay in range.
const SIDE_MOST: i32 = 160;

fn put16(bytes: &mut [u8], at: usize, value: i32) {
    bytes[at..at + 2].copy_from_slice(&(value as u16).to_be_bytes());
}

/// The routine is where it was checked.
fn same_routine(rom: &[u8]) -> bool {
    rom.u32(0xdd8e) == 0x0c41_0140 && rom.u32(0xde5e) == 0x23fc_00ff && rom.u16(0xde62) == 0xe7da && rom.u16(0xde8c) == 0x20
}

/// The processor of its own: the cartridge with the drawing routine's right edge moved out, a longer list in free memory
/// and no writes to the chip, and 64 KB of work RAM.
struct Twin {
    rom: Vec<u8>,
    ram: Box<[u8; 0x10000]>,
}

impl Twin {
    fn widen(&mut self, side: i32) {
        put16(&mut self.rom, 0xdd90, WIDTH + 2 * side);
        put16(&mut self.rom, 0xde62, LIST);
        put16(&mut self.rom, 0xde8c, LIST_MOST);
        // The multipliers on the walls are written to the chip at once: left out.
        put16(&mut self.rom, 0xd87c, 0x4e71);
        put16(&mut self.rom, 0xd87e, 0x4e71);
    }
}

impl Bus for Twin {
    fn read8(&mut self, _cpu: &mut M68k, at: u32) -> u32 {
        let byte = if at >= 0xe0_0000 { self.ram.get(at as usize & 0xffff) } else { self.rom.get(at as usize) };
        byte.map_or(0xff, |&b| b.into())
    }
    fn read16(&mut self, cpu: &mut M68k, at: u32) -> u32 {
        self.read8(cpu, at & !1) << 8 | self.read8(cpu, at | 1)
    }
    fn write8(&mut self, _cpu: &mut M68k, at: u32, value: u32) {
        if at >= 0xe0_0000 {
            self.ram[at as usize & 0xffff] = value as u8;
        }
    }
    fn write16(&mut self, cpu: &mut M68k, at: u32, value: u32) {
        self.write8(cpu, at & !1, value >> 8);
        self.write8(cpu, at | 1, value);
    }
}

#[derive(Default)]
pub struct Pitch {
    twin: Option<Twin>,
    /// The width of each side now wanted; 0 outside a match.
    side: i32,
    on: bool,
    waited: u32,
    replay: bool,
    /// Pictures in a row that were not the pitch where we thought it was.
    wrong: u32,
    /// The copy's work RAM holds a picture's cells, with the coins and power-ups the console left out laid on them.
    read: bool,
    /// Where the pitch's picture stands, and the side it was read with.
    origin: [i32; 2],
    extras: Vec<Sprite>,
    /// Tiles to lay into the bank: from the cartridge, to this place, so many bytes.
    jobs: Vec<(usize, usize, usize)>,
    men_laid: bool,
}

impl Pitch {
    fn forget(&mut self) {
        (self.on, self.replay, self.read, self.waited, self.wrong) = (false, false, false, 0, 0);
    }

    /// Runs the wider drawing routine over a copy of work RAM; what the console leaves out goes into the extra sprites.
    fn look(&mut self, ram: &[u8]) {
        let side = self.side;
        let Some(twin) = &mut self.twin else { return };
        twin.widen(side);
        twin.ram.copy_from_slice(ram);
        put16(&mut twin.ram[..], CAMERA_X as usize, ram.u16(CAMERA_X) - side);
        put16(&mut twin.ram[..], REPLAY_ON as usize, 0);
        // A return address no routine has: where the run ends.
        twin.ram[STACK..STACK + 4].fill(0);
        let mut cpu = M68k::new();
        cpu.set_sr(0x2700);
        cpu.r[15] = 0xffff_0000 | STACK as u32;
        cpu.pc = DRAW;
        for _ in 0..60_000 {
            if cpu.pc == 0 || cpu.halted {
                break;
            }
            cpu.step(twin);
        }
        self.read = true;
        self.extras.clear();
        let bytes = &twin.ram[..];
        let camera = [(bytes.u16(CAMERA_X) + side) & 0xffff, bytes.u16(CAMERA_Y)];
        self.origin = [camera[0], camera[1] - 8];
        if cpu.pc != 0 {
            return;
        }
        let mut at = TILE_JOBS;
        while at < TILE_JOBS_END && at < bytes.u16(TILE_JOBS_END + 2) {
            let (from, size) = (bytes.u32(at) as usize, bytes.u16(at + 6) as usize * 32);
            if from + size <= twin.rom.len() && size <= 0x10000 {
                self.jobs.push((from, (bytes.u16(at + 4) as usize).min(0x10000 - size), size));
            }
            at += 8;
        }
        for i in 0..bytes.u16(COUNT).min(LIST_MOST) {
            let at = LIST + i * 8;
            let x = bytes.u16(at + 6) - 0x80 - side;
            let size = bytes.u8(at + 2);
            if x > -((((size >> 2) & 3) + 1) * 8) && x < WIDTH {
                continue;
            }
            self.extras.push(Sprite { x, y: bytes.u16(at) - 0x80, size, attr: bytes.u16(at + 4), bank: true });
        }
    }

    /// Cells of the console's plane that are not the pitch's at the place last read.
    fn differ(&self, vram: &[u8]) -> i32 {
        let Some(twin) = &self.twin else { return 0 };
        let (x, y) = (self.origin[0] >> 3, (self.origin[1] + 8) >> 3);
        let mut bad = 0;
        for cy in (0..23).step_by(2) {
            for cx in 0..40 {
                let shown = vram.u16(PLANE + ((cy + 1) * 64 + cx) * 2);
                let kept = twin.ram.u16(PITCH_CELLS + ((y + cy) * CELLS_X + x + cx) * 2);
                // What lies on the pitch is laid and lifted a picture at a time: its cells are no part of the check.
                bad += i32::from(shown != kept && shown & 0x7ff < LOADED_FROM && kept & 0x7ff < LOADED_FROM);
            }
        }
        bad
    }
}

impl Scene for Pitch {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let side = ((round.asked.width - WIDTH).max(0) >> 1).min(SIDE_MOST);
        let playing = self.twin.is_some() && side > 0 && screen::now() == Screen::Match;
        let dark = is_dark(m.vdp);
        self.side = if playing { side } else { 0 };
        if !playing {
            self.forget();
        } else {
            // The picture sent since the last look must be the pitch where we thought it was.
            if self.read && !self.replay {
                self.wrong = if self.differ(&m.vdp.vram) <= GRACE { 0 } else { self.wrong + 1 };
            }
            // The result is drawn inside the match's own routine, on a screen gone dark: the size goes back there.
            if dark && self.wrong > 1 {
                (self.on, self.read) = (false, false);
            }
            if !self.on && self.read && self.wrong < 2 {
                self.waited += 1;
                self.on = dark || self.waited > GROW_AFTER;
            }
        }
        self.on.then(|| Margins { left: side, right: side, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !(self.on && self.read && self.wrong < 2 && !self.replay) {
            return false;
        }
        if !self.men_laid {
            if let Some(men) = m.rom.get(MEN_ROM..MEN_ROM + MEN_BYTES) {
                round.bank.tiles_mut()[MEN_VRAM..MEN_VRAM + MEN_BYTES].copy_from_slice(men);
            }
            self.men_laid = true;
        }
        for (from, to, size) in self.jobs.drain(..) {
            if let Some(tiles) = m.rom.get(from..from + size) {
                round.bank.tiles_mut()[to..to + size].copy_from_slice(tiles);
            }
        }
        round.sprites = [Place::Game; 80];
        round.extras.clear();
        round.extras.extend_from_slice(&self.extras);
        let [x, y] = self.origin;
        let (scroll_x, scroll_y) = (-(x & 7) & 0x3ff, (y + 8) & 7);
        round.layers = [Layer { x: 0, y: 0, scroll_x, scroll_y }, Layer { x, y, scroll_x, scroll_y }];
        round.primary = 1;
        true
    }

    fn cells(&mut self, _m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 0 {
            row.fill(if y <= 0 || y >= 24 { BLACK_CELL } else { EMPTY_CELL });
            return;
        }
        let Some(twin) = &self.twin else { return };
        for (x, cell) in (x..).zip(row) {
            if (0..CELLS_X).contains(&x) && (0..CELLS_Y).contains(&y) {
                let entry = twin.ram.u16(PITCH_CELLS + (y * CELLS_X + x) * 2);
                *cell = if entry & 0x7ff >= LOADED_FROM { 0x10000 | entry } else { entry };
            }
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if !(0..CELLS_X).contains(&x) || !(0..CELLS_Y).contains(&y) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        let rom = mem.rom();
        self.twin = (known_cartridge(rom) && same_routine(rom))
            .then(|| Twin { rom: rom.to_vec(), ram: Box::new([0; 0x10000]) });
        self.men_laid = false;
        if self.twin.is_some() {
            watches.code(SEND);
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        if self.side == 0 {
            return;
        }
        let ram = &board.mem.ram[..];
        self.replay = ram.u32((cpu.r[15] & 0xfffe) as i32) == REPLAY_BACK;
        if !self.replay {
            self.look(ram);
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.forget();
        }
    }
}
