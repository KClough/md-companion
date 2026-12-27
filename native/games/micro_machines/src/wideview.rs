// SPDX-License-Identifier: GPL-3.0-only
//! More of the track on all four sides in the races of one player against three others and in the bonus races: the
//! track from the game's own grid of blocks, the floor under a table going on as it is, and the cars and things the game
//! left out. It asks for every car and thing wherever it is, and one routine ($5D56) leaves out what falls outside the
//! console's picture. It is listened to there: what it is about to leave out is laid out here as it does the rest ($5D86
//! to $5EFC), from the same list of shapes. All their tiles are in video memory. In a head-to-head race a car that leaves
//! the console's picture loses the point ($1A90), so there the picture stays the console's.

use crate::track::*;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::Place;
use widescreen::*;

const WIDTH: i32 = 256;
const LINES: i32 = 224;
/// In video memory: the sideways scroll, a word for each plane, and the plane behind the track, 64 x 32 cells.
const SCROLL: i32 = 0xf000;
const BEHIND: i32 = 0xe000;
/// The planes show the track when no more of the cells on screen differ from it.
const MISMATCH_LIMIT: usize = 24;

/// 32 bytes a shape: cells across and down, colours, first tile, the places it is drawn at (least and most x, then y),
/// its middle.
const SHAPES: i32 = 0x8396;
const SHAPE_COUNT: i32 = 0x80b6;
/// The shapes' routine with a place in the world, before the camera is taken off; and with a place on the picture, for
/// the status display.
const ASKED: u32 = 0x5d66;
const ASKED_FIXED: u32 = 0x5d44;
/// The list goes to the chip.
const SENT: u32 = 0x5f14;
/// How many sprites the list has so far.
const LIST_COUNT: i32 = 0x8366;
/// A car's shape (negative: not drawn), flips, colours, and height over the ground.
const CAR_SHAPE: i32 = 0x3a;
const CAR_FLIPS: i32 = 0x3c;
const CAR_COLOURS: i32 = 0x98;
const CAR_HEIGHT: i32 = 0x40;
const CHOPPERS: i32 = 7;
/// The most sprites laid out beside the console's picture.
const MOST: usize = 120;
/// Sprites in the chip's list.
const LIST_MAX: usize = 80;

/// What stands beside one picture, and where the status display's sprites lie in the chip's list.
#[derive(Clone, Default)]
struct List {
    sprites: Vec<Sprite>,
    from: usize,
    to: usize,
}

#[derive(Default)]
pub struct Track {
    is_known: bool,
    change: Change,
    margins: Option<Margins>,
    /// Beside the picture on the screen now, and in the one the game is making.
    shown: List,
    next: List,
    /// The next frame does not follow the one before: a state was loaded.
    jumped: bool,
}

impl Track {
    /// Where the chip shows the track now. It holds the camera's whole number sideways and ten bits of its height.
    fn place(m: &Machine) -> [Layer; 2] {
        let camera = m.ram.s16(CAMERA_Y);
        [0, 1].map(|layer| {
            let across = m.vdp.vram.s16(SCROLL + layer * 2);
            let down = i32::from(m.vdp.vsram[layer as usize]);
            let y = if layer == 0 { camera + (((down - camera + 512) & 1023) - 512) } else { down };
            Layer { x: -across, y, scroll_x: across, scroll_y: down }
        })
    }

    /// The chip shows the track of a race that has no edge to fall out of.
    fn matches(&self, m: &Machine) -> bool {
        let reg = &m.vdp.reg;
        let video = reg[12] & 0x81 == 0 && reg[2] == 0x30 && reg[4] == 7 && reg[13] == 0x3c && reg[16] == 1;
        if !self.is_known || !video || m.ram.u16(PLAYERS) != 1 || m.ram.u16(VEHICLE) > BONUS_VEHICLE {
            return false;
        }
        let at = Self::place(m)[0];
        let mut row = [0; 32];
        let first = (at.x + 7) >> 3;
        let row = &mut row[..(((at.x + WIDTH) >> 3) - first) as usize];
        let mut wrong = 0;
        for y in (at.y + 7) >> 3..(at.y + LINES) >> 3 {
            plane_row(m.vdp, 0, first, y, row);
            wrong += row.iter().zip(first..).filter(|&(&cell, x)| cell != track_entry(m.ram, x, y)).count();
        }
        wrong <= MISMATCH_LIMIT
    }

    /// One shape at a place on the picture: nothing when the game draws it itself or it is too far away.
    fn ask(margins: Margins, ram: &[u8], list: &mut List, shape: i32, [x, y]: [i32; 2], colours: u32, flips: u32) {
        if shape < 0 || shape >= ram.u16(SHAPE_COUNT) * 32 {
            return;
        }
        let at = SHAPES + shape;
        if x >= ram.s16(at + 8) && x <= ram.s16(at + 10) && y >= ram.s16(at + 12) && y <= ram.s16(at + 14) {
            return;
        }
        let (across, down) = (ram.u16(at), ram.u16(at + 2));
        if across > 16 || down > 16 {
            return;
        }
        let (x, y) = (x - ram.s16(at + 16), y - ram.s16(at + 18));
        let Margins { left, right, top, bottom } = margins;
        if x >= WIDTH + right || x + across * 8 <= -left || y >= LINES + bottom || y + down * 8 <= -top {
            return;
        }
        let bits = (flips | (colours << 4)) as i32;
        let attr = ((bits & 0x10) << 11) | ((ram.u16(at + 4) & 3) << 13) | ((bits & 3) << 11);
        let mut tile = ram.u16(at + 6);
        // A shape of more than 4 x 4 cells is several sprites, their tiles one after the other.
        for column in (0..across).step_by(4) {
            let wide = (across - column).min(4);
            let px = x + (if bits & 1 != 0 { across - column - wide } else { column }) * 8;
            for row in (0..down).step_by(4) {
                let high = (down - row).min(4);
                let py = y + (if bits & 2 != 0 { down - row - high } else { row }) * 8;
                if list.sprites.len() < MOST {
                    let size = ((wide - 1) << 2) | (high - 1);
                    list.sprites.push(Sprite { x: px, y: py, size, attr: attr | (tile & 0x7ff), bank: false });
                }
                tile += wide * high;
            }
        }
    }

    /// After a load or a rewind, or when the picture has just grown: the cars from their own records.
    fn again(&mut self, m: &Machine) {
        self.next = List::default();
        self.shown = List::default();
        let Some(margins) = self.margins else { return };
        let ram = m.ram;
        for i in 0..ram.u16(CAR_COUNT).min(4) {
            let car = CARS + i * CAR;
            let shape = ram.s16(car + CAR_SHAPE);
            if shape < 0 {
                continue;
            }
            let up = if ram.u16(VEHICLE) == CHOPPERS { 0 } else { ram.s16(car + CAR_HEIGHT) >> 7 };
            let place = [ram.s16(car + CAR_X) + up - ram.s16(CAMERA_X), ram.s16(car + CAR_Y) + up - ram.s16(CAMERA_Y)];
            let (colours, flips) = (ram.u16(car + CAR_COLOURS) as u32, ram.u16(car + CAR_FLIPS) as u32);
            Self::ask(margins, ram, &mut self.shown, shape * 32, place, colours, flips);
        }
    }
}

impl Scene for Track {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let jumped = std::mem::take(&mut self.jumped);
        let wide = self.matches(m);
        let shown = self.change.step(wide, is_dark(m.vdp), jumped) && round.asked.beyond(WIDTH, LINES);
        let was = self.margins.is_some();
        self.margins = shown.then(|| round.asked.centred(WIDTH, LINES));
        if jumped || !was {
            self.again(m);
        }
        self.margins
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !self.matches(m) {
            return false;
        }
        round.sprites = [Place::Game; 80];
        if round.asked.displays_at_edges {
            let list = (i32::from(m.vdp.reg[5]) & 0x7f) << 9;
            let Margins { left, top, .. } = round.margins;
            for i in self.shown.from..self.shown.to.min(LIST_MAX) {
                let at = list + i as i32 * 8;
                let (x, y) = (m.vdp.vram.u16(at + 6) & 0x1ff, m.vdp.vram.u16(at) & 0x1ff);
                let size = i32::from(m.vdp.vram[(at + 2) as usize & 0xffff]);
                let attr = m.vdp.vram.u16(at + 4);
                round.sprites[i] = Place::Moved(Sprite { x: x - 128 - left, y: y - 128 - top, size, attr, bank: false });
            }
        }
        round.extras.clear();
        round.extras.extend_from_slice(&self.shown.sprites);
        round.layers = Self::place(m);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = if layer == 0 { track_entry(m.ram, x, y) } else { m.vdp.vram.u16(BEHIND + ((y & 31) * 64 + (x & 63)) * 2) };
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.is_known = known_cartridge(mem.rom());
        if self.is_known {
            [ASKED, ASKED_FIXED, SENT].into_iter().for_each(|at| watches.code(at));
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        let Some(margins) = self.margins else { return };
        let ram = &board.mem.ram[..];
        let word = |n: u32| i32::from(n as u16 as i16);
        match cpu.pc {
            ASKED => {
                let shape = (cpu.r[9] & 0xffff) as i32 - SHAPES;
                let place = [word(cpu.r[0].wrapping_sub(ram.s16(CAMERA_X) as u32)), word(cpu.r[1].wrapping_sub(ram.s16(CAMERA_Y) as u32))];
                Self::ask(margins, ram, &mut self.next, shape, place, cpu.r[3], cpu.r[4]);
            }
            // Only the status display is asked for with a place on the picture, one sprite each and all in a row.
            ASKED_FIXED => {
                let at = ram.u16(LIST_COUNT) as usize;
                if self.next.to == 0 {
                    self.next.from = at;
                }
                self.next.to = at + 1;
            }
            SENT => {
                // An empty list: the game is not done with the next picture, or draws none.
                let next = std::mem::take(&mut self.next);
                if ram.u16(LIST_COUNT) != 0 {
                    self.shown = next;
                }
            }
            _ => {}
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        self.jumped |= s.reading();
    }
}
