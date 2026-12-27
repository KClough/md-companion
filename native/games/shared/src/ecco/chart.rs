// SPDX-License-Identifier: GPL-3.0-only
//! The map of the level Ecco is in, and his air and health. The map is one square for every 16 x 16 pixels, or 32 x 32 in a
//! large level, in the mean colour of what the planes show there. It is made from the level's map in memory and the tiles
//! and colours on the VDP, a few rows a frame.

use super::{in_play, layout_row, level_size, Ecco, SCREEN_HEIGHT, SCREEN_WIDTH};
use crate::{Bytes, View};
use mdpages::ui::Land;
use std::marker::PhantomData;
use std::sync::Arc;
use widescreen::Machine;

/// The most squares of 16 pixels a map has.
const MOST_SQUARES: i32 = 24000;
/// Rows of cells read in one frame.
const ROWS: i32 = 24;
/// Frames from one check for a level on the screen to the next.
const CHECK_EVERY: u64 = 8;
/// Frames a level must be on the screen before its colours are read: it fades in for about 30.
const SETTLE: u32 = 90;
/// More frames than this between two reads mean that a saved state was loaded or a rewind ended.
const JUMP: u64 = 120;

/// Ecco's middle in the level, in pixels, and the way he faces in degrees, 0 to the right and 90 down.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Place {
    pub x: i32,
    pub y: i32,
    pub angle: i32,
}
say::fields!(Place { x, y, angle });

/// What the console shows of the level, in pixels.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Shown {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}
say::fields!(Shown { x, y, width, height });

/// The colours of the squares, row by row, four bits each for red, green and blue.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Colours(Arc<Vec<u16>>);

impl say::Say for Colours {
    fn say(&self, at: &str, out: &mut String) {
        let digits: String = self.0.iter().map(|c| format!("{c:03x}")).collect();
        digits.say(at, out);
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Chart {
    /// Ecco swims in a level and its map is ready.
    pub on: bool,
    pub key: Option<String>,
    pub level_width: i32,
    pub level_height: i32,
    /// In squares of `square` pixels.
    pub width: i32,
    pub height: i32,
    pub square: i32,
    pub colours: Colours,
    pub at: Option<Place>,
    pub screen: Option<Shown>,
}
say::fields!(Chart { on, key, level_width, level_height, width, height, square, colours, at, screen });

impl Chart {
    fn off() -> Chart {
        Chart { square: 16, ..Chart::default() }
    }

    /// The picture for the pages: a pixel to a square, or `finer` pixels with soft edges between the squares.
    pub fn land(&self, finer: usize) -> Option<Land> {
        let (width, height) = (self.width as usize, self.height as usize);
        let part = |x: usize, y: usize, k: usize| (self.colours.0[y * width + x] >> (8 - 4 * k) & 15) as f32 * 17.0;
        // The two squares nearest to a pixel along an axis, and how much the second counts.
        let near = |n: usize, most: usize| {
            let at = ((n as f32 + 0.5) / finer as f32 - 0.5).clamp(0.0, most as f32 - 1.0);
            (at as usize, (at as usize + 1).min(most - 1), at.fract())
        };
        let mix = |a: f32, b: f32, t: f32| a + (b - a) * t;
        Land::from_picture(width * finer, height * finer, |x, y| {
            let ((x0, x1, tx), (y0, y1, ty)) = (near(x, width), near(y, height));
            let colour = |k| mix(mix(part(x0, y0, k), part(x1, y0, k), tx), mix(part(x0, y1, k), part(x1, y1, k), tx), ty).round() as u8;
            [colour(0), colour(1), colour(2), 255]
        })
    }
}

/// The mean colour of each tile in each palette line, over its pixels that are not clear, and how many those are.
struct Tiles {
    mean: Vec<[f64; 3]>,
    solid: Vec<f64>,
}

/// The red, green and blue of a CRAM word, 0 to 252.
fn parts(colour: u16) -> [f64; 3] {
    [1, 5, 9].map(|shift| (colour >> shift & 7) as f64 * 36.0)
}

impl Tiles {
    fn read(m: &Machine) -> Tiles {
        let (mut mean, mut solid) = (vec![[0.0; 3]; 2048 * 4], vec![0.0; 2048]);
        for (n, tile) in m.vdp.vram.chunks_exact(32).enumerate() {
            let mut count = [0; 16];
            for byte in tile {
                count[(byte >> 4) as usize] += 1;
                count[(byte & 15) as usize] += 1;
            }
            let all = 64 - count[0];
            solid[n] = all as f64;
            if all == 0 {
                continue;
            }
            for (line, mean) in mean[n * 4..][..4].iter_mut().enumerate() {
                for (c, &count) in count.iter().enumerate().skip(1).filter(|c| *c.1 != 0) {
                    let colour = parts(m.vdp.cram[line * 16 + c]);
                    (0..3).for_each(|k| mean[k] += count as f64 * colour[k]);
                }
                mean.iter_mut().for_each(|sum| *sum = (*sum / all as f64) as f32 as f64);
            }
        }
        Tiles { mean, solid }
    }

    /// The colour a cell adds in front of what is behind it.
    fn over(&self, entry: i32, behind: [f64; 3]) -> [f64; 3] {
        let tile = (entry & 0x7ff) as usize;
        let (solid, mean) = (self.solid[tile], self.mean[tile * 4 + (entry as usize >> 13 & 3)]);
        std::array::from_fn(|k| (solid * mean[k] + (64.0 - solid) * behind[k]) / 64.0)
    }
}

struct Builder {
    key: Vec<u32>,
    /// Of the level in pixels, and of its map in squares.
    level: [i32; 2],
    size: [i32; 2],
    square: i32,
    sums: Vec<[f32; 3]>,
    /// The next row of cells.
    row: i32,
    tiles: Tiles,
    backdrop: [f64; 3],
}

impl Builder {
    fn new<E: Ecco>(m: &Machine, key: Vec<u32>) -> Option<Builder> {
        let level = level_size::<E>(m.ram)?;
        let square = if (level[0] / 16) * (level[1] / 16) <= MOST_SQUARES { 16 } else { 32 };
        let size = level.map(|n| (n + square - 1) / square);
        Some(Builder {
            key,
            level,
            size,
            square,
            sums: vec![[0.0; 3]; (size[0] * size[1]) as usize],
            row: 0,
            tiles: Tiles::read(m),
            backdrop: parts(m.vdp.cram[(m.vdp.reg[7] & 63) as usize]),
        })
    }

    /// Reads the next rows; true when all are read.
    fn step<E: Ecco>(&mut self, m: &Machine) -> bool {
        let [columns, rows] = self.level.map(|n| n >> 3);
        let per = self.square >> 3;
        let end = rows.min(self.row + ROWS);
        let behind = E::blocks(m.ram, 1).map(|b| b.map(|n| n * super::BLOCK));
        // The copy of the map that holds the picture, where the cells are not mirrored.
        let copy = |plane: usize, size: [i32; 2]| -> [i32; 2] {
            let at = E::position(m.ram, plane);
            std::array::from_fn(|i| at[i].div_euclid(size[i] * 8) * size[i])
        };
        let (mut front, mut back) = (vec![0; columns as usize], vec![0; columns as usize]);
        for y in self.row..end {
            let own = copy(0, [columns, rows]);
            layout_row::<E>(m.rom, m.ram, 0, E::position(m.ram, 0), own[0], own[1] + y, &mut front);
            if let Some(size) = behind {
                let own = copy(1, size);
                for part in back.chunks_mut(size[0] as usize) {
                    layout_row::<E>(m.rom, m.ram, 1, E::position(m.ram, 1), own[0], own[1] + y % size[1], part);
                }
            }
            let line = (y / per * self.size[0]) as usize;
            for (x, (&a, &b)) in front.iter().zip(&back).enumerate() {
                let sum = &mut self.sums[line + x / per as usize];
                let colour = self.tiles.over(a, self.tiles.over(b, self.backdrop));
                (0..3).for_each(|k| sum[k] = (sum[k] as f64 + colour[k]) as f32);
            }
        }
        self.row = end;
        end >= rows
    }

    fn finish(self) -> (Vec<u32>, Chart) {
        let cells = ((self.square >> 3) * (self.square >> 3)) as f64;
        let part = |sum: f32| ((sum as f64 / cells / 17.0 + 0.5).floor() as i32).clamp(0, 15) as u16;
        let colours = self.sums.iter().map(|&[r, g, b]| part(r) << 8 | part(g) << 4 | part(b)).collect();
        let words: Vec<String> = self.key.iter().map(|n| format!("{n:x}")).collect();
        let chart = Chart {
            on: true,
            key: Some(words.join(".")),
            level_width: self.level[0],
            level_height: self.level[1],
            width: self.size[0],
            height: self.size[1],
            square: self.square,
            colours: Colours(Arc::new(colours)),
            at: None,
            screen: None,
        };
        (self.key, chart)
    }
}

/// Follows the level Ecco is in and has its map.
pub struct Reader<E> {
    frames: u64,
    on: bool,
    steady: u32,
    building: Option<Builder>,
    /// The level the map was made of, and whether it is still valid.
    made: Option<(Vec<u32>, Chart)>,
    fresh: bool,
    last: u64,
    game: PhantomData<E>,
}

impl<E> Default for Reader<E> {
    fn default() -> Self {
        Reader { frames: 0, on: false, steady: 0, building: None, made: None, fresh: false, last: 0, game: PhantomData }
    }
}

impl<E: Ecco> Reader<E> {
    /// A saved state was loaded, or a rewind ended: the colours may be others.
    pub fn forget(&mut self) {
        (self.steady, self.building, self.fresh) = (0, None, false);
    }

    fn chart(&self, ram: &[u8]) -> Chart {
        let made = self.made.as_ref().filter(|(key, _)| self.on && *key == E::level_key(ram));
        let Some(((_, chart), size)) = made.zip(level_size::<E>(ram)) else { return Chart::off() };
        let inside = |at: [i32; 2]| [at[0].rem_euclid(size[0]), at[1].rem_euclid(size[1])];
        let ([x, y], [left, top]) = (inside(E::place(ram)), inside(E::position(ram, 0)));
        let angle = ((ram.u8(E::FACING) * 360 + 128) / 256) % 360;
        Chart {
            at: Some(Place { x, y, angle }),
            screen: Some(Shown { x: left, y: top, width: SCREEN_WIDTH, height: SCREEN_HEIGHT }),
            ..chart.clone()
        }
    }
}

impl<E: Ecco> View for Reader<E> {
    type Seen = Chart;

    fn after_frame(&mut self, m: &Machine) {
        self.frames += 1;
        if self.frames % CHECK_EVERY == 0 {
            self.on = in_play::<E>(m);
        }
        if !self.on {
            (self.steady, self.building) = (0, None);
            return;
        }
        self.steady += 1;
        let key = E::level_key(m.ram);
        if self.fresh && self.made.as_ref().is_some_and(|made| made.0 == key) {
            return;
        }
        if self.building.as_ref().is_none_or(|b| b.key != key) {
            if self.steady < SETTLE {
                return;
            }
            self.building = Builder::new::<E>(m, key);
        }
        if self.building.as_mut().is_some_and(|b| b.step::<E>(m)) {
            (self.made, self.fresh) = (self.building.take().map(Builder::finish), true);
        }
    }

    fn read(&mut self, _rom: &[u8], ram: &[u8], frame: u64) -> Chart {
        if !(self.last..=self.last + JUMP).contains(&frame) {
            self.forget();
        }
        self.last = frame;
        self.chart(ram)
    }
}

/// Ecco's air and health, each as a part of what is full.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Status {
    /// The level's number and name; the name is empty where the game has none.
    pub level: i32,
    pub name: String,
    pub air: f64,
    pub health: f64,
}
say::fields!(Status { level, name, air, health });

/// A meter's value as a part of what is full.
pub fn part(value: i32, full: i32) -> f64 {
    (value as f64 / full as f64).clamp(0.0, 1.0)
}

/// What the pages of Ecco the Dolphin and The Tides of Time show.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Views {
    pub map: Chart,
    /// None while there is no map.
    pub status: Option<Status>,
}
say::fields!(Views { map, status });

/// Reads both.
pub struct Swim<E> {
    pub chart: Reader<E>,
    status: fn(rom: &[u8], ram: &[u8]) -> Status,
}

impl<E> Swim<E> {
    pub fn new(status: fn(rom: &[u8], ram: &[u8]) -> Status) -> Self {
        Swim { chart: Reader::default(), status }
    }
}

impl<E: Ecco> View for Swim<E> {
    type Seen = Views;

    fn after_frame(&mut self, m: &Machine) {
        self.chart.after_frame(m);
    }

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Views {
        let map = self.chart.read(rom, ram, frame);
        let status = map.on.then(|| (self.status)(rom, ram));
        Views { map, status }
    }
}
