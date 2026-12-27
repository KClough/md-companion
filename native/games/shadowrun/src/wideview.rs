// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen while the party walks an area. The game keeps the whole area in work RAM, so what it changes there shows in the
//! margins too. The party's panel, 48 pixels of the window plane, goes to the right edge.
//!
//! The bigger picture is shown only while both planes hold what the grids say: the title, the menus, a talk and the Matrix
//! keep the console's size.

use crate::map::*;
use crate::objects::left_out;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::*;

/// The game's own copies of the scroll values, written with the camera: plane A's x and y, then plane B's.
const SCROLL: i32 = 0xdd08;
/// The picture grows after this many lit frames of an area in a row.
const GROW_AFTER: i32 = 30;
/// It goes back after this many lit frames in a row whose planes hold something else.
const SHRINK_AFTER: i32 = 20;

#[derive(Default)]
pub struct Area {
    on: bool,
    waited: i32,
    was_dark: bool,
    bounds: Bounds,
    /// Those the game left out, as they were one frame ago, and plane B's scroll copies then. The chip's sprite table is that
    /// old too.
    later: Vec<Sprite>,
    later_scroll: (i32, i32),
}

/// The chip is set up as for an area: 320 pixels wide, planes of 64 x 32 cells at $C000 and $E000, one scroll value, the
/// window at the right.
fn is_area(m: &Machine) -> bool {
    let r = &m.vdp.reg;
    r[12] & 0x81 == 0x81 && r[16] == 1 && r[11] & 7 == 0 && r[2] & 0x38 == 0x30 && r[4] & 7 == 7 && r[17] == 0x91
        && is_loaded(m.ram, m.rom.len())
}

/// From one scroll value to another, whichever way round is shorter.
fn way(from: i32, to: i32) -> i32 {
    ((to - from + 512) & 0x3ff) - 512
}

fn chip_scroll(vdp: &Vdp) -> (i32, i32) {
    (h_scroll(vdp, 1, 0), v_scroll(vdp, 1))
}

impl Area {
    /// Whether both planes show the area in every whole cell of the console's picture. Under the panel, past the area's end,
    /// they hold whatever the game left there, which does not count.
    fn fits(&self, m: &Machine, layers: &[Layer; 2]) -> bool {
        [1, 0].into_iter().all(|plane| {
            let layer = layers[plane];
            let (h, v) = (h_scroll(m.vdp, plane, 0), v_scroll(m.vdp, plane));
            // The planes repeat after 512 and 256 pixels.
            let x = layer.x + ((layer.scroll_x - h + 256) & 511) - 256;
            let y = layer.y + ((v - layer.scroll_y + 128) & 255) - 128;
            let (from, to) = ((x + 7) >> 3, (x + SCREEN_WIDTH) >> 3);
            let mut row = [0; 40];
            let row = &mut row[..(to - from) as usize];
            ((y + 7) >> 3..(y + SCREEN_HEIGHT) >> 3).all(|cell_y| {
                row.fill(0);
                cells(m.rom, m.ram, plane, from, cell_y, row);
                let plane_y = (cell_y * 8 - y + v) >> 3;
                (from..to).zip(&*row).all(|(cell_x, &entry)| {
                    !self.bounds.holds_cell(cell_x, cell_y) || entry == plane_cell(m.vdp, plane, (cell_x * 8 - x - h) >> 3, plane_y)
                })
            })
        })
    }

    fn turn(&mut self, m: &Machine, layers: &[Layer; 2]) {
        let dark = is_dark(m.vdp);
        let fits = self.fits(m, layers);
        self.waited = if fits == self.on { 0 } else { self.waited + 1 };
        // The first lit frame after a dark one still counts as dark.
        let grows = fits && (dark || self.was_dark || self.waited > GROW_AFTER);
        let shrinks = !fits && (dark || self.waited > SHRINK_AFTER);
        if if self.on { shrinks } else { grows } {
            self.on = !self.on;
            self.waited = 0;
        }
        self.was_dark = dark;
    }
}

impl Scene for Area {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let area = is_area(m) && round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT);
        if area {
            let (x, y) = camera(m.ram);
            let scroll = |at| m.ram.u16(SCROLL + at) & 0x3ff;
            round.layers = [0, 4].map(|at| Layer { x, y, scroll_x: scroll(at), scroll_y: scroll(at + 2) });
            self.bounds = Bounds::of(m.ram);
            self.turn(m, &round.layers);
        } else {
            (self.on, self.waited) = (false, 0);
        }
        round.extras.clear();
        if !self.on {
            self.later.clear();
            round.right_panel = 0;
            return None;
        }
        round.primary = 1;
        let (x, y) = chip_scroll(m.vdp);
        let (dx, dy) = (way(self.later_scroll.0, x), way(y, self.later_scroll.1));
        round.extras.extend(self.later.iter().map(|s| Sprite { x: s.x + dx, y: s.y + dy, ..*s }));
        self.later = left_out(m.rom, m.ram);
        self.later.truncate(80);
        self.later_scroll = (round.layers[1].scroll_x, round.layers[1].scroll_y);
        let at_edge = round.asked.displays_at_edges && round.asked.width > SCREEN_WIDTH;
        round.right_panel = if at_edge { PANEL_WIDTH } else { 0 };
        Some(round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        !is_dark(m.vdp) && self.fits(m, &round.layers)
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        cells(m.rom, m.ram, layer, x, y, row);
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if !self.bounds.holds_cell(x, y) {
                *cell = BLACK;
            }
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        // They belong to the moment before the state was loaded.
        if s.reading() {
            self.later.clear();
            self.was_dark = false;
        }
    }
}
