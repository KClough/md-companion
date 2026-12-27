// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture of a stage: more of it on both sides, both layers from the plans the game draws them from, with every
//! thing the game keeps alive there. At an end of the stage the console's picture stands nearer that end. The title, the
//! cards and the story keep the console's picture.

use crate::pieces::{same_code, Pieces};
use crate::plan::Layer;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{
    h_scroll, plane_row, Corners, Ends, Machine, Margins, Panel, Place, Round, Scene, Sprite, To, BLACK,
};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// What the game is doing: 2 a stage, 9 a stage played by the machine before the title.
pub const DOING: i32 = 0xe100;
/// Rows of the window: the status bar; more while the pause box is open.
const BAR_ROWS: i32 = 3;
/// Where the frame round the chosen ninjitsu stands, as the chip counts.
const FRAME_X: i32 = 0xc3d0;
/// Cells of the picture that may differ from the plans: a door that opens, a wall that breaks.
const DIFFERENT: i32 = 120;
const ROWS: usize = HEIGHT as usize / 8 + 1;
/// The bar parts in the empty stretch between the life and the knives; each part gets a closed end like the bar's own.
const SPLIT: i32 = 112;
const END: i32 = 8;

/// `value` moved by whole turns of `round` to the place nearest `near`.
fn turned(value: i32, near: i32, round: i32) -> i32 {
    near + (value - near + round / 2).rem_euclid(round) - round / 2
}

/// One row of cells of a plane on the picture.
#[derive(Clone, Copy, Default)]
struct Row {
    /// How many cells the plan's column is past the plane's; none where the row shows the plane as it stands.
    across: Option<i32>,
    /// The plane's pixel at the picture's left edge.
    x: i32,
}

#[derive(Default)]
pub struct Stage {
    layers: [Layer; 2],
    pieces: Pieces,
    rows: [[Row; ROWS]; 2],
    first_row: [i32; 2],
    /// Cells from a plane's own rows to the plan's.
    down: [i32; 2],
    jumped: bool,
}

impl Stage {
    fn entry(&self, m: &Machine, plane: usize, x: i32, y: i32) -> i32 {
        let row = (y - self.first_row[plane]).clamp(0, ROWS as i32 - 1) as usize;
        match self.rows[plane][row].across {
            Some(across) => self.layers[plane].entry(m.ram, x + across, y + self.down[plane]),
            None => {
                let mut held = [0];
                plane_row(m.vdp, plane, x, y, &mut held);
                held[0]
            }
        }
    }

    /// Reads where every row of cells stands, from the chip's own scroll.
    fn place_rows(&mut self, vdp: &Vdp) -> bool {
        if vdp.reg[12] & 0x81 != 0x81 || vdp.reg[16] != 1 || vdp.reg[11] & 7 != 2 {
            return false;
        }
        for p in 0..2 {
            let layer = self.layers[p];
            if layer.width == 0 || layer.height == 0 {
                return false;
            }
            let v = i32::from(vdp.vsram[p] as i8);
            (self.first_row[p], self.down[p]) = (v >> 3, (turned(v, layer.camera_y, 256) - v) >> 3);
            for (n, row) in self.rows[p].iter_mut().enumerate() {
                let line = (n as i32 * 8 - (v & 7) + 4).clamp(0, HEIGHT - 1);
                let x = ((h_scroll(vdp, p, line & !7).wrapping_neg() + 256) & 511) - 256;
                let at = turned(x, layer.camera_x, 512);
                // A far layer as wide as the plane is the plane. A wider one can have rows with a speed of their own.
                let own = p == 1 && layer.width > 64 && (at - layer.camera_x).abs() > 8;
                *row = Row { across: (!own).then_some((at - x) >> 3), x };
            }
        }
        true
    }

    /// Compares the cells in the console's picture with the plans, below the status bar.
    fn matches(&self, m: &Machine) -> bool {
        let mut different = 0;
        for p in 0..2 {
            for n in BAR_ROWS as usize + 1..ROWS - 1 {
                let y = self.first_row[p] + n as i32;
                let first = (self.rows[p][n].x + 7) >> 3;
                let mut held = [0; 39];
                plane_row(m.vdp, p, first, y, &mut held);
                for (x, cell) in (first..).zip(held) {
                    different += i32::from(self.entry(m, p, x, y) != cell);
                }
            }
        }
        different <= DIFFERENT
    }

    /// The bar to the corners, and whole places for the sprites.
    fn place_panels(&self, m: &Machine, round: &mut Round) {
        let vram = &m.vdp.vram[..];
        let table = (i32::from(m.vdp.reg[5]) & 0x7e) << 9;
        round.sprites.fill(Place::Game);
        // The chip keeps nine bits of a place across: what stands far to the right would come out at the far left.
        for n in 0..80 {
            let across = self.pieces.across(n as usize);
            if (0..512).contains(&across) {
                continue;
            }
            let at = table + n * 8;
            round.sprites[n as usize] = Place::Round(Sprite {
                x: across - 128,
                y: (vram.u16(at) & 511) - 128,
                size: vram.u8(at + 2),
                attr: vram.u16(at + 4),
                bank: false,
            });
        }
        let rows = i32::from(m.vdp.reg[18] & 0x9f);
        let bar = (BAR_ROWS..28).contains(&rows);
        let whole = WIDTH + round.margins.left + round.margins.right;
        let fits = WIDTH + 3 * END <= whole - 2 * round.cut.0.clamp(0, whole - WIDTH);
        let parted = round.asked.displays_at_edges && fits;
        // Whole in the middle, the bar takes the pause box under it along; parted, only the bar goes to the corners.
        round.panel = bar.then(|| {
            let corners = Corners { split: SPLIT, below: (rows - BAR_ROWS) * 8, ends: Ends::Closed(END), ..Corners::default() };
            if parted {
                Panel { lines: BAR_ROWS * 8, bottom: false, to: To::Corners(corners) }
            } else {
                Panel { lines: rows * 8, bottom: false, to: To::Middle }
            }
        });
        // The frame round the chosen ninjitsu is the list's first sprite. The bar is taken to its new place as the console
        // drew it, with the frame on it, so none is left where the console had it.
        let y = (vram.u16(table) & 511) - 128;
        if bar && (0..BAR_ROWS * 8).contains(&y) && vram.u16(table + 6) == m.ram.u16(FRAME_X) {
            round.sprites[0] = Place::Round(Sprite { y: -4096, ..Sprite::default() });
        }
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if std::mem::take(&mut self.jumped) {
            self.pieces.forget();
        }
        round.extras.clear();
        // The number is set while the screen is black, and kept until the next.
        let playing = matches!(m.ram.u16(DOING), 2 | 9);
        if round.asked.width <= WIDTH || !playing || !same_code(m.rom) {
            return None;
        }
        self.layers = [0, 1].map(|p| Layer::read(m.ram, p));
        let spare = round.asked.width - WIDTH;
        // A pixel at least on each side: the status bar's parts need both.
        let left = widescreen::before(WIDTH, spare, self.layers[0].width * 8, self.layers[0].camera_x).clamp(1, spare - 1);
        Some(Margins { left, right: spare - left, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !self.place_rows(m.vdp) || !self.matches(m) {
            return false;
        }
        self.place_panels(m, round);
        // The list the game sent in this frame.
        round.extras.extend_from_slice(self.pieces.sprites());
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = self.entry(m, layer, x, y);
        }
    }

    /// Black past the stage's ends. The ground moves as one.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        let past = self.rows[0][BAR_ROWS as usize + 1].across.unwrap_or(0);
        for (_, cover) in (x + past..).zip(row).filter(|(at, _)| *at < 0 || *at >= self.layers[0].width) {
            *cover = BLACK;
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.pieces.watch(mem.rom(), watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.pieces.reached(cpu, board);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.jumped = true;
        }
    }
}
