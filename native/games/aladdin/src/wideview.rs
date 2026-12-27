// SPDX-License-Identifier: GPL-3.0-only
//! Aladdin's widescreen: in the ten levels on foot the scenery goes on past the console's picture. The level's plane (A, or B
//! in Level 4) comes from the level's whole layout, which the game keeps in work RAM. The other is a repeating plane the
//! game never rewrites while walking, so it is continued from video memory.
//!
//! The layout starts at $FF0000, a word for each block of 16 x 16 pixels: a byte offset into the level's block table in the
//! cartridge, 8 bytes a block, the entries of its top-left, top-right, bottom-left and bottom-right cells.
//!
//! The game makes objects 4 to 22 pixels past the right edge and removes them about 90 pixels past the left; the margins show
//! those not made yet as they wait (sleeping.rs). The carpet ride, where the camera runs by itself, the bonus stages and
//! every screen between levels keep the console's size.

use crate::sleeping::Sleeping;
use crate::status::LEVELS;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, mirrored, nearest, plane_row, Grow, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

pub const SCREEN_WIDTH: i32 = 320;
pub const SCREEN_HEIGHT: i32 = 224;
/// The repeating plane (B, or A in Level 4) must have stayed unchanged this many frames before it is continued.
pub const STEADY_B: i32 = 30;
/// Cells of plane A on the picture that may differ from the layout (none differed in the walks).
pub const MISMATCH_LIMIT: i32 = 24;
/// The game state word: the low word of the running handler's address.
pub const GAME_STATE: i32 = 0x7264;
/// The level header the game fills at level start.
pub const ROW_BYTES: i32 = 0x7db4;
pub const ROW_BLOCKS: i32 = 0x7db6;
pub const WIDTH_PIXELS: i32 = 0x7db8;
pub const ROWS: i32 = 0x7dba;
pub const HEIGHT_PIXELS: i32 = 0x7dbc;
pub const BLOCK_TABLE: i32 = 0x7dbe;
pub const CAMERA_X: i32 = 0x7df6;
pub const CAMERA_Y: i32 = 0x7df8;
/// The picture's top-left is the camera plus this, in both directions.
pub const VIEW_OFFSET: i32 = 16;
/// The first column the game shows. The two before it are empty.
const FIRST: i32 = VIEW_OFFSET >> 3;
/// The layout ends below this work-RAM offset (the Desert's, the largest seen, ends at $FF7080; the game's variables are above $FF7200).
pub const LAYOUT_END: i32 = 0x7200;
/// The levels drawn on plane B, with a still plane A over them.
pub static LEVEL_ON_B: &[i32] = &[0x91f2];
/// The status display's tiles: its sprites have the priority bit and tiles $680 to $6FF.
pub static HUD_TILES: &[i32] = &[0x680, 0x700];

#[derive(Clone, Copy, Default)]
pub struct Layout {
    /// Bytes in a row of blocks.
    pub stride: i32,
    /// Cells across and down.
    pub columns: i32,
    pub rows: i32,
    pub table: i32,
}

/// The level's layout from its header, or None when the header does not read as one.
pub fn layout_of(ram: &[u8], rom_length: usize) -> Option<Layout> {
    let (stride, blocks, rows) = (ram.u16(ROW_BYTES), ram.u16(ROW_BLOCKS), ram.u16(ROWS));
    let table = ram.address(BLOCK_TABLE);
    let reads = blocks != 0
        && rows != 0
        && stride == blocks * 2
        && ram.u16(WIDTH_PIXELS) == blocks * 16
        && ram.u16(HEIGHT_PIXELS) == rows * 16
        && stride * rows <= LAYOUT_END
        && (0x200..rom_length as i32).contains(&table);
    reads.then_some(Layout { stride, columns: blocks * 2, rows: rows * 2, table })
}

impl Layout {
    /// The level's entries from cell `x` of row `y` on, 0 outside it.
    pub fn row(&self, rom: &[u8], ram: &[u8], x: i32, y: i32, row: &mut [i32]) {
        if !(0..self.rows).contains(&y) {
            return;
        }
        let blocks = (y >> 1) * self.stride;
        let half = self.table + (y & 1) * 4;
        for (x, cell) in (x..self.columns).zip(row).filter(|(x, _)| *x >= 0) {
            *cell = rom.u16(half + ram.u16(blocks + (x >> 1) * 2) + (x & 1) * 2);
        }
    }
}

/// The plane that shows the level.
fn level_plane(ram: &[u8]) -> usize {
    LEVEL_ON_B.contains(&ram.u16(GAME_STATE)) as usize
}

/// The level's layout, in a level whose camera is free and with the screen laid out as play leaves it.
pub fn free_level(m: &Machine) -> Option<Layout> {
    let reg = &m.vdp.reg;
    // 320 wide, planes 64 x 32 cells, whole-screen vertical scroll, display on.
    let play = reg[12] & 0x81 == 0x81 && reg[16] & 0x33 == 0x01 && reg[11] & 4 == 0 && reg[1] & 0x40 != 0;
    // On the carpet the camera runs by itself.
    LEVELS.get(m.ram.u16(GAME_STATE)).filter(|&&name| play && name != "Rug Ride")?;
    layout_of(m.ram, m.rom.len())
}

/// The whole test for a bigger picture: a level with a free camera, and its plane shows the layout but for a few cells.
fn layout_shown(m: &Machine) -> bool {
    let Some(layout) = free_level(m) else { return false };
    let plane = level_plane(m.ram);
    let top = nearest(m.ram.u16(CAMERA_Y) + VIEW_OFFSET, m.vdp.vsram[plane] as i32, 256);
    let (mut bad, mut drawn) = (0, false);
    for y in (top + 7) >> 3..(top + SCREEN_HEIGHT) >> 3 {
        let line = y * 8 - top;
        let h = h_scroll(m.vdp, plane, line);
        if h_scroll(m.vdp, plane, line + 7) != h {
            continue;
        }
        let left = nearest(m.ram.u16(CAMERA_X) + VIEW_OFFSET, -h, 512);
        let first = (left + 7) >> 3;
        let mut cells = [0; 40];
        let cells = &mut cells[..(((left + SCREEN_WIDTH) >> 3) - first) as usize];
        layout.row(m.rom, m.ram, first, y, cells);
        let mut held = [0; 40];
        plane_row(m.vdp, plane, first, y, &mut held);
        for (&mut cell, entry) in cells.iter_mut().zip(held) {
            drawn |= entry != 0;
            bad += (entry != cell) as i32;
            if bad > MISMATCH_LIMIT {
                return false;
            }
        }
    }
    drawn
}

/// Moves the status display (the lamp and its smoke for health top-left, lives bottom-left, apples bottom-right): each
/// corner's block keeps the fraction of the picture it has from its nearest edges on the console's. On every level on foot
/// the display is the head of the sprite list, and no other sprite uses its tiles.
fn move_display(m: &Machine, round: &mut Round) {
    let vram = &m.vdp.vram[..];
    let table = (m.vdp.reg[5] as i32 & 0x7e) << 9;
    let (width, height) = (round.asked.width, round.asked.height);
    // The console's corner of a piece, 1 right and 2 bottom, and the box round each corner's pieces.
    let corner = |s: &Sprite| (2 * s.x + s.width() >= SCREEN_WIDTH) as usize + 2 * (2 * s.y + s.height() >= SCREEN_HEIGHT) as usize;
    let mut boxes = [[i32::MAX, i32::MAX, i32::MIN, i32::MIN]; 4];
    let mut display = Vec::new();
    let mut n = 0;
    for _ in 0..80 {
        let at = table + n * 8;
        let attr = vram.u16(at + 4);
        if attr & 0x8000 == 0 || !(HUD_TILES[0]..HUD_TILES[1]).contains(&(attr & 0x7ff)) {
            break;
        }
        let place = |at: i32| (vram.u16(at) & 0x1ff) - 128;
        let s = Sprite { x: place(at + 6), y: place(at), size: vram.u8(at + 2), attr, bank: false };
        let b = &mut boxes[corner(&s)];
        *b = [b[0].min(s.x), b[1].min(s.y), b[2].max(s.x + s.width()), b[3].max(s.y + s.height())];
        display.push((n as usize, s));
        n = vram.u8(at + 3) & 0x7f;
        if n == 0 {
            break;
        }
    }
    // `gap` of `from` pixels as a part of `to`, to the nearest pixel.
    let scaled = |gap: i32, from: i32, to: i32| (2 * gap * to + from).div_euclid(2 * from);
    for (n, s) in display.into_iter().filter(|(n, _)| *n < 80) {
        let c = corner(&s);
        let [x0, y0, x1, y1] = boxes[c];
        let step = |far: bool, first: i32, last: i32, own: i32, whole: i32| {
            let before = (whole - own) >> 1;
            if far { whole - scaled(own - last, own, whole) - before - last } else { scaled(first, own, whole) - before - first }
        };
        let (dx, dy) = (step(c & 1 != 0, x0, x1, SCREEN_WIDTH, width), step(c & 2 != 0, y0, y1, SCREEN_HEIGHT, height));
        round.sprites[n] = Place::Moved(Sprite { x: s.x + dx, y: s.y + dy, ..s });
    }
}

#[derive(Default)]
pub struct Level {
    grow: Grow,
    layout: Layout,
    /// The plane that shows the level; the other one repeats.
    plane: usize,
    /// The repeating plane's rows on the picture.
    rows: core::ops::Range<i32>,
    /// The repeating plane's name table as last seen, and the frames since it last changed.
    repeating: Vec<u8>,
    steady: i32,
    sleeping: Sleeping,
}

impl Level {
    /// Counts the frames the repeating plane has stayed as it is.
    fn watch_repeating(&mut self, m: &Machine) {
        let reg = &m.vdp.reg;
        let table = if level_plane(m.ram) == 0 { (reg[4] as usize & 0x07) << 13 } else { (reg[2] as usize & 0x38) << 10 };
        let now = &m.vdp.vram[table..table + 64 * 32 * 2];
        if self.repeating == now {
            self.steady += 1;
        } else {
            self.repeating.clear();
            self.repeating.extend_from_slice(now);
            self.steady = 0;
        }
    }
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        self.watch_repeating(m);
        let good = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && self.steady >= STEADY_B && layout_shown(m);
        round.extras.clear();
        if !self.grow.step(good, is_dark(m.vdp), || true) {
            return None;
        }
        let camera = (m.ram.u16(CAMERA_X), m.ram.u16(CAMERA_Y));
        self.layout = layout_of(m.ram, m.rom.len()).unwrap_or_default();
        self.plane = level_plane(m.ram);
        round.primary = self.plane;
        round.layers[self.plane] = Layer::at(camera.0 + VIEW_OFFSET, camera.1 + VIEW_OFFSET);
        // The repeating plane in its own coordinates, placed by the chip's scroll strip by strip.
        round.layers[1 - self.plane] = Layer::at(0, 0);
        let top = ((m.vdp.vsram[1 - self.plane] as i32 + 128) & 0xff) - 128;
        self.rows = top >> 3..(top + SCREEN_HEIGHT + 7) >> 3;

        let margins = round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT);
        let area = [-margins.left, -margins.top, SCREEN_WIDTH + margins.right, SCREEN_HEIGHT + margins.bottom];
        crate::sleeping::place_culled(m.rom, m.ram, camera, &mut round.bank, &mut round.extras);
        let size = (self.layout.stride, self.layout.rows >> 1);
        self.sleeping.place((m.rom, m.ram), size, camera, area, &mut round.bank, &mut round.extras);
        Some(margins)
    }

    /// The display is moved here, not in `before_frame`: only now does the sprite table hold this picture's sprites.
    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites.fill(Place::Game);
        let shown = !is_dark(m.vdp) && layout_shown(m);
        if shown && round.asked.displays_at_edges {
            move_display(m, round);
        }
        shown
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == self.plane {
            self.layout.row(m.rom, m.ram, x, y, row);
            for (x, cell) in (x..FIRST).zip(row) {
                let (x, turn) = mirrored(x, FIRST);
                self.layout.row(m.rom, m.ram, x, y, core::slice::from_mut(cell));
                *cell ^= turn;
            }
        } else if self.rows.contains(&y) {
            // It repeats sideways; only its rows on the console's picture go on.
            plane_row(m.vdp, layer, x, y, row);
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let inside = (0..self.layout.rows).contains(&y);
        for (_, cover) in (x..).zip(row).filter(|(x, _)| !inside || *x >= self.layout.columns) {
            *cover = BLACK;
        }
    }
}
