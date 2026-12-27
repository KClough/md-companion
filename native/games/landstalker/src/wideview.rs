// SPDX-License-Identifier: GPL-3.0-only
//! Landstalker's widescreen, in play: the current room goes on past the console's picture, from the two block grids in
//! work RAM. The title, the demonstration and the menus keep the console's size, and so does a picture that is not this
//! room.
//!
//! Addresses are the public disassembly's (LandstalkerCentral/LSUSDISASM, lsconst.asm and mapengine.asm) and the placement
//! is the public editor's (lordmir/landstalker_editor, the isometric block position), confirmed against the console's
//! planes. The background sits two tiles to the right of the foreground. Of two blocks that cover one tile, the one
//! further down the diagonal is in front.

use crate::status::{STRIP, STRIP_EMPTY, STRIP_IN_PLAY};
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, plane_cell, v_scroll, Corners, Ends, Grow, Layer, Machine, Margins, Panel, Round, Scene, To, BLACK};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// The picture grows after this many frames of the room in a row on a lit screen.
const GROW_AFTER: i32 = 60;
/// Cells along each side of the grids.
const GRID: i32 = 74;
/// The game refreshes the picture in strips, so a room can disagree by a strip and still be that room. A change of rooms
/// disagrees by far more.
const REDRAW_LIMIT: i32 = 3 * 40;

/// The room's number, one word: 139 is the first one reached.
pub const ROOM: i32 = 0x1204;
/// The block camera, a byte each, and the cursor in the name table.
const CAMERA_X: i32 = 0x1124;
const CAMERA_Y: i32 = 0x1125;
const CURSOR: i32 = 0x1184;
/// The grids, a word for each cell, row by row; its low ten bits pick a block.
const FOREGROUND: i32 = 0x7c02;
const BACKGROUND: i32 = 0xa6ca;
/// Four name-table words for each block: top left, top right, bottom left, bottom right.
const BLOCKS: i32 = 0x5c02;
/// In the cartridge: the cursor picks a word of the first table, and that one of the second.
const CURSOR_TABLE: i32 = 0xb77e;
const CELL_TABLE: i32 = 0xa77e;
/// The game turns the display off here, by its line interrupt, to load graphics.
const BLANK_FROM: i32 = 186;

/// Plane A's scroll, and where the grids sit in that scroll's cells.
#[derive(Clone, Copy, Default)]
struct Placement {
    hs: i32,
    vs: i32,
    add_x: i32,
    add_y: i32,
}

/// A plane's upward scroll with its sign.
fn up(vdp: &Vdp, plane: usize) -> i32 {
    let v = v_scroll(vdp, plane);
    if v >= 512 { v - 1024 } else { v }
}

fn placement(m: &Machine) -> Placement {
    let (hs, vs) = (h_scroll(m.vdp, 0, 0), up(m.vdp, 0));
    let (gx, gy) = (m.ram.u8(CAMERA_X) - 11, m.ram.u8(CAMERA_Y));
    let cursor = m.rom.u16(CURSOR_TABLE + m.ram.u16(CURSOR) * 2);
    let place = (m.rom.u16(CELL_TABLE + cursor * 8) & 0x3fff) >> 1;
    let (column, row) = (place & 63, place >> 6 & 31);
    let sx = (-8..48).find(|s| ((s * 8 - hs) & 511) >> 3 == column).unwrap_or(0);
    let sy = (-8..40).find(|s| ((s * 8 + vs) & 255) >> 3 == row).unwrap_or(0);
    Placement { hs, vs, add_x: ((hs + sx * 8) >> 3) - (gx - gy) * 2, add_y: ((vs + sy * 8) >> 3) - (gx + gy) }
}

/// The block drawn at a tile of the room, and which of its four words. A block is two tiles square and starts where the
/// tiles across and down agree in parity, so only one can hold a tile.
fn block_at(ram: &[u8], layer: usize, wx: i32, wy: i32, place: &Placement) -> Option<(i32, i32)> {
    let dx = wx - place.add_x - if layer == 0 { 0 } else { 2 };
    let tx = dx & 1;
    let half = (dx - tx) >> 1;
    let down = wy - place.add_y;
    let ty = (half + down) & 1;
    let (gx, gy) = ((down - ty + half) >> 1, (down - ty - half) >> 1);
    if !(0..GRID).contains(&gx) || !(0..GRID).contains(&gy) {
        return None;
    }
    let index = ram.u16(if layer == 0 { FOREGROUND } else { BACKGROUND } + (gy * GRID + gx) * 2) & 0x3ff;
    (index != 0).then_some((index, tx + ty * 2))
}

/// Fills `row` with the name-table words of the screen's cells from (`x`, `y`) on. Where the room has nothing it is the
/// first word of block 0, which is pattern 0 but in some rooms with the priority bit.
fn room_row(m: &Machine, layer: usize, x: i32, y: i32, place: &Placement, row: &mut [i32]) {
    let (hs, vs) = if layer == 0 { (place.hs, place.vs) } else { (h_scroll(m.vdp, 1, 0), up(m.vdp, 1)) };
    let wy = (vs + y * 8) >> 3;
    for (x, cell) in (x..).zip(row) {
        let (index, word) = block_at(m.ram, layer, (hs + x * 8) >> 3, wy, place).unwrap_or((0, 0));
        *cell = m.ram.u16(BLOCKS + index * 8 + word * 2);
    }
}

/// How many of plane A's cells on the console's picture differ from the room.
fn contradictions(m: &Machine, place: &Placement) -> i32 {
    let mut bad = 0;
    let mut cells = [0; 40];
    for y in 0..28 {
        room_row(m, 0, 0, y, place, &mut cells);
        let row = (y * 8 + v_scroll(m.vdp, 0) & 255) >> 3;
        let column = |x: i32| ((x * 8 - place.hs) & 511) >> 3;
        bad += (0..).zip(&cells).filter(|&(x, &cell)| cell != plane_cell(m.vdp, 0, column(x), row)).count() as i32;
    }
    bad
}

/// Play in a room, with the picture showing that room.
fn in_play(m: &Machine, place: &Placement) -> bool {
    let reg = &m.vdp.reg;
    let plain = reg[11] & 7 == 0 && reg[12] & 1 != 0 && reg[16] & 0x33 == 1;
    plain && m.ram.u16(ROOM) != 0 && contradictions(m, place) < REDRAW_LIMIT
}

/// Whether the window's first three rows are one and the same tile all over: the opening keeps the status strip like that,
/// a plain black bar, and it stays under the talk there.
fn empty_strip(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    if m.ram.u16(STRIP) != STRIP_EMPTY || reg[18] & 0x1f < 3 {
        return false;
    }
    let base = (reg[3] as i32 & 0x3c) << 10;
    (0..3).all(|row| (0..40).all(|x| m.vdp.vram[..].u16(base + (row * 64 + x) * 2) == STRIP_EMPTY))
}

#[derive(Default)]
pub struct Room {
    grow: Grow<GROW_AFTER>,
    place: Placement,
}

impl Scene for Room {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        self.place = placement(m);
        let good = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && in_play(m, &self.place);
        if !self.grow.step(good, is_dark(m.vdp), || true) {
            return None;
        }
        let reg = &m.vdp.reg;
        let filled = round.asked.displays_at_edges && reg[18] == 3 && m.ram.u16(STRIP) == STRIP_IN_PLAY;
        // The strip, a framed bar on black, stays in one piece: the hearts and the gold share the frame. Of an empty one
        // nothing is left, as all of it is padding.
        let panel = Panel { lines: 24, bottom: false, to: To::Corners(Corners { split: SCREEN_WIDTH, ends: Ends::Float, ..Corners::default() }) };
        round.panel = (reg[17] == 0 && (filled || empty_strip(m))).then_some(panel);
        round.blank_from = BLANK_FROM;
        for (plane, layer) in round.layers.iter_mut().enumerate() {
            *layer = Layer { x: 0, y: 0, scroll_x: h_scroll(m.vdp, plane, 0), scroll_y: v_scroll(m.vdp, plane) };
        }
        Some(round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, _m: &Machine, _round: &mut Round) -> bool {
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        room_row(m, layer, x, y, &self.place, row);
    }

    fn cover(&mut self, m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let wy = (self.place.vs + y * 8) >> 3;
        for (x, cell) in (x..).zip(row) {
            let wx = (self.place.hs + x * 8) >> 3;
            if (0..2).all(|layer| block_at(m.ram, layer, wx, wy, &self.place).is_none()) {
                *cell = BLACK;
            }
        }
    }
}
