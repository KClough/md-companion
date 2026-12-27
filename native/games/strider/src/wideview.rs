// SPDX-License-Identifier: GPL-3.0-only
//! Both planes past the console's picture, from the stage's block map in work RAM.
//!
//! The routines at $85F8 (plane A) and $8A80 (plane B) read the map: a grid of sections, one byte each, 32 a row; a section
//! is 256 by 256 pixels, 16 by 16 words (one word a 16 by 16 block). Block n's four name-table words are at the long
//! pointer $FFE018 + 8 n. The whole phase is unpacked when it starts. x goes round at the grid's width, 8,192 pixels.
//!
//! The picture is bigger only while every whole cell of plane A below the status display matches the map. The third stage's
//! first phase does not draw plane B from the map: it loads a sky of clouds once and only scrolls it, so the map stops
//! matching as the clouds drift. Then plane B is shown as the chip holds it, going round; once the game rewrites it, it is
//! left out until the picture next grows.

use crate::sprites::Dropped;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, nearest, plane_cell, plane_row, v_scroll, Corners, Grow, Layer, Machine, Margins, Panel, Round, Scene, To};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// Rows of the window at the top: the status display.
const STATUS_ROWS: i32 = 2;

/// By plane: the camera, x and y.
pub const CAMERA: [[i32; 2]; 2] = [[0xea08, 0xea12], [0xea88, 0xea92]];
/// The grid of sections, and the two places its sections lie at: bit 7 of its byte says which.
pub const GRID: [i32; 2] = [0xeb00, 0xed00];
const BANKS: [[i32; 2]; 2] = [[0x0000, 0x3000], [0x6000, 0x7c00]];
const GRID_CELLS: i32 = 32 * 16;
/// The long pointer to the blocks.
pub const BLOCKS: i32 = 0xe018;

/// The name-table entry of a cell of a plane's map, read as the game reads it, or 0 outside the grid.
pub fn map_entry(rom: &[u8], ram: &[u8], plane: usize, x: i32, y: i32) -> i32 {
    // Plane B's sky in the third stage scrolls on past the grid's end.
    let place = (x >> 5 & 31) + (y & !31);
    if x < 0 || y < 0 || place >= GRID_CELLS {
        return 0;
    }
    let section = ram.u8(GRID[plane] + place);
    let bank = BANKS[plane][section as usize >> 7];
    let within = (x & 0x1e) + ((y & 0x1e) << 4);
    let block = ram.u16(bank + (section & 0x7f) * 0x200 + within);
    let at = (ram.address(BLOCKS).wrapping_add(block * 8 + ((y & 1) * 2 + (x & 1)) * 2)) & 0xff_ffff;
    if at >= 0xe0_0000 { ram.u16(at & 0xffff) } else { rom.u16(at) }
}

/// The chip has the layout of play: 320 wide, planes of 64 by 32 cells at $C000 and $E000, scrolled whole, and the status
/// display on the window.
pub fn play_layout(vdp: &Vdp) -> bool {
    let r = &vdp.reg;
    r[1] & 0x40 != 0
        && r[12] & 0x87 == 0x81
        && r[16] & 0x33 == 1
        && r[2] & 0x38 == 0x30
        && r[4] & 7 == 7
        && r[11] & 7 == 0
        && r[17] == 0
        && r[18] as i32 == STATUS_ROWS
}

/// Where a plane's map lies on the picture. The chip trails the camera's words by a frame, so they only say which page.
fn layer(m: &Machine, plane: usize) -> Layer {
    let (scroll_x, scroll_y) = (h_scroll(m.vdp, plane, 0), v_scroll(m.vdp, plane));
    let [x, y] = CAMERA[plane].map(|at| m.ram.u16(at));
    Layer { x: nearest(x, -scroll_x, 512), y: nearest(y, scroll_y, 256), scroll_x, scroll_y }
}

/// Whether every whole cell of a plane on the picture below the status display is the map's.
fn matches(m: &Machine, plane: usize) -> bool {
    let Layer { x, y, .. } = layer(m, plane);
    let (x, y) = ((x + 7) >> 3, (y + 7) >> 3);
    let mut cells = (y + STATUS_ROWS..y + 27).flat_map(|y| (x..x + 39).map(move |x| (x, y)));
    cells.all(|(x, y)| plane_cell(m.vdp, plane, x, y) == map_entry(m.rom, m.ram, plane, x, y))
}

/// Play, and the map is what plane A shows.
pub fn in_play(m: &Machine) -> bool {
    play_layout(m.vdp) && matches(m, 0)
}

/// Where plane B comes from around the console's picture.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
enum Far {
    Map,
    Plane,
    #[default]
    Nowhere,
}

/// The next frame's source: the map while it matches; then the plane itself, if the game has not rewritten it since the
/// picture grew and for as long as it does not; nothing after.
fn next_far(now: Far, matches: bool, changed: bool, changed_before: bool) -> Far {
    match now {
        Far::Map if matches => Far::Map,
        Far::Map if !changed && !changed_before => Far::Plane,
        Far::Plane if !changed => Far::Plane,
        _ => Far::Nowhere,
    }
}

#[derive(Default)]
pub struct Stage {
    grow: Grow<60>,
    far: Far,
    /// Plane B's cells in the last frame of play, and whether the game rewrote them since the picture grew.
    far_cells: Vec<u8>,
    far_changed: bool,
    dropped: Dropped,
}

impl Stage {
    /// Whether the game has rewritten plane B since the last frame.
    fn rewritten(&mut self, vdp: &Vdp) -> bool {
        let cells = &vdp.vram[0xe000..0xf000];
        let changed = self.far_cells != cells;
        if changed {
            self.far_cells.clear();
            self.far_cells.extend_from_slice(cells);
        }
        changed
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let good = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && in_play(m);
        let was_on = self.grow.on;
        if !self.grow.step(good, is_dark(m.vdp), || true) {
            if good {
                self.rewritten(m.vdp);
            } else {
                self.far_cells.clear();
            }
            return None;
        }
        let changed = self.rewritten(m.vdp);
        if was_on {
            let matches = self.far == Far::Map && matches(m, 1);
            self.far = next_far(self.far, matches, changed, self.far_changed);
            self.far_changed |= changed;
        } else {
            (self.far, self.far_changed) = (Far::Map, false);
        }
        round.layers = [0, 1].map(|plane| layer(m, plane));
        if self.far == Far::Plane {
            round.layers[1] = Layer::at(0, 0);
        }
        // The status display is one piece: it stays whole in the top-left corner.
        let to = To::Corners(Corners { split: SCREEN_WIDTH, ..Corners::default() });
        round.panel = round.asked.displays_at_edges.then_some(Panel { lines: STATUS_ROWS * 8, bottom: false, to });
        Some(round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, _m: &Machine, round: &mut Round) -> bool {
        round.extras.clone_from(&self.dropped.shown);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, plane: usize, x: i32, y: i32, row: &mut [i32]) {
        match (plane, self.far) {
            (1, Far::Nowhere) => {}
            (1, Far::Plane) => plane_row(m.vdp, 1, x, y, row),
            _ => (x..).zip(row).for_each(|(x, cell)| *cell = map_entry(m.rom, m.ram, plane, x, y)),
        }
    }

    fn power_on(&mut self, _mem: &Mem, watches: &mut Watches) {
        Dropped::watch(watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.dropped.reached(cpu, board);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.dropped.clear();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_drifting_sky_shows_until_the_game_rewrites_it() {
        assert_eq!(next_far(Far::Map, true, true, true), Far::Map);
        assert_eq!(next_far(Far::Map, false, false, false), Far::Plane);
        assert_eq!(next_far(Far::Map, false, false, true), Far::Nowhere);
        assert_eq!([next_far(Far::Plane, false, false, true), next_far(Far::Plane, false, true, true)], [Far::Plane, Far::Nowhere]);
    }

    #[test]
    fn the_map_goes_round_at_its_width() {
        let mut ram = vec![0; 0x10000];
        // Section 1 of the upper bank, all of block 2, whose second entry is $1234.
        ram[GRID[0] as usize + 32] = 0x81;
        ram[0x3200..0x3400].fill(2);
        ram[0x3200..0x3400].iter_mut().step_by(2).for_each(|high| *high = 0);
        ram[BLOCKS as usize..][..4].copy_from_slice(&[0, 0xff, 0x80, 0]);
        ram[0x8000 + 18..][..2].copy_from_slice(&[0x12, 0x34]);
        assert_eq!([1, 1025, -1023].map(|x| map_entry(&[], &ram, 0, x, 32)), [0x1234, 0x1234, 0]);
        assert_eq!(map_entry(&[], &ram, 0, 1, 512), 0);
    }
}
