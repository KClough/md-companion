// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen for the levels: both planes from the level's own grids, the creatures and things around the console's
//! picture, and the bar of the three bags split to the corners.

use crate::far::Far;
use crate::level::{area, cell, cells_of, playing};
use shared::Bytes;
use widescreen::{is_dark, Corners, Ends, Layer, Machine, Margins, Panel, Place, Round, Scene, Sprite, To, BLACK};

/// The planes' positions in the level, the sign of the first turned.
const CAMERAS: i32 = 0x9738;
/// The bar's lines, and the column between Baleog and Olaf where it is split: Erik and Baleog go to the left corner,
/// Olaf and the bin to the right.
const BAR: i32 = 48;
const SPLIT: i32 = 188;
const NOWHERE: Place = Place::Round(Sprite { x: 0, y: 0x4000, size: 0, attr: 0, bank: false });

#[derive(Default)]
pub struct Level {
    /// The level's size in cells.
    cells: (i32, i32),
    far: Far,
}

/// Where the planes are. The camera can be a step ahead of the displayed frame, so the scroll words sent to the chip
/// count, with the window's offset and any shake.
fn place(m: &Machine, round: &mut Round) {
    let table = (m.vdp.reg[13] as i32 & 63) << 10;
    for (plane, layer) in round.layers.iter_mut().enumerate() {
        let at = CAMERAS + plane as i32 * 4;
        let (x, y) = (-m.ram.s16(at), m.ram.s16(at + 2));
        let across = m.vdp.vram[..].u16(table + plane as i32 * 2);
        let down = m.vdp.vsram[plane] as i32;
        *layer = Layer {
            x: x + (((-across - x + 256) & 511) - 256),
            y: y + (((down - y + 128) & 255) - 128),
            scroll_x: across,
            scroll_y: down,
        };
    }
}

impl Level {
    fn outside(&self, x: i32, y: i32) -> bool {
        x < 0 || y < 0 || x >= self.cells.0 || y >= self.cells.1
    }

    /// Whether plane A holds the level where it is placed. Behind the bags it has old rows, so whole cells under the
    /// bar are sampled.
    fn matches(&self, m: &Machine, round: &Round) -> bool {
        let base = (m.vdp.reg[2] as i32 & 56) << 10;
        let Layer { x, y, .. } = round.layers[0];
        ((y + BAR + 7) >> 3..(y + 224) >> 3).step_by(4).all(|row| {
            ((x + 7) >> 3..(x + 320) >> 3).step_by(4).all(|column| {
                let at = base + (row & 31) * 128 + (column & 63) * 2;
                let want = if self.outside(column, row) { 0 } else { cell(m.ram, 0, column, row) };
                m.vdp.vram[..].u16(at) == want
            })
        })
    }
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let asked = round.asked;
        let size = area(m.ram).filter(|_| asked.beyond(320, 224) && playing(m.vdp, m.ram))?;
        if m.vdp.reg[16] != 1 || m.vdp.reg[11] & 7 != 0 {
            return None;
        }
        self.far.before_frame(m);
        self.cells = (size.0 >> 3, size.1 >> 3);
        place(m, round);
        self.matches(m, round).then(|| asked.centred(320, 224))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.extras.clear();
        round.sprites = [Place::Game; 80];
        round.panel = None;
        if is_dark(m.vdp) {
            return false;
        }
        place(m, round);
        if !self.matches(m, round) {
            return false;
        }
        let corners = round.asked.displays_at_edges;
        if corners {
            // The bar's sprites go with it.
            round.sprites[..8].fill(NOWHERE);
        }
        let Layer { x, y, .. } = round.layers[0];
        self.far.take(m, x, y, round.margins, &mut round.extras, &mut round.bank);
        let table = (m.vdp.reg[5] as i32 & 0x7e) << 9;
        for &first in &self.far.unsent {
            for (n, place) in round.sprites.iter_mut().enumerate().skip(8) {
                let tile = m.vdp.vram[..].u16(table + n as i32 * 8 + 4) & 0x7ff;
                if (first..first + 16).contains(&tile) {
                    *place = NOWHERE;
                }
            }
        }
        let split = Corners { split: SPLIT, below: 0, blank: 0, ends: Ends::None };
        let to = if corners { To::Corners(split) } else { To::Middle };
        round.panel = Some(Panel { lines: BAR, bottom: false, to });
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let (width, height) = cells_of(m.ram, layer);
        if width == 0 || height == 0 {
            return;
        }
        for (x, out) in (x..).zip(row) {
            if layer != 0 || !self.outside(x, y) {
                *out = cell(m.ram, layer, x, y);
            }
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, out) in (x..).zip(row) {
            if self.outside(x, y) {
                *out = BLACK;
            }
        }
    }
}
