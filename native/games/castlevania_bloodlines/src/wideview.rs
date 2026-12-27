// SPDX-License-Identifier: GPL-3.0-only
//! Castlevania: Bloodlines' widescreen: the console's picture with the scroll planes continued left and right, as far as
//! the game keeps them true, while a stage is played.
//!
//! In play the chip has planes of 64 by 64 cells, A at $C000 and B at $E000, and the window over the top 4 rows. Compared
//! with what the console showed when those cells came into view, plane A is true 10 whole cells beyond each edge of the
//! picture and stale from the 11th on; plane B at least 24. So the margins are at most 80 pixels each.
//!
//! $FF9222 holds minus the world's x. ($FF9220 counts from the area's origin, which can differ from the camera's left end:
//! by 32 in the approach to the knight in 1-11.) The camera's routine ($166E) keeps it between $FF9258 and $FF925A; past
//! those ends the planes hold what the game left there.
//!
//! Stage 4 scrolls the whole screen as one, stage 5 by rows of cells. Foregrounds that split, as in the mirror hall of
//! stage 6, keep the console's size. Stage 6's opening scrolls by columns, but plane A's all have one value.

use crate::sprites::{has_sprite_layout, Wrapped};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::renderer::h_scroll_row;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{is_dark, mirrored, plane_row, v_scroll, Grow, Layer, Line, Machine, Margins, Round, Scene, BLACK};

pub const SCREEN_WIDTH: i32 = 320;
pub const SCREEN_HEIGHT: i32 = 224;
/// The planes' width in pixels.
const PLANE_WIDTH: i32 = 512;
/// See above.
const MOST: i32 = 80;
/// Lines at the top that the status display covers.
pub const STATUS_LINES: i32 = 32;
/// What the game is doing; 4 is play.
pub const SCENE: i32 = 0x90d0;
pub const PLAY: i32 = 4;
pub const MINUS_X: i32 = 0x9222;
/// The camera's limits on minus x: its right end, then its left end.
pub const LIMITS: i32 = 0x9258;
/// The low byte of the area's number.
pub const ROOM: i32 = 0x9123;
/// Pixels the chip may trail the camera's word by; 2 were seen while walking.
const LAG: i32 = 4;
/// The picture grows at a dark frame, or after this many frames of play in a row.
const GROW_AFTER: i32 = 60;
/// Stage 6's opening, and its first line that scrolls with the camera: the scenery above moves at its own speeds.
const OPENING_6: i32 = 0x37;
const FLOOR_6: i32 = 144;
/// Stage 6's mirror hall slides in strips of lines, and its cells beyond the picture change before they come into view.
const MIRROR_HALL: i32 = 0x38;
/// 2-3, and the columns of plane B, beside the console's picture, where the game keeps a dark mesh for the magician in front
/// of everything.
const MAGICIAN: i32 = 0x0d;
const VEIL: std::ops::Range<i32> = 40..48;

fn play_layout(m: &Machine) -> bool {
    let r = &m.vdp.reg;
    r[12] & 0x81 == 0x81
        && r[16] == 0x11
        && (r[11] & 4 == 0 || same_columns(m))
        && r[11] & 3 != 1
        && r[2] & 0x38 == 0x30
        && r[4] & 7 == 7
        && r[3] & 0x3c == 0x2c
        && r[17] == 0
        && r[18] as i32 * 8 == STATUS_LINES
}

/// With scroll by columns: whether all of plane A's have one value, and plane B's too, except in stage 6's opening, where B
/// tilts as the bridge falls near the right end.
fn same_columns(m: &Machine) -> bool {
    let step = if m.ram.u8(ROOM) == OPENING_6 { 2 } else { 1 };
    (2..40).step_by(step).all(|c| v_scroll(m.vdp, c) == v_scroll(m.vdp, c & 1))
}

/// Plane A's x at the picture's left edge on line `line`.
fn plane_x(vdp: &Vdp, line: i32) -> i32 {
    let at = ((vdp.reg[13] as i32 & 0x3f) << 10) + h_scroll_row(vdp.reg[11] as i32 & 3, line) * 4;
    -vdp.vram[..].u16(at) & (PLANE_WIDTH - 1)
}

/// The world's x at the picture's left edge, when a stage is played and plane A is scrolled as one.
fn camera(m: &Machine) -> Option<i32> {
    let room = m.ram.u8(ROOM);
    if !play_layout(m) || room == MIRROR_HALL {
        return None;
    }
    let first = if room == OPENING_6 { FLOOR_6 } else { STATUS_LINES };
    let chip = plane_x(m.vdp, first);
    if (first + 1..SCREEN_HEIGHT).any(|line| plane_x(m.vdp, line) != chip) {
        return None;
    }
    let x = -m.ram.s16(MINUS_X);
    let behind = ((x - chip + PLANE_WIDTH / 2) & (PLANE_WIDTH - 1)) - PLANE_WIDTH / 2;
    (behind.abs() <= LAG).then_some((x - behind).max(0))
}

/// The line of the picture at which row `y` of a plane begins.
fn line_of(vdp: &Vdp, plane: usize, y: i32) -> i32 {
    (y * 8 - v_scroll(vdp, plane)) & 511
}

/// The line of plane B's row `y` does not scroll sideways.
fn still_b(vdp: &Vdp, y: i32) -> bool {
    let line = line_of(vdp, 1, y);
    let table = (vdp.reg[13] as i32 & 0x3f) << 10;
    (STATUS_LINES..SCREEN_HEIGHT).contains(&line) && vdp.vram[..].u16(table + line * 4 + 2) == 0
}

#[derive(Default)]
pub struct Stage {
    grow: Grow<GROW_AFTER>,
    /// The camera's left and right end.
    first: i32,
    last: i32,
    wrapped: Wrapped,
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let spare = round.asked.width - SCREEN_WIDTH;
        let right = (spare / 2).min(MOST);
        let left = (spare - right).min(MOST);
        (self.first, self.last) = (-m.ram.s16(LIMITS + 2), -m.ram.s16(LIMITS));
        let limits = self.first..=self.last;
        let camera = Some(m)
            .filter(|m| spare > 0 && has_sprite_layout(m.rom) && m.ram.u16(SCENE) == PLAY)
            .and_then(camera)
            .filter(|x| self.first >= 0 && self.first < self.last && limits.contains(x));
        // The opening hides its first two cells behind a column of sprites, as games do that scroll by columns.
        round.hidden_left = if m.ram.u8(ROOM) == OPENING_6 { 16 } else { 0 };
        round.hidden_from = STATUS_LINES;
        round.column_scroll = true;
        let x = camera.unwrap_or(0);
        round.layers = [Layer { x, y: 0, scroll_x: -x, scroll_y: 0 }, Layer::at(0, 0)];
        self.grow.step(camera.is_some(), is_dark(m.vdp), || true).then_some(Margins { left, right, ..Margins::default() })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        // The window begins with the strip's own corner.
        if !play_layout(m) || m.vdp.vram[..].u16(0xb000) != 0x851f {
            return false;
        }
        self.wrapped.place(m.vdp, round);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        plane_row(m.vdp, layer, x, y, row);
        if layer == 0 && self.first == 0 {
            for (x, cell) in (x..0).zip(&mut *row) {
                let (x, turn) = mirrored(x, 0);
                plane_row(m.vdp, 0, x, y, std::slice::from_mut(cell));
                *cell ^= turn;
            }
        }
        // Backdrops that stand still and are painted 40 cells wide go on as in a mirror: in 3-1 above the lower strip that
        // moves, in 4-1, and the sky of stage 6's opening. Never a platform, a thing or a row that scrolls.
        let still = layer == 1
            && match (m.ram.u8(ROOM), y & 63) {
                (0x11, 36..57) | (0x17, 36..60) => true,
                (OPENING_6, _) => still_b(m.vdp, y),
                _ => false,
            };
        if layer == 1 && m.ram.u8(ROOM) == MAGICIAN {
            for (x, cell) in (x..).zip(&mut *row).filter(|(x, cell)| VEIL.contains(&(x & 63)) && **cell & 0x8000 != 0) {
                let (into, mut other) = ((x & 63) - VEIL.start, [0]);
                plane_row(m.vdp, 1, x - 2 * into - 1, y, &mut other);
                *cell = other[0] ^ 0x800;
            }
        }
        if still {
            for (x, cell) in (x..).zip(row).filter(|(x, _)| !(0..40).contains(x)) {
                let mut other = [0];
                plane_row(m.vdp, 1, if x < 0 { -1 - x } else { 79 - x }, y, &mut other);
                *cell = other[0] ^ 0x800;
            }
        }
    }

    fn cover(&mut self, m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        if m.ram.u8(ROOM) == OPENING_6 && line_of(m.vdp, 0, y) < FLOOR_6 {
            return;
        }
        let shown = if self.first == 0 { i32::MIN } else { self.first }..self.last + SCREEN_WIDTH;
        for (_, cell) in (x..).zip(row).filter(|(x, _)| !shown.contains(&(x * 8))) {
            *cell = BLACK;
        }
    }

    fn lines(&self, _m: &Machine) -> Option<u64> {
        Some(0)
    }

    fn line(&mut self, _m: &Machine, round: &Round, y: i32, line: &mut Line) {
        if y < STATUS_LINES {
            spread(line.dots, round.margins.left as usize, y >= 24, round.asked.displays_at_edges);
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        Wrapped::watch(mem.rom(), watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.wrapped.reached(cpu, board);
    }

    fn keep(&mut self, s: &mut Stream) {
        // They belong to the moment before the state was loaded.
        if s.reading() {
            self.wrapped = Wrapped::default();
        }
    }
}

/// Spreads a line of the strip over the whole width: its frame at both ends, then score and meters on the left, stage and
/// lives on the right, the item's box in the middle and the jewels between. Only the empty runs are stretched. `lives`:
/// the last row of cells, where the lives stand.
fn spread(dots: &mut [u8], left: usize, lives: bool, edges: bool) {
    let width = dots.len();
    let back = dots[left + 8];
    if !edges {
        dots[..left].fill(back);
        return dots[left + 320..].fill(back);
    }
    let part = |of: usize| (width * of * 2 + 320) / 640;
    let inset = part(16);
    let end = width - part(if lives { 24 } else { 16 });
    let start = end - if lives { 56 } else { 80 };
    let jewels = width - part(104) - 16;
    let slot = part(168) - 16;
    // The outer groups first, before the box can cover either.
    dots.copy_within(left..left + 8, 0);
    dots.copy_within(left + 312..left + 320, width - 8);
    dots.copy_within(left + 16..left + 144, inset);
    dots.copy_within(if lives { left + 240..left + 296 } else { left + 224..left + 304 }, start);
    dots.copy_within(left + 200..left + 216, jewels);
    dots.copy_within(left + 152..left + 184, slot);
    for gap in [8..inset, inset + 128..slot, slot + 32..jewels, jewels + 16..start, end..width - 8] {
        dots[gap].fill(back);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_strip_keeps_all_its_groups() {
        // 0 is empty; the frame, the meters, the box, the jewels and the stage have numbers.
        let mut dots = [0u8; 480];
        for (at, long, n) in [(0, 8, 1), (312, 8, 1), (16, 128, 2), (152, 32, 3), (200, 16, 4), (224, 80, 5)] {
            dots[80 + at..][..long].fill(n);
        }
        spread(&mut dots, 80, false, true);
        let runs = |n: u8| (dots.iter().position(|&d| d == n).unwrap(), dots.iter().filter(|&&d| d == n).count());
        assert_eq!([1, 2, 3, 4, 5].map(runs), [(0, 16), (24, 128), (236, 32), (308, 16), (376, 80)]);
    }
}
