// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen of Bart vs. the Space Mutants: in a level that scrolls sideways, the street drawn past the console's
//! picture from its columns in the cartridge, and behind it plane B, a picture of 512 pixels, repeated. Everything else keeps
//! the console's size.
//!
//! The game brings plane A in a column at a time ($25B98) from two tables, whose addresses it keeps in work RAM. The first
//! has a word for each two columns of cells: where they begin in the second. There a column has 22 words, of which 21 or 22
//! are drawn; the game adds to each where its tiles are.
//!
//! Below the street both planes hold the status display. Its boxes move out to the edges of the bigger picture.

use crate::pieces::{Pieces, WATCHED};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::{
    h_scroll, is_dark, mirrored, nearest, plane_cell, plane_row, Grow, Layer, Machine, Margins, Panel, Part, Round, Scene, To, BLACK,
};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// Cells of the street on the screen that may differ from the tables: a column being brought in, what the game paints.
const DIFFERENT: usize = 48;

const LAYOUT: i32 = 0x032c;
const COLUMNS: i32 = 0x0330;
const COLUMN_BYTES: i32 = 44;
/// The address of the street's tiles in video memory.
const TILES: i32 = 0x0304;
/// Not 0: the street has 22 rows.
const TALL: i32 = 0x019e;
/// The x the chip shows, the next one, and the furthest.
pub const CAMERA_X: i32 = 0x01ca;
const NEXT_X: i32 = 0x01c8;
const LAST_X: i32 = 0x01d2;
/// The next x as the plane counts. After a door or at a level's start it may begin elsewhere than the street's.
const PLANE_X: i32 = 0x01cc;
/// The corner of a box: the first tile of the status display, unless the level's instructions stand there.
const BOX_CORNER: i32 = 0x6e5;

const fn part(from: i32, end: i32, right: Option<i32>, then: Option<i32>) -> Part {
    Part { columns: [from, end], right, then }
}

/// In both, the family's letters, the item's picture, its supply and the hits. In the upper lines the item's name and its
/// count, whose rules go on across the gaps; then the score, the lives, the time and the goals.
static DISPLAY: [(i32, &[Part]); 2] = [
    (
        0,
        &[
            part(0, 48, None, None),
            part(48, 160, None, Some(160)),
            part(160, 192, Some(208), Some(200)),
            part(208, 256, Some(256), None),
            part(256, 280, Some(280), None),
            part(280, 312, Some(312), None),
        ],
    ),
    (
        24,
        &[
            part(0, 48, None, None),
            part(48, 112, None, None),
            part(112, 136, None, None),
            part(136, 176, Some(176), None),
            part(176, 208, Some(208), None),
            part(208, 256, Some(256), None),
            part(256, 280, Some(280), None),
            part(280, 312, Some(312), None),
        ],
    ),
];

/// The level's street, in cells.
#[derive(Clone, Copy, Default)]
pub struct Table {
    layout: i64,
    columns: i64,
    tiles: i32,
    pub width: i32,
    pub height: i32,
}

/// The address of the level's columns, which names the street.
pub fn street(ram: &[u8]) -> u32 {
    ram.u32(LAYOUT)
}

impl Table {
    pub fn of(ram: &[u8]) -> Table {
        let (layout, columns) = (ram.u32(LAYOUT) as i64, ram.u32(COLUMNS) as i64);
        let last = (ram.u16(LAST_X) + SCREEN_WIDTH + 1) >> 3;
        // The camera may go further in the museum and the power plant than there are columns. The first table ends where the
        // second begins.
        let width = if columns > layout { (last as i64).min(columns - layout) as i32 } else { last };
        Table { layout, columns, tiles: ram.u16(TILES) >> 5, width, height: if ram.u16(TALL) != 0 { 22 } else { 21 } }
    }

    fn inside(&self, x: i32, y: i32) -> bool {
        (0..self.width).contains(&x) && (0..self.height).contains(&y)
    }

    /// The name-table entry of a cell, 0 outside the street.
    pub fn entry(&self, rom: &[u8], x: i32, y: i32) -> i32 {
        let word = |at: i64| Some(at).filter(|&at| at + 2 <= rom.len() as i64).map(|at| rom.u16(at as i32));
        let column = if self.inside(x, y) { word(self.layout + (x & !1) as i64) } else { None };
        let cell = column.and_then(|at| word(self.columns + (at + (x & 1) * COLUMN_BYTES + y * 2) as i64));
        cell.map_or(0, |cell| (cell + self.tiles) & 0xffff)
    }
}

/// The screen is laid out as in a level, and the tables are in the cartridge.
pub fn in_level(m: &Machine) -> bool {
    let r = &m.vdp.reg;
    let table = Table::of(m.ram);
    let size = m.rom.len() as i64;
    matches!(r[11] & 7, 0 | 2)
        && r[12] & 0x81 == 0x81
        && r[16] & 0x33 == 1
        && m.vdp.vsram[0] & 0x3ff == 0
        && [table.layout, table.columns].iter().all(|at| (0x200..size).contains(at) && at & 1 == 0)
        && table.width >= SCREEN_WIDTH >> 3
        && table.layout + table.width as i64 <= size
        && m.ram.u16(CAMERA_X) <= m.ram.u16(LAST_X)
}

/// Whether plane A shows the street.
pub fn shows_street(m: &Machine) -> bool {
    let table = Table::of(m.ram);
    let shift = m.ram.u16(NEXT_X) - m.ram.u16(PLANE_X);
    let left = nearest(m.ram.u16(CAMERA_X), shift - h_scroll(m.vdp, 0, 0), 512);
    let (first, end) = ((left + 7) >> 3, (left + SCREEN_WIDTH) >> 3);
    let (mut bad, mut drawn) = (0, false);
    let mut plane = [0; 40];
    for y in 0..table.height {
        let row = &mut plane[..(end - first) as usize];
        plane_row(m.vdp, 0, first - (shift >> 3), y, row);
        drawn |= row.iter().any(|&entry| entry != 0);
        bad += (first..).zip(row).filter(|(x, entry)| **entry != table.entry(m.rom, *x, y)).count();
        if bad > DIFFERENT {
            return false;
        }
    }
    drawn
}

#[derive(Default)]
pub struct Street {
    wide: Grow<60>,
    table: Table,
    pieces: Pieces,
}

impl Scene for Street {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let good = round.asked.width > SCREEN_WIDTH && in_level(m) && shows_street(m);
        if !self.wide.step(good, is_dark(m.vdp), || true) {
            return None;
        }
        self.table = Table::of(m.ram);
        let street = Layer { x: m.ram.u16(NEXT_X), y: 0, scroll_x: -m.ram.u16(PLANE_X) & 0x3ff, scroll_y: 0 };
        round.layers = [street, Layer::at(0, 0)];
        Some(round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let height = self.table.height;
        let shown = plane_cell(m.vdp, 1, 6, height) & 0x7ff == BOX_CORNER;
        let panel = Panel { lines: SCREEN_HEIGHT - height * 8, bottom: true, to: To::Parts(&DISPLAY) };
        round.panel = (shown && round.asked.displays_at_edges).then_some(panel);
        round.extras.clone_from(&self.pieces.finished);
        !is_dark(m.vdp) && in_level(m) && shows_street(m)
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 0 {
            for (x, cell) in (x..).zip(row) {
                let (x, turn) = mirrored(x, 0);
                *cell = self.table.entry(m.rom, x, y) ^ turn;
            }
        } else if (0..self.table.height).contains(&y) {
            plane_row(m.vdp, 1, x, y, row);
        }
    }

    /// Black past the ends of the street, and beside the status display.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if !self.table.inside(x.max(0), y) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Street::default();
        if Pieces::known(mem.rom()) {
            WATCHED.iter().for_each(|&at| watches.code(at));
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.pieces.reached(cpu, board);
    }
}
