// SPDX-License-Identifier: GPL-3.0-only
//! The walk through Shure, floor by floor, with the stairs that join its parts. It is of this play only: a jump in time or
//! leaving the tower begins a new one.

use mdpages::say;
use super::floors::Shown;
use crate::ram::*;
use mdpages::artmap::Picture;
use shared::starpages::marks::Chest;
use shared::Bytes;

pub fn in_shure(map: i32) -> bool {
    (0x17..=0x1a).contains(&map)
}

/// "3F" for the third floor's map.
pub fn floor_number(map: i32) -> i32 {
    map - 0x16
}

/// The address of the map's ways out, 0 while a map is loaded; a scene that moves the party; the leader's steps left.
const WAYS: i32 = 0xf736;
const SCENE_RUNS: i32 = 0xf750;
const WINDOW_OPENS: i32 = 0xde10;
const STEPS_LEFT: i32 = LEADER + 0x28;
/// Frames in which the new floor must have stood still before a stair is believed.
const SURE: u64 = 8;
const JUMP: u64 = 600;

/// A map, and a cell of 16 pixels: x, and y times 256.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct End {
    pub map: i32,
    pub cell: i32,
}
say::fields!(End { map, cell });

/// The middle of a cell, in pixels.
pub fn middle(cell: i32) -> [i32; 2] {
    [(cell & 255) * 16 + 8, (cell >> 8) * 16 + 8]
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Link {
    pub from: End,
    pub to: End,
}
say::fields!(Link { from, to });

#[derive(Clone)]
pub struct WalkFloor {
    pub map: i32,
    /// In blocks of 32 pixels.
    pub width: i32,
    pub height: i32,
    /// "0" for each block not seen.
    pub seen: String,
    pub chests: Vec<Chest>,
    /// Cells where the walk turned; -1 where it is broken off.
    pub path: Vec<i32>,
    pub picture: Option<Picture>,
}

impl say::Say for WalkFloor {
    fn say(&self, at: &str, out: &mut String) {
        let key = self.picture.as_ref().map(|p| p.key.clone());
        let fields: [(&str, &dyn say::Say); 7] = [
            ("map", &self.map),
            ("key", &key),
            ("width", &self.width),
            ("height", &self.height),
            ("seen", &self.seen),
            ("chests", &self.chests),
            ("path", &self.path),
        ];
        say::named(fields.map(|(name, value)| (name.to_string(), value)).to_vec(), at, out);
    }
}

/// Only what tells one from another: the pictures belong to the floors.
impl PartialEq for WalkFloor {
    fn eq(&self, o: &WalkFloor) -> bool {
        let key = |f: &WalkFloor| f.picture.as_ref().map(|p| p.key.clone());
        (self.map, &self.seen, &self.chests, &self.path, key(self)) == (o.map, &o.seen, &o.chests, &o.path, key(o))
    }
}

#[derive(Clone, PartialEq)]
pub struct Journey {
    pub floors: Vec<WalkFloor>,
    pub links: Vec<Link>,
    pub current: i32,
    /// Another for each walk.
    pub revision: i32,
}
say::fields!(Journey { floors, links, current, revision });

#[derive(Default)]
pub struct Walk {
    /// In the order they were come to.
    floors: Vec<WalkFloor>,
    links: Vec<Link>,
    last: Option<End>,
    ways: u32,
    frame: Option<u64>,
    revision: i32,
    /// The frame at which another floor was first seen standing still.
    pending: Option<u64>,
}

impl Walk {
    pub fn reset(&mut self) {
        *self = Walk { revision: self.revision + 1, ..Walk::default() };
    }

    pub fn look(&mut self, ram: &[u8], frame: u64) {
        if self.frame.is_some_and(|last| frame < last || frame - last > JUMP) {
            self.reset();
        }
        self.frame = Some(frame);
        let map = ram.u16(MAP);
        if ram.u8(MODE) == MODE_BATTLE {
            return;
        }
        if !in_shure(map) {
            if self.last.is_some() {
                self.reset();
            }
            return;
        }
        let ways = ram.u32(WAYS);
        if !on_map(ram) || ram.u16(SCENE_RUNS) != 0 || ram.u16(WINDOW_OPENS) != 0 || ways == 0 {
            return;
        }
        // During a fade the new map's number is there before its ways out. A stair is noted only once the floor is loaded
        // and the leader stands still.
        let before = self.last;
        if before.is_some_and(|b| b.map != map) {
            if ways == self.ways || ram.u16(STEPS_LEFT) != 0 {
                self.pending = None;
                return;
            }
            if frame - *self.pending.get_or_insert(frame) < SURE {
                return;
            }
        }
        let [width, height] = [MAP_WIDTH, MAP_HEIGHT].map(|at| ram.u16(at) >> 5);
        let (x, y) = (ram.u16(LEADER + X), ram.u16(LEADER + Y));
        let sides = 1..=128;
        if !sides.contains(&width) || !sides.contains(&height) || x >= width * 32 || y >= height * 32 || (x, y) == (0, 0) {
            return;
        }
        let here = End { map, cell: (x >> 4) + (y >> 4 << 8) };
        let floor = self.floors.iter().position(|f| f.map == map).unwrap_or_else(|| {
            self.floors.push(WalkFloor { map, width, height, seen: String::new(), chests: Vec::new(), path: Vec::new(), picture: None });
            self.floors.len() - 1
        });
        let path = &mut self.floors[floor].path;
        if before == Some(here) {
            return;
        }
        if let Some(from) = before.filter(|b| b.map != map) {
            let link = Link { from, to: here };
            if !self.links.contains(&link) {
                self.links.push(link);
            }
        }
        (self.last, self.ways, self.pending) = (Some(here), ways, None);
        let step = before.filter(|b| b.map == map).map(|b| (b.cell, here.cell - b.cell)).filter(|s| matches!(s.1.abs(), 1 | 256));
        if let Some((from, by)) = step {
            // A straight stretch gets longer.
            let turn = path.len().checked_sub(2).map(|i| path[i]).filter(|&t| t >= 0);
            if turn.is_some_and(|t| (from - t) % 256 == 0 && by.abs() == 256 && (from - t) * by > 0 || t >> 8 == from >> 8 && by.abs() == 1 && (from - t) * by > 0) {
                path.pop();
            }
        } else if !path.is_empty() {
            path.push(-1);
        }
        path.push(here.cell);
        if path.len() > 2048 {
            path.drain(..512);
        }
    }

    /// The walk, for the floor on show; the floor's blocks seen, its picture and its chests are noted with it.
    pub fn journey(&mut self, shown: &Shown, picture: &Picture, chests: &[Chest]) -> Option<Journey> {
        let map = shown.map;
        let f = self.floors.iter_mut().find(|f| f.map == map).filter(|f| self.last.is_some_and(|l| l.map == map) && shown.cells().len() == (f.width * f.height) as usize)?;
        f.picture = Some(picture.clone());
        f.seen = shown.cells().into();
        let seen = |c: &&Chest| f.seen.as_bytes().get(((c.y >> 5) * f.width + (c.x >> 5)) as usize) != Some(&b'0');
        f.chests = chests.iter().filter(seen).copied().collect();
        let floors = self.floors.iter().filter(|f| f.picture.is_some()).cloned().collect();
        Some(Journey { floors, links: self.links.clone(), current: map, revision: self.revision })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_walk_turns_and_climbs() {
        let mut ram = vec![0; 0x10000];
        let put = |ram: &mut Vec<u8>, at: i32, word: i32| ram[at as usize..at as usize + 2].copy_from_slice(&(word as u16).to_be_bytes());
        ram[MODE as usize] = MODE_MAP as u8;
        put(&mut ram, MAP_WIDTH, 512);
        put(&mut ram, MAP_HEIGHT, 512);
        let mut walk = Walk::default();
        let mut frame = 0;
        let mut go = |walk: &mut Walk, map: i32, x: i32, y: i32| {
            for (at, word) in [(MAP, map), (WAYS + 2, map), (LEADER + X, x * 16), (LEADER + Y, y * 16)] {
                put(&mut ram, at, word);
            }
            for _ in 0..4 {
                walk.look(&ram, frame);
                frame += 4;
            }
        };
        for (x, y) in [(2, 2), (3, 2), (4, 2), (4, 3), (4, 4)] {
            go(&mut walk, 0x17, x, y);
        }
        assert_eq!(walk.floors[0].path, [0x202, 0x204, 0x404]);
        go(&mut walk, 0x18, 9, 9);
        assert_eq!(walk.links, [Link { from: End { map: 0x17, cell: 0x404 }, to: End { map: 0x18, cell: 0x909 } }]);
        go(&mut walk, 0x04, 1, 1);
        assert!(walk.links.is_empty() && walk.revision == 1);
    }
}
