// SPDX-License-Identifier: GPL-3.0-only
//! Each panel as the game has drawn it so far: the cells the camera has shown of the two scroll planes, so no hero,
//! enemy or balloon. The picture comes from the player's own console and is kept in the game's records, one a panel.
//!
//! The game gives each row of panels sixteen background colours of its own and swaps them part-way down the picture, so
//! the colour memory does not tell a cell's colours. They come from the page's palettes in work RAM instead, chosen by
//! the cell's row on the page. Cells are taken only while the picture holds still.

use crate::comic::Page;
use crate::memory::*;
use mdpages::console::{colour, is_dark, tile};
use mdpages::ui::Colour;
use mdpages::Console;
use shared::follow::Records;
use shared::{serde_json::json, Bytes};
use std::collections::{BTreeMap, HashMap};
use std::fmt::Write;

/// Frames the camera, the panel and the brightness must have held still before cells are taken.
const STILL: u32 = 12;
/// A panel that grows is written at most this often, and one that only changed where it was drawn much less often.
const WRITE_EVERY: u64 = 90;
const WRITE_CHANGED_EVERY: u64 = 900;
/// A lit picture has at least this many colours besides black.
const LIT: usize = 8;

/// The colours of a cell's 64 dots, as words of the colour memory.
type Cell = [u16; 64];

pub struct PanelArt {
    /// In cells.
    pub width: usize,
    pub height: usize,
    /// For each cell, 0 or one more than its place in `tiles`.
    grid: Vec<u16>,
    tiles: Vec<Cell>,
    known: HashMap<Cell, u16>,
    grown: bool,
    changed: bool,
}

impl PanelArt {
    fn new(width: usize, height: usize) -> Self {
        let grid = vec![0; width * height];
        PanelArt { width, height, grid, tiles: Vec::new(), known: HashMap::new(), grown: false, changed: false }
    }

    /// The colour of a dot, none where the camera has not been.
    pub fn dot(&self, x: usize, y: usize) -> Option<Colour> {
        let tile = usize::from(*self.grid.get((y / 8) * self.width + x / 8)?);
        Some(colour(self.tiles.get(tile.checked_sub(1)?)?[(y % 8) * 8 + x % 8]))
    }

    fn number(&mut self, cell: Cell) -> u16 {
        let next = self.tiles.len() as u16 + 1;
        *self.known.entry(cell).or_insert_with(|| {
            self.tiles.push(cell);
            next
        })
    }

    fn put(&mut self, at: usize, cell: Cell) {
        let n = self.number(cell);
        if self.grid[at] != n {
            *(if self.grid[at] == 0 { &mut self.grown } else { &mut self.changed }) = true;
            self.grid[at] = n;
        }
    }

    /// The record: the cells and their pictures, without the pictures that no cell shows any more.
    fn write(&self) -> (String, String) {
        let mut numbers = BTreeMap::new();
        let (mut grid, mut tiles) = (String::new(), String::new());
        for &n in &self.grid {
            let next = numbers.len() + 1;
            let new = if n == 0 {
                0
            } else {
                *numbers.entry(n).or_insert_with(|| {
                    for word in self.tiles[usize::from(n) - 1] {
                        let _ = write!(tiles, "{word:03x}");
                    }
                    next
                })
            };
            let _ = write!(grid, "{new:04x}");
        }
        (grid, tiles)
    }

    /// A kept record of a panel of this size; none when it is of another or damaged.
    fn read(width: usize, height: usize, grid: &str, tiles: &str) -> Option<PanelArt> {
        let number = |digits: &[u8]| u16::from_str_radix(std::str::from_utf8(digits).ok()?, 16).ok();
        let words = tiles.as_bytes().chunks(3).map(number).collect::<Option<Vec<_>>>()?;
        let grid = grid.as_bytes().chunks(4).map(number).collect::<Option<Vec<_>>>()?;
        let tiles: Vec<Cell> = words.chunks(64).map(|c| c.try_into().ok()).collect::<Option<_>>()?;
        if grid.len() != width * height || grid.iter().any(|&n| usize::from(n) > tiles.len()) {
            return None;
        }
        let known = tiles.iter().zip(1..).map(|(&cell, n)| (cell, n)).collect();
        Some(PanelArt { width, height, grid, tiles, known, grown: false, changed: false })
    }
}

/// Whether the screen shows the page: the hero in play and alive, and both planes scrolled to the game's camera.
fn on_show(c: &Console, camera: (i32, i32)) -> bool {
    // Health stays at or under zero from a defeat until the next game begins, through the title.
    if hero(c.ram).is_none() || c.ram.s16(HEALTH) <= 0 || is_dark(c.vdp) {
        return false;
    }
    let table = usize::from(c.vdp.reg[13] & 0x3f) << 10;
    let across = -camera.0 & 0x3ff;
    let down = (camera.1 & 0x7ff) as u16;
    let scroll = |at: usize| c.vdp.vram.u16(((table + at) & 0xffff) as i32) & 0x3ff;
    scroll(0) == across && scroll(2) == across && c.vdp.vsram[0] == down && c.vdp.vsram[1] == down
}

/// The colour words that a picture's row `y` of the page is drawn in, none while they are not those of a lit page.
fn colours(c: &Console, page: &Page, y: i32) -> Option<[u16; 64]> {
    let mut colours = c.vdp.cram;
    for line in 0..2 {
        let at = PALETTES + page.palette(line, y)?.min(7) as i32 * 32;
        for i in 0..16 {
            colours[line * 16 + i] = c.ram.u16(at + i as i32 * 2) as u16 & 0x0eee;
        }
    }
    let mut lit: Vec<u16> = colours[..32].iter().copied().filter(|&c| c != 0).collect();
    lit.sort_unstable();
    lit.dedup();
    (lit.len() >= LIT).then_some(colours)
}

/// The dots of the cell of the two planes at `(x, y)` in cells of the page, as colour words.
fn cell(c: &Console, colours: &[u16; 64], x: usize, y: usize) -> Cell {
    let reg = &c.vdp.reg;
    let size = |bits: u8| [32usize, 64, 64, 128][usize::from(bits & 3)];
    let at = ((y % size(reg[16] >> 4)) * size(reg[16]) + x % size(reg[16])) * 2;
    let plane = |base: usize| {
        let entry = c.vdp.vram.u16(((base + at) & 0xffff) as i32) as u16;
        (tile(&c.vdp.vram, entry), usize::from(entry >> 9 & 0x30), entry & 0x8000 != 0)
    };
    let (a, line_a, high_a) = plane(usize::from(reg[2] & 0x38) << 10);
    let (b, line_b, high_b) = plane(usize::from(reg[4] & 0x07) << 13);
    std::array::from_fn(|i| {
        let front = a[i] != 0 && (high_a || !high_b || b[i] == 0);
        let n = if front {
            line_a | usize::from(a[i])
        } else if b[i] != 0 {
            line_b | usize::from(b[i])
        } else {
            usize::from(reg[7] & 0x3f)
        };
        colours[n] & 0x0eee
    })
}

#[derive(Default, PartialEq, Clone, Copy)]
struct Held {
    panel: i32,
    camera: (i32, i32),
    light: u32,
}

/// The pictures of the panels of the page in play.
#[derive(Default)]
pub struct Album {
    records: Option<Records>,
    page: Option<i32>,
    pub panels: BTreeMap<i32, PanelArt>,
    /// Counts the changes of the pictures.
    pub version: u32,
    last: Held,
    still: u32,
    written: u64,
}

fn name(page: i32, panel: i32) -> String {
    format!("page-art-{page}-{panel}.json")
}

impl Album {
    /// The page whose panels are held.
    pub fn page(&self) -> Option<i32> {
        self.page
    }

    pub fn keep_in(&mut self, records: Records) {
        self.records = Some(records);
        self.page = None;
    }

    /// Nothing half-seen carries over another moment; what was drawn stays drawn.
    pub fn jumped(&mut self) {
        self.still = 0;
        self.last = Held::default();
    }

    /// Writes the panel if it has something new.
    pub fn write(&mut self, panel: i32) {
        let (Some(page), Some(art)) = (self.page, self.panels.get_mut(&panel)) else { return };
        if !(art.grown || art.changed) {
            return;
        }
        (art.grown, art.changed) = (false, false);
        let (grid, tiles) = art.write();
        if let Some(records) = &mut self.records {
            records.keep(&name(page, panel), &json!({ "grid": grid, "tiles": tiles }));
        }
    }

    fn turn_to(&mut self, index: i32, page: &Page) {
        self.page = Some(index);
        self.panels.clear();
        self.still = 0;
        self.version += 1;
        let Some(records) = &mut self.records else { return };
        for p in &page.panels {
            let kept = records.value(&name(index, p.index));
            let (Some(grid), Some(tiles)) = (kept["grid"].as_str(), kept["tiles"].as_str()) else { continue };
            let (width, height) = (((p.right - p.left) >> 3) as usize, ((p.bottom - p.top) >> 3) as usize);
            if let Some(art) = PanelArt::read(width, height, grid, tiles) {
                self.panels.insert(p.index, art);
            }
        }
    }

    /// After every frame.
    pub fn after_frame(&mut self, c: &Console, pages: &[std::rc::Rc<Page>]) {
        let camera = (c.ram.s16(CAMERA_X), c.ram.s16(CAMERA_Y));
        if !on_show(c, camera) {
            self.still = 0;
            return;
        }
        let index = c.ram.u16(PAGE);
        let Some(page) = pages.get(index as usize) else { return };
        if self.page != Some(index) {
            self.turn_to(index, page);
        }
        let now = Held { panel: c.ram.u16(PANEL), camera, light: mdpages::artmap::brightness(&c.vdp.cram) };
        let Some(frame) = page.panels.get(now.panel as usize) else { return };
        if now.panel != self.last.panel {
            self.write(self.last.panel);
        }
        self.still = if now == self.last { self.still + 1 } else { 0 };
        self.last = now;
        if self.still == STILL {
            self.take(c, page, now);
        }
        let waited = c.frame.checked_sub(self.written).unwrap_or(WRITE_CHANGED_EVERY);
        let due = self.panels.get(&now.panel).is_some_and(|a| {
            (a.grown && waited >= WRITE_EVERY) || (a.changed && waited >= WRITE_CHANGED_EVERY)
        });
        if self.still >= STILL && due {
            self.written = c.frame;
            self.write(frame.index);
        }
    }

    /// Takes the cells of the page that the camera shows and that lie in this panel.
    fn take(&mut self, c: &Console, page: &Page, held: Held) {
        let Some(frame) = page.panels.get(held.panel as usize) else { return };
        let (width, height) = (((frame.right - frame.left) >> 3) as usize, ((frame.bottom - frame.top) >> 3) as usize);
        let (left, top) = ((frame.left >> 3) as usize, (frame.top >> 3) as usize);
        let (cx, cy) = held.camera;
        let x0 = ((frame.left.max(cx + 7)) >> 3).max(0) as usize;
        let y0 = ((frame.top.max(cy + 7)) >> 3).max(0) as usize;
        let x1 = ((frame.left + width as i32 * 8).min(cx + 320) >> 3).max(0) as usize;
        let y1 = ((frame.top + height as i32 * 8).min(cy + c.vdp.picture_lines) >> 3).max(0) as usize;
        let art = self.panels.entry(held.panel).or_insert_with(|| PanelArt::new(width, height));
        let before = (art.grown, art.changed);
        (art.grown, art.changed) = (false, false);
        for y in y0..y1 {
            let Some(colours) = colours(c, page, y as i32 * 8 + 4) else { continue };
            for x in x0..x1 {
                art.put((y - top) * width + (x - left), cell(c, &colours, x, y));
            }
        }
        if art.grown || art.changed {
            self.version += 1;
        }
        (art.grown, art.changed) = (art.grown || before.0, art.changed || before.1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_kept_panel_reads_back_as_it_was() {
        let mut art = PanelArt::new(2, 1);
        art.put(1, [0x0e0; 64]);
        let (grid, tiles) = art.write();
        let read = PanelArt::read(2, 1, &grid, &tiles).unwrap();
        assert_eq!((read.dot(0, 0), read.dot(8, 0)), (None, Some(colour(0x0e0))));
        assert!(PanelArt::read(3, 1, &grid, &tiles).is_none());
    }
}
