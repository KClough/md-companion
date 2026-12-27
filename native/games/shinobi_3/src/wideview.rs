// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture of a scene: more of it on both sides, the ground from the game's own map of the scene (level.rs), the far
//! layer from its plane, which the game fills once for each scene, and everything that stands there (pieces.rs). At an end
//! of the scene the console's picture stands nearer that end. On the horse and on the board both planes go round and
//! round, and are carried on as they are. A shaft or a room as narrow as the console's picture keeps that picture, as do
//! the title, the cards and the story.

use crate::level::{self, CAMERA_X, CAMERA_Y, LAST_X, SHAKE};
use crate::pieces::Pieces;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{
    before, h_scroll, is_dark, nearest, plane_row, Corners, Ends, Layer, Machine, Margins, Panel, Place, Round, Scene,
    Sprite, To, BLACK,
};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// The far layer is this wide: a wider picture would show the same moon twice.
const MOST: i32 = 512;
/// Rows of the window at the top: the status display, and more while the pause box hangs under it.
const STATUS_ROWS: i32 = 3;
const PAUSE_ROWS: i32 = 12;
/// A scene is shown wide where it has at least this much more than the console's picture.
const WORTH: i32 = 48;
/// Pixels the chip may be behind the camera by.
const LAG: i32 = 16;
/// Cells of the picture that may differ from the map: a crate broken, a wall fallen.
const DIFFERENT: i32 = 80;
/// Frames the sides may go on after the last picture that matched.
const GRACE: u32 = 4;
/// Where the status display parts, and the spacer between its halves: column 17 lies between the eight life cells and the
/// next icon.
const SPLIT: i32 = 144;
const SPACER: i32 = 8;

/// The chip has the layout of play: 320 wide, 64 x 64 planes, A $C000, B $E000, the window at the top.
fn play_layout(vdp: &Vdp) -> bool {
    let r = |n: usize| i32::from(vdp.reg[n]);
    r(12) & 0x81 == 0x81
        && r(16) == 0x11
        && r(2) & 0x38 == 0x30
        && r(4) & 7 == 7
        && (STATUS_ROWS..=PAUSE_ROWS).contains(&r(18))
}

/// The chip's scroll of plane A on a line, as a place in the plane.
fn plane_x(vdp: &Vdp, line: i32) -> i32 {
    -h_scroll(vdp, 0, line) & 511
}

#[derive(Default)]
pub struct Stage {
    /// The scene the size was chosen for, and whether it is shown wide.
    chosen: Option<i32>,
    wide: bool,
    still: bool,
    /// The scene's width in pixels.
    width: i32,
    jumped: bool,
    frame: u32,
    matched: Option<u32>,
    pieces: Pieces,
}

impl Stage {
    /// Compares the cells in the console's picture with the map.
    fn matches(&self, m: &Machine, origin: [i32; 2]) -> bool {
        let vdp = m.vdp;
        // Columns that rise and fall one by one: nothing to compare with.
        if vdp.reg[11] & 4 != 0 {
            return true;
        }
        let top = nearest(origin[1], i32::from(vdp.vsram[0]), 512);
        let mut different = 0;
        for row in STATUS_ROWS + 1..27 {
            let y = (top + row * 8 + 7) >> 3;
            let left = nearest(origin[0], plane_x(vdp, y * 8 - top), 512);
            if y < 0 {
                continue;
            }
            for column in 1..39 {
                let x = (left + column * 8) >> 3;
                if x < 0 {
                    continue;
                }
                let mut held = [0];
                plane_row(vdp, 0, x, y, &mut held);
                different += i32::from(level::entry(m.rom, m.ram, x, y) != held[0]);
            }
        }
        different <= DIFFERENT
    }

    /// The status display parts to the corners, and a piece the chip would wrap round gets its whole place.
    fn place_panels(&mut self, m: &Machine, round: &mut Round) {
        let vdp = m.vdp;
        let vram = &vdp.vram[..];
        let table = (i32::from(vdp.reg[5]) & 126) << 9;
        let top = round.asked.displays_at_edges;
        let below = (i32::from(vdp.reg[18]) - STATUS_ROWS) * 8;
        let corners = Corners { split: SPLIT, below, ends: Ends::Closed(SPACER), ..Corners::default() };
        round.panel = top.then_some(Panel { lines: STATUS_ROWS * 8, bottom: false, to: To::Corners(corners) });
        // Too little room for both closed ends: the display stays whole in the middle, and the masking sprites stay
        // where the game put them.
        let whole = WIDTH + round.margins.left + round.margins.right;
        let fits = WIDTH + 3 * SPACER <= whole - 2 * round.cut.0.clamp(0, whole - WIDTH);
        round.sprites.fill(Place::Game);
        let sprite = |at: i32, x: i32, y: i32| {
            Place::Round(Sprite { x, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false })
        };
        for n in 6..80 {
            let at = table + n * 8;
            let x = (vram.u16(at + 6) & 511) - 128;
            let turns = (self.pieces.across(n as usize) - x + 256).div_euclid(512);
            let y = (vram.u16(at) & 1023) - 128;
            // A guardian keeps spare parts behind the status display.
            let spare = top && self.chosen.is_some_and(level::guarded) && y + 8 * ((vram.u8(at + 2) & 3) + 1) <= STATUS_ROWS * 8;
            if spare {
                round.sprites[n as usize] = sprite(at, x, -4096);
            } else if turns != 0 {
                round.sprites[n as usize] = sprite(at, x + turns * 512, y);
            }
        }
        // The first three pairs of sprites hide others over the window. They stay on their lines, but out of the gap
        // between the halves of the bar.
        if top && fits {
            for n in 0..6 {
                let at = table + 8 * n;
                let masking = vram.u16(at) == 120
                    && vram.u8(at + 2) == 3
                    && vram.u16(at + 4) == 0
                    && vram.u16(at + 6) == 1 - (n & 1);
                if !masking {
                    break;
                }
                round.sprites[n as usize] = sprite(at, vram.u16(at + 6) - 128, -4096);
            }
        }
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let ram = m.ram;
        self.frame = self.frame.wrapping_add(1);
        let jumped = std::mem::take(&mut self.jumped);
        if jumped {
            self.pieces.forget();
        }
        let scene = level::scene(ram);
        // The size is chosen while the scene stands behind the black screen, and kept until it is black again.
        if scene != self.chosen && (jumped || scene.is_none() || is_dark(m.vdp) || self.chosen.is_none()) {
            self.chosen = scene;
            self.pieces.forget();
            self.still = scene.is_some_and(level::loops);
            let place = scene.filter(|&s| !self.still && !level::filled(s)).and_then(|_| level::area(ram));
            // The camera stops at the scene's end; what the map holds past that is not part of it.
            self.width = place.map_or(0, |[width, _]| width.min(ram.u16(LAST_X) + WIDTH));
            self.wide = self.still || self.width >= WIDTH + WORTH;
        }
        let on = self.wide && round.asked.width > WIDTH && m.rom.len() >= 0x100000 && level::same_code(m.rom);
        self.pieces.scene = None;
        self.pieces.left = 0;
        self.pieces.right = 0;
        round.extras.clear();
        if !on {
            return None;
        }
        let spare = round.asked.width.min(MOST) - WIDTH;
        // The chip may still show the place of a moment ago, and that is the one to keep inside the scene.
        let mut x = ram.u16(CAMERA_X);
        let shown = ((plane_x(m.vdp, HEIGHT / 2) - x + 256) & 511) - 256;
        if shown.abs() <= LAG {
            x += shown;
        }
        let origin = if self.still { [0, 0] } else { [x, i32::from((ram.u16(CAMERA_Y) + ram.u16(SHAKE)) as i16)] };
        let mut left = if self.still { spare >> 1 } else { before(WIDTH, spare, self.width, x) };
        // A pixel on either side at the least: the halves of the status display then stay in the corners throughout.
        if spare > 1 {
            left = left.clamp(1, spare - 1);
        }
        self.pieces.scene = scene.filter(|&s| !self.still && !level::guarded(s));
        self.pieces.left = left;
        self.pieces.right = spare - left;
        round.layers = [Layer::at(origin[0], origin[1]), Layer::at(0, 0)];
        round.column_scroll = true;
        Some(Margins { left, right: spare - left, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !self.wide || !play_layout(m.vdp) {
            return false;
        }
        self.place_panels(m, round);
        // The list the game sent in this frame.
        round.extras.clear();
        round.extras.extend_from_slice(self.pieces.sprites());
        if self.still {
            return true;
        }
        if self.matches(m, [round.layers[0].x, round.layers[0].y]) {
            self.matched = Some(self.frame);
        }
        self.matched.is_some_and(|at| self.frame.wrapping_sub(at) <= GRACE)
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 0 && !self.still {
            for (x, cell) in (x..).zip(row) {
                *cell = level::entry(m.rom, m.ram, x, y);
            }
        } else {
            plane_row(m.vdp, layer, x, y, row);
        }
    }

    /// Black past the scene's ends.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        if !self.still {
            for (_, cover) in (x..).zip(row).filter(|(x, _)| *x < 0 || x * 8 >= self.width) {
                *cover = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        if level::same_code(mem.rom()) {
            Pieces::watch(watches);
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.pieces.reached(cpu, board);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.jumped = true;
            self.matched = None;
        }
    }
}
