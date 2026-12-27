// SPDX-License-Identifier: GPL-3.0-only
//! The place the party is in: what of it has been seen, block by block, and its chests.

use super::ram::{self, facing, leader, FEET};
use crate::wideview::map::GameMap;
use mdpages::explored::{self, cells_shown, Rect};
use mdpages::fog::Fog;
use mdpages::{say, Bytes};
use shared::serde_json::Value;
use shared::starpages::marks::{Chest, Place};
use shared::starpages::Here;
use std::collections::BTreeMap;
use std::sync::Arc;

/// The bit of a cell's word that says a wall is there; the layer it stands in is told by a byte of work RAM.
pub const COLLISION: u32 = 0x4000;
const COLLISION_ON_BACK: usize = 0xec24;
/// Pixels along a block: what the party steps by.
pub const BLOCK: i32 = 16;

/// Work RAM: the objects of the map, the two kinds that are chests, and the flags of the opened ones.
const OBJECTS: usize = 0xc000;
const OBJECT_BYTES: usize = 0x40;
const CHEST: i32 = 0x80a0;
const WHITE_CHEST: i32 = 0x81d4;
const CHEST_FLAGS: usize = 0xf120;

/// A digit for each cell, row by row: 0 not seen, 1 floor, 2 wall, 3 a way out, 5 out of reach.
#[derive(Clone, Debug, PartialEq)]
pub struct Cells(pub Arc<str>);

impl say::Say for Cells {
    fn say(&self, at: &str, out: &mut String) {
        (*self.0).say(at, out);
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mark {
    pub x: i32,
    pub y: i32,
    pub opened: bool,
}
say::fields!(Mark { x, y, opened });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Count {
    pub opened: usize,
    pub total: usize,
}
say::fields!(Count { opened, total });

#[derive(Clone, Debug, PartialEq)]
pub struct Area {
    pub on: bool,
    pub map: i32,
    /// In cells of `cell_pixels` pixels.
    pub width: i32,
    pub height: i32,
    pub cell_pixels: i32,
    pub cells: Cells,
    pub party: Option<Here>,
    pub field: bool,
    pub places: Vec<Place>,
    /// Only those in explored cells.
    pub chests: Option<Vec<Mark>>,
    pub chest_count: Option<Count>,
}
say::fields!(Area { on, map, width, height, cell_pixels, cells, party, field, places, chests, chest_count });

impl Area {
    fn off(map: i32) -> Area {
        Area {
            on: false,
            map,
            width: 0,
            height: 0,
            cell_pixels: 8,
            cells: Cells("".into()),
            party: None,
            field: false,
            places: Vec::new(),
            chests: None,
            chest_count: None,
        }
    }

    /// In pixels.
    pub fn size(&self) -> [i32; 2] {
        [self.width * self.cell_pixels, self.height * self.cell_pixels]
    }

    pub fn seen(&self, [x, y]: [i32; 2]) -> bool {
        let at = (y / self.cell_pixels * self.width + x / self.cell_pixels) as usize;
        self.cells.0.as_bytes().get(at).is_some_and(|&c| c != b'0')
    }
}

fn chests(ram: &[u8], [width, height]: [i32; 2]) -> Vec<Chest> {
    let chest = |n: usize| {
        let o = OBJECTS + n * OBJECT_BYTES;
        let kind = ram.u16(o);
        if !matches!(kind, CHEST | WHITE_CHEST) || ram.u8(o + 2) & 2 != 0 {
            return None;
        }
        let flag = ram.u8(o + 0x3a);
        let opened = ram.u8(CHEST_FLAGS + (flag >> 3) as usize) >> (7 - (flag & 7)) & 1 != 0;
        let (x, y) = (ram.s16(o + 0x30), ram.s16(o + 0x34) + FEET);
        let inside = x >= 0 && y >= 0 && x < width && y < height;
        inside.then_some(Chest { x, y, opened, white: kind == WHITE_CHEST })
    };
    (0..64).filter_map(chest).collect()
}

/// Which quarters of a block are walls: 1 and 2 above, 4 and 8 below.
fn walls(map: &GameMap, layer: usize, bx: i32, by: i32) -> i32 {
    let bit = |x: i32, y: i32| i32::from(map.raw_cell(layer, bx * 2 + x, by * 2 + y) & COLLISION != 0);
    bit(0, 0) | bit(1, 0) << 1 | bit(0, 1) << 2 | bit(1, 1) << 3
}

pub fn is_closed(walls: i32) -> bool {
    (8..=12).contains(&walls)
}

fn is_way(walls: i32) -> bool {
    walls == 1
}

/// The blocks that can be walked to from the block at `x`, `y`; none when that is a wall or outside the map.
pub fn reachable(closed: &[bool], width: i32, height: i32, [x, y]: [i32; 2]) -> Option<Vec<bool>> {
    if x < 0 || y < 0 || x >= width || y >= height || closed[(y * width + x) as usize] {
        return None;
    }
    let mut seen = vec![false; closed.len()];
    let mut next = vec![(x, y)];
    while let Some((x, y)) = next.pop() {
        let i = (y * width + x) as usize;
        if x < 0 || y < 0 || x >= width || y >= height || closed[i] || std::mem::replace(&mut seen[i], true) {
            continue;
        }
        next.extend([(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)]);
    }
    Some(seen)
}

/// The floor of a map as it was last worked out, with what it was worked out from.
struct Floor {
    map: i32,
    layer: usize,
    layout: Vec<u8>,
    chunks: Vec<u8>,
    width: i32,
    closed: Vec<bool>,
    way: Vec<bool>,
    reach: Option<Vec<bool>>,
    seen: Vec<bool>,
    cells: Option<Cells>,
}

/// The open field, of which work RAM holds only a part: the digits of the blocks seen of it.
struct Field {
    width: i32,
    height: i32,
    blocks: Vec<u8>,
    places: Vec<Place>,
    /// What was seen of it when the cells were last written, and those.
    cells: Option<(Option<explored::Cells>, Cells)>,
}

/// The widest field there may be, in blocks.
const MOST: i32 = 512;

pub struct Book {
    pub map: GameMap,
    fields: BTreeMap<i32, Field>,
    last: Area,
    /// Where the party was last on an open field, and whether they were on their way out of it.
    stood: Option<Place>,
    leaving: bool,
    band: Vec<u8>,
    floor: Option<Floor>,
    held: (i32, Vec<Chest>),
    /// What is kept from one run to the next has changed.
    pub changed: bool,
}

impl Default for Book {
    fn default() -> Book {
        Book {
            map: GameMap::new(),
            fields: BTreeMap::new(),
            last: Area::off(-1),
            stood: None,
            leaving: false,
            band: Vec::new(),
            floor: None,
            held: (-1, Vec::new()),
            changed: false,
        }
    }
}

impl Book {
    /// The chests of the map, in pixels. While the map is not up, those of the last read.
    pub fn chests(&self) -> &[Chest] {
        &self.held.1
    }

    /// Another moment was loaded.
    pub fn reset(&mut self) {
        self.last = Area::off(-1);
        (self.stood, self.leaving, self.held) = (None, false, (-1, Vec::new()));
        self.band.clear();
    }

    /// Looks at the map, and notes in `fog` what the picture shows of it.
    pub fn observe(&mut self, rom: &[u8], ram: &[u8; 65536], fog: &mut Fog) -> Area {
        self.map.take(rom, ram);
        let map = ram.u16(ram::MAP);
        let mode = ram::mode(ram);
        if !matches!(mode, ram::MODE_MAP | ram::MODE_MAP_LOADING) {
            return if self.last.map >= 0 { self.last.clone() } else { Area::off(map) };
        }
        let walking = mode == ram::MODE_MAP;
        self.leaving |= !walking;
        self.last = if self.map.layers[0].is_band() {
            match self.field(ram, map, walking, fog) {
                Some(area) => area,
                None => return self.last.clone(),
            }
        } else if self.map.valid {
            self.place(ram, map, walking, fog)
        } else {
            return Area::off(map);
        };
        self.last.clone()
    }

    /// The part of the map in the picture, in cells.
    fn shown(&self) -> Rect {
        let l = &self.map.layers[0];
        cells_shown([l.camera_x, l.camera_y], [320, 224])
    }

    /// Any map but an open field.
    fn place(&mut self, ram: &[u8], map: i32, walking: bool, fog: &mut Fog) -> Area {
        self.entered(map);
        let l = &self.map.layers[0];
        let (width, height) = (l.columns as i32 * 4, l.rows as i32 * 4);
        fog.seen(map, width as usize, height as usize, self.shown());
        let [px, py] = leader(ram);
        let cells = self.cells(ram, map, [px, py].map(|at| at.div_euclid(BLOCK)), fog);
        let [x, y] = [px, py].map(|at| at.div_euclid(8));
        let inside = x >= 0 && y >= 0 && x < width && y < height;
        if walking || self.held.0 != map {
            self.held = (map, if walking { chests(ram, [width * 8, height * 8]) } else { Vec::new() });
        }
        let all: Vec<Mark> = self.held.1.iter().map(|c| Mark { x: c.x / 8, y: c.y / 8, opened: c.opened }).collect();
        let count = Count { opened: all.iter().filter(|c| c.opened).count(), total: all.len() };
        let known = fog.explored().map(map);
        Area {
            on: true,
            map,
            width,
            height,
            cell_pixels: 8,
            cells,
            party: inside.then(|| Here { x, y, facing: facing(ram) }),
            field: false,
            places: Vec::new(),
            chests: Some(all.into_iter().filter(|c| known.is_some_and(|k| k.has(c.x, c.y))).collect()),
            chest_count: Some(count).filter(|c| c.total > 0),
        }
    }

    fn cells(&mut self, ram: &[u8], map: i32, from: [i32; 2], fog: &Fog) -> Cells {
        let layer = usize::from(ram.u8(COLLISION_ON_BACK) != 0);
        let front = &self.map.layers[0];
        let (width, height) = (front.columns as i32 * 2, front.rows as i32 * 2);
        let layout = self.map.layers[layer].held();
        let same = |f: &Floor| {
            (f.map, f.layer, f.width) == (map, layer, width) && f.layout == layout && f.chunks == self.map.chunks()
        };
        let mut floor = self.floor.take().filter(same).unwrap_or_else(|| {
            let all: Vec<i32> = (0..width * height).map(|i| walls(&self.map, layer, i % width, i / width)).collect();
            Floor {
                map,
                layer,
                layout: layout.to_vec(),
                chunks: self.map.chunks().to_vec(),
                width,
                closed: all.iter().map(|&w| is_closed(w)).collect(),
                way: all.iter().map(|&w| is_way(w)).collect(),
                reach: None,
                seen: Vec::new(),
                cells: None,
            }
        });
        // The part the party can walk to, worked out anew when they stand in another.
        let [x, y] = from;
        let at = (y * width + x) as usize;
        let open = x >= 0 && y >= 0 && x < width && y < height && !floor.closed[at];
        if if open { !floor.reach.as_ref().is_some_and(|r| r[at]) } else { floor.reach.is_some() } {
            floor.reach = reachable(&floor.closed, width, height, from);
            floor.cells = None;
        }
        let seen: &[bool] = fog.explored().map(map).map_or(&[], |c| &c.seen);
        if floor.seen != seen {
            floor.seen = seen.to_vec();
            floor.cells = None;
        }
        let digit = |i: i32| {
            let block = (i / (width * 2) / 2 * width + i % (width * 2) / 2) as usize;
            if !seen.get(i as usize).copied().unwrap_or(false) {
                '0'
            } else if floor.closed[block] {
                '2'
            } else if floor.reach.as_ref().is_some_and(|r| !r[block]) {
                '5'
            } else if floor.way[block] {
                '3'
            } else {
                '1'
            }
        };
        let cells = floor.cells.clone().unwrap_or_else(|| Cells((0..width * height * 4).map(digit).collect::<String>().into()));
        floor.cells = Some(cells.clone());
        self.floor = Some(floor);
        cells
    }

    /// An open field. None while the next map's number stands there already with this one's layout.
    fn field(&mut self, ram: &[u8], map: i32, walking: bool, fog: &mut Fog) -> Option<Area> {
        let l = &self.map.layers[0];
        let (width, height) = (l.columns as i32 * 2, l.rows as i32 * 2);
        let band = l.held();
        let changed = || band.iter().zip(&self.band).filter(|(a, b)| a != b).count();
        let same_size = (self.last.width, self.last.height) == (width, height) && band.len() == self.band.len();
        if self.last.field && self.last.map != map && same_size && changed() * 2 <= band.len() {
            self.leaving = true;
            return None;
        }
        self.band = band.to_vec();
        let shown = self.shown();
        let layer = usize::from(ram.u8(COLLISION_ON_BACK) != 0);
        let fresh = || Field { width, height, blocks: vec![0; (width * height) as usize], places: Vec::new(), cells: None };
        let field = self.fields.entry(map).or_insert_with(fresh);
        if (field.width, field.height) != (width, height) {
            *field = fresh();
        }
        let [px, py] = leader(ram);
        let [x, y] = [px, py].map(|at| at.div_euclid(BLOCK));
        let inside = x >= 0 && y >= 0 && x < width && y < height;
        if walking && ram::routine(ram) != ram::BATTLE_STARTING {
            for by in (shown.y0 / 2).max(0)..=(shown.y1 / 2).min(height - 1) {
                for bx in (shown.x0 / 2).max(0)..=(shown.x1 / 2).min(width - 1) {
                    let walls = walls(&self.map, layer, bx, by);
                    let digit = if is_closed(walls) { 2 } else if is_way(walls) { 3 } else { 1 };
                    let block = &mut field.blocks[(by * width + bx) as usize];
                    if *block != digit {
                        *block = digit;
                        field.cells = None;
                        self.changed = true;
                    }
                }
            }
            fog.seen(map, width as usize * 2, height as usize * 2, shown);
            if inside {
                (self.stood, self.leaving) = (Some(Place { x, y, to: map }), false);
            }
        }
        let explored = fog.explored();
        let known = explored.map(map);
        if field.cells.as_ref().is_none_or(|(of, _)| of.as_ref() != known) {
            let seen = |x: i32, y: i32| known.is_some_and(|k| [(0, 0), (1, 0), (0, 1), (1, 1)].iter().any(|(i, j)| k.has(x * 2 + i, y * 2 + j)));
            let digit = |(i, &b): (usize, &u8)| if seen(i as i32 % width, i as i32 / width) { char::from(b'0' + b) } else { '0' };
            let text: String = field.blocks.iter().enumerate().map(digit).collect();
            field.cells = Some((known.cloned(), Cells(text.into())));
        }
        let cells = field.cells.as_ref().map_or(Cells("".into()), |c| c.1.clone());
        let known = |p: &&Place| explored.map(p.to).is_some_and(|k| k.any()) && cells.0.as_bytes()[(p.y * width + p.x) as usize] != b'0';
        Some(Area {
            on: true,
            map,
            width,
            height,
            cell_pixels: BLOCK,
            places: field.places.iter().filter(known).copied().collect(),
            cells,
            party: inside.then(|| Here { x, y, facing: facing(ram) }),
            field: true,
            chests: None,
            chest_count: None,
        })
    }

    /// The party came from the open field into a map: that is where its entrance is.
    fn entered(&mut self, map: i32) {
        let left = std::mem::take(&mut self.leaving);
        let Some(from) = self.stood.take().filter(|_| left) else { return };
        let Some(field) = self.fields.get_mut(&from.to) else { return };
        let entrance = Place { to: map, ..from };
        if !field.places.iter().any(|p| near(p, &entrance)) {
            field.places.push(entrance);
            self.changed = true;
        }
    }

    /// What is known of the open fields, a line for each: its number and size, runs of its digits, then its places.
    pub fn write(&self) -> String {
        write_fields(&self.fields)
    }

    /// Reads that form; what is damaged is left out.
    pub fn read(&mut self, text: &str) {
        self.fields = text.lines().filter_map(read_field).collect();
    }
}

fn write_fields(fields: &BTreeMap<i32, Field>) -> String {
    let mut out = String::new();
    for (map, f) in fields {
        let runs: Vec<String> = f.blocks.chunk_by(|a, b| a == b).map(|r| format!("{}*{}", r[0], r.len())).collect();
        let places: Vec<String> = f.places.iter().map(|p| format!("{},{},{}", p.x, p.y, p.to)).collect();
        out += &format!("{map} {} {} {} {}\n", f.width, f.height, runs.join(","), places.join(";"));
    }
    out
}

/// What two records of the fields know together. Where both know a block, the newer counts.
pub fn joined(newer: &str, older: &str) -> String {
    let mut fields: BTreeMap<i32, Field> = newer.lines().filter_map(read_field).collect();
    for (map, old) in older.lines().filter_map(read_field) {
        let Some(field) = fields.get_mut(&map) else {
            fields.insert(map, old);
            continue;
        };
        if (field.width, field.height) != (old.width, old.height) {
            continue;
        }
        for (block, old) in field.blocks.iter_mut().zip(old.blocks) {
            *block = if *block == 0 { old } else { *block };
        }
        for place in old.places {
            if !field.places.iter().any(|p| near(p, &place)) {
                field.places.push(place);
            }
        }
    }
    write_fields(&fields)
}

/// Whether two places are the same entrance, entered from different blocks.
fn near(a: &Place, b: &Place) -> bool {
    a.to == b.to && (a.x - b.x).abs() <= 2 && (a.y - b.y).abs() <= 2
}

/// The line of a field, in the form of `write`, from the JSON of earlier versions: runs as pairs of numbers, and an
/// object for each place.
pub fn earlier_field(map: &str, field: &Value) -> Option<String> {
    let runs = field["blocks"].as_array()?.chunks(2).map(|run| Some(format!("{}*{}", run.first()?, run.get(1)?)));
    let places = field["places"].as_array().into_iter().flatten().map(|p| format!("{},{},{}", p["x"], p["y"], p["to"]));
    let (runs, places) = (runs.collect::<Option<Vec<_>>>()?, places.collect::<Vec<_>>());
    Some(format!("{map} {} {} {} {}\n", field["width"], field["height"], runs.join(","), places.join(";")))
}

fn read_field(line: &str) -> Option<(i32, Field)> {
    let mut words = line.split(' ');
    let map = words.next()?.parse().ok()?;
    let mut side = || words.next()?.parse().ok().filter(|n| (1..=MOST).contains(n));
    let (width, height) = (side()?, side()?);
    let mut blocks = Vec::new();
    for run in words.next()?.split(',') {
        let (digit, count) = run.split_once('*')?;
        let (digit, count): (u8, usize) = (digit.parse().ok()?, count.parse().ok()?);
        if digit > 3 || blocks.len() + count > (width * height) as usize {
            return None;
        }
        blocks.extend(std::iter::repeat_n(digit, count));
    }
    let place = |text: &str| {
        let mut n = text.split(',').map(|n| n.parse().ok());
        let place = Place { x: n.next()??, y: n.next()??, to: n.next()?? };
        ((0..width).contains(&place.x) && (0..height).contains(&place.y)).then_some(place)
    };
    let places = words.next().unwrap_or("").split(';').filter_map(place).collect();
    (blocks.len() == (width * height) as usize).then_some((map, Field { width, height, blocks, places, cells: None }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_open_fields_come_back_as_they_were_kept() {
        let mut book = Book::default();
        let text = "0 4 2 0*3,1*1,2*4 1,1,16;3,0,20\n";
        book.read(&format!("{text}7 9 9 1*3 \nx\n"));
        assert_eq!(book.write(), text);
    }

    #[test]
    fn an_older_record_of_the_fields() {
        let old = r#"{"width":4,"height":2,"blocks":[0,3,1,1,2,4],"places":[{"x":1,"y":1,"to":16},{"x":3,"y":0,"to":20}]}"#;
        let line = earlier_field("0", &shared::serde_json::from_str(old).unwrap()).unwrap();
        let mut book = Book::default();
        book.read(&line);
        assert_eq!(book.write(), "0 4 2 0*3,1*1,2*4 1,1,16;3,0,20\n");
        // Walked on before it came: what is newer counts, and nothing is lost.
        let newer = "0 4 2 3*1,0*2,2*1,0*4 2,1,16;0,0,30\n5 1 1 1*1 \n";
        let both = "0 4 2 3*1,0*2,2*5 2,1,16;0,0,30;3,0,20\n5 1 1 1*1 \n";
        assert_eq!(joined(newer, &line), both);
        assert_eq!(joined(both, &line), both);
    }
}
