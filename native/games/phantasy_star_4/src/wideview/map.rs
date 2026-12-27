// SPDX-License-Identifier: GPL-3.0-only
//! The current map as the game holds it in work RAM, and the camera.
//!
//! Two layers, foreground (plane A) and background (plane B), each a layout of one byte per chunk of
//! 32 x 32 pixels; a chunk is sixteen name-table words. A map too big for the 4 KB a layout has (the
//! open field) is kept as a band of rows: row r lies at row (r modulo the rows that fit). Its whole
//! layout lies in the ROM as plain bytes, and is taken from there once the band is found to be a copy of it.
//!
//! The game changes these little and seldom, so they are compared with what is kept here, and copied
//! only when they changed. Cells once looked up are kept too, for as long as the map is the same.


const CHUNKS: usize = 0x6000;
const CHUNK_BYTES: usize = 0x2000;
const LAYOUT_FG: usize = 0xa000;
const LAYOUT_BYTES: usize = 0x1000;
/// Bytes: columns - 1 and rows - 1 of the foreground layout, then of the background layout.
const SIZE_FG: usize = 0xec64;
/// Non-zero: background words lose their top three bits (priority and palette line) when drawn.
const BG_PLAIN: usize = 0xec4f;
/// Longs, 16.16 pixels: y then x of the foreground's camera, then of the background's.
const CAMERA_FG: usize = 0xef90;
/// Longs: a further offset the game adds, x then y, in the same order of layers.
const STEP_FG: usize = 0xec50;
const GAME_MODE: usize = 0xef00;
const MODE_MAP: u32 = 12;
/// The mode in which a map is loaded and faded in.
const MODE_MAP_LOADING: u32 = 8;
const MODE_ROUTINE: usize = 0xec20;
const ROUTINE_BATTLE_STARTING: u32 = 20;
pub const MAP_INDEX: usize = 0xec28;

pub fn w16(bytes: &[u8], at: usize) -> u32 {
    (bytes[at] as u32) << 8 | bytes[at + 1] as u32
}

fn s16(bytes: &[u8], at: usize) -> i32 {
    w16(bytes, at) as i16 as i32
}

/// Cells kept per layer: 64 x 64, more than the picture is wide or high.
const KEPT_CELLS: usize = 64 * 64;

/// A cell looked up before: its place in the map's world, and its name-table word.
#[derive(Clone, Copy)]
struct Cell {
    place: u32,
    entry: u16,
}

/// Its place is far outside any map.
const NO_CELL: Cell = Cell { place: 0x8000_8000, entry: 0 };

pub struct Layer {
    /// The layout as work RAM holds it: all of it, or a band of rows.
    layout: [u8; LAYOUT_BYTES],
    pub columns: usize,
    pub rows: usize,
    /// Rows held in work RAM.
    kept: usize,
    /// The word mask the game applies when it draws this layer.
    mask: u32,
    /// The world pixel shown at the top-left of the console's picture, and the camera's row of chunks.
    pub camera_x: i32,
    pub camera_y: i32,
    row: usize,
    /// For a band: where the whole layout lies in the ROM, and that layout.
    base: Option<usize>,
    world: Vec<u8>,
    cells: Box<[Cell; KEPT_CELLS]>,
}

impl Layer {
    fn new() -> Layer {
        Layer {
            layout: [0; LAYOUT_BYTES],
            columns: 1,
            rows: 1,
            kept: 1,
            mask: 0,
            camera_x: 0,
            camera_y: 0,
            row: 0,
            base: None,
            world: vec![0; 0x10000],
            cells: Box::new([NO_CELL; KEPT_CELLS]),
        }
    }

    /// Reads what work RAM holds. False when the layout is a band whose place in the ROM is not found.
    fn take(&mut self, rom: &[u8], ram: &[u8; 65536], k: usize, unchanged: &mut bool) -> bool {
        let columns = ram[SIZE_FG + 2 * k] as usize + 1;
        let rows = ram[SIZE_FG + 2 * k + 1] as usize + 1;
        let mask = if k == 1 && ram[BG_PLAIN] != 0 { 0x1fff } else { 0xbfff };
        let band = columns * rows > LAYOUT_BYTES;
        let kept = if band { LAYOUT_BYTES / columns } else { rows };
        self.camera_y = s16(ram, CAMERA_FG + 8 * k) + s16(ram, STEP_FG + 8 * k + 4);
        self.camera_x = s16(ram, CAMERA_FG + 8 * k + 4) + s16(ram, STEP_FG + 8 * k);
        let row = (self.camera_y >> 5).rem_euclid(rows as i32) as usize;

        if (columns, rows) != (self.columns, self.rows) {
            // The place was found for a map of another size.
            self.base = None;
        }
        let reshaped = (columns, rows, mask) != (self.columns, self.rows, self.mask);
        (self.columns, self.rows, self.kept, self.mask) = (columns, rows, kept, mask);
        let bytes = columns * kept;
        let now = &ram[LAYOUT_FG + k * LAYOUT_BYTES..][..bytes];
        let changed = reshaped || self.layout[..bytes] != *now;
        if changed {
            self.layout[..bytes].copy_from_slice(now);
            *unchanged = false;
        }
        if !band {
            self.base = None;
            if changed {
                self.cells.fill(NO_CELL);
            }
            return true;
        }
        // The same band and row as before have the same answer, also when that was "not found": the
        // search goes through the whole ROM.
        if changed || row != self.row {
            self.row = row;
            let base = self.find(rom);
            if let Some(at) = base.filter(|_| reshaped || base != self.base) {
                self.world[..columns * rows].copy_from_slice(&rom[at..at + columns * rows]);
                self.cells.fill(NO_CELL);
            }
            self.base = base;
        }
        self.base.is_some()
    }

    /// The place of the whole layout in the ROM.
    fn find(&self, rom: &[u8]) -> Option<usize> {
        // `fits`: the camera has just passed a block edge and the new row is not loaded yet, so the slot still holds the
        // row a band away. The open field repeats rows, and a fresh search could settle on another place.
        if let Some(base) = self.base {
            let same = self.row_equals(rom, self.row % self.kept, base + self.row * self.columns);
            if same || self.fits(rom, base, self.kept) {
                return self.base;
            }
        }
        // Every place the camera's row occurs is tried; the right one has every other row of the band at its place too.
        // The whole ROM must be gone through within a frame, so the search is Horspool's: the byte under the row's end
        // says how far the row can move on without passing over a match.
        let n = self.columns;
        let row = &self.layout[self.row % self.kept * n..][..n];
        let mut skip = [n; 256];
        for (i, &byte) in row[..n - 1].iter().enumerate() {
            skip[byte as usize] = n - 1 - i;
        }
        let mut at = 0x200;
        while at + n <= rom.len() {
            let end = rom[at + n - 1];
            if end == row[n - 1] && rom[at..at + n] == *row {
                if let Some(base) = at.checked_sub(self.row * n) {
                    if base + self.rows * n <= rom.len() && self.fits(rom, base, self.kept - 1) {
                        return Some(base);
                    }
                }
            }
            at += skip[end as usize];
        }
        None
    }

    fn row_equals(&self, rom: &[u8], slot: usize, at: usize) -> bool {
        rom.get(at..at + self.columns) == Some(&self.layout[slot * self.columns..][..self.columns])
    }

    /// Each row of the band is a copy of a row of the map at `base` that lies within `reach` rows of the camera's.
    fn fits(&self, rom: &[u8], base: usize, reach: usize) -> bool {
        (0..self.kept).all(|slot| {
            (slot..self.rows)
                .step_by(self.kept)
                .any(|r| r.abs_diff(self.row) <= reach && self.row_equals(rom, slot, base + r * self.columns))
        })
    }

    /// The name-table word of a cell as the game would draw it. A layer repeats beyond its own size, as in the game.
    fn tile(&self, chunks: &[u8; CHUNK_BYTES], cell_x: i32, cell_y: i32) -> u32 {
        let col = (cell_x >> 2).rem_euclid(self.columns as i32) as usize;
        let row = (cell_y >> 2).rem_euclid(self.rows as i32) as usize;
        let layout = if self.base.is_some() { &self.world[..] } else { &self.layout[..] };
        let chunk = layout[row * self.columns + col] as usize;
        w16(chunks, chunk << 5 | ((cell_y & 3) << 3 | (cell_x & 3) << 1) as usize) & self.mask
    }
}

impl Layer {
    /// The rows of the layout that work RAM holds.
    pub fn held(&self) -> &[u8] {
        &self.layout[..self.columns * self.kept]
    }

    /// For a map too big for work RAM: where its whole layout lies in the ROM, once it is found.
    pub fn base(&self) -> Option<usize> {
        self.base
    }

    pub fn is_band(&self) -> bool {
        self.columns * self.rows > LAYOUT_BYTES
    }
}

pub struct GameMap {
    pub layers: [Layer; 2],
    /// Chunk definitions from the last frame on which the planes agreed with them. While a box is open the
    /// game uses the start of its own as scratch memory.
    trusted: [u8; CHUNK_BYTES],
    have_trusted: bool,
    /// Those in work RAM, when they differ from the trusted ones.
    fresh: [u8; CHUNK_BYTES],
    pub has_fresh: bool,
    /// The game is in a mode in which the planes can show this map, and the whole map is known.
    pub valid: bool,
    pub battle_starting: bool,
    /// Goes up whenever any of this changes.
    pub version: u32,
    /// The layouts are the ones that last fitted the planes, and the cameras of that moment.
    unchanged: bool,
    good_cameras: Option<[i32; 4]>,
}

impl GameMap {
    pub fn new() -> GameMap {
        GameMap {
            layers: [Layer::new(), Layer::new()],
            trusted: [0; CHUNK_BYTES],
            have_trusted: false,
            fresh: [0; CHUNK_BYTES],
            has_fresh: false,
            valid: false,
            battle_starting: false,
            version: 0,
            unchanged: false,
            good_cameras: None,
        }
    }

    /// Reads what work RAM holds before a frame.
    pub fn take(&mut self, rom: &[u8], ram: &[u8; 65536]) {
        let mode = w16(ram, GAME_MODE);
        let before = (self.valid, self.battle_starting, self.cameras());
        let mut same = true;
        self.battle_starting = mode == MODE_MAP && w16(ram, MODE_ROUTINE) == ROUTINE_BATTLE_STARTING;
        self.valid = mode == MODE_MAP || mode == MODE_MAP_LOADING;
        if !self.valid {
            self.version = self.version.wrapping_add((before.0 || before.1 != self.battle_starting) as u32);
            return;
        }
        for (k, layer) in self.layers.iter_mut().enumerate() {
            // One layer not found is enough to do without the map.
            self.valid = self.valid && layer.take(rom, ram, k, &mut same);
        }
        self.unchanged &= same;
        let now = &ram[CHUNKS..CHUNKS + CHUNK_BYTES];
        self.has_fresh = !self.have_trusted || self.trusted != *now;
        if self.has_fresh {
            self.fresh.copy_from_slice(now);
        }
        same &= !self.has_fresh && before == (self.valid, self.battle_starting, self.cameras());
        self.version = self.version.wrapping_add(!same as u32);
    }

    /// Looks up the name-table words of a row of cells by the trusted chunk definitions. The closure takes the column.
    #[inline]
    pub fn row(&mut self, layer: usize, cell_y: i32) -> impl FnMut(i32) -> i32 + '_ {
        let l = &mut self.layers[layer];
        let trusted = &self.trusted;
        move |cell_x| {
            let at = ((cell_y & 63) << 6 | cell_x & 63) as usize;
            let place = (cell_y as u32) << 16 | cell_x as u16 as u32;
            if l.cells[at].place != place {
                l.cells[at] = Cell { place, entry: l.tile(trusted, cell_x, cell_y) as u16 };
            }
            l.cells[at].entry as i32
        }
    }

    /// The word of a cell of the background by the chunk definitions work RAM holds now.
    pub fn fresh_cell(&self, cell_x: i32, cell_y: i32) -> i32 {
        self.layers[1].tile(&self.fresh, cell_x, cell_y) as i32
    }

    /// Trusts the chunk definitions in work RAM from now on, because the planes agree with them.
    pub fn trust_fresh(&mut self) {
        self.trusted = self.fresh;
        self.have_trusted = true;
        self.has_fresh = false;
        self.version = self.version.wrapping_add(1);
        for layer in &mut self.layers {
            layer.cells.fill(NO_CELL);
        }
    }

    pub fn have_trusted(&self) -> bool {
        self.have_trusted
    }

    /// The word of a cell by the chunk definitions work RAM holds now, as they stand there: before the game takes
    /// away the bits it does not draw. Beyond a band whose whole layout is not known, a row of the band.
    pub fn raw_cell(&self, layer: usize, cell_x: i32, cell_y: i32) -> u32 {
        let l = &self.layers[layer];
        let col = (cell_x >> 2).rem_euclid(l.columns as i32) as usize;
        let row = (cell_y >> 2).rem_euclid(l.rows as i32) as usize;
        let chunk = if l.base.is_some() { l.world[row * l.columns + col] } else { l.layout[row % l.kept * l.columns + col] };
        w16(self.chunks(), (chunk as usize) << 5 | ((cell_y & 3) << 3 | (cell_x & 3) << 1) as usize)
    }

    /// The word of a cell as the game would draw it now.
    pub fn cell(&self, layer: usize, cell_x: i32, cell_y: i32) -> u16 {
        (self.raw_cell(layer, cell_x, cell_y) & self.layers[layer].mask) as u16
    }

    /// The chunk definitions in work RAM.
    pub fn chunks(&self) -> &[u8; CHUNK_BYTES] {
        if self.has_fresh { &self.fresh } else { &self.trusted }
    }

    fn cameras(&self) -> [i32; 4] {
        let [a, b] = &self.layers;
        [a.camera_x, a.camera_y, b.camera_x, b.camera_y]
    }

    /// Notes that the planes show this map.
    pub fn fitted(&mut self) {
        self.unchanged = true;
        self.good_cameras = Some(self.cameras());
    }

    /// True when this is the very map that last fitted, at the same place.
    pub fn same_as_fitted(&self) -> bool {
        self.unchanged && self.good_cameras == Some(self.cameras())
    }
}

mdengine::keep!(GameMap: trusted, have_trusted);
