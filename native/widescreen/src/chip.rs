// SPDX-License-Identifier: GPL-3.0-only
//! Helpers with which a game's scene reads the VDP. A plane is 0 for A and 1 for B.

use mdengine::renderer::{h_scroll_row, name_table_a, name_table_b, word, PLANE_CELLS};
use mdengine::vdp::Vdp;

/// The display is off, or every colour is black.
pub fn is_dark(vdp: &Vdp) -> bool {
    vdp.reg[1] & 0x40 == 0 || vdp.cram.iter().all(|c| c & 0x0eee == 0)
}

/// A plane's scroll to the right on picture line `line`, 0 to 1023.
pub fn h_scroll(vdp: &Vdp, plane: usize, line: i32) -> i32 {
    let table = (vdp.reg[13] as i32 & 0x3f) << 10;
    word(vdp, table + h_scroll_row(vdp.reg[11] as i32 & 3, line) * 4 + plane as i32 * 2) & 0x3ff
}

/// A plane's scroll upwards, 0 to 1023; with scroll by columns, that of the first.
pub fn v_scroll(vdp: &Vdp, plane: usize) -> i32 {
    vdp.vsram[plane] as i32 & 0x3ff
}

/// Width and height of the planes in cells.
pub(crate) fn plane_size(vdp: &Vdp) -> (i32, i32) {
    let size = vdp.reg[16] as usize;
    (PLANE_CELLS[size & 3], PLANE_CELLS[size >> 4 & 3])
}

/// The address in VRAM of a plane's cell. Coordinates wrap at the plane's ends.
fn plane_place(vdp: &Vdp, plane: usize, x: i32, y: i32) -> i32 {
    let (width, height) = plane_size(vdp);
    let table = if plane == 0 { name_table_a(vdp) } else { name_table_b(vdp) };
    table + ((y & (height - 1)) * width + (x & (width - 1))) * 2
}

/// A plane's nametable entry at a cell. Coordinates wrap at the plane's ends.
pub fn plane_cell(vdp: &Vdp, plane: usize, x: i32, y: i32) -> i32 {
    word(vdp, plane_place(vdp, plane, x, y))
}

/// A row of a plane's cells from `x` on, for `Scene::cells` where a plane repeats or holds more than the picture.
pub fn plane_row(vdp: &Vdp, plane: usize, x: i32, y: i32, row: &mut [i32]) {
    let (width, _) = plane_size(vdp);
    let start = plane_place(vdp, plane, 0, y);
    for (x, cell) in (x..).zip(row) {
        *cell = word(vdp, start + (x & (width - 1)) * 2);
    }
}

/// For a level whose scenery is shown once more, as in a mirror, before its first column: the column to draw for `x`, and
/// the bit of the name table that turns its tiles round.
pub fn mirrored(x: i32, first: i32) -> (i32, i32) {
    if x < first { (2 * first - 1 - x, 0x800) } else { (x, 0) }
}

/// A plane `page` pixels long (a power of two) repeats along the map. Returns the map position nearest to `want` that
/// it shows at its pixel `plane`.
pub fn nearest(want: i32, plane: i32, page: i32) -> i32 {
    let x = (want & !(page - 1)) + (plane & (page - 1));
    if x - want > page >> 1 {
        x - page
    } else if want - x > page >> 1 {
        x + page
    } else {
        x
    }
}
