// SPDX-License-Identifier: GPL-3.0-only
//! The level as one still picture in the game's own art: the terrain with the structures that stand, from the tiles and
//! colours in the cartridge. A level is far larger than a screen, so of each tile a quarter becomes one dot, in the colour
//! most of it has. The picture is made in small steps, some in each frame.

use crate::facts::*;
use crate::level::{header_of, in_rom, placements, Piece, Tiles};
use crate::map::LevelView;
use crate::objects::{structures, Structure};
use mdpages::console::colour;
use mdpages::ui::Land;
use mdpages::Console;
use shared::Bytes;
use std::collections::HashMap;
use std::sync::Arc;

/// World pixels to a dot, and dots along a cell.
pub const SCALE: f32 = 4.0;
const DOTS: usize = 2;
/// Cells laid and rows of tiles sorted in a frame.
const CELLS: i32 = 16384;
const ROWS: usize = 8;
/// Frames between two looks at what stands, and from one picture of a level to the next.
const EVERY: u64 = 4;
const REST: u64 = 120;

/// The picture's campaign and the placements of what stands: one that was destroyed has another.
type Key = (i32, Vec<i32>);

struct Part {
    piece: i32,
    x: i32,
    y: i32,
    terrain: bool,
    attribute: i32,
}

/// A picture being made. Work RAM is read before the first step only.
struct Making {
    key: Key,
    /// ROM: the list of tile sets.
    sets: i32,
    colours: [u16; 64],
    /// In cells.
    width: usize,
    height: usize,
    parts: std::vec::IntoIter<Part>,
    /// A colour number for each dot, 0 for none.
    dots: Vec<u8>,
    tiles: Tiles,
    quarters: HashMap<(i32, i32), [u8; DOTS * DOTS]>,
    /// The picture in tiles of its own.
    row: usize,
    grid: Vec<u16>,
    known: HashMap<[u8; 64], u16>,
    all: Vec<[u8; 4]>,
}

pub struct Picture {
    strike: &'static Strike,
    made: Option<(Key, Arc<Land>)>,
    at: u64,
    making: Option<Box<Making>>,
}

impl Picture {
    pub fn new(strike: &'static Strike) -> Picture {
        Picture { strike, made: None, at: 0, making: None }
    }

    /// The picture of this campaign's level, counted from 1, once it is made.
    pub fn land(&self, campaign: i32) -> Option<&Arc<Land>> {
        self.made.as_ref().filter(|m| m.0 .0 + 1 == campaign).map(|m| &m.1)
    }

    /// True when there is a new picture. `on`: a level is in play.
    pub fn after_frame(&mut self, c: &Console, on: bool) -> bool {
        if !on {
            self.making = None;
            return false;
        }
        if let Some(making) = &mut self.making {
            // One begun is finished even if another building falls meanwhile: its turn comes next.
            if !making.step(c.rom, &self.strike.level) {
                return false;
            }
            let done = self.making.take().and_then(|m| m.finish());
            let new = done.is_some();
            (self.made, self.at) = (done.or(self.made.take()), c.frame);
            return new;
        }
        if c.frame % EVERY == 0 {
            let campaign = c.ram.u16(self.strike.level.campaign);
            let mut all = structures(c.ram, c.rom, &self.strike.objects);
            all.retain(|s| s.present);
            let key = (campaign, all.iter().map(|s| s.placement).collect());
            let old = self.made.as_ref().map(|m| &m.0);
            let rests = old.is_some_and(|o| o.0 == campaign) && c.frame.abs_diff(self.at) < REST;
            if !all.is_empty() && old != Some(&key) && !rests {
                self.making = Making::begin(c, self.strike, key, &all).map(Box::new);
            }
        }
        false
    }
}

impl Making {
    fn begin(c: &Console, strike: &Strike, key: Key, standing: &[Structure]) -> Option<Making> {
        let header = header_of(c.rom, &strike.level, key.0)?;
        let places = placements(c.rom, &strike.level, header)?;
        let sets = c.ram.address(strike.objects.tile_sets);
        let (full, first) = match strike.level.colours {
            Colours::Header(at) => (c.rom.address(header + at), None),
            Colours::Lists { full, first, index } => {
                let n = c.ram.u16(index);
                let line = c.rom.address(first + n * 4);
                if n > 15 || !in_rom(c.rom, line, 32) {
                    return None;
                }
                (c.rom.address(full + n * 4), Some(line))
            }
        };
        if !in_rom(c.rom, full, 128) || !in_rom(c.rom, sets, 1) || places.width % 4 != 0 || places.height % 4 != 0 {
            return None;
        }
        let colours = std::array::from_fn(|i| c.rom.u16(first.filter(|_| i < 16).unwrap_or(full) + i as i32 * 2) as u16);
        let terrain = places.list.into_iter().map(|(piece, x, y)| Part { piece, x, y, terrain: true, attribute: 0 });
        let above = standing.iter().map(|s| Part { piece: s.piece, x: s.cell_x, y: s.cell_y, terrain: false, attribute: s.attribute });
        let (width, height) = (places.width as usize, places.height as usize);
        Some(Making {
            key,
            sets,
            colours,
            width,
            height,
            parts: terrain.chain(above).collect::<Vec<_>>().into_iter(),
            dots: vec![0; width * height * DOTS * DOTS],
            tiles: Tiles::default(),
            quarters: HashMap::new(),
            row: 0,
            grid: Vec::new(),
            known: HashMap::new(),
            all: Vec::new(),
        })
    }

    /// Goes on for a frame; true when all is done.
    fn step(&mut self, rom: &[u8], facts: &LevelFacts) -> bool {
        let mut laid = 0;
        while laid < CELLS {
            let Some(part) = self.parts.next() else { break };
            laid += self.lay(rom, facts, part);
        }
        if laid > 0 {
            return false;
        }
        let high = self.height * DOTS / 8;
        for _ in 0..ROWS.min(high - self.row) {
            self.sort_row();
        }
        self.row == high
    }

    /// Puts a piece on the picture, as the game's copy loop does, and gives the number of its cells.
    fn lay(&mut self, rom: &[u8], facts: &LevelFacts, part: Part) -> i32 {
        let Some(piece) = Piece::read(rom, part.piece) else { return 1 };
        let set = rom.address(self.sets + rom.u16(part.piece + 4));
        if !in_rom(rom, set, 0x1e) {
            return 1;
        }
        // Byte 0 is the game's plain cell, the first tile of the set that is always loaded; a structure leaves there what is
        // below.
        let plain = (part.terrain && rom.u8(set) & 2 == 0 && facts.byte_zero >= FIXED_BASE).then_some(facts.byte_zero - FIXED_BASE);
        for y in 0..piece.height.min(self.height as i32 - part.y) {
            for x in 0..piece.width.min(self.width as i32 - part.x) {
                let c = piece.cell(x, y);
                let entry = match c {
                    0 if piece.bytes => plain,
                    0 if !part.terrain => None,
                    c => Some((c + piece.add + part.attribute) & 0xffff),
                };
                if let Some(entry) = entry {
                    self.put(rom, set, entry, (part.x + x) as usize, (part.y + y) as usize);
                }
            }
        }
        piece.width * piece.height
    }

    fn put(&mut self, rom: &[u8], set: i32, entry: i32, x: usize, y: usize) {
        let tiles = &mut self.tiles;
        let quarters = self.quarters.entry((set, entry & 0x1fff)).or_insert_with(|| quarters(tiles.of(rom, set), entry));
        let line = (entry >> 13 & 3) << 4;
        for (n, &colour) in quarters.iter().enumerate().filter(|(_, &colour)| colour != 0) {
            let at = (y * DOTS + n / DOTS) * self.width * DOTS + x * DOTS + n % DOTS;
            self.dots[at] = line as u8 | colour;
        }
    }

    fn sort_row(&mut self) {
        let wide = self.width * DOTS;
        for x in 0..wide / 8 {
            let tile: [u8; 64] = std::array::from_fn(|i| self.dots[(self.row * 8 + i / 8) * wide + x * 8 + i % 8]);
            let next = self.known.len() as u16;
            let number = *self.known.entry(tile).or_insert_with(|| {
                self.all.extend(tile.map(|n| colour(self.colours[usize::from(n)])));
                next
            });
            self.grid.push(number);
        }
        self.row += 1;
    }

    fn finish(self) -> Option<(Key, Arc<Land>)> {
        Some((self.key, Arc::new(Land::new(self.width * DOTS / 8, self.grid, self.all)?)))
    }
}

/// The colour most of each quarter of a tile has, turned as the entry says; 0 where most of it is see-through.
fn quarters(tiles: &[u16], entry: i32) -> [u8; DOTS * DOTS] {
    let from = (entry & 0x7ff) as usize * 16;
    let Some(tile) = tiles.get(from..from + 16) else { return [0; DOTS * DOTS] };
    std::array::from_fn(|n| {
        let turned = |at: usize, bit: i32| if entry & bit != 0 { DOTS - 1 - at } else { at };
        let (left, top) = (turned(n % DOTS, 0x800) * 4, turned(n / DOTS, 0x1000) * 4);
        let mut counts = [0; 16];
        for (x, y) in (0..16).map(|i| (left + i % 4, top + i / 4)) {
            counts[usize::from(tile[y * 2 + x / 4] >> (12 - x % 4 * 4) & 15)] += 1;
        }
        // The first of those that have most.
        (1..16).fold(0, |best, c| if counts[c] > counts[best] { c } else { best }) as u8
    })
}

/// The level as squares of one colour: its own, or sea, coast and land.
pub fn flat(map: &LevelView) -> Option<Land> {
    const CLASSES: [[u8; 3]; 4] = [[0x0b, 0x0d, 0x12], [0x1f, 0x4f, 0x7a], [0x7a, 0x8a, 0x5a], [0xb5, 0x9a, 0x62]];
    let own = map.colours.as_ref().map(|c| c.as_bytes());
    let digit = |b: u8| (b as char).to_digit(16).unwrap_or(0) as u8 * 17;
    Land::from_picture(map.width as usize, map.height as usize, |x, y| {
        let at = y * map.width as usize + x;
        let [r, g, b] = match own {
            Some(own) if &own[at * 3..at * 3 + 3] != b"000" => [0, 1, 2].map(|i| digit(own[at * 3 + i])),
            Some(_) => CLASSES[0],
            None => CLASSES[usize::from(map.squares.as_bytes()[at] - b'0') % 4],
        };
        [r, g, b, 255]
    })
}
