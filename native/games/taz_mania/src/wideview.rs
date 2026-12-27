// SPDX-License-Identifier: GPL-3.0-only
//! Taz-Mania's widescreen: in a level, both planes continued to the left and right as far as the game keeps them true.
//!
//! The planes are 512 by 256 pixels, and the game keeps plane A centred on the camera: measured while walking both ways, it
//! is true for 12 cells past each edge of the picture and stale from the 13th. Plane B is true further out.
//!
//! The camera's x is at $FFFEA8, and $EB78 adds a shake ($FFFE98) to it for the chip, which shows it up to two of the game's
//! steps late. Past the ends of the level the planes hold what the game left there, so near an end the picture has the
//! console's size, as it has outside levels.

use crate::pieces::{display, Pieces, CLIPS};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, mirrored, plane_row, Grow, Layer, Machine, Margins, Place, Round, Scene};

const SCREEN_WIDTH: i32 = 320;
/// Width of the planes in pixels.
const PLANE: i32 = 512;
/// The widest margin at each side. At 89 pixels a 13th cell would show.
const MOST: i32 = 88;

const CAMERA_X: i32 = 0xfea8;
const SHAKE_X: i32 = 0xfe98;
/// Where the camera stops at the left and at the right.
const CAMERA_LEAST: i32 = 0xfebc;
const CAMERA_MOST: i32 = 0xfebe;
/// 0 on the title screen, whose picture pans as a level does.
const LEVEL: i32 = 0xd020;
const LEVELS: i32 = 18;
/// Where the camera stops at the right on the title screen. The intermission has the new level's number and still this.
const TITLE_PAN: i32 = 704;
/// Pixels the chip may be behind the camera: 13 were measured.
const LAG: i32 = 16;

/// The camera's x and its ends.
pub struct Camera {
    pub x: i32,
    pub least: i32,
    pub most: i32,
}

pub fn camera(ram: &[u8]) -> Camera {
    Camera { x: ram.s16(CAMERA_X), least: ram.s16(CAMERA_LEAST), most: ram.s16(CAMERA_MOST) }
}

/// The level, once its own camera is set.
pub fn level(ram: &[u8]) -> Option<i32> {
    let level = ram.u16(LEVEL);
    ((1..=LEVELS).contains(&level) && camera(ram).most != TITLE_PAN).then_some(level)
}

/// 320 pixels wide, planes of 64 by 32 cells at $C000 and $E000, one scroll for the whole screen, no window.
fn laid_out(m: &Machine) -> bool {
    let r = &m.vdp.reg;
    let below = r[18] & 0x1f;
    r[12] & 0x81 == 0x81
        && r[16] & 0x33 == 1
        && r[11] & 7 == 0
        && r[2] & 0x38 == 0x30
        && r[4] & 7 == 7
        && r[17] == 0
        && (below == 0 || r[18] & 0x80 != 0 && below >= 28)
}

/// The level's pixel that the chip shows at the left edge, while a level is played.
pub fn shown_x(m: &Machine) -> Option<i32> {
    let Camera { x, least, most } = camera(m.ram);
    let x = x + m.ram.s16(SHAKE_X);
    if !laid_out(m) || m.ram.s16(LEVEL) <= 0 || least < 0 || most <= least || !(least..=most).contains(&x) {
        return None;
    }
    let behind = ((x + h_scroll(m.vdp, 0, 0) + PLANE / 2) & (PLANE - 1)) - PLANE / 2;
    (behind.abs() <= LAG).then_some(x - behind)
}

#[derive(Default)]
pub struct Level {
    wide: Grow<60>,
    /// The level's first column.
    first: i32,
    pieces: Pieces,
    /// The cartridge has the code that `pieces` listens to.
    known: bool,
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        self.pieces.next_frame();
        let spare = round.asked.width - SCREEN_WIDTH;
        let right = (spare / 2).min(MOST);
        let left = (spare - right).min(MOST);
        let Camera { least, most, .. } = camera(m.ram);
        let good = left + right > 0 && shown_x(m).is_some_and(|x| x >= least && x + right <= most);
        if !self.wide.step(good, is_dark(m.vdp), || true) {
            return None;
        }
        let x = shown_x(m)?;
        self.first = least >> 3;
        round.layers = [Layer { x, y: 0, scroll_x: h_scroll(m.vdp, 0, 0), scroll_y: 0 }, Layer::at(0, 0)];
        Some(Margins { left, right, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites.fill(Place::Game);
        let list = display(m, round, self.known);
        self.pieces.collect(&list, &mut round.extras);
        laid_out(m)
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        plane_row(m.vdp, layer, x, y, row);
        if layer == 0 {
            for (x, cell) in (x..self.first).zip(row) {
                let (x, turn) = mirrored(x, self.first);
                plane_row(m.vdp, 0, x, y, core::slice::from_mut(cell));
                *cell ^= turn;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        let rom = mem.rom();
        let known = CLIPS.iter().all(|&at| {
            let at = at as i32;
            // cmpi.w #96,d6; a branch; cmpi.w #448,d6
            rom.u16(at) == 0x0c46 && rom.u16(at + 2) == 96 && rom.u16(at + 8) == 448
        });
        *self = Level { known, ..Level::default() };
        if known {
            CLIPS.iter().for_each(|&at| watches.code(at));
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.pieces.reached(cpu, board);
    }
}
