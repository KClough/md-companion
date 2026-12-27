// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen of Crack Down: in play, the whole act drawn round the console's picture.
//!
//! In play plane B (at $C000, 64 by 32 cells) holds the whole act, 512 by 256 pixels, and shows through an opening of 150
//! by 136 at the lower left; plane A is the panel at the right, and the window the status strip of 11 rows at the top.
//! The camera words at $FFE024 and $FFE026 agree with the chip, sometimes a frame apart: plane B's top left on the screen
//! is the act's (x, y - 88).

use crate::things::{item_entry, resting, single, sites};
use shared::Bytes;
use widescreen::{
    h_scroll, is_dark, plane_row, v_scroll, Corners, Grow, Layer, Machine, Margins, Panel, Place, Round, Scene, Sprite, To,
    BLACK,
};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
const ACT_CELLS: [i32; 2] = [64, 32];
pub const ACT_SIZE: [i32; 2] = [512, 256];
/// Lines of the status strip.
const STRIP: i32 = 88;
pub const CAMERA_X: i32 = 0xe024;
pub const CAMERA_Y: i32 = 0xe026;
/// Pixels the chip's scroll may differ from the camera words by.
const LAG: i32 = 4;

/// The act's pixel that plane B shows at the top left of the console's picture.
fn origin(m: &Machine) -> [i32; 2] {
    let y = v_scroll(m.vdp, 1) & 255;
    [-h_scroll(m.vdp, 1, 0) & 511, if y >= 128 { y - 256 } else { y }]
}

/// The chip is laid out as in play, and its scroll agrees with the camera. The demonstration shares this layout.
pub fn in_play(m: &Machine) -> bool {
    let r = &m.vdp.reg;
    let layout = r[1] & 0x40 != 0
        && r[12] & 0x81 == 0x81
        && r[16] == 1
        && r[11] & 7 == 0
        && r[2] & 0x38 == 0x38
        && r[4] & 7 == 6
        && r[17] == 0
        && i32::from(r[18]) == STRIP / 8;
    let (camera_x, camera_y) = (m.ram.u16(CAMERA_X), m.ram.u16(CAMERA_Y));
    let [x, y] = origin(m);
    layout
        && camera_x <= ACT_SIZE[0]
        && camera_y <= ACT_SIZE[1]
        && (x - camera_x).abs() <= LAG
        && (y - (camera_y - STRIP)).abs() <= LAG
}

/// The margin before the console's picture along one side: the act in the middle of `view` pixels, moved as little as
/// keeps the console's picture whole. `origin` is the act's pixel at the console's first one.
fn before_act(view: i32, screen: i32, act: i32, origin: i32) -> i32 {
    ((view - act + 1).div_euclid(2) + origin).clamp(0, (view - screen).max(0))
}

/// Whether there is room for the status strip in the top left corner.
fn corner(round: &Round) -> bool {
    round.asked.width - SCREEN_WIDTH >= 80
}

#[derive(Default)]
pub struct Act {
    wide: Grow<60>,
}

impl Scene for Act {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let good = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && in_play(m);
        if !self.wide.step(good, is_dark(m.vdp), || true) {
            return None;
        }
        let [x, y] = origin(m);
        round.layers = [0, 1].map(|plane| Layer { x, y, scroll_x: h_scroll(m.vdp, plane, 0), scroll_y: v_scroll(m.vdp, plane) });
        round.primary = 1;
        let (width, height) = (round.asked.width.max(SCREEN_WIDTH), round.asked.height.max(SCREEN_HEIGHT));
        let (w, h) = (width - SCREEN_WIDTH, height - SCREEN_HEIGHT);
        let mut left = before_act(width, SCREEN_WIDTH, ACT_SIZE[0], x);
        let mut top = before_act(height, SCREEN_HEIGHT, ACT_SIZE[1], y);
        // With the strip in the corner, room is kept at the right for the buttons of the pages, and the act stands
        // where the strip's lines were.
        if single(m.ram) && corner(round) {
            let gutter = (width / 10).max((width - ACT_SIZE[0]).div_euclid(2));
            left = (w - gutter).min(left.max(1));
            top = ((height - ACT_SIZE[1] + STRIP + 1).div_euclid(2) + y).clamp(0, h);
        }
        Some(Margins { left, right: w - left, top, bottom: h - top })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let alone = single(m.ram);
        let moved = alone && corner(round) && round.asked.displays_at_edges;
        let to = if moved { To::Corners(Corners { split: SCREEN_WIDTH, ..Corners::default() }) } else { To::Middle };
        round.panel = alone.then_some(Panel { lines: STRIP, bottom: false, to });
        // The strip's own sprites, and those with every bit of the entry set, stay out of the map around the picture.
        round.sprites = [Place::Game; 80];
        let vram = &m.vdp.vram[..];
        let table = (m.vdp.reg[5] as i32 & 0x7e) << 9;
        let mut n = 0;
        for _ in 0..80 {
            let at = table + n as i32 * 8;
            let y = (vram.u16(at) & 511) - 128;
            if (moved && y < STRIP) || vram.u16(at + 4) == 0xffff {
                round.sprites[n] = Place::Round(Sprite { y: -4096, ..Sprite::default() });
            }
            n = (vram.u8(at + 3) & 127) as usize;
            if n == 0 || n >= 80 {
                break;
            }
        }
        // Guards at rest and supplies outside the opening. The console's picture shows what is inside it.
        round.extras.clear();
        if alone {
            let [x, y] = origin(m);
            let resting = resting(m.rom, m.ram).map(|g| (g.x, g.y, g.entry));
            let items = sites(m.ram).map(|s| (s.x, s.y, item_entry(m.rom, &s)));
            for (at_x, at_y, attr) in resting.chain(items) {
                let (left, upper) = (at_x - x, at_y - y);
                let inside = left + 16 > 0 && left < 152 && upper + 16 > STRIP && upper < SCREEN_HEIGHT;
                if !inside {
                    round.extras.push(Sprite { x: left, y: upper, size: 5, attr, bank: false });
                }
            }
        }
        true
    }

    /// Plane B alone: the panel is not continued around the picture.
    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 1 && (0..ACT_CELLS[1]).contains(&y) {
            let from = (-x).clamp(0, row.len() as i32);
            let to = (ACT_CELLS[0] - x).clamp(from, row.len() as i32);
            plane_row(m.vdp, 1, x + from, y, &mut row[from as usize..to as usize]);
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if !(0..ACT_CELLS[0]).contains(&x) || !(0..ACT_CELLS[1]).contains(&y) {
                *cell = BLACK;
            }
        }
    }
}
