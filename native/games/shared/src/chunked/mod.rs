// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen for games that keep their whole level in work RAM as a layout of chunks, made of blocks, made of cells: the
//! Sonic games and World of Illusion. They all show an act 320 pixels wide on planes of 64 x 32 cells.
//!
//! The foreground is drawn from the layout, while plane A on the screen equals it cell for cell. Of the far background each row
//! of cells on the screen is compared with the layout under each of the game's background cameras: a row that equals it goes on
//! from there. A row that equals none is one the game scrolls without redrawing it, so the plane itself is repeated, as the
//! console would show it further along that row.

pub mod objects;

use crate::Bytes;
use mdengine::genesis::Mem;
use mdengine::state::Stream;
use std::collections::HashMap;
use std::marker::PhantomData;
use widescreen::{h_scroll, is_dark, mirrored, plane_row, v_scroll, Grow, Layer, Machine, Margins, Mark, MarkKind, Place, Round, Scene, Sprite};

pub const SCREEN_WIDTH: i32 = 320;
pub const SCREEN_HEIGHT: i32 = 224;
/// The columns of cells compared; those at the picture's edges may be half drawn.
const COMPARED: usize = 38;
/// With `STEADY_ROWS`: a row that equalled no camera's layout for this many frames is never redrawn by the game.
const REPEATS_AFTER: u32 = 8;
/// With `STEADY_ROWS`: a row keeps its camera when it equals none for fewer frames than this.
pub const HELD_FOR: u32 = 6;

/// One of the games. Addresses are offsets from $FF0000; layer 0 is the foreground on plane A and 1 the background on B.
pub trait Level: Default + 'static {
    /// The words that hold the camera's x and y.
    const CAMERA: [i32; 2];
    /// The x of each background camera, and the y they share.
    const BACK_X: &'static [i32];
    const BACK_Y: i32;
    /// The foreground's camera may move rows of the background too.
    const BACK_FOLLOWS_CAMERA: bool = true;
    /// Rows of the background are the layout or a repeated plane for the whole act. The game draws a new column of a row a
    /// frame or two after the scroll first shows it, so such a row is not taken for a repeated one at once; and one that is
    /// never redrawn holds the level's first 512 pixels, so it equals the layout for a while now and then.
    const STEADY_ROWS: bool = false;

    /// An act is played, with the VDP set up for it (`is_set_for_an_act`).
    fn in_act(m: &Machine) -> bool;

    /// The nametable entries of cells `x`, `x` + 1 ... of row `y` in the layout, 0 for a cell of tile 0. `row` comes filled
    /// with 0.
    fn layout(ram: &[u8], layer: usize, x: i32, y: i32, row: &mut [i32]);

    /// Where the player's object stands, for the Tweak that marks it; None while there is none.
    fn player(_ram: &[u8]) -> Option<[i32; 2]> {
        None
    }

    /// Columns and rows of cells in the background's layout; 0 columns where the layout itself goes on to both sides. None:
    /// nothing is shown above and below the background's rows on the screen that are repeated.
    fn background(_ram: &[u8]) -> Option<[i32; 2]> {
        None
    }

    /// How many rows of cells the foreground has at column `x`; 0 where it has no end that can be seen. The last four go on
    /// below it.
    fn height(_ram: &[u8], _x: i32) -> i32 {
        0
    }

    /// An entry of plane A that differs from the layout belongs to a window the game drew over it.
    fn is_window(_m: &Machine, _x: i32, _y: i32, _entry: i32) -> bool {
        false
    }

    /// Before a frame of an act, when `land` is up to date.
    fn updated(&mut self, _m: &Machine, _land: &mut Land<Self>) {}

    /// See `Scene::cells`.
    fn cells(&self, m: &Machine, land: &Land<Self>, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        land.cells(m, layer, x, y, row);
    }

    /// Before an act begins its land is shown once more, mirrored: how many columns are left out where the two meet.
    fn apart(_ram: &[u8]) -> Option<i32> {
        None
    }

    /// See `Scene::cover`.
    fn cover(&self, _m: &Machine, _x: i32, _y: i32, _row: &mut [u8]) {}

    /// Before a frame in widescreen: puts the sprites the game left out into `round.extras`, which still holds the last frame's.
    /// What lies outside the picture is taken out afterwards.
    fn extras(&mut self, m: &Machine, round: &mut Round);

    /// Before a frame without widescreen.
    fn at_rest(&mut self, _m: &Machine) {}

    /// Moves the status display to the edges.
    fn move_display(&self, m: &Machine, round: &mut Round);

    fn power_on(&mut self, _rom: &[u8]) {}

    /// A saved state was loaded, or a rewind ended.
    fn forget(&mut self) {}
}

/// An entry of tile 0, which is clear, counts as empty whatever its other bits.
pub fn blank(entry: i32) -> i32 {
    if entry & 0x7ff != 0 { entry } else { 0 }
}

/// How far `a` is from `b` on a plane `n` pixels long, the shorter way.
pub fn near(a: i32, b: i32, n: i32) -> i32 {
    (a - b + n / 2).rem_euclid(n) - n / 2
}

/// The VDP is set up for an act: 320 pixels wide, planes of 64 x 32 cells at $C000 and $E000, no window, and scroll by lines,
/// or by the whole picture where `whole` allows it.
pub fn is_set_for_an_act(m: &Machine, whole: bool) -> bool {
    let r = &m.vdp.reg;
    r[12] & 0x81 == 0x81
        && r[16] & 0x33 == 0x01
        && r[2] & 0x38 == 0x30
        && r[4] & 7 == 7
        && (r[11] & 7 == 3 || whole && r[11] & 7 == 0)
        && r[17] & 0x9f == 0
        && r[18] & 0x9f == 0
}

/// What is remembered of a row of the background during an act.
#[derive(Default)]
struct Kept {
    /// Frames in a row in which it equalled no camera's layout.
    missed: u32,
    /// The camera it equalled last, tried first: a background that repeats may equal several.
    camera: Option<usize>,
    /// The shift that went with it.
    shift: Option<i32>,
}

/// Where the level's cells come from.
pub struct Land<L: ?Sized> {
    /// The first row of the background on the console's picture, and for each row there how many pixels to the right of the
    /// place on the plane its cells lie in the layout. None: the row is repeated.
    pub first: i32,
    pub shifts: Vec<Option<i32>>,
    /// `Level::background`, or 0, 0.
    pub size: [i32; 2],
    /// The most frequent entry of the background's first and last row, which goes on above and below it.
    ends: [i32; 2],
    rows: HashMap<i32, Kept>,
    game: PhantomData<L>,
}

impl<L: ?Sized> Default for Land<L> {
    fn default() -> Self {
        Land { first: 0, shifts: Vec::new(), size: [0, 0], ends: [0, 0], rows: HashMap::new(), game: PhantomData }
    }
}

impl<L: Level> Land<L> {
    /// Before a frame. False when no act is shown, or plane A holds something else.
    fn update(&mut self, m: &Machine, margins: Margins) -> bool {
        if !L::in_act(m) {
            self.rows.clear();
            return false;
        }
        let ram = m.ram;
        let [x, y] = L::CAMERA.map(|at| ram.u16(at));
        // Where the VDP shows the foreground: it may be a frame behind the camera.
        let shown = |line: i32| x + near(-h_scroll(m.vdp, 0, line), x, 512);
        let (left, top) = (shown(0), y + near(v_scroll(m.vdp, 0), y, 256));
        for line in (8..SCREEN_HEIGHT - 8).step_by(8) {
            let at = shown(line);
            let (x, y) = ((at + 8) >> 3, (top + line) >> 3);
            let (mut land, mut held) = ([0; COMPARED], [0; COMPARED]);
            L::layout(ram, 0, x, y, &mut land);
            plane_row(m.vdp, 0, x, y, &mut held);
            let same = |(n, (&land, &held)): (usize, (&i32, &i32))| land == blank(held) || L::is_window(m, x + n as i32, y, blank(held));
            if (at - left).abs() > 64 || !land.iter().zip(&held).enumerate().all(same) {
                return false;
            }
        }
        self.match_background(m, margins);
        true
    }

    fn match_background(&mut self, m: &Machine, margins: Margins) {
        let ram = m.ram;
        let mut cameras: Vec<i32> = L::BACK_X.iter().map(|&at| ram.u16(at)).collect();
        if L::BACK_FOLLOWS_CAMERA {
            cameras.push(ram.u16(L::CAMERA[0]));
        }
        let (own, y) = (cameras[0], ram.u16(L::BACK_Y));
        let top = y + near(v_scroll(m.vdp, 1), y, 256);
        self.first = top >> 3;
        self.size = L::background(ram).unwrap_or_default();
        self.ends = [0, 0];
        if self.size[1] != 0 {
            let from = (own >> 3).max(0);
            if y.min(top) - margins.top < 8 {
                self.ends[0] = usual::<L>(ram, self.size[0], from, 0);
            }
            if y.max(top) + SCREEN_HEIGHT + margins.bottom > self.size[1] * 8 - 8 {
                self.ends[1] = usual::<L>(ram, self.size[0], from, self.size[1] - 1);
            }
        }
        self.shifts.clear();
        for row in self.first..=(top + SCREEN_HEIGHT - 1) >> 3 {
            let line = (row * 8 + 4 - top).clamp(0, SCREEN_HEIGHT - 1);
            let scroll = -h_scroll(m.vdp, 1, line);
            let shown = own + near(scroll, own, 512);
            let mut held = [0; COMPARED];
            plane_row(m.vdp, 1, (scroll + 8) >> 3, row, &mut held);
            held.iter_mut().for_each(|e| *e = blank(*e));
            let kept = self.rows.entry(row).or_default();
            let shift_of = |&camera: &usize| {
                let at = cameras[camera] + near(scroll, cameras[camera], 512);
                let mut land = [0; COMPARED];
                L::layout(ram, 1, (at + 8) >> 3, row, &mut land);
                (land == held).then_some((camera, at - shown))
            };
            let last = kept.camera.filter(|&n| n < cameras.len());
            let found = last.into_iter().chain((0..cameras.len()).filter(|&n| Some(n) != last)).find_map(|n| shift_of(&n));
            if let Some((camera, _)) = found {
                kept.camera = Some(camera);
            }
            let mut shift = found.map(|(_, shift)| shift);
            if L::STEADY_ROWS {
                if shift.is_none() {
                    kept.missed += 1;
                    if kept.missed < HELD_FOR {
                        shift = kept.shift;
                    }
                } else if kept.missed >= REPEATS_AFTER {
                    shift = None;
                } else {
                    (kept.missed, kept.shift) = (0, shift);
                }
            }
            self.shifts.push(shift);
        }
    }

    /// The row of the background on the console's picture that is nearest to row `y`, by its place in `shifts`.
    pub fn nearest(&self, y: i32) -> usize {
        (y - self.first).clamp(0, self.shifts.len() as i32 - 1) as usize
    }

    pub fn cells(&self, m: &Machine, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let ram = m.ram;
        if let (0, ..0, Some(apart)) = (layer, x, L::apart(ram)) {
            for (x, cell) in (x..0).zip(&mut *row) {
                let (x, turn) = mirrored(x, 0);
                self.cells(m, 0, x + apart, y, std::slice::from_mut(cell));
                *cell = blank(*cell ^ turn);
            }
            if let Some(rest) = row.get_mut(-x as usize..) {
                self.cells(m, 0, 0, y, rest);
            }
            return;
        }
        if layer == 0 {
            L::layout(ram, 0, x, y, row);
            for (x, cell) in (x..).zip(row) {
                let height = L::height(ram, x);
                if height >= 4 && y >= height {
                    *cell = 0;
                    L::layout(ram, 0, x, height - 4 + ((y - height) & 3), std::slice::from_mut(cell));
                }
            }
            return;
        }
        if self.shifts.is_empty() {
            return;
        }
        let near = self.nearest(y);
        let seen = self.first + near as i32;
        let [columns, rows] = self.size;
        match self.shifts[near] {
            _ if rows != 0 && y < 0 => row.fill(self.ends[0]),
            _ if rows != 0 && y >= rows => row.fill(self.ends[1]),
            Some(shift) if columns != 0 => {
                // Beside its layout a background repeats.
                let (mut x, mut row) = (x + (shift >> 3), row);
                while !row.is_empty() {
                    let from = x.rem_euclid(columns);
                    let (now, rest) = row.split_at_mut(row.len().min((columns - from) as usize));
                    L::layout(ram, 1, from, y, now);
                    x += now.len() as i32;
                    row = rest;
                }
            }
            Some(shift) => L::layout(ram, 1, x + (shift >> 3), y, row),
            // Off the screen the plane has the row itself when the whole background fits on it.
            None if y == seen || rows != 0 && rows <= 32 => plane_row(m.vdp, 1, x, y, row),
            None if rows != 0 => plane_row(m.vdp, 1, x, seen, row),
            None => {}
        }
    }
}

/// The most frequent entry of a row of the background, over its whole width, or over a plane's from `from` on where the width
/// is not known.
fn usual<L: Level>(ram: &[u8], columns: i32, from: i32, y: i32) -> i32 {
    let mut row = vec![0; if columns != 0 { columns as usize } else { 64 }];
    L::layout(ram, 1, if columns != 0 { 0 } else { from }, y, &mut row);
    let mut counts: HashMap<i32, i32> = HashMap::new();
    let (mut best, mut most) = (0, 0);
    for entry in row {
        let count = counts.entry(entry).or_default();
        *count += 1;
        if *count > most {
            (best, most) = (entry, *count);
        }
    }
    best
}

pub struct Act<L> {
    grow: Grow<60>,
    land: Land<L>,
    level: L,
}

impl<L: Level> Default for Act<L> {
    fn default() -> Self {
        Act { grow: Grow::default(), land: Land::default(), level: L::default() }
    }
}

impl<L: Level> Scene for Act<L> {
    /// Just above the player's head. The foreground wraps at eight rows of 256 pixels.
    fn marks(&self, m: &Machine) -> Vec<Mark> {
        let [x, y] = L::CAMERA.map(|at| m.ram.u16(at));
        let mark = |[px, py]: [i32; 2]| Mark { x: px - x, y: ((py - y + 1024) & 2047) - 1024 - 28, kind: MarkKind::Exit };
        L::player(m.ram).filter(|_| L::in_act(m)).map(mark).into_iter().collect()
    }

    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let margins = round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT);
        let good = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && self.land.update(m, margins);
        if good {
            self.level.updated(m, &mut self.land);
        }
        if !self.grow.step(good, is_dark(m.vdp), || true) {
            round.extras.clear();
            self.level.at_rest(m);
            return None;
        }
        round.layers = [L::CAMERA, [L::BACK_X[0], L::BACK_Y]].map(|[x, y]| Layer::at(m.ram.u16(x), m.ram.u16(y)));
        round.margins = margins;
        self.level.extras(m, round);
        let (right, bottom) = (SCREEN_WIDTH + margins.right, SCREEN_HEIGHT + margins.bottom);
        round.extras.retain(|s| s.x + s.width() > -margins.left && s.x < right && s.y + s.height() > -margins.top && s.y < bottom);
        Some(margins)
    }

    /// The sprite list holds this picture's sprites only now.
    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites.fill(Place::Game);
        if round.asked.displays_at_edges {
            self.level.move_display(m, round);
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        self.level.cells(m, &self.land, layer, x, y, row);
    }

    fn cover(&mut self, m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        self.level.cover(m, x, y, row);
    }

    fn power_on(&mut self, mem: &Mem, _watches: &mut mdengine::game::Watches) {
        self.level.power_on(mem.rom());
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.land.rows.clear();
            self.level.forget();
        }
    }
}

/// A sprite of the VDP's list, as the console shows it, and the number of the next.
pub fn listed(m: &Machine, n: i32) -> (Sprite, i32) {
    let vram = &m.vdp.vram[..];
    let at = ((m.vdp.reg[5] as i32 & 0x7e) << 9) + n * 8;
    let place = |at: i32| (vram.u16(at) & 0x1ff) - 128;
    let s = Sprite { x: place(at + 6), y: place(at), size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false };
    (s, vram.u8(at + 3) & 0x7f)
}

/// The first ten sprites of an act in Sonic the Hedgehog and Sonic the Hedgehog 2, each with x, y, size and first tile: score,
/// time and rings at the top, the lives at the foot. Their colours change when the time or the rings run out.
const DISPLAY: [[i32; 4]; 10] = [
    [16, 8, 13, 0x6ca],
    [48, 8, 13, 0x6e2],
    [80, 8, 13, 0x6ea],
    [16, 24, 13, 0x6da],
    [56, 24, 13, 0x6f2],
    [16, 40, 13, 0x6d2],
    [48, 40, 1, 0x6ca],
    [64, 40, 9, 0x6fa],
    [16, 200, 5, 0x7d4],
    [32, 200, 13, 0x7d8],
];

/// Moves that display into the corners, when the whole of it is there: title cards and the score at the end are other lists.
pub fn move_sonic_display(m: &Machine, round: &mut Round) {
    let Margins { left, top, bottom, .. } = round.margins;
    let list: [_; 10] = std::array::from_fn(|n| listed(m, n as i32));
    let whole = DISPLAY.iter().zip(&list).enumerate().all(|(n, (own, (s, next)))| {
        *own == [s.x, s.y, s.size, s.attr & 0x1fff] && s.attr & 0x8000 != 0 && (*next == n as i32 + 1 || n == 9)
    });
    if whole {
        for (place, (s, _)) in round.sprites.iter_mut().zip(list) {
            let y = if s.y == 200 { s.y + bottom } else { s.y - top };
            *place = Place::Moved(Sprite { x: s.x - left, y, ..s });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_shorter_way_round_a_plane() {
        assert_eq!([near(10, 500, 512), near(500, 10, 512), near(256, 0, 512), near(-3, 5, 256)], [22, -22, -256, -8]);
    }
}
