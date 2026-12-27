// SPDX-License-Identifier: GPL-3.0-only
//! A bigger picture of the table on all four sides: both layers from the cartridge's own map of it, everything the game left
//! out because it lies outside the console's picture, and the score strip along the top of the whole picture. Bonus stages,
//! the multi-ball stage and the story are other pictures and keep the console's size.

use crate::far::{self, Far};
use crate::table::{self, comes, coming_camera, far_y, Table, CAMERA, HEIGHT, MODE, TABLE};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::*;

const WIDTH: i32 = 320;
const LINES: i32 = 224;
/// Rows of the window plane that are the score strip.
const STRIP_ROWS: u8 = 3;
/// The planes show the table when no more of the cells on screen differ from it.
const MISMATCH_LIMIT: usize = 24;
/// The first two sprites are blank and stand at the left edge of the strip's lines: they keep every other sprite off them
/// ($D8214). Where the strip was the table shows now, with its sprites.
const MASKS: usize = 2;
const NOWHERE: Sprite = Sprite { x: 0, y: 0x4000, size: 0, attr: 0, bank: false };

#[derive(Default)]
pub struct Pinball {
    is_known: bool,
    table: Table,
    change: Change,
    /// Of the bigger picture; none while the console's own is shown.
    margins: Option<Margins>,
    camera: [i32; 2],
    far: Far,
    /// The next frame does not follow the one before: a state was loaded.
    jumped: bool,
}

impl Pinball {
    /// The planes hold the table where the camera is.
    fn matches(&mut self, m: &Machine) -> bool {
        let reg = &m.vdp.reg;
        if reg[12] & 0x81 != 0x81 || reg[2] != 0x30 || reg[4] != 7 || reg[16] != 1 || reg[11] & 7 != 0 {
            return false;
        }
        let Some(table) = Table::open(m.rom, m.ram.u16(TABLE)) else { return false };
        self.table = table;
        let [x, y] = CAMERA.map(|at| m.ram.s16(at));
        let (x, y) = (nearest(x, -h_scroll(m.vdp, 0, 0), 512), nearest(y, v_scroll(m.vdp, 0), 256));
        let first = (x + 7) >> 3;
        let mut plane = [0; 40];
        let plane = &mut plane[..((x + WIDTH) >> 3) as usize - first as usize];
        let mut wrong = 0;
        for y in (y + 7) >> 3..(y + LINES) >> 3 {
            plane_row(m.vdp, 0, first, y, plane);
            wrong += plane.iter().zip(first..).filter(|&(&cell, x)| cell != table.entry(m.rom, 0, x, y)).count();
            if wrong > MISMATCH_LIMIT {
                return false;
            }
        }
        true
    }
}

impl Scene for Pinball {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let jumped = std::mem::take(&mut self.jumped);
        let is_table = self.is_known && m.ram.u16(MODE) != 0 && self.matches(m);
        let asked = round.asked;
        let shown = self.change.step(is_table, is_dark(m.vdp), jumped) && asked.beyond(WIDTH, LINES);
        self.camera = coming_camera(m.ram);
        let had = self.margins;
        self.margins = shown.then(|| {
            let [x, y] = self.camera;
            let [across, down] = [(asked.width - WIDTH).max(0), (asked.height - LINES).max(0)];
            let (left, top) = (before(WIDTH, across, self.table.width, x), before(LINES, down, HEIGHT, y));
            Margins { left, right: across - left, top, bottom: down - top }
        });
        // After a jump the list belongs to another moment, and in a picture that has just grown there is none.
        let is_new = jumped || had.is_none() && shown;
        if is_new {
            self.far.collect(m.rom, m.ram, self.margins);
        }
        if is_new || comes(m.ram) {
            self.far.put(m.rom, &mut round.bank, &mut round.extras);
        }
        self.margins
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !self.matches(m) {
            return false;
        }
        round.sprites[..MASKS].fill(Place::Round(NOWHERE));
        let is_strip = round.asked.displays_at_edges && m.vdp.reg[18] == STRIP_ROWS;
        round.panel = is_strip.then_some(Panel { lines: STRIP_ROWS as i32 * 8, bottom: false, to: To::Across });
        // The interrupt is often still drawing new rows at the first line, behind the score strip, and scrolls after that. The
        // sides go where the whole frame below the strip will be.
        let [x, y] = self.camera;
        round.layers = [0, 1].map(|layer| Layer {
            x,
            y: if layer == 1 { far_y(self.table.id, y) } else { y },
            scroll_x: h_scroll(m.vdp, layer, 0),
            scroll_y: v_scroll(m.vdp, layer),
        });
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = self.table.entry(m.rom, layer, x, y);
        }
    }

    /// Black past the ends of the table.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (_, cell) in (x..).zip(row).filter(|&(x, _)| !self.table.holds(x, y)) {
            *cell = BLACK;
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.is_known = table::is_known(mem.rom()) && far::is_known(mem.rom());
        if self.is_known {
            watches.code(far::DONE);
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        if cpu.pc == far::DONE {
            self.far.collect(board.mem.rom(), &board.mem.ram[..], self.margins);
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        self.jumped |= s.reading();
    }
}
