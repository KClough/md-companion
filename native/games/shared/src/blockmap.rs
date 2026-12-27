// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen for a game that keeps the whole current map in work RAM as two layouts of one byte for each block of 32 x 32
//! pixels, as Phantasy Star II and III do, and the same map in the game's own tiles for the second screen.
//!
//! The map and the cameras are copied before every frame, because the VDP gets them as that frame begins. At its first line
//! the copy is compared with plane B, which menus never touch. While they differ the area around the console's picture is
//! black, and the picture returns to the console's size at the next dark frame.

use crate::{fnv, Bytes};
use mdengine::state::Stream;
use mdpages::artmap::{brightness, Facts};
use mdpages::Console;
use std::marker::PhantomData;
use widescreen::{h_scroll, is_dark, plane_row, v_scroll, Change, Layer, Machine, Margins, Round, Scene, Sprite, BLACK};

const LINES: i32 = 224;
/// The planes show the map when no more than this many of the 1,120 cells on the screen differ.
const MISMATCH_LIMIT: usize = 24;

/// Where a game keeps its map, by offsets in work RAM. Of two values the first is plane A's, the second plane B's.
pub struct Layout {
    pub on_map: fn(&[u8]) -> bool,
    pub map: fn(&[u8]) -> i32,
    pub world_map: fn(&[u8]) -> bool,
    /// Width and height in blocks.
    pub size: fn(&[u8]) -> [i32; 2],
    /// The map pixel at the top-left of the console's picture.
    pub cameras: fn(&[u8]) -> [[i32; 2]; 2],
    pub layouts: [usize; 2],
    pub layout_bytes: usize,
    /// The blocks, `stride` bytes each, with four rows of four nametable entries from `entries` on.
    pub blocks: usize,
    pub block_bytes: usize,
    pub stride: usize,
    pub entries: usize,
}

/// The current map as work RAM holds it.
#[derive(Default)]
pub struct MapCopy {
    /// The size is one that the layouts can have.
    pub valid: bool,
    pub on_map: bool,
    pub map: i32,
    world_map: bool,
    pub columns: i32,
    pub rows: i32,
    pub cameras: [[i32; 2]; 2],
    layouts: [Vec<u8>; 2],
    blocks: Vec<u8>,
    stride: usize,
    entries: usize,
}

impl MapCopy {
    /// True when something other than the cameras is new.
    pub fn take(&mut self, of: &Layout, ram: &[u8]) -> bool {
        let [columns, rows] = (of.size)(ram);
        let now = ((of.on_map)(ram), (of.map)(ram), columns, rows);
        let mut new = now != (self.on_map, self.map, self.columns, self.rows);
        (self.on_map, self.map, self.columns, self.rows) = now;
        self.world_map = (of.world_map)(ram);
        self.valid = columns > 0 && rows > 0 && (columns * rows) as usize <= of.layout_bytes;
        if !self.valid {
            return new;
        }
        self.cameras = (of.cameras)(ram);
        (self.stride, self.entries) = (of.stride, of.entries);
        let [a, b] = &mut self.layouts;
        for (to, from, bytes) in [(a, of.layouts[0], of.layout_bytes), (b, of.layouts[1], of.layout_bytes), (&mut self.blocks, of.blocks, of.block_bytes)] {
            let from = &ram[from..from + bytes];
            if to != from {
                to.clear();
                to.extend_from_slice(from);
                new = true;
            }
        }
        new
    }

    pub fn inside(&self, x: i32, y: i32) -> bool {
        self.valid && (0..self.columns * 4).contains(&x) && (0..self.rows * 4).contains(&y)
    }

    /// The nametable entries of a layer's cells `x`, `x` + 1 ... of row `y`. A cell outside the map stays as it is.
    pub fn row(&self, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if !self.valid || !(0..self.rows * 4).contains(&y) {
            return;
        }
        let line = &self.layouts[layer][((y >> 2) * self.columns) as usize..][..self.columns as usize];
        let first = self.entries + (y & 3) as usize * 8;
        for (x, cell) in (x..self.columns * 4).zip(row).filter(|(x, _)| *x >= 0) {
            let block = line[(x >> 2) as usize] as usize;
            *cell = self.blocks.u16((block * self.stride + first) as i32 + (x & 3) * 2);
        }
    }

    pub fn cell(&self, layer: usize, x: i32, y: i32) -> i32 {
        let mut cell = [0];
        self.row(layer, x, y, &mut cell);
        cell[0]
    }

    /// A checksum of the two layouts: the same map scrolled has the same.
    pub fn layouts_sum(&self) -> u32 {
        let blocks = (self.columns * self.rows) as usize;
        fnv(self.layouts.iter().flat_map(|l| &l[..blocks]).copied())
    }

    /// Whether plane B shows this map in the cells wholly inside the console's picture.
    pub fn shown(&self, m: &Machine) -> bool {
        let reg = &m.vdp.reg;
        if !self.valid || !self.on_map || reg[11] & 7 != 0 {
            return false;
        }
        let long = |bits: u8| [256, 512, 256, 1024][usize::from(bits & 3)];
        // The VDP's scroll gives the position modulo the plane's size: the one nearest the camera is meant.
        let near = |camera: i32, scroll: i32, long: i32| camera + ((scroll - camera + long / 2) & (long - 1)) - long / 2;
        let x = near(self.cameras[1][0], -h_scroll(m.vdp, 1, 0), long(reg[16]));
        let y = near(self.cameras[1][1], v_scroll(m.vdp, 1), long(reg[16] >> 4));
        let first = (x + 7) >> 3;
        let count = (((x + if m.vdp.h40() { 320 } else { 256 }) >> 3) - first) as usize;
        let mut bad = 0;
        for cy in (y + 7) >> 3..(y + LINES) >> 3 {
            let (mut own, mut held) = ([0; 40], [0; 40]);
            self.row(1, first, cy, &mut own[..count]);
            plane_row(m.vdp, 1, first, cy, &mut held[..count]);
            if own != held {
                bad += own.iter().zip(held).filter(|(own, held)| **own != *held).count();
                if bad > MISMATCH_LIMIT {
                    return false;
                }
            }
        }
        true
    }
}

/// What one game adds.
pub trait Rules: Default {
    const LAYOUT: Layout;
    /// `left_out` must be called for every frame, also those shown at the console's size.
    const REMEMBERS: bool = false;

    /// The sprites of objects that the game leaves out because they lie outside the console's picture, the first in
    /// front. `extras` comes empty.
    fn left_out(&mut self, rom: &[u8], ram: &[u8], camera: [i32; 2], extras: &mut Vec<Sprite>);
}

pub struct Field<G> {
    rules: G,
    map: MapCopy,
    /// The last picture showed the map in memory.
    matched: bool,
    wide: Change,
    /// The comparison of the current frame is still to be made.
    pending: bool,
    /// After power-on, a loaded state or a rewind: the size changes at once, without waiting for a dark frame.
    jumped: bool,
    /// Counts the changes of the map, and what was compared last.
    version: u32,
    compared: Option<(u32, u32, [[i32; 2]; 2])>,
}

impl<G: Rules> Default for Field<G> {
    fn default() -> Self {
        Field {
            rules: G::default(),
            map: MapCopy::default(),
            matched: false,
            wide: Change::default(),
            pending: false,
            jumped: true,
            version: 0,
            compared: None,
        }
    }
}

impl<G: Rules> Field<G> {
    fn compare(&mut self, m: &Machine) {
        self.pending = false;
        let now = Some((m.vdp.version, self.version, self.map.cameras));
        if self.compared != now {
            self.compared = now;
            self.matched = self.map.shown(m);
        }
    }

    fn take(&mut self, m: &Machine) {
        self.version += u32::from(self.map.take(&G::LAYOUT, m.ram));
    }
}

impl<G: Rules> Scene for Field<G> {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        // A frame at the console's size was not compared at its first line.
        if self.pending && !self.jumped {
            self.compare(m);
        }
        self.take(m);
        if self.jumped {
            self.compared = None;
            self.compare(m);
        }
        let on_map = self.map.valid && self.map.on_map;
        let dark = is_dark(m.vdp);
        let want = on_map && (self.matched || !dark && self.wide.on);
        let wide = self.wide.step(want, dark, std::mem::take(&mut self.jumped));
        self.pending = true;
        round.primary = 1;
        round.layers = self.map.cameras.map(|[x, y]| Layer::at(x, y));
        let width = if m.vdp.h40() { 320 } else { 256 };
        let shown = wide && round.asked.beyond(width, LINES);
        round.extras.clear();
        if shown || G::REMEMBERS {
            self.rules.left_out(m.rom, m.ram, self.map.cameras[0], &mut round.extras);
        }
        shown.then(|| round.asked.centred(width, LINES))
    }

    fn ready(&mut self, m: &Machine, _round: &mut Round) -> bool {
        self.compare(m);
        self.matched && !is_dark(m.vdp)
    }

    fn cells(&mut self, _m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        self.map.row(layer, x, y, row);
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (_, cover) in (x..).zip(row).filter(|(x, _)| !self.map.inside(*x, y)) {
            *cover = BLACK;
        }
    }

    fn on_world_map(&self) -> Option<bool> {
        Some(self.wide.on && self.map.on_map && self.map.world_map)
    }

    fn keep(&mut self, s: &mut Stream) {
        self.jumped |= s.reading();
    }
}

/// What one game's map for the second screen needs beside the layout.
pub trait Walked: Default {
    const LAYOUT: Layout;
    /// The beginning of the maps' names.
    const NAME: &'static str;

    /// The player walks about.
    fn in_play(ram: &[u8], map: &MapCopy) -> bool;

    /// The map is plane B's layout alone.
    fn back_only(_map: i32) -> bool {
        false
    }

    /// See `Facts::colours`.
    fn colours(c: &Console) -> u32 {
        brightness(&c.vdp.cram)
    }
}

/// The map in the game's own tiles, for `mdpages::artmap::Builder`.
#[derive(Default)]
pub struct Land<W> {
    now: MapCopy,
    /// As it was when the picture was begun.
    drawn: MapCopy,
    of: PhantomData<W>,
}

/// The name of a map's picture, without the number behind it.
pub fn key(name: &str, map: i32, columns: i32, rows: i32) -> String {
    format!("{name}:{map}:{columns}x{rows}")
}

impl<W: Walked> Facts for Land<W> {
    fn key(&mut self, c: &Console) -> String {
        self.now.take(&W::LAYOUT, c.ram);
        let map = &self.now;
        if map.valid { key(W::NAME, map.map, map.columns, map.rows) } else { String::new() }
    }

    fn size(&mut self, _: &Console) -> Option<[usize; 2]> {
        self.now.valid.then(|| [self.now.columns, self.now.rows].map(|blocks| blocks as usize * 32))
    }

    fn in_play(&mut self, c: &Console) -> bool {
        self.now.valid && W::in_play(c.ram, &self.now)
    }

    fn prepare(&mut self, c: &Console) -> bool {
        self.drawn.take(&W::LAYOUT, c.ram);
        self.drawn.valid && W::in_play(c.ram, &self.drawn)
    }

    fn layout(&mut self, _: &Console) -> Option<u32> {
        Some(self.now.layouts_sum())
    }

    fn behind(&self, _: &Console) -> [i32; 2] {
        if W::back_only(self.drawn.map) {
            return [0, 0];
        }
        let [a, b] = self.drawn.cameras;
        [(b[0] - a[0]) >> 3, (b[1] - a[1]) >> 3]
    }

    fn cell(&self, _: &Console, layer: usize, x: i32, y: i32) -> u16 {
        self.drawn.cell(if W::back_only(self.drawn.map) { 1 } else { layer }, x, y) as u16
    }

    fn colours(&self, c: &Console) -> u32 {
        W::colours(c)
    }
}
