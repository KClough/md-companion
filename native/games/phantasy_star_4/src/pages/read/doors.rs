// SPDX-License-Identifier: GPL-3.0-only
//! The ways out of a map, read from the cartridge, and which of them leads to the goal.

use super::area::{is_closed, reachable, COLLISION};
use super::ram::{leader, story_flag, story_flags, StoryFlags};
use crate::pages::tables::{find, APPEARS, BOXES, EDGES, GOAL_MAPS, PLACES, SPACEPORTS};
use mdpages::{say, unpack, Bytes};
use std::collections::{HashMap, HashSet, VecDeque};
use std::rc::Rc;

const MAPS: usize = 0x100000;
const MAP_COUNT: i32 = 0x1b0;
const BLOCK: i32 = 16;

/// Story flags that change where a way leads.
const ZIO_BEATEN: i32 = 0x65;
const DEZOLIS_SAVED: i32 = 0x9e;
const REUNION: i32 = 0xda;
const DARK_FORCE_3: i32 = 0xc6;
/// The two towers of the last quest, each with the flag for its guardian, and what comes after them.
const TOWERS: [(i32, i32); 2] = [(246, 0xe5), (251, 0xe6)];
const TOWERS_GOAL: usize = 40;
const LE_ROOF: i32 = 240;

#[derive(Clone, Debug)]
struct Door {
    /// The middle of the spot in pixels. A door along an edge has only one of the two.
    x: Option<i32>,
    y: Option<i32>,
    /// "left", "right", "top", "bottom", or empty for a spot.
    edge: &'static str,
    /// Left, top, width and height in blocks.
    blocks: [i32; 4],
    to: i32,
    arrive: [i32; 2],
}

struct Header {
    /// Columns and rows of the front layer, then of the back one.
    sizes: [i32; 4],
    walls_on_back: bool,
    chunks: Vec<usize>,
    /// The two lists of ways out.
    doors: [usize; 2],
    walls: usize,
}

fn header(rom: &[u8], map: i32) -> Option<Header> {
    let mut at = (0..MAP_COUNT).contains(&map).then(|| rom.u32(MAPS + map as usize * 4) as usize)?;
    if at < MAPS || at + 64 > rom.len() || at % 2 == 1 {
        return None;
    }
    let end = rom.len() - 32;
    let skip = |at: &mut usize, size: usize, stop: &dyn Fn(i32) -> bool| {
        while !stop(rom.u16(*at)) && *at < end {
            *at += size;
        }
        *at += 2;
    };
    at += 2;
    skip(&mut at, 6, &|w| w >= 0x8000);
    while at < end {
        match rom.u16(at) {
            0xfffe => at += 8,
            0x8000.. => break,
            _ => at += 6,
        }
    }
    at += 2;
    skip(&mut at, 6, &|w| w == 0xffff);
    let sizes = [0, 1, 2, 3].map(|i| rom.u8(at + i) + 1);
    let walls_on_back = rom.u8(at + 4) != 0;
    at += 6;
    for _ in 0..2 {
        at += if rom.u8(at + 1) == 0 { 10 } else { 2 };
    }
    let mut chunks = Vec::new();
    while rom.u16(at) != 0xffff && at < end {
        chunks.push(rom.u32(at) as usize);
        at += 4;
    }
    at += 2;
    while rom.u8(at) != 0xff && at < end {
        at += 1;
    }
    let first = at + 1;
    at = first;
    skip(&mut at, 2, &|w| w == 0xffff);
    let second = at;
    // The second list, the people, the chests and the moving tiles; then the two packed layouts, front and back.
    for _ in 0..4 {
        skip(&mut at, 2, &|w| w == 0xffff);
    }
    if at >= end {
        return None;
    }
    let walls = if map < 2 { 0 } else { rom.u32(at + if walls_on_back { 4 } else { 0 }) as usize };
    Some(Header { sizes, walls_on_back, chunks, doors: [first, second], walls })
}

/// The size of a map in pixels, as the cartridge has it.
pub fn map_size(rom: &[u8], map: i32) -> Option<[i32; 2]> {
    header(rom, map).map(|h| [h.sizes[0] * 32, h.sizes[1] * 32])
}

fn read_doors(rom: &[u8], map: i32) -> Vec<Door> {
    let mut out = Vec::new();
    let Some(header) = header(rom, map) else { return out };
    for start in header.doors {
        for at in (start..).step_by(10).take_while(|&at| rom.u16(at) != 0xffff) {
            if out.len() >= 64 {
                break;
            }
            let (x, y, shape, to) = (rom.u8(at), rom.u8(at + 1) + 1, rom.u16(at + 2), rom.u16(at + 4));
            let edge = find(EDGES, shape).unwrap_or("");
            let [w, h] = find(BOXES, shape).unwrap_or([1, 1]);
            // Map 19, the academy, still has the developers' test doors to other planets behind its walls.
            if map == 19 && matches!(to, 0 | 1 | 2 | 256) {
                continue;
            }
            let (px, py, blocks) = match edge {
                "" => (Some(x * BLOCK + w * BLOCK / 2), Some(y * BLOCK + h * BLOCK / 2), [x, y, w, h]),
                "left" | "right" => (Some(x * BLOCK), None, [x, 0, 1, 256]),
                _ => (None, Some(y * BLOCK), [0, y, 256, 1]),
            };
            out.push(Door { x: px, y: py, edge, blocks, to, arrive: [rom.u8(at + 6), rom.u8(at + 7) + 1] });
        }
    }
    out
}

/// The floor of a map in blocks: for each the number of the part it belongs to that can be walked without a door, or 0.
struct Plan {
    width: i32,
    height: i32,
    part: Vec<u16>,
}

impl Plan {
    fn at(&self, x: i32, y: i32) -> u16 {
        let inside = x >= 0 && y >= 0 && x < self.width && y < self.height;
        if inside { self.part[(y * self.width + x) as usize] } else { 0 }
    }

    /// The part at a block, or beside it: a door stands in the wall.
    fn near(&self, [x, y]: [i32; 2]) -> u16 {
        let around = [(0, 0), (0, 1), (1, 0), (-1, 0), (0, -1)];
        around.iter().map(|(dx, dy)| self.at(x + dx, y + dy)).find(|&part| part > 0).unwrap_or(0)
    }

    fn touches(&self, [x, y, w, h]: [i32; 4], part: u16) -> bool {
        (y..(y + h).min(self.height)).any(|y| (x..(x + w).min(self.width)).any(|x| self.at(x, y) == part))
    }
}

fn read_plan(rom: &[u8], map: i32) -> Option<Plan> {
    let header = header(rom, map).filter(|h| h.walls > 0)?;
    let layout = unpack::kosinski(rom, header.walls)?;
    let mut chunks = Vec::new();
    for &from in &header.chunks {
        chunks.extend(unpack::kosinski(rom, from)?);
    }
    if chunks.len() > 0x2000 {
        return None;
    }
    let [columns, rows] = if header.walls_on_back { [header.sizes[2], header.sizes[3]] } else { [header.sizes[0], header.sizes[1]] };
    let (width, height) = (columns * 2, rows * 2);
    let closed: Vec<bool> = (0..width * height)
        .map(|i| {
            let (x, y) = (i % width, i / width);
            let chunk = layout.u8((y / 2 * columns + x / 2) as usize) * 32 + (y & 1) * 16 + (x & 1) * 4;
            let bit = |at: i32| i32::from(chunks.u16((chunk + at) as usize) as u32 & COLLISION != 0);
            is_closed(bit(0) | bit(2) << 1 | bit(8) << 2 | bit(10) << 3)
        })
        .collect();
    let mut part = vec![0; closed.len()];
    let mut parts = 0;
    for i in 0..closed.len() {
        if closed[i] || part[i] > 0 {
            continue;
        }
        parts += 1;
        let from = [i as i32 % width, i as i32 / width];
        for (to, _) in part.iter_mut().zip(reachable(&closed, width, height, from).unwrap_or_default()).filter(|(_, r)| *r) {
            *to = parts;
        }
    }
    Some(Plan { width, height, part })
}

/// Where a door leads now.
fn leads_to(ram: &[u8], from: i32, door: &Door) -> (i32, [i32; 2]) {
    let after = |flag| story_flag(ram, flag);
    match (door.to, from) {
        (130, 0) if after(ZIO_BEATEN) => (215, [32, 35]),
        (352, 1) if after(DEZOLIS_SAVED) => (357, [30, 35]),
        (29, _) if after(REUNION) => (30, door.arrive),
        (333, _) if after(DARK_FORCE_3) => (335, door.arrive),
        (333, _) if after(DEZOLIS_SAVED) => (334, door.arrive),
        (to, _) => (to, door.arrive),
    }
}

/// Some are on the open field only once the story has put them there.
fn is_there(ram: &[u8], door: &Door) -> bool {
    find(APPEARS, door.to).is_none_or(|flag| story_flag(ram, flag))
}

/// How far walls are heeded on the way to a goal.
#[derive(Clone, Copy, PartialEq)]
enum Walls {
    All,
    Here,
    None,
}

/// A way out with its short name.
#[derive(Clone, Debug, PartialEq)]
pub struct Label {
    pub x: f64,
    pub y: f64,
    pub label: String,
    /// The one to take for the goal.
    pub goal: Option<bool>,
}
say::fields!(Label { x, y, label, goal });

/// The doors and floors of the maps read so far.
#[derive(Default)]
pub struct Doors {
    doors: HashMap<i32, Rc<Vec<Door>>>,
    plans: HashMap<i32, Option<Rc<Plan>>>,
    /// The last door searched for, with what it depends on: the map, the part of its floor, the goal and the story.
    way: Option<((i32, u16, usize, StoryFlags), Option<Door>)>,
}

impl Doors {
    fn of(&mut self, rom: &[u8], map: i32) -> Rc<Vec<Door>> {
        self.doors.entry(map).or_insert_with(|| Rc::new(read_doors(rom, map))).clone()
    }

    fn plan(&mut self, rom: &[u8], map: i32) -> Option<Rc<Plan>> {
        self.plans.entry(map).or_insert_with(|| read_plan(rom, map).map(Rc::new)).clone()
    }

    /// The first door of the shortest way to one of some maps.
    fn first_door(&mut self, rom: &[u8], ram: &[u8], map: i32, block: [i32; 2], targets: &[i32], walls: Walls) -> Option<Door> {
        let mut queue = VecDeque::from([(map, block, None::<Door>)]);
        let mut seen = HashSet::new();
        for step in 0..2000 {
            let (here, at, first) = queue.pop_front()?;
            let heed = here > 1 && (walls == Walls::All || walls == Walls::Here && step == 0);
            let plan = if heed { self.plan(rom, here) } else { None };
            let part = plan.as_ref().map_or(0, |p| p.near(at));
            if !seen.insert((here, if walls == Walls::All { part } else { 0 })) {
                continue;
            }
            for door in self.of(rom, here).iter().filter(|d| is_there(ram, d)) {
                if plan.as_ref().is_some_and(|p| part > 0 && !p.touches(door.blocks, part)) {
                    continue;
                }
                let first = first.clone().unwrap_or_else(|| door.clone());
                let (to, arrive) = leads_to(ram, here, door);
                if targets.contains(&to) {
                    return Some(first);
                }
                queue.push_back((to, arrive, Some(first)));
            }
        }
        None
    }

    /// The planet a map is on, by the number of its open field.
    fn field(&mut self, rom: &[u8], map: i32) -> Option<usize> {
        let mut queue = vec![map];
        let mut at = 0;
        while let Some(&map) = queue.get(at) {
            if map <= 2 {
                return Some(map as usize);
            }
            for door in self.of(rom, map).iter() {
                if !queue.contains(&door.to) {
                    queue.push(door.to);
                }
            }
            at += 1;
        }
        None
    }

    fn search(&mut self, rom: &[u8], ram: &[u8], map: i32, block: [i32; 2], goal: usize) -> Option<Door> {
        let mut targets = GOAL_MAPS.get(goal).map_or(Vec::new(), |t| t.to_vec());
        if goal == TOWERS_GOAL {
            targets = TOWERS.iter().filter(|t| !story_flag(ram, t.1)).map(|t| t.0).collect();
            if targets.is_empty() {
                targets.push(LE_ROOF);
            }
        }
        if targets.is_empty() || targets.contains(&map) {
            return None;
        }
        let all = [Walls::All, Walls::Here, Walls::None];
        if let Some(way) = all.into_iter().find_map(|walls| self.first_door(rom, ram, map, block, &targets, walls)) {
            return Some(way);
        }
        // The goal is on another planet: to the ship.
        let own = self.field(rom, map);
        let port = *SPACEPORTS.get(own?)?;
        if self.field(rom, targets[0]) == own || map == port {
            return None;
        }
        self.first_door(rom, ram, map, block, &[port], Walls::All)
    }

    fn way(&mut self, rom: &[u8], ram: &[u8], map: i32, plan: Option<&Plan>, goal: usize) -> Option<Door> {
        let block = leader(ram).map(|at| at.div_euclid(BLOCK));
        let of = (map, plan.map_or(0, |p| p.near(block)), goal, story_flags(ram));
        if self.way.as_ref().is_none_or(|(last, _)| *last != of) {
            self.way = Some((of, self.search(rom, ram, map, block, goal)));
        }
        self.way.as_ref()?.1.clone()
    }

    /// The ways out of a map of this size with their names, the one for the goal marked.
    pub fn labels(&mut self, rom: &[u8], ram: &[u8], map: i32, size: [i32; 2], goal: Option<usize>) -> Vec<Label> {
        let doors = self.of(rom, map);
        let doors: Vec<&Door> = doors.iter().filter(|d| is_there(ram, d)).collect();
        if doors.is_empty() {
            return Vec::new();
        }
        let plan = self.plan(rom, map);
        let way = goal.and_then(|goal| self.way(rom, ram, map, plan.as_deref(), goal));
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        for d in doors {
            let is_way = way.as_ref().is_some_and(|w| w.to == d.to && w.blocks[..2] == d.blocks[..2]);
            let label = name(map, d.to);
            if !is_way && (label.is_none() || seen.contains(&d.to)) {
                continue;
            }
            seen.insert(d.to);
            let [x, y] = place(d, plan.as_deref(), size);
            out.push(Label { x, y, label: label.unwrap_or_default(), goal: is_way.then_some(true) });
        }
        out
    }
}

/// Where a door is shown: its spot, or the middle of the widest open piece of its edge.
fn place(door: &Door, plan: Option<&Plan>, size: [i32; 2]) -> [f64; 2] {
    let clamp = |at: f64, long: i32| at.min(f64::from(long - BLOCK)).max(f64::from(BLOCK));
    let [width, height] = size;
    if door.edge.is_empty() {
        return [clamp(door.x.unwrap_or(0).into(), width), clamp(door.y.unwrap_or(0).into(), height)];
    }
    let across = matches!(door.edge, "top" | "bottom");
    let (long, deep) = if across { (width, height) } else { (height, width) };
    let mut line = if matches!(door.edge, "top" | "left") { 0 } else { deep / BLOCK - 1 };
    let mut middle = f64::from(long) / 2.0;
    if let Some(plan) = plan {
        let (count, lines) = if across { (plan.width, plan.height) } else { (plan.height, plan.width) };
        line = line.clamp(0, lines - 1);
        let open: Vec<bool> = (0..count).map(|i| if across { plan.at(i, line) > 0 } else { plan.at(line, i) > 0 }).collect();
        let (mut at, mut most) = (0, 0);
        for run in open.chunk_by(|a, b| a == b) {
            if run[0] && run.len() > most {
                most = run.len();
                middle = (at as f64 + most as f64 / 2.0) * f64::from(BLOCK);
            }
            at += run.len();
        }
    }
    let edge = (f64::from(line) + 0.5) * f64::from(BLOCK);
    if across { [clamp(middle, width), clamp(edge, height)] } else { [clamp(edge, width), clamp(middle, height)] }
}

pub fn map_name(map: i32) -> Option<&'static str> {
    PLACES.get(map as usize).copied().filter(|name| !name.is_empty())
}

/// "B2" or "3F" at the end of a name.
fn floor(name: &str) -> Option<&str> {
    let word = name.rsplit([' ', ',']).next()?;
    let b = word.as_bytes();
    let is_floor = b.len() == 2 && (b[0] == b'B' && b[1].is_ascii_digit() || b[0].is_ascii_digit() && b[1] == b'F');
    is_floor.then_some(word)
}

/// The short name of a way out, seen from a map; none for an ordinary house.
fn name(here: i32, to: i32) -> Option<String> {
    if to <= 2 {
        return Some("Exit".into());
    }
    let (own, there) = (map_name(here).unwrap_or(""), map_name(to)?);
    let own_words: Vec<&str> = own.split(' ').collect();
    let mut words: Vec<&str> = there.split(' ').collect();
    let up = floor(there);
    let back = own_words.contains(words.last()?) && words.contains(&own_words[0]) && words.len() > 1 && up.is_none();
    if own.starts_with(there) || back {
        return Some("Exit".into());
    }
    if let Some(up) = up {
        let house = floor(own).map_or(own, |f| own.strip_suffix(f).unwrap_or(own)).trim();
        if there.starts_with(house) {
            return Some(up.into());
        }
    }
    while words.len() > 1 && own_words.contains(&words[0]) {
        words.remove(0);
    }
    let rest = words.join(" ");
    let numbered = |w: &[&str]| w.last() == Some(&"House") || w.len() > 1 && w[w.len() - 2] == "House" && w[w.len() - 1].parse::<u32>().is_ok();
    if words[0] == "House" || words.len() > 1 && numbered(&words) || rest == own {
        return None;
    }
    Some(match &rest[..] {
        "Item Shop" => "Items".into(),
        "Weapon Shop" => "Weapons".into(),
        _ => rest,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_way_changes_with_the_story() {
        let door = |x, to| Door { x: Some(x), y: Some(40), edge: "", blocks: [x / BLOCK, 2, 1, 1], to, arrive: [0, 0] };
        let of = |doors: &[Door]| Rc::new(doors.to_vec());
        let mut doors = Doors {
            doors: HashMap::from([(10, of(&[door(40, 246), door(72, 251)])), (246, of(&[])), (251, of(&[]))]),
            plans: HashMap::from([(10, None), (246, None), (251, None)]),
            way: None,
        };
        let mut ram = vec![0; 0x10000];
        let mut to = |ram: &[u8]| {
            let all = doors.labels(&[], ram, 10, [320, 224], Some(TOWERS_GOAL));
            all.iter().find(|l| l.goal == Some(true)).map(|l| l.x)
        };
        assert_eq!(to(&ram), Some(40.0));
        // The guardian of the first tower is beaten: flag $E5.
        ram[0xf11c] |= 0x04;
        assert_eq!(to(&ram), Some(72.0));
    }
}
