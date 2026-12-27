// SPDX-License-Identifier: GPL-3.0-only
//! The act's land for the map, from the game's own chunks, blocks, tiles and colours. It is read when an act's land stands
//! still, and again when the game changes it.

use crate::act::{is_on_land, span, LAST_POST};
use crate::level::{Zones, BLOCKS, LAYOUT, ZONE};
use mdpages::console::{colour, is_dark, tile};
use mdpages::ui::{Colour, Land};
use mdpages::unpack::{kosinski, kosinski_parts, nemesis};
use mdpages::{Console, Shelf};
use shared::chunked::{blank, Level};
use shared::{fnv, Bytes};
use std::sync::Arc;
use widescreen::Machine;

const CHUNK: i32 = 128;
const CHUNK_BYTES: usize = 0x8000;
const BLOCK_BYTES: usize = 0x1800;
/// Tiles that chunks use, and of a monitor's picture.
const TILE_BYTES: usize = 0xc000;
/// The hero's face beside the lives, which stands in a monitor with a life too: four tiles far behind the others.
const FACE: std::ops::Range<usize> = 0x7d4 * 32..0x7d8 * 32;
/// The game's own copy of the colours above water.
const COLOURS: i32 = 0xfc00;
/// Frames between two looks, and looks in a row that must agree.
const LOOK_EVERY: u32 = 16;
const AGREE: u32 = 4;
/// Until the camera is at $1400 in Angel Island 1 and that is kept with a star post's number ($1C4D6), memory still holds the
/// blocks and tiles of the opening flight. What the game puts there then, from the cartridge: packed at, goes to.
const JUNGLE_BLOCKS: [usize; 2] = [0x3a458a, 0x268];
const JUNGLE_TILES: [usize; 2] = [0x3a944e, 0x17c0];
const MONITOR_TILES: [usize; 2] = [0x190f4a, 0x4c4 * 32];
/// Tiles of a monitor's picture of what is in it, by its subtype, from tile $4C4 (the monitor's mappings, $1DBA2).
const ICON_TILES: [u16; 10] = [0, 0x7d4, 0x4e0, 0x24e4, 0x4e8, 0x4f4, 0x4f0, 0x4f8, 0x4ec, 0x4fc];

/// What tells one land from another. Some tiles and colours always move, such as water and lights.
#[derive(Clone, PartialEq)]
struct Look {
    is: String,
    tiles: [u32; 64],
    colours: [i32; 64],
}

fn apart<T: PartialEq>(a: &[T], b: &[T]) -> usize {
    a.iter().zip(b).filter(|(a, b)| a != b).count()
}

impl Look {
    fn at(c: &Console) -> Look {
        let part = |from: i32, long: i32, step: usize| (from..from + long).step_by(step).map(|at| c.ram.u8(at) as u8);
        // Its rows, chunks and blocks, a part of each.
        let sum = fnv(part(LAYOUT, 0x1000, 3).chain(part(0, CHUNK_BYTES as i32, 66)).chain(part(BLOCKS, BLOCK_BYTES as i32, 34)));
        let [from, to] = span(c.rom, c.ram);
        Look {
            is: format!("{} {from} {to} {sum:08x}", c.ram.u16(ZONE)),
            tiles: std::array::from_fn(|n| c.vdp.vram[..].u32(0x200 + n as i32 * 0x180)),
            colours: std::array::from_fn(|n| c.ram.u16(COLOURS + n as i32 * 2)),
        }
    }
}

pub struct Ground {
    /// Another one is another picture.
    pub key: String,
    pub land: Arc<Land>,
    /// The part shown, in pixels of the act.
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
    /// The act's own size in chunks.
    pub whole: [i32; 2],
    /// What the monitors show, 16 x 16 pixels each.
    icons: Vec<Vec<Colour>>,
}

/// A land being put together, a row of chunks a frame.
struct Job {
    ground: Ground,
    /// The numbers of the chunks of the part shown.
    chunks: Vec<u8>,
    ram: Vec<u8>,
    tiles: Vec<u8>,
    colours: [Colour; 64],
    /// For each entry of a plane the number of its picture, once it has one.
    known: Vec<u16>,
    pictures: Vec<Colour>,
    grid: Vec<u16>,
}

/// A picture not made yet. There are never so many, as an entry's priority makes no other picture.
const NONE: u16 = u16::MAX;

impl Job {
    fn new(c: &Console, key: String) -> Job {
        let ram = c.ram;
        let (columns, rows) = (ram.u16(LAYOUT), ram.u16(LAYOUT + 4).min(32));
        let [from, to] = span(c.rom, ram);
        let chunk = |x: i32, y: i32| ram.u8(ram.u16(LAYOUT + 8 + y * 4) + x & 0xffff);
        let is_filled = |&y: &i32| (from..to).any(|x| chunk(x, y) != 0);
        let top = (0..rows).find(is_filled).unwrap_or((rows - 1).max(0));
        let foot = (top..rows).rev().find(is_filled).unwrap_or(top) + 1;
        let (blocks, mut tiles) = (BLOCKS as usize, c.vdp.vram[..].to_vec());
        let mut ram_copy = ram[..blocks + BLOCK_BYTES].to_vec();
        if ram.u16(ZONE) == 0 && ram.u8(LAST_POST) == 0 {
            let put = |part: Option<Vec<u8>>, to: &mut [u8]| {
                for (to, from) in to.iter_mut().zip(part.unwrap_or_default()) {
                    *to = from;
                }
            };
            put(kosinski(c.rom, JUNGLE_BLOCKS[0]), &mut ram_copy[blocks + JUNGLE_BLOCKS[1]..]);
            put(kosinski_parts(c.rom, JUNGLE_TILES[0]), &mut tiles[JUNGLE_TILES[1]..TILE_BYTES]);
            put(nemesis(c.rom, MONITOR_TILES[0], 0x7ff), &mut tiles[MONITOR_TILES[1]..TILE_BYTES]);
        }
        tiles[TILE_BYTES..FACE.start].fill(0);
        tiles[FACE.end..].fill(0);
        let colours = std::array::from_fn(|n| colour(ram.u16(COLOURS + n as i32 * 2) as u16));
        let icon = |&first: &u16| {
            let dot = |n: usize| {
                let entry = first + (n % 16 / 8 * 2 + n / 128) as u16;
                painted(&tiles, &colours, entry, [0; 4])[n / 16 % 8 * 8 + n % 8]
            };
            if first == 0 { Vec::new() } else { (0..256).map(dot).collect() }
        };
        let icons = ICON_TILES.iter().map(icon).collect();
        let [left, top_edge, width, height] = [from, top, to - from, foot - top].map(|n| n * CHUNK);
        let clear = vec![[0, 0, 0, 255]; 64];
        let mut known = vec![NONE; 0x10000];
        known[0] = 0;
        Job {
            chunks: (top..foot).flat_map(|y| (from..to).map(move |x| (x, y))).map(|(x, y)| chunk(x, y) as u8).collect(),
            // Filled in at the end.
            ground: Ground { key, land: empty(), left, top: top_edge, width, height, whole: [columns, rows], icons },
            ram: ram_copy,
            tiles,
            colours,
            known,
            pictures: clear,
            grid: Vec::with_capacity((width * height / 64) as usize),
        }
    }

    /// Does the next row of chunks. True when all are done.
    fn step(&mut self) -> bool {
        let columns = (self.ground.width / 8) as usize;
        let across = columns / 16;
        let row = self.grid.len() / (columns * 16).max(1);
        let Some(chunks) = self.chunks.get(row * across..(row + 1) * across).filter(|chunks| !chunks.is_empty()) else { return true };
        for y in 0..16 {
            for &chunk in chunks {
                for x in 0..16 {
                    let entry = if chunk == 0 { 0 } else { cell(&self.ram, chunk.into(), x, y) & 0x7fff };
                    let known = &mut self.known[entry as usize];
                    if *known == NONE {
                        *known = (self.pictures.len() / 64) as u16;
                        self.pictures.extend(painted(&self.tiles, &self.colours, entry as u16, [0, 0, 0, 255]));
                    }
                    self.grid.push(*known);
                }
            }
        }
        false
    }

    fn finish(self) -> Option<Ground> {
        let land = Land::new((self.ground.width / 8) as usize, self.grid, self.pictures)?;
        Some(Ground { land: Arc::new(land), ..self.ground })
    }
}

fn empty() -> Arc<Land> {
    Arc::new(Land::new(1, vec![0], vec![[0; 4]; 64]).expect("one tile"))
}

/// A tile in its colours, with `clear` where it is see-through.
fn painted(tiles: &[u8], colours: &[Colour; 64], entry: u16, clear: Colour) -> [Colour; 64] {
    let line = usize::from(entry >> 13 & 3) * 16;
    tile(tiles, entry).map(|dot| if dot == 0 { clear } else { colours[line + usize::from(dot)] })
}

/// The entry of a cell of a chunk, 0 to 15 across and down.
fn cell(ram: &[u8], chunk: i32, x: i32, y: i32) -> i32 {
    let block = ram.u16(chunk * 0x80 + (y >> 1) * 0x10 + (x >> 1) * 2);
    let (mirrored, upside_down) = (block >> 10 & 1, block >> 11 & 1);
    let entry = BLOCKS + (block & 0x3ff) * 8 + ((y & 1) ^ upside_down) * 4 + ((x & 1) ^ mirrored) * 2;
    blank(ram.u16(entry) ^ (block & 0xc00) << 1)
}

pub struct Lands {
    run: u32,
    count: u32,
    frame: u32,
    /// The land that was read last, and the last two looks at memory.
    read: Option<Look>,
    last: Option<Look>,
    same: u32,
    job: Option<Job>,
    ground: Option<Ground>,
}

impl Lands {
    /// `run`: a number that differs each time the program runs.
    pub fn new(run: u32) -> Lands {
        Lands { run, count: 0, frame: 0, read: None, last: None, same: 0, job: None, ground: None }
    }

    pub fn ground(&self) -> Option<&Ground> {
        self.ground.as_ref()
    }

    /// For a jump in time.
    pub fn reset(&mut self) {
        (self.read, self.same, self.job) = (None, 0, None);
    }

    pub fn after_frame(&mut self, c: &Console) {
        if self.job.as_mut().is_some_and(Job::step) {
            self.ground = self.job.take().and_then(Job::finish);
        }
        self.frame += 1;
        if self.frame % LOOK_EVERY != 0 {
            return;
        }
        let m = Machine { rom: c.rom, ram: c.ram, vdp: c.vdp };
        if !Zones::in_act(&m) || !is_on_land(c.ram) || is_dark(c.vdp) {
            self.same = 0;
            return;
        }
        let now = Look::at(c);
        // While many tiles or colours move, the game is still loading or fading.
        let differs = |other: &Look, tiles: usize, colours: usize| {
            other.is != now.is || apart(&other.tiles, &now.tiles) >= tiles || apart(&other.colours, &now.colours) >= colours
        };
        self.same = if self.last.as_ref().is_some_and(|last| !differs(last, 8, 16)) { self.same + 1 } else { 0 };
        if self.same >= AGREE && self.read.as_ref().is_none_or(|read| differs(read, 20, 24)) {
            self.count += 1;
            self.job = Some(Job::new(c, format!("{}.{}", self.run, self.count)));
            (self.read, self.same) = (Some(now.clone()), 0);
        }
        self.last = Some(now);
    }

    pub fn pictures<A: Clone + PartialEq>(&self, shelf: &mut Shelf<A>) {
        let Some(ground) = &self.ground else { return };
        for (holds, icon) in ground.icons.iter().enumerate().filter(|(_, icon)| !icon.is_empty()) {
            shelf.add(&ground.icon(holds as i32), 16, 16, |x, y| icon[y * 16 + x]);
        }
    }
}

impl Ground {
    /// The name on the shelf of what a monitor shows.
    pub fn icon(&self, holds: i32) -> String {
        format!("{} {holds}", self.key)
    }
}
