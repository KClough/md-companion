// SPDX-License-Identifier: GPL-3.0-only
//! What the party has seen of each map, block by block, kept from one play to the next for all of the game's saves.
//!
//! A dungeon's floor is known by its layout bytes: the party walks on some of them, and any other is a wall. A stair is the
//! block the party was on when the map changed from one floor to another; a town or the field in between, or a jump in time,
//! forgets that block. Chests and doors count once their block was on the screen.

use crate::pages::tables::NOT_A_DUNGEON;
use crate::ram::*;
use crate::wideview::LAYOUT;
use shared::serde_json::{json, Value};
use shared::starpages::marks::Place;
use shared::starpages::{Area, Here};
use shared::Bytes;
use std::collections::{BTreeMap, BTreeSet};

/// Frames between two looks beyond which the second is a jump in time.
const JUMP: u64 = 600;
/// Kinds of objects.
const LEADER_KIND: i32 = 0x14;
pub const CHEST: core::ops::RangeInclusive<i32> = 0x39..=0x3a;
pub const DOOR: core::ops::RangeInclusive<i32> = 0x3b..=0x3c;
/// The longest side of a map in blocks that a kept record may have.
const MOST: usize = 256;
/// The layout of the blocks that are walked on.
const WALKED: i32 = LAYOUT.layouts[0] as i32;

pub fn is_dungeon(map: i32) -> bool {
    (1..=0x64).contains(&map) && !NOT_A_DUNGEON.contains(&map)
}

/// The floor walked on, as the simple map shows it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Shown {
    pub on: bool,
    pub map: i32,
    width: i32,
    height: i32,
    /// 0 unseen, 1 floor, 2 wall, 3 a stair.
    cells: String,
    party: Option<Here>,
    chests: Vec<[i32; 2]>,
}

impl Shown {
    fn off(map: i32) -> Shown {
        Shown { map, ..Shown::default() }
    }

    pub fn cells(&self) -> &str {
        &self.cells
    }

    pub fn area(&self) -> Area {
        if !self.on {
            return Area::off(self.map, 32);
        }
        let places = self.chests.iter().map(|&[x, y]| Place { x, y, to: -1 }).collect();
        let (width, height, party) = (self.width, self.height, self.party);
        Area { on: true, width, height, cells: self.cells.clone(), party, places, ..Area::off(self.map, 32) }
    }
}

struct Floor {
    width: usize,
    height: usize,
    seen: Vec<u8>,
    bytes: Vec<u8>,
    walked: BTreeSet<u8>,
    chests: BTreeSet<[i32; 2]>,
    stairs: BTreeSet<[i32; 2]>,
}

impl Floor {
    fn new(width: usize, height: usize) -> Floor {
        let blocks = vec![0; width * height];
        Floor { width, height, seen: blocks.clone(), bytes: blocks, walked: BTreeSet::new(), chests: BTreeSet::new(), stairs: BTreeSet::new() }
    }

    /// True when the block was not seen before.
    fn mark(&mut self, x: i32, y: i32, byte: u8) -> bool {
        let at = y as usize * self.width + x as usize;
        self.bytes[at] = byte;
        std::mem::replace(&mut self.seen[at], 1) == 0
    }

    fn cells(&self) -> String {
        let mut cells: Vec<u8> = self.seen.iter().zip(&self.bytes).map(|(&seen, byte)| if seen == 0 { b'0' } else if self.walked.contains(byte) { b'1' } else { b'2' }).collect();
        for [x, y] in &self.stairs {
            if let Some(cell) = cells.get_mut(*y as usize * self.width + *x as usize) {
                *cell = b'3';
            }
        }
        cells.into_iter().map(char::from).collect()
    }
}

#[derive(Default)]
pub struct Book {
    floors: BTreeMap<i32, Floor>,
    /// The record has something new, to be kept.
    pub changed: bool,
    /// The map and the block the party was on.
    last: Option<(i32, [i32; 2])>,
    shown: Shown,
    frame: Option<u64>,
}

impl Book {
    /// "4" for each block of a town, the field or a floor that was seen, "0" for the others.
    pub fn seen(&self, map: i32, width: i32, height: i32) -> String {
        match self.floors.get(&map).filter(|f| (f.width as i32, f.height as i32) == (width, height)) {
            Some(floor) => floor.seen.iter().map(|&s| if s == 0 { '0' } else { '4' }).collect(),
            None => "0".repeat((width * height) as usize),
        }
    }

    pub fn write(&self) -> String {
        let spots = |set: &BTreeSet<[i32; 2]>| {
            let mut all: Vec<String> = set.iter().map(|[x, y]| format!("{x},{y}")).collect();
            all.sort();
            all
        };
        let floor = |f: &Floor| {
            json!({ "width": f.width, "height": f.height, "seen": runs(&f.seen), "byte": runs(&f.bytes),
                "floorBytes": f.walked, "chests": spots(&f.chests), "stairs": spots(&f.stairs) })
        };
        let floors: shared::serde_json::Map<String, Value> = self.floors.iter().map(|(map, f)| (map.to_string(), floor(f))).collect();
        json!({ "floors": floors }).to_string()
    }

    /// Takes back what `write` gave; what cannot be read is left out.
    pub fn read(&mut self, text: &str) {
        let all: Value = shared::serde_json::from_str(text).unwrap_or_default();
        self.floors = all["floors"].as_object().into_iter().flatten().filter_map(|(map, f)| Some((map.parse().ok()?, floor_of(f)?))).collect();
    }

    /// `screen`: the part of the map on the player's screen; every block of it counts as seen.
    pub fn look(&mut self, ram: &[u8], frame: u64) -> &Shown {
        if self.frame.replace(frame).is_some_and(|last| frame < last || frame - last > JUMP) {
            self.last = None;
        }
        let map = ram.u16(MAP);
        if !on_map(ram) {
            if !(self.shown.on && self.shown.map == map) {
                self.shown = Shown::off(map);
            }
            return &self.shown;
        }
        let [width, height] = (LAYOUT.size)(ram);
        let dungeon = is_dungeon(map);
        if width <= 0 || height <= 0 || (width * height) as usize > LAYOUT.layout_bytes {
            if !dungeon {
                self.last = None;
            }
            self.shown = Shown::off(map);
            return &self.shown;
        }
        let size = (width as usize, height as usize);
        let floor = self.floors.entry(map).or_insert_with(|| Floor::new(size.0, size.1));
        if (floor.width, floor.height) != size {
            *floor = Floor::new(size.0, size.1);
        }
        let camera = CAMERA.map(|at| ram.u16(at));
        let blocks = |from: i32, long: i32, most: i32| (from >> 5).max(0)..=((from + long - 1) >> 5).min(most - 1);
        let (across, down) = (blocks(camera[0], 320, width), blocks(camera[1], 224, height));
        let on_screen = down.flat_map(|y| across.clone().map(move |x| (x, y)));
        if !dungeon {
            // A town or the field: only what was on the screen.
            self.last = None;
            for (x, y) in on_screen {
                self.changed |= floor.mark(x, y, 0);
            }
            self.shown = Shown::off(map);
            return &self.shown;
        }
        let byte = |x: i32, y: i32| ram.u8(WALKED + y * width + x) as u8;
        let objects = || OBJECTS.step_by(OBJECT_BYTES).map(|at| (ram.u16(at), at));
        let block = |at: i32| [ram.u16(at + X) >> 5, ram.u16(at + Y) >> 5];
        let inside = |[x, y]: [i32; 2]| x < width && y < height;
        let leader = objects().find(|(kind, _)| *kind == LEADER_KIND).map(|(_, at)| at);
        let mut new = false;
        let stood = self.last.filter(|(on, _)| *on != map);
        if let Some(at) = leader {
            let here = block(at);
            if inside(here) {
                let under = byte(here[0], here[1]);
                new |= floor.walked.insert(under) | floor.mark(here[0], here[1], under);
                self.last = Some((map, here));
            }
        } else {
            self.last = None;
        }
        for (x, y) in on_screen {
            new |= floor.mark(x, y, byte(x, y));
        }
        for (kind, at) in objects().filter(|(kind, _)| CHEST.contains(kind) || DOOR.contains(kind)) {
            let shown = |at: i32, from: i32, long: i32| (from..from + long).contains(&ram.u16(at));
            if shown(at + X, camera[0], 320) && shown(at + Y, camera[1], 224) && inside(block(at)) {
                let marks = if CHEST.contains(&kind) { &mut floor.chests } else { &mut floor.stairs };
                new |= marks.insert(block(at));
            }
        }
        if let Some(before) = stood.and_then(|(on, spot)| Some((self.floors.get_mut(&on)?, spot))) {
            new |= before.0.stairs.insert(before.1);
        }
        self.changed |= new;
        let floor = &self.floors[&map];
        let facing = |at: i32| match ram.u16(at + FACING) {
            3 => 0,
            6 => 12,
            9 => 8,
            _ => 4,
        };
        let party = leader.map(|at| (block(at), facing(at))).map(|([x, y], facing)| Here { x, y, facing });
        let chests = floor.chests.iter().copied().collect();
        self.shown = Shown { on: true, map, width, height, cells: floor.cells(), party, chests };
        &self.shown
    }

    /// Another moment was loaded: nothing is shown, and the last block is forgotten.
    pub fn reset(&mut self) {
        (self.last, self.shown, self.frame) = (None, Shown::default(), None);
    }
}

/// Numbers as pairs of a value and how often it comes.
fn runs(all: &[u8]) -> Vec<usize> {
    all.chunk_by(|a, b| a == b).flat_map(|run| [usize::from(run[0]), run.len()]).collect()
}

/// The reverse of `runs`, for exactly `length` numbers.
fn unrun(runs: &Value, length: usize) -> Option<Vec<u8>> {
    let numbers: Vec<usize> = runs.as_array()?.iter().map(|n| n.as_u64().map(|n| n as usize)).collect::<Option<_>>()?;
    let mut out = Vec::new();
    for pair in numbers.chunks(2) {
        let &[value, count] = pair else { return None };
        if count > length - out.len() {
            return None;
        }
        out.resize(out.len() + count, u8::try_from(value).ok()?);
    }
    (out.len() == length).then_some(out)
}

fn floor_of(f: &Value) -> Option<Floor> {
    let side = |name: &str| f[name].as_u64().map(|n| n as usize).filter(|n| (1..=MOST).contains(n));
    let (width, height) = (side("width")?, side("height")?);
    let blocks = Some(width * height).filter(|&n| n <= LAYOUT.layout_bytes)?;
    let spots = |name: &str| {
        let spot = |s: &Value| {
            let (x, y) = s.as_str()?.split_once(',')?;
            Some([x.parse().ok()?, y.parse().ok()?]).filter(|&[x, y]| (0..width as i32).contains(&x) && (0..height as i32).contains(&y))
        };
        f[name].as_array().into_iter().flatten().filter_map(spot).collect()
    };
    Some(Floor {
        seen: unrun(&f["seen"], blocks).filter(|s| s.iter().all(|&s| s <= 1))?,
        bytes: unrun(&f["byte"], blocks)?,
        walked: f["floorBytes"].as_array().into_iter().flatten().filter_map(|n| u8::try_from(n.as_u64()?).ok()).collect(),
        chests: spots("chests"),
        stairs: spots("stairs"),
        width,
        height,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_record_comes_back_as_it_was_kept() {
        let mut book = Book::default();
        let mut floor = Floor::new(4, 2);
        assert!(floor.mark(1, 0, 7) && !floor.mark(1, 0, 7));
        floor.walked.insert(7);
        floor.stairs.insert([3, 1]);
        book.floors.insert(23, floor);
        let text = book.write();
        let mut other = Book::default();
        other.read(&text);
        assert_eq!(other.write(), text);
        assert_eq!(other.seen(23, 4, 2), "04000000");
        assert_eq!(other.floors[&23].cells(), "01000003");
        other.read("{\"floors\":{\"1\":{\"width\":2,\"height\":1,\"seen\":[0,3],\"byte\":[0,2]}}}");
        assert!(other.floors.is_empty());
    }
}
