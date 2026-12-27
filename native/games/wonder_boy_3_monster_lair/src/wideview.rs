// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen of a round: more of the land on both sides, both layers from the lists the game draws them from, with
//! the things that stand there. At the start and the end of a run the console's picture stands nearer that end. The status
//! bar's two halves go to the corners on the black band they have on the console. Title, map and menus keep the
//! console's picture.

use crate::map::{same_code, Round as Lists, CAMERA_X, CAMERA_Y};
use crate::things::{Things, WATCHED};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{Corners, Ends, Layer, Machine, Margins, Panel, Place, Round, Scene, Sprite, To, BLACK};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
const BAR_ROWS: u8 = 6;
/// The first player's half of the bar ends here.
const SPLIT: i32 = 160;
/// Cells of the two layers that may differ from the lists: a box of words stands over the ground.
const DIFFERENT: usize = 200;

#[derive(Default)]
pub struct Land {
    /// The cartridge holds the code the addresses are of.
    known: bool,
    lists: Lists,
    things: Things,
    wide: bool,
    /// The display is off.
    dark: bool,
    /// Play has gone on from the last frame: no other moment was loaded.
    running: bool,
}

impl Land {
    /// Where the layers stand, by the chip: the game's own words may be a picture ahead.
    fn origins(m: &Machine) -> [[i32; 2]; 2] {
        let table = (i32::from(m.vdp.reg[13]) & 0x3f) << 10;
        let near = |chip: i32, own: i32| own + ((((chip - own) & 1023) + 512) & 1023) - 512;
        [0, 1].map(|p| {
            let across = near(-m.vdp.vram[..].u16(table + p as i32 * 2), m.ram.u16(CAMERA_X[p]));
            [across, near(i32::from(m.vdp.vsram[p]), m.ram.s16(CAMERA_Y[p]))]
        })
    }

    /// Compares both planes with the lists over the console's picture.
    fn matches(&mut self, m: &Machine) -> bool {
        let reg = &m.vdp.reg;
        if reg[12] & 0x81 != 0x81 || reg[16] != 1 || reg[11] & 7 != 0 || reg[2] != 0x30 || !self.lists.read(m.rom, m.ram, true) {
            return false;
        }
        let mut differed = 0;
        for (layer, [ox, oy]) in Land::origins(m).into_iter().enumerate() {
            let (across, down) = (widescreen::h_scroll(m.vdp, layer, 0), widescreen::v_scroll(m.vdp, layer));
            for y in (oy + 7) >> 3..(oy + HEIGHT) >> 3 {
                for x in (ox + 7) >> 3..(ox + WIDTH) >> 3 {
                    let shown = widescreen::plane_cell(m.vdp, layer, (x * 8 - ox - across) >> 3, (y * 8 - oy + down) >> 3);
                    differed += usize::from(shown != self.lists.entry(m.rom, layer, x, y));
                }
            }
        }
        differed <= DIFFERENT
    }

    /// The chip keeps nine bits of a place across: what stands far to the right would come out at the far left.
    fn place_sprites(&self, m: &Machine, round: &mut Round) {
        let vram = &m.vdp.vram[..];
        let table = (i32::from(m.vdp.reg[5]) & 0x7e) << 9;
        for (n, place) in round.sprites.iter_mut().enumerate() {
            let at = table + n as i32 * 8;
            let across = vram.u16(at + 6);
            let far = (512..1024).contains(&across);
            let y = (vram.u16(at) & 511) - 128;
            let sprite = Sprite { x: across - 128, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false };
            *place = if far { Place::Round(sprite) } else { Place::Game };
        }
    }
}

impl Scene for Land {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !self.known {
            return None;
        }
        let running = std::mem::replace(&mut self.running, true);
        if !running {
            self.things.forget();
        }
        // The size changes only while nothing is shown. A loaded state may begin in the middle of a round.
        if !running || m.vdp.reg[1] & 0x40 == 0 {
            self.wide = self.lists.read(m.rom, m.ram, false);
        }
        let spare = if self.wide { (round.asked.width - WIDTH).max(0) } else { 0 };
        let width = self.lists.width;
        let left = if width > 0 { widescreen::before(WIDTH, spare, width * 8, m.ram.u16(CAMERA_X[0])) } else { spare >> 1 };
        (self.things.left, self.things.right) = (left, spare - left);
        if spare == 0 {
            return None;
        }
        round.layers = [0, 1].map(|p| {
            let (x, y) = (m.ram.u16(CAMERA_X[p]), m.ram.s16(CAMERA_Y[p]));
            Layer { x, y, scroll_x: -x, scroll_y: y }
        });
        Some(Margins { left, right: spare - left, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        self.dark = m.vdp.reg[1] & 0x40 == 0;
        round.extras.clear();
        round.panel = None;
        round.sprites.fill(Place::Game);
        if self.dark {
            return true;
        }
        if !self.matches(m) {
            return false;
        }
        self.place_sprites(m, round);
        round.extras.extend_from_slice(&self.things.shown);
        if m.vdp.reg[18] == BAR_ROWS {
            let corners = Corners { split: SPLIT, ends: Ends::Filled(0), ..Corners::default() };
            let to = if round.asked.displays_at_edges { To::Corners(corners) } else { To::Across };
            round.panel = Some(Panel { lines: i32::from(BAR_ROWS) * 8, bottom: false, to });
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = self.lists.entry(m.rom, layer, x, y);
        }
    }

    /// Black past the ends of a run, and while the console shows nothing.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        let width = self.lists.width;
        for (x, cell) in (x..).zip(row) {
            if self.dark || width > 0 && !(0..width).contains(&x) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Land { known: same_code(mem.rom()), ..Land::default() };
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
