// SPDX-License-Identifier: GPL-3.0-only
//! Herzog Zwei's widescreen: in a one-player battle, the battlefield drawn past the console's picture from the map's layout
//! in work RAM. The status strip (both sides' bars, the window plane's top 32 lines) goes to the top corners: the player's
//! top left, the other side's top right. Off everywhere else (title, menus, briefings, the split screen).
//!
//! Measured on the US/Europe cartridge:
//!   In a one-player battle the chip is in H40 with planes of 64 by 32 cells, one scroll for the whole screen, and the
//!   window plane over the top 4 cell rows (register 18 = 4): the status strip, 20 columns a side. Plane A is the
//!   battlefield: every sampled cell under the strip was the layout's. The world pixel at the picture's top-left is the
//!   camera (v_camera1, read before the frame) less the strip's 32 lines down, and it keeps a fixed place against the chip's
//!   scroll: camera x + plane A's horizontal scroll = 168 (mod 512), camera y - its vertical scroll = 40 (mod 256), while
//!   flying in all four directions.
//!   Units, shots, outposts' bars and both mechs are sprites; the game places only those near the screen. The rest are
//!   placed from work RAM (`sprites`). The chip shows the list built on the frame before: the pieces are read a frame late
//!   and placed from the current origin.

use crate::panels::{in_battle, map_cell, CAMERA, SQUARES};
use crate::sprites::far_pieces;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, nearest, plane_row, v_scroll, Corners, Layer, Machine, Margins, Panel, Round, Scene, Spot, Sprite, To, BLACK};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// The window plane's status strip: 4 cell rows from the top, each side's half 20 columns.
pub const STRIP_LINES: i32 = 32;
const STRIP_SPLIT: i32 = 160;
/// Measured: camera x + plane A's scroll, and camera y - its vertical scroll, at a fixed place.
const PLANE_X: i32 = 168;
const PLANE_Y: i32 = 40;
/// The picture grows at a dark frame, or after this many frames of play in a row.
const GROW_AFTER: i32 = 60;
/// Cells under the strip that may differ from the layout: a strip being drawn while the view scrolls.
const GRACE: usize = 16;

/// The one-player battle's layout: H40, no interlace, planes 64 by 32, one scroll, the window the strip at the top.
fn battle_layout(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    reg[12] & 7 == 1 && reg[16] & 0x33 == 0x01 && reg[11] & 7 == 0 && i32::from(reg[18]) == STRIP_LINES >> 3 && in_battle(m.ram)
}

fn map_row(ram: &[u8], x: i32, y: i32, row: &mut [i32]) {
    for (x, cell) in (x..).zip(row) {
        *cell = map_cell(ram, x, y);
    }
}

/// Where the map lies, from plane A's scroll and the camera, when plane A under the strip is the layout's: the order menu
/// draws over it.
fn origin(m: &Machine) -> Option<Layer> {
    let (h, v) = (h_scroll(m.vdp, 0, 0), v_scroll(m.vdp, 0));
    let layer = Layer {
        x: nearest(m.ram.u16(CAMERA), PLANE_X - h, 512),
        y: nearest(m.ram.u16(CAMERA + 2) - STRIP_LINES, v + PLANE_Y - STRIP_LINES, 256),
        scroll_x: h,
        scroll_y: v,
    };
    let mut bad = 0;
    for line in (STRIP_LINES..SCREEN_HEIGHT).step_by(8) {
        let (mut held, mut map) = ([0; SCREEN_WIDTH as usize / 8], [0; SCREEN_WIDTH as usize / 8]);
        plane_row(m.vdp, 0, -h >> 3, (line + v) >> 3, &mut held);
        map_row(m.ram, layer.x >> 3, (layer.y + line) >> 3, &mut map);
        bad += held.iter().zip(&map).filter(|(held, map)| *held & 0x19ff != **map).count();
        if bad > GRACE {
            return None;
        }
    }
    Some(layer)
}

#[derive(Default)]
pub struct Battlefield {
    on: bool,
    /// The order menu is over the battlefield: the size stays, with black round the console's picture.
    menu: bool,
    waited: i32,
    was_dark: bool,
    /// The pieces read before the last frame: what the chip shows in this one.
    shown: Vec<Sprite>,
}

impl Scene for Battlefield {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let wanted = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && battle_layout(m);
        let origin = if wanted { origin(m) } else { None };
        let dark = is_dark(m.vdp);
        let was_dark = std::mem::replace(&mut self.was_dark, dark);
        round.extras.clear();
        let read = std::mem::take(&mut self.shown);
        self.menu = wanted && origin.is_none() && self.on && !dark;
        let margins = round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT);
        let Some(layer) = origin else {
            self.waited = 0;
            self.on = self.menu;
            return self.menu.then_some(margins);
        };
        self.shown = far_pieces(m.ram);
        self.waited = if self.on { 0 } else { self.waited + 1 };
        self.on |= dark || was_dark || self.waited > GROW_AFTER;
        if !self.on {
            return None;
        }
        round.layers = [layer; 2];
        let strip = Panel { lines: STRIP_LINES, bottom: false, to: To::Corners(Corners { split: STRIP_SPLIT, ..Corners::default() }) };
        round.panel = round.asked.displays_at_edges.then_some(strip);
        let (right, low) = (SCREEN_WIDTH + margins.right, SCREEN_HEIGHT + margins.bottom);
        let placed = read.into_iter().map(|s| Sprite { x: s.x - layer.x, y: s.y - layer.y, ..s }).filter(|s| {
            let (x1, y1) = (s.x + s.width(), s.y + s.height());
            let seen = x1 > -margins.left && y1 > -margins.top && s.x < right && s.y < low;
            // One wholly inside the console's picture is left to the game.
            seen && !(s.x >= 0 && s.y >= 0 && x1 <= SCREEN_WIDTH && y1 <= SCREEN_HEIGHT)
        });
        round.extras.extend(placed);
        Some(margins)
    }

    fn ready(&mut self, m: &Machine, _round: &mut Round) -> bool {
        self.on && !self.menu && !is_dark(m.vdp)
    }

    /// Plane A is the battlefield; plane B shows nothing in a one-player battle.
    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 0 {
            map_row(m.ram, x, y, row);
        }
    }

    /// Outside the 64 by 64 squares: black (the camera stops 320 pixels short of the right edge).
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let cells = 0..SQUARES * 4;
        for (x, cover) in (x..).zip(row) {
            if !cells.contains(&x) || !cells.contains(&y) {
                *cover = BLACK;
            }
        }
    }

    /// At the console's own size the strip is not the battlefield.
    fn spot(&self, round: &Round, x: i32, y: i32) -> Spot {
        Spot { x, y, display: round.margins == Margins::default() && y < STRIP_LINES }
    }

    fn keep(&mut self, s: &mut Stream) {
        // They belong to the moment before the state was loaded.
        if s.reading() {
            self.shown.clear();
        }
    }
}
