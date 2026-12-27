// SPDX-License-Identifier: GPL-3.0-only
//! A bigger picture of the table: the lane beside it at all times, and more of it above and below, from the game's own
//! map in work RAM with the targets and monsters that stand there. The display with the score goes along the foot of the
//! picture. Bonus stages and titles are other pictures and keep the console's size.
//!
//! The game puts every target, monster and flipper of the table on it when the level begins, and leaves a piece out of
//! its sprite list only when the piece is above or below its own picture; far away things sleep and are left out whole
//! ($67CD4, $67B48). The same pieces are laid out here from the same records.

use crate::table::*;
use mdengine::game::Watches;
use mdengine::genesis::Mem;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::*;

const SCREEN: i32 = 320;
const LINES: i32 = 224;
/// The display: the window plane's last three rows. On the way up to a bonus stage it is off, and the table goes on there.
const DISPLAY: i32 = 24;
const DISPLAY_ROW: u8 = 0x99;
/// The camera's height where every ball begins. While the screen is still black the picture takes its size for it.
const START: i32 = 0x248;
/// Set once the sprite list for the next picture is whole ($67CC0).
const LIST_DONE: i32 = 0x827c;
/// Lines above and below the console's picture in which the game still keeps a piece.
const KEPT_ABOVE: i32 = 32;
const KEPT_BELOW: i32 = 224;
const MOST: usize = 200;
/// The planes show the table when no more than this many of the cells on screen differ.
const DIFFERENT: i32 = 24;
const PLANE_A: i32 = 0xc000;

/// A 9-bit number with its sign, as the chip reads a scroll.
fn sext9(n: i32) -> i32 {
    (n << 23) >> 23
}

/// Rows of the table above the console's picture, of `spare` for both sides: as many as below it, and less near an end of
/// the table. `lines`: rows of it in the console's.
fn rows_above(spare: i32, camera: i32, lines: i32) -> i32 {
    let down = lines + spare;
    let wanted = if down >= HEIGHT {
        camera + ((down - HEIGHT) >> 1)
    } else {
        camera.min((spare >> 1).max(camera + down - HEIGHT))
    };
    wanted.min(spare).max(0)
}

/// Columns left of it: the table stays in the middle while the game's own picture moves over to the lane.
fn columns_left(across: i32, camera: i32) -> i32 {
    (camera + ((across - WIDTH) >> 1)).min(across - SCREEN - 1).max(1)
}

/// Where the chip shows the table now. The camera in memory may be a step ahead: the scroll has its low eight bits.
fn place(m: &Machine) -> [Layer; 2] {
    let camera = m.ram.u16(CAMERA);
    [0, 1].map(|layer| {
        let across = m.vdp.vram.s16(layer as i32 * 2);
        let down = i32::from(m.vdp.vsram[layer]);
        Layer {
            x: -sext9(across),
            y: camera + (((down - camera) << 24) >> 24),
            scroll_x: across & 0x3ff,
            scroll_y: down & 0x3ff,
        }
    })
}

/// The planes hold the table where the camera is.
fn matches(m: &Machine) -> bool {
    let (reg, vsram) = (&m.vdp.reg, &m.vdp.vsram);
    let set_up = reg[12] & 0x81 == 0x81 && reg[2] == 0x30 && reg[4] == 7 && reg[16] == 1 && reg[13] == 0;
    if !set_up || reg[11] & 7 != 0 || vsram[0] != vsram[1] || (reg[18] != DISPLAY_ROW && reg[18] != 0) || m.ram.u8(AWAY) != 0 {
        return false;
    }
    let Layer { x, y, .. } = place(m)[0];
    let (across, down) = (m.vdp.vram.u16(0) & 0x3ff, i32::from(vsram[0]) & 0x3ff);
    let mut bad = 0;
    for cy in (y + 7) >> 3..(y + LINES) >> 3 {
        let row = PLANE_A + (((cy * 8 - y + down) & 255) >> 3) * 128;
        for cx in (x + 7) >> 3..(x + SCREEN) >> 3 {
            let shown = m.vdp.vram.u16(row + (((cx * 8 - x - across) & 511) >> 3) * 2);
            bad += i32::from(shown != entry(m.ram, 0, cx, cy));
        }
        if bad > DIFFERENT {
            return false;
        }
    }
    true
}

#[derive(Default)]
pub struct Table {
    size: Change,
    known: bool,
    jumped: bool,
    far: Vec<Sprite>,
}

impl Table {
    /// The pieces the console leaves out, round a picture with these margins. A frame the game was too slow for keeps
    /// the last list, as the chip does.
    fn lay(&mut self, m: &Machine, margins: Margins) {
        if m.ram.u8(LIST_DONE) == 0 {
            return;
        }
        self.far.clear();
        let across = m.ram.s16(ACROSS);
        let camera = m.ram.u16(CAMERA);
        for thing in things(m.ram) {
            let sleeps = m.ram.u8(thing.at + 0x45) >= 0x80;
            let x = sext9(thing.x + across);
            let (record, frame) = (m.ram.address(thing.at), m.ram.u16(thing.at + 0x42));
            pieces(m.rom, m.ram, record, frame, x, thing.y - camera, |px, py, size, attr| {
                if !sleeps && py >= -KEPT_ABOVE && py < KEPT_BELOW {
                    return;
                }
                let (wide, high) = (((size >> 2) + 1) * 8, ((size & 3) + 1) * 8);
                let outside = px + wide <= -margins.left
                    || px >= SCREEN + margins.right
                    || py + high <= -margins.top
                    || py >= LINES + margins.bottom;
                if !outside && self.far.len() < MOST {
                    self.far.push(Sprite { x: px, y: py, size, attr, bank: false });
                }
            });
        }
    }
}

impl Scene for Table {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !self.known {
            return None;
        }
        let dark = is_dark(m.vdp);
        let coming = dark && m.ram.u16(CAMERA) == START && m.ram.u8(AWAY) == 0;
        let on = self.size.step(coming || matches(m), dark, self.jumped);
        self.jumped = false;
        let across = round.asked.width.max(SCREEN);
        let down = round.asked.height.max(LINES);
        if !on || across < SCREEN + 2 {
            self.far.clear();
            return None;
        }
        let display = if m.vdp.reg[18] == DISPLAY_ROW { DISPLAY } else { 0 };
        let left = columns_left(across, -sext9(m.ram.s16(ACROSS)));
        let top = rows_above(down - LINES, m.ram.s16(CAMERA).max(0), LINES - display);
        let margins = Margins { left, right: across - SCREEN - left, top, bottom: down - LINES - top };
        self.lay(m, margins);
        Some(margins)
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.layers = place(m);
        round.primary = 0;
        round.extras.clone_from(&self.far);
        let panel = Panel { lines: DISPLAY, bottom: true, to: To::Tiled(8) };
        round.panel = (m.vdp.reg[18] == DISPLAY_ROW).then_some(panel);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = entry(m.ram, layer, x, y);
        }
    }

    /// Black past the ends of the table.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if x < 0 || y < 0 || x * 8 >= WIDTH || y * 8 >= HEIGHT {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, _watches: &mut Watches) {
        // A copy with its code elsewhere, or changed there, keeps the console's picture.
        *self = Table { known: same_code(mem.rom()), ..Table::default() };
    }

    fn keep(&mut self, s: &mut Stream) {
        // A loaded state may begin in the middle of a table.
        if s.reading() {
            self.jumped = true;
            self.far.clear();
        }
    }
}
