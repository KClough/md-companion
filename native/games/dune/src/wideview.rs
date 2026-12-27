// SPDX-License-Identifier: GPL-3.0-only
//! Dune's widescreen: in play, the battlefield drawn past the console's picture from the grid in
//! work RAM. Off everywhere else (title, menus, briefings, between missions). Never writes the game's memory.
//!
//! Measured on the US cartridge (Atreides mission 1):
//!   In play the chip is in H40 with planes of 64 by 32 cells, one scroll value for the whole
//!   screen, no window plane. The side panel, the radar box, the cursor and every unit are sprites.
//!   Plane B is the ground (and what is built) and plane A the shroud, both drawn square by square
//!   from the grid (panels.rs: 64 by 64 squares of 4 bytes at $FF7D9C, 32 pixels a square).
//!   Each square is 4 by 4 cells. One table in the ROM, at $4ADF0, holds 16 name-table words (4 rows
//!   of 4) for each picture number: plane B shows the picture in the square's low 9 bits, plane A
//!   the one in its high 7 bits (0: nothing; $7B: the black of ground never uncovered; others: the
//!   shroud's soft edge, and a few overlays). The routine that fills plane B from the grid loads
//!   that table with `lea $4ADF0,a3` then `lea $FF7D9C,a4` (ROM $5B5C); those bytes are checked
//!   before anything is drawn.
//!   A plane cell shows world pixel (plane pixel + 512 k, + 256 k down): the screen's top-left is
//!   minus the horizontal scroll, mod 512, and the vertical scroll, mod 256, nearest the camera
//!   ($FFE3BE, $FFE3C0).
//! So the margins are the game's own pictures for the same squares, with the shroud as the game
//! draws it: what the player has not uncovered stays black. There is no "show unexplored" choice, as
//! the console's own picture in the middle would still be black there. A square's seen bit ($08 in its
//! third byte) and its shroud picture agree at mission 1's start: uncovered squares have an edge or
//! none, the others picture $7B.
//!
//! Units are sprites, and the game places only those near the screen. In the margins they are drawn
//! from the records the map uses (sprites.rs) and the tiles already in video memory. A picture the
//! game copies into one shared place ($9598: 27 of the table's entries, 6 frames; the saboteur's, the
//! Death Hand's and the frigate's unit records name one at +$46) is there only for the last unit that
//! chose it, so the margins take those tiles from the ROM into their own bank, as the unit last chose
//! them: the instruction at $95C2 runs only for such a copy, with the object in a2 and the tiles' ROM
//! address in d1. That is kept with a saved state; from a state without it such a unit is left out
//! until it chooses again.

use crate::jump::{HSCROLL, VSCROLL};
use crate::panels::*;
use crate::sprites::*;
use crate::tapselect::{RADAR, SIDE_PANEL};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::{Keep, Stream};
use shared::Bytes;
use std::collections::{HashMap, HashSet};
use widescreen::{h_scroll, is_dark, nearest, plane_row, v_scroll, Layer, Machine, Margins, Place, Round, Scene, Spot, Sprite, BLACK};

pub const SCREEN_WIDTH: i32 = 320;
pub const SCREEN_HEIGHT: i32 = 224;
/// The picture grows at a dark frame, or after this many frames of play in a row.
pub const GROW_AFTER: i32 = 60;
/// Cells of the console's picture that may differ from the grid: a strip being drawn while the view
/// scrolls (8), and one square (4 by 4 cells) of shroud the game redraws a frame or so after the
/// grid uncovers it, as round a building just put down (16 measured). A building's menu is not the
/// layout of play at all (`play_layout`), so this limit does not let it through.
pub const GRACE: i32 = 24;
/// ROM: 32 bytes a picture number, 16 name-table words, 4 rows of 4.
pub const PICTURES: i32 = 0x4adf0;
/// ROM: `lea $4ADF0,a3; lea $FF7D9C,a4` in the routine that draws the grid into plane B.
pub const PICTURES_USE: i32 = 0x5b5c;
pub static PICTURES_USE_BYTES: &[i32] = &[0x47, 0xf9, 0x00, 0x04, 0xad, 0xf0, 0x49, 0xf9, 0x00, 0xff, 0x7d, 0x9c];
/// The shroud's picture for ground never uncovered (solid black, in front).
pub const SHROUD_BLACK: i32 = 0x7b;
/// ROM: in $9598, `move.l (a3),d1; bge.s; movea.l d1,a0; movea.l d0,a1`: $95C2 runs only for a copied picture.
pub const COPY_CHOSEN: i32 = 0x95c2;
pub static COPY_BYTES: &[i32] = &[0x22, 0x13, 0x6c, 0x1e, 0x20, 0x41, 0x22, 0x40];

/// True when the ROM uses the picture table where this module reads it.
pub fn pictures_known(rom: &[u8]) -> bool {
    holds(rom, PICTURES_USE, PICTURES_USE_BYTES)
}

/// Whether the cartridge has these bytes there.
pub fn holds(rom: &[u8], at: i32, bytes: &[i32]) -> bool {
    (at..).zip(bytes).all(|(at, &b)| rom.u8(at) == b)
}

/// The grid's first word of square (x, y), or 0 outside the grid.
pub fn square_word(ram: &[u8], x: i32, y: i32) -> i32 {
    let inside = (0..GRID_SIDE).contains(&x) && (0..GRID_SIDE).contains(&y);
    if inside { ram.u16(square_at(x, y)) } else { 0 }
}

/// The name-table words of world cells `x`, `x` + 1 ... of row `y`, as the game draws them: layer 0 is plane A (the
/// shroud), layer 1 is plane B (the ground and what is built). 0 where the picture number is 0.
pub fn cell_row(rom: &[u8], ram: &[u8], layer: usize, x: i32, y: i32, row: &mut [i32]) {
    let (mut square, mut words) = (i32::MIN, 0);
    for (x, cell) in (x..).zip(row) {
        if x >> 2 != square {
            square = x >> 2;
            let word = square_word(ram, square, y >> 2);
            let picture = if layer == 0 { word >> 9 } else { word & 0x1ff };
            words = if picture == 0 { 0 } else { PICTURES + picture * 32 + (y & 3) * 8 };
        }
        *cell = if words == 0 { 0 } else { rom.u16(words + (x & 3) * 2) };
    }
}

/// Whether the game's scroll words show the camera at (x, y). The chip uses their low 10 bits. Until the
/// view first moves down or up, the vertical ones hold the whole y, which can be more than 1023.
fn scroll_matches(ram: &[u8], x: i32, y: i32) -> bool {
    let shows = |at: [i32; 2], v: i32| at.into_iter().all(|at| (ram.u16(at) ^ v) & 0x3ff == 0);
    shows(HSCROLL, -x) && shows(VSCROLL, y)
}

/// World pixel at the top-left of the console's next picture, when it shows the battlefield. The game's scroll words go to
/// the chip as that frame begins, together with the sprites: when they match the camera, it is the camera's place.
/// Otherwise it is the place that both planes' scroll shows, nearest the camera.
fn screen_origin(m: &Machine) -> Option<(i32, i32)> {
    if m.vdp.reg[11] & 7 != 0 {
        return None;
    }
    let (x, y) = (m.ram.u16(CAMERA_X), m.ram.u16(CAMERA_Y));
    let sent = scroll_matches(m.ram, x, y);
    let (h, v) = (h_scroll(m.vdp, 0, 0), v_scroll(m.vdp, 0));
    let together = h_scroll(m.vdp, 1, 0) == h && v_scroll(m.vdp, 1) == v;
    let places = [sent.then_some((x, y)), together.then(|| (nearest(x, -h, 512), nearest(y, v, 256)))];
    places.into_iter().flatten().find(|&(x, y)| shows_grid(m, x, y))
}

/// Whether the console's picture (world pixel (x, y) at its top-left) shows the grid's pictures on both planes, but for
/// `GRACE` cells of those wholly inside. A cell the game has left empty in both planes counts as right where the grid has
/// the black shroud: the game does not always draw a square that is wholly black, and the
/// backdrop shows black there too.
pub fn shows_grid(m: &Machine, x: i32, y: i32) -> bool {
    let black = m.rom.u16(PICTURES + SHROUD_BLACK * 32);
    let first = (x + 7) >> 3;
    let count = (((x + SCREEN_WIDTH) >> 3) - first) as usize;
    let mut bad = 0;
    for cy in (y + 7) >> 3..(y + SCREEN_HEIGHT) >> 3 {
        let (mut grid, mut held) = ([[0; 40]; 2], [[0; 40]; 2]);
        for layer in 0..2 {
            cell_row(m.rom, m.ram, layer, first, cy, &mut grid[layer][..count]);
            plane_row(m.vdp, layer, first, cy, &mut held[layer][..count]);
        }
        if grid == held {
            continue;
        }
        bad += (0..count)
            .filter(|&n| {
                let shown = (held[0][n], held[1][n]);
                shown != (grid[0][n], grid[1][n]) && !(shown == (0, 0) && grid[0][n] == black)
            })
            .count() as i32;
        if bad > GRACE {
            return false;
        }
    }
    true
}

/// The screen is laid out as in play: H40, no interlace, planes 64 by 32, no window,
/// the ground under the camera there. The display may be off: back from a menu the game fills
/// the planes with the display off and turns it on with its colours set, so the picture can grow
/// while it is still black.
pub fn play_layout(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    let plain = reg[12] & 7 == 1 && reg[16] & 0x33 == 0x01 && reg[17] & 0x1f == 0 && reg[18] & 0x1f == 0;
    let (x, y) = (m.ram.u16(CAMERA_X), m.ram.u16(CAMERA_Y));
    let side = GRID_SIDE * SQUARE_PIXELS;
    // An empty plane would match an empty grid: the ground in the middle of the screen must be there.
    let ground = || square_word(m.ram, (x + 160) >> 5, (y + 112) >> 5) & 0x1ff != 0;
    plain && x <= side - SCREEN_WIDTH && y <= side - SCREEN_HEIGHT && ground()
}

/// How far the side panel's parts are moved from their places on the console's picture.
#[derive(Clone, Copy, Debug)]
struct Side {
    /// To the right, all of them.
    dx: i32,
    /// Down, as `selection` and `radar`.
    credits: i32,
    /// None while nothing is selected.
    selection: Option<i32>,
    radar: i32,
}

/// Number of sprite objects.
const CHOSEN: usize = ((OBJECTS_END - OBJECTS) / OBJECT_BYTES) as usize;

pub struct Battlefield {
    known: bool,
    on: bool,
    waited: i32,
    was_dark: bool,
    /// The pictures the game copies into a shared place, and where in the cartridge each may come from.
    copied: HashMap<i32, HashSet<i32>>,
    /// By sprite object: the ROM address of the copy it last chose, 0 for none.
    chosen: [u32; CHOSEN],
    side: Option<Side>,
}

impl Default for Battlefield {
    fn default() -> Self {
        let chosen = [0; CHOSEN];
        Battlefield { known: false, on: false, waited: 0, was_dark: false, copied: HashMap::new(), chosen, side: None }
    }
}

/// The place of an object in `Battlefield::chosen`.
fn chosen_place(object: i32) -> usize {
    ((object - OBJECTS) / OBJECT_BYTES) as usize
}

/// `n` / `d`, to the nearest.
fn rounded(n: i32, d: i32) -> i32 {
    (2 * n + d).div_euclid(2 * d)
}

impl Battlefield {
    /// Takes the side panel to the edges: the credits, the selection with its picture and bar, and the radar box.
    fn move_side(&mut self, m: &Machine, round: &mut Round) {
        let vram = &m.vdp.vram[..];
        let table = (m.vdp.reg[5] as i32 & 0x7e) << 9;
        let Margins { left, right, top, bottom } = round.margins;
        let (width, height) = (SCREEN_WIDTH + left + right, SCREEN_HEIGHT + top + bottom);
        // The selection and the radar need 64 rows each. On a short screen close the space above the selection first,
        // keeping four rows clear between blocks. What the screen cuts off is added later, by the drawing.
        let (cut_x, cut_y) = round.cut;
        let shown = height - 2 * cut_y;
        let gap = rounded(16 * height, 224);
        let dx = right + 16 - rounded(16 * width, 320);
        let credits = gap - 16 - top;
        let selection = rounded(48 * height, 224).min(shown - 128 - gap - 4) - 48 - top;
        let radar = bottom + 16 - gap;
        let mut side = Side { dx: dx - cut_x, credits: credits + cut_y, selection: None, radar: radar - cut_y };
        let mut n = 0;
        for _ in 0..80 {
            let at = table + n * 8;
            let (x, y) = ((vram.u16(at + 6) & 511) - 128, (vram.u16(at) & 511) - 128);
            let (size, attr) = (vram.u8(at + 2), vram.u16(at + 4));
            let tile = attr & 0x7ff;
            // The cursor and the corners of the selection stay over their places in the world.
            let money = y == 16 && (x == 256 && tile == 0x7b6 || x == 272 && tile == 0x7b8);
            let info = x == 272 && (48..112).contains(&y) && (0x794..0x7b6).contains(&tile);
            let boxed = (tile == 0x7a1 && size == 0 || (0x680..=0x6b0).contains(&tile) && size == 15)
                && (240..304).contains(&x)
                && (144..208).contains(&y);
            if attr & 0x8000 != 0 && (money || info || boxed) {
                let dy = if money { credits } else if info { selection } else { radar };
                if let Some(place) = round.sprites.get_mut(n as usize) {
                    *place = Place::Moved(Sprite { x: x + dx, y: y + dy, size, attr, bank: false });
                }
                if info {
                    side.selection = Some(selection + cut_y);
                }
                self.side = Some(side);
            }
            n = vram.u8(at + 3) & 127;
            if n == 0 {
                break;
            }
        }
    }
}

impl Scene for Battlefield {
    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        let rom = mem.rom();
        self.known = pictures_known(rom);
        self.copied = copied_sources(rom);
        if holds(rom, COPY_CHOSEN - 4, COPY_BYTES) {
            watches.code(COPY_CHOSEN as u32);
        }
    }

    fn reached(&mut self, cpu: &M68k, _board: &Board) {
        if cpu.pc == COPY_CHOSEN as u32 {
            // The object, in a2, and the tiles, in d1.
            let object = cpu.r[10] as i32 & 0xffff;
            if (OBJECTS..OBJECTS_END).contains(&object) {
                self.chosen[chosen_place(object)] = cpu.r[1] & 0xffffff;
            }
        }
    }

    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let wanted = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && self.known && play_layout(m);
        let origin = if wanted { screen_origin(m) } else { None };
        let dark = is_dark(m.vdp);
        // Back from a menu the game turns the display on with its colours already set (no fade in):
        // the first frame of play after a black one counts as black.
        let now = std::mem::replace(&mut self.was_dark, dark) || dark;
        self.waited = if origin.is_some() && !self.on { self.waited + 1 } else { 0 };
        self.on = origin.is_some() && (self.on || now || self.waited > GROW_AFTER);
        round.extras.clear();
        let origin = origin.filter(|_| self.on)?;

        round.primary = 1;
        round.layers = [Layer::at(origin.0, origin.1); 2];
        let margins = round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT);
        let view = [-margins.left, -margins.top, SCREEN_WIDTH + margins.right, SCREEN_HEIGHT + margins.bottom];
        let (copied, chosen, bank) = (&self.copied, &self.chosen, &mut round.bank);
        let banked = |object: i32| {
            let frame = frame_of(m.ram, object);
            let from = chosen[chosen_place(object)] as i32;
            copied.get(&frame).filter(|sources| sources.contains(&from))?;
            let count = copied_tile_count(m.rom, frame);
            let tiles = || Some(m.rom.get(from as usize..)?.get(..count as usize * 32)?.to_vec());
            bank.place((from << 4 | count - 1) as u32, tiles)
        };
        place_units(m.rom, m.ram, origin, view, copied, banked, &mut round.extras);
        Some(margins)
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites.fill(Place::Game);
        self.side = None;
        let shown = self.on && !is_dark(m.vdp);
        if shown && round.asked.displays_at_edges {
            self.move_side(m, round);
        }
        shown
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        cell_row(m.rom, m.ram, layer, x, y, row);
    }

    /// Outside the grid, or a square the mission does not use: black.
    fn cover(&mut self, m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cover) in (x..).zip(row) {
            if square_word(m.ram, x >> 2, y >> 2) & 0x1ff == 0 {
                *cover = BLACK;
            }
        }
    }

    fn spot(&self, round: &Round, x: i32, y: i32) -> Spot {
        let inside = |[px, py, w, h]: [i32; 4], x: i32, y: i32| (px..px + w).contains(&x) && (py..py + h).contains(&y);
        let side = self.side.filter(|_| round.margins != Margins::default());
        let Some(side) = side else {
            return Spot { x, y, display: SIDE_PANEL.iter().any(|&part| inside(part, x, y)) };
        };
        let parts = [([256, 16, 48, 8], Some(side.credits)), ([272, 48, 32, 64], side.selection), (RADAR, Some(side.radar))];
        let part = parts.into_iter().find_map(|(part, dy)| dy.filter(|dy| inside(part, x - side.dx, y - dy)));
        part.map_or(Spot { x, y, display: false }, |dy| Spot { x: x - side.dx, y: y - dy, display: true })
    }

    fn keep(&mut self, s: &mut Stream) {
        self.chosen.keep(s);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scroll_words_past_ten_bits_match_the_camera() {
        let mut ram = vec![0; 0x10000];
        let mut put = |at: [i32; 2], word: u16| {
            for at in at {
                ram[at as usize..at as usize + 2].copy_from_slice(&word.to_be_bytes());
            }
        };
        put(HSCROLL, 0x13f);
        put(VSCROLL, 1031);
        assert!(scroll_matches(&ram, 705, 1031));
        assert!(!scroll_matches(&ram, 708, 1031));
    }
}
