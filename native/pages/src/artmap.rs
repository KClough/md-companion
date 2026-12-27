// SPDX-License-Identifier: GPL-3.0-only
//! A map in the game's own tiles: read a few rows a frame from the tile map the game keeps in memory, with the tiles in
//! VRAM and the colours in CRAM at that moment.

use crate::console::{colour, is_dark, Console};
use crate::explored::base36;
use mdui::{Colour, Land};
use std::collections::HashMap;
use std::sync::Arc;

/// What a game tells of its map. Asked every frame, so it must answer quickly.
pub trait Facts {
    /// The place's name: a new name is a new map. Its beginning may hold what the page needs to know.
    fn key(&mut self, c: &Console) -> String;
    /// Width and height in pixels, when there is a map.
    fn size(&mut self, c: &Console) -> Option<[usize; 2]>;
    /// True while the player walks about and no window is open.
    fn in_play(&mut self, c: &Console) -> bool;
    /// The nametable entry of a cell; layer 0 is the front one.
    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16;
    /// Where the tiles are read from: VRAM, or a game's own copy with tiles that it loads later.
    fn tiles<'a>(&'a self, c: &Console<'a>) -> &'a [u8] {
        &c.vdp.vram
    }
    /// Asked before a picture is begun; false for not yet.
    fn prepare(&mut self, _c: &Console) -> bool {
        true
    }
    /// A checksum of the layout. With the same one under a new name, and no dark screen between, the old picture stays.
    fn layout(&mut self, _c: &Console) -> Option<u32> {
        None
    }
    /// Where the back layer begins, in cells of the front one.
    fn behind(&self, _c: &Console) -> [i32; 2] {
        [0, 0]
    }
    /// The colour where both layers are empty, if it is not the console's backdrop.
    fn behind_all(&self) -> Option<u16> {
        None
    }
    /// The colours of the map: CRAM, unless a game changes it during the frame.
    fn palette(&self, c: &Console) -> [u16; 64] {
        c.vdp.cram
    }
    /// Whether shadow and highlight mode is on: what has no priority is darker.
    fn shaded(&self, c: &Console) -> bool {
        c.vdp.reg[12] & 8 != 0
    }
    /// A sum of the colours that must not change while a map is read; leave out those that always change.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&self.palette(c))
    }
    fn dark(&self, c: &Console) -> bool {
        is_dark(c.vdp)
    }
}

/// The sum of all colour components.
pub fn brightness(cram: &[u16]) -> u32 {
    cram.iter().map(|&v| u32::from((v >> 1 & 7) + (v >> 5 & 7) + (v >> 9 & 7))).sum()
}

/// How fast a map is read, and how long the builder waits first.
#[derive(Clone, Copy)]
pub struct Pace {
    /// Rows of cells read in one frame.
    pub rows: usize,
    /// Frames for which the colours must not have changed (`settle`) and the player must have been free to walk (`calm`)
    /// before a map is begun.
    pub settle: u32,
    pub calm: u32,
}

impl Default for Pace {
    fn default() -> Pace {
        Pace { rows: 24, settle: 12, calm: 12 }
    }
}

#[derive(Clone)]
pub struct Picture {
    /// `Facts::key`, then `#` and a number no other picture of this run has.
    pub key: String,
    pub land: Arc<Land>,
}

struct Job {
    key: String,
    colours: u32,
    layout: u32,
    size: [usize; 2],
    behind: [i32; 2],
    row: usize,
    tiles: HashMap<[u16; 2], u16>,
    pixels: Vec<u8>,
    grid: Vec<u16>,
}

pub struct Builder<F> {
    pub facts: F,
    pace: Pace,
    run: u32,
    picture: Option<Picture>,
    /// The name and layout checksum of the last picture made.
    built: Option<(String, u32)>,
    /// The data it was made of.
    source: Option<(Vec<u16>, Vec<u8>, [u16; 64])>,
    serial: u32,
    here: String,
    saw_dark: bool,
    steady: u32,
    calm: u32,
    last: Option<u32>,
    job: Option<Job>,
}

impl<F: Facts> Builder<F> {
    /// `run`: a number that differs each time the program runs.
    pub fn new(facts: F, pace: Pace, run: u32) -> Builder<F> {
        Builder {
            facts,
            pace,
            run,
            picture: None,
            built: None,
            source: None,
            serial: 0,
            here: String::new(),
            saw_dark: false,
            steady: 0,
            calm: 0,
            last: None,
            job: None,
        }
    }

    /// The last map made. It is of the player's place only if its key begins with `Facts::key`.
    pub fn picture(&self) -> Option<&Picture> {
        self.picture.as_ref()
    }

    /// For a rewind or a loaded state: what was made may be of another place.
    pub fn reset(&mut self) {
        (self.built, self.source, self.last, self.job) = (None, None, None, None);
        (self.saw_dark, self.steady, self.calm) = (false, 0, 0);
        self.here.clear();
    }

    pub fn after_frame(&mut self, c: &Console) {
        let dark = self.facts.dark(c);
        let whole = brightness(&self.facts.palette(c));
        let key = self.facts.key(c);
        let playing = !dark && self.facts.in_play(c);
        let fresh_start = |b: &mut Self| (b.steady, b.calm, b.last, b.job) = (0, 0, None, None);
        if key != self.here {
            self.here.clone_from(&key);
            fresh_start(self);
        }
        if dark || whole < 16 {
            self.saw_dark = true;
            fresh_start(self);
            return;
        }
        let colours = self.facts.colours(c);
        self.steady = if self.last.replace(colours) == Some(colours) { self.steady + 1 } else { 1 };
        if !playing {
            (self.calm, self.job) = (0, None);
            return;
        }
        self.calm += 1;
        self.job = self.job.take().filter(|job| job.colours == colours);
        if self.job.is_none() {
            if self.steady < self.pace.settle || self.calm < self.pace.calm {
                return;
            }
            self.job = self.begin(c, key, colours);
        }
        if let Some(mut job) = self.job.take() {
            if self.step(c, &mut job) {
                self.finish(c, job);
            } else {
                self.job = Some(job);
            }
        }
    }

    fn begin(&mut self, c: &Console, key: String, colours: u32) -> Option<Job> {
        let fresh = self.built.as_ref().is_none_or(|b| b.0 != key);
        if !fresh && !self.saw_dark {
            return None;
        }
        let layout = self.facts.layout(c);
        // Another name, but no dark screen between and the same layout: the old picture stays.
        if !self.saw_dark && layout.is_some() && self.built.as_ref().is_some_and(|b| Some(b.1) == layout) {
            return None;
        }
        let size = self.facts.size(c).filter(|s| s[0] >= 8 && s[1] >= 8)?;
        if !self.facts.prepare(c) {
            return None;
        }
        let size = size.map(|s| s / 8);
        let behind = self.facts.behind(c);
        let grid = Vec::with_capacity(size[0] * size[1]);
        Some(Job { key, colours, layout: layout.unwrap_or(0), size, behind, row: 0, tiles: HashMap::new(), pixels: Vec::new(), grid })
    }

    /// Reads some rows; true when all are read.
    fn step(&self, c: &Console, job: &mut Job) -> bool {
        let shaded = self.facts.shaded(c);
        let nothing = if self.facts.behind_all().is_some() { 0 } else { c.vdp.reg[7] & 63 };
        let end = job.size[1].min(job.row + self.pace.rows);
        for y in job.row as i32..end as i32 {
            for x in 0..job.size[0] as i32 {
                let front = self.facts.cell(c, 0, x, y);
                let back = self.facts.cell(c, 1, x + job.behind[0], y + job.behind[1]);
                let next = job.tiles.len();
                let tile = *job.tiles.entry([front, back]).or_insert_with(|| {
                    // Past 65,535 kinds of cell the last is shown for all others; no map has a tenth of that.
                    if next < 0xffff {
                        job.pixels.extend(compose(self.facts.tiles(c), front, back, nothing, shaded));
                    }
                    next.min(0xfffe) as u16
                });
                job.grid.push(tile);
            }
        }
        job.row = end;
        end == job.size[1]
    }

    fn finish(&mut self, c: &Console, job: Job) {
        self.built = Some((job.key.clone(), job.layout));
        self.saw_dark = false;
        // Colour 0 of a plane is transparent, so its entry is free for the backdrop.
        let mut cram = self.facts.palette(c);
        cram[0] = self.facts.behind_all().unwrap_or(cram[0]);
        let made = (job.grid, job.pixels, cram);
        let same_place = self.picture.as_ref().is_some_and(|p| p.key.split('#').next() == Some(&job.key));
        if same_place && self.source.as_ref() == Some(&made) {
            return;
        }
        let palette = palette(&cram);
        let tiles = made.1.iter().map(|&n| palette[usize::from(n)]).collect();
        let Some(land) = Land::new(job.size[0], made.0.clone(), tiles) else { return };
        self.serial += 1;
        let key = format!("{}#{}.{}", job.key, base36(self.run.into()), self.serial);
        self.picture = Some(Picture { key, land: Arc::new(land) });
        self.source = Some(made);
    }
}

/// The 64 colours: normal, in shadow, highlighted.
fn palette(cram: &[u16; 64]) -> [Colour; 192] {
    std::array::from_fn(|i| {
        let [r, g, b, a] = colour(cram[i % 64]);
        match i / 64 {
            0 => [r, g, b, a],
            1 => [r / 2, g / 2, b / 2, a],
            _ => [r / 2 + 119, g / 2 + 119, b / 2 + 119, a],
        }
    })
}

/// The pixels of a cell as the VDP mixes its two planes: a CRAM index, 64 more in shadow.
pub fn compose(vram: &[u8], front: u16, back: u16, backdrop: u8, shaded: bool) -> [u8; 64] {
    let plane = |entry: u16| (crate::console::tile(vram, entry), (entry >> 9 & 0x30) as u8, entry & 0x8000 != 0);
    let (a, line_a, high_a) = plane(front);
    let (b, line_b, high_b) = plane(back);
    let shadow = if shaded && !high_a && !high_b { 64 } else { 0 };
    std::array::from_fn(|i| {
        let front_wins = a[i] != 0 && (high_a || !high_b || b[i] == 0);
        shadow
            + if front_wins {
                line_a | a[i]
            } else if b[i] != 0 {
                line_b | b[i]
            } else {
                backdrop
            }
    })
}
