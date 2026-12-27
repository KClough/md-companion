// SPDX-License-Identifier: GPL-3.0-only
//! The level past the console's picture, from the blocks in work RAM, with the actors the game leaves out and the status
//! display at the edges.

use crate::level::{Level, CAMERA};
use crate::sprites::beyond;
use shared::Bytes;
use widescreen::{h_scroll, plane_cell, v_scroll, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;

/// Scroll by lines, as the opening sky has it.
fn by_lines(m: &Machine) -> bool {
    m.vdp.reg[11] & 3 == 3
}

/// Where a plane's map lies: the scroll goes round, so this is its copy nearest the camera. The sky has another scroll on
/// each line; the last line is the anchor.
fn layer(m: &Machine, plane: usize) -> Layer {
    let scroll_x = h_scroll(m.vdp, plane, if by_lines(m) { SCREEN_HEIGHT - 1 } else { 0 });
    let scroll_y = v_scroll(m.vdp, plane);
    let [x, y] = CAMERA.map(|at| m.ram.u16(at + plane as i32 * 8));
    Layer { x: x + ((256 - x - scroll_x) & 511) - 256, y: y + ((128 - y + scroll_y) & 255) - 128, scroll_x, scroll_y }
}

/// Whether every whole cell of a plane on the picture is the level's.
pub fn matches(m: &Machine, level: &Level, plane: usize) -> bool {
    let Layer { x, y, .. } = layer(m, plane);
    // The sky scrolls far enough to use every column of the plane.
    let sky = plane == 1 && by_lines(m) && level.is_sky();
    let columns = if sky { 0..64 } else { (x + 7) >> 3..(x + SCREEN_WIDTH) >> 3 };
    let mut cells = ((y + 7) >> 3..(y + SCREEN_HEIGHT) >> 3).flat_map(|y| columns.clone().map(move |x| (x, y)));
    cells.all(|(x, y)| level.cell(m.rom, m.ram, plane, x, y) == plane_cell(m.vdp, plane, x, y))
}

/// The chip has the layout of play.
pub fn playing(m: &Machine, l: &Level) -> bool {
    let r = &m.vdp.reg;
    r[12] & 7 == 1 && r[16] & 0x33 == 1 && r[11] & 4 == 0 && l.front > 0 && l.back > 0 && (l.back as usize) < m.rom.len()
}

/// The display's tiles, all in front and of the last palette line.
const DISPLAY: std::ops::RangeInclusive<i32> = 0xe5a0..=0xe5f9;
/// How far the display's groups lie from the console's edges.
const INSET: i32 = 16;

/// $128CC writes the tracker's blips first, then the fixed display and the digits. Each group moves as one and keeps its
/// inset, which grows with the picture.
fn move_display(m: &Machine, round: &mut Round) {
    let vram = &m.vdp.vram[..];
    let table = (m.vdp.reg[5] as i32 & 126) << 9;
    // From the console's place in the middle of a side to its near and its far end.
    let ends = |own: i32, whole: i32| {
        let spare = (whole - own).max(0);
        let grown = (2 * INSET * spare + own) / (2 * own);
        [grown - (spare >> 1), spare - grown - (spare >> 1)]
    };
    let [left, right] = ends(SCREEN_WIDTH, round.asked.width);
    let [top, bottom] = ends(SCREEN_HEIGHT, round.asked.height);
    let mut n = 0;
    for _ in 0..80 {
        let at = table + n * 8;
        let attr = vram.u16(at + 4);
        if !DISPLAY.contains(&(attr & 0xf7ff)) {
            break;
        }
        let [x, y] = [at + 6, at].map(|at| (vram.u16(at) & 511) - 128);
        let dx = match x {
            ..112 => left,
            224.. => right,
            _ => 0,
        };
        let dy = if y >= 160 { bottom } else { top };
        if let Some(place) = round.sprites.get_mut(n as usize) {
            *place = Place::Moved(Sprite { x: x + dx, y: y + dy, size: vram.u8(at + 2), attr, bank: false });
        }
        n = vram.u8(at + 3) & 127;
        if n == 0 {
            break;
        }
    }
}

#[derive(Default)]
pub struct Stage {
    level: Option<Level>,
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        self.level = Level::read(m.rom, m.ram).filter(|l| round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && playing(m, l));
        self.level.map(|_| round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites.fill(Place::Game);
        round.extras.clear();
        let Some(level) = &self.level else { return false };
        // $4CA skips the background in a passage: there is no map to compare with.
        if !matches(m, level, 0) || level.layer == 0 && !matches(m, level, 1) {
            return false;
        }
        round.layers = [0, 1].map(|plane| layer(m, plane));
        if round.asked.displays_at_edges {
            move_display(m, round);
        }
        let at = [round.layers[0].x, round.layers[0].y];
        round.extras = beyond(m.rom, m.ram, level, at, round.asked.width.max(SCREEN_WIDTH), round.asked.height.max(SCREEN_HEIGHT));
        true
    }

    fn cells(&mut self, m: &Machine, round: &Round, plane: usize, x: i32, y: i32, row: &mut [i32]) {
        let Some(level) = &self.level else { return };
        let Layer { x: left, y: top, .. } = round.layers[1];
        for (x, cell) in (x..).zip(row) {
            *cell = if plane == 0 || level.layer == 0 {
                level.cell(m.rom, m.ram, plane, x, y)
            } else if x * 8 + 8 <= left || x * 8 >= left + SCREEN_WIDTH || y * 8 + 8 <= top || y * 8 >= top + SCREEN_HEIGHT {
                // In a passage only cells on the console's picture belong to this view. Further out the plane can still hold
                // the previous room, or wrap. $1E04 and $1E78 send new strips to $1EAA, which writes tile 1.
                1
            } else {
                plane_cell(m.vdp, 1, x, y)
            };
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let Some(level) = &self.level else { return row.fill(BLACK) };
        for (x, cell) in (x..).zip(row) {
            if x < 0 || y < 0 || x >= level.width * 2 || y >= level.height * 2 {
                *cell = BLACK;
            }
        }
    }
}
