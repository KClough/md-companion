// SPDX-License-Identifier: GPL-3.0-only
//! Holds spoilers. The place Nigel is in, a town, a cave or the whole island, with its rooms joined into one map.

use crate::world::{area_of, chest_open, flag, Floor, Kind, Way, World, CHEST, INSET, ROOMS, WALL};
use std::collections::{HashMap, HashSet, VecDeque};
use std::rc::Rc;

/// Where a room's corner lies, in cells.
#[derive(Clone, Copy)]
struct Corner {
    x: i32,
    y: i32,
    sheet: usize,
}

/// One end of a door between rooms that do not lie side by side on the map: the same number stands at both ends.
struct End {
    room: i32,
    x: i32,
    y: i32,
    n: i32,
}

/// A place laid out flat, with no two rooms over each other.
struct Layout {
    /// In the order they were laid.
    at: Vec<(i32, Corner)>,
    links: Vec<End>,
    /// Cells of the game to a cell of the map, each way.
    step: i32,
}

/// Cells between two sheets.
const GAP: i32 = 4;
/// Cells two rooms may share: a wall drawn twice, a corner.
const SHARED_CELLS: i32 = 10;
/// A place with more cells is told by every second one.
const LARGE: usize = 40_000;

struct Sheet {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

impl Layout {
    /// Doors join two cells, so the rooms of a floor lie in one frame. Rooms above others fall on them there: those start
    /// a sheet of their own, and the sheets are put side by side.
    fn new(w: &World, name: &str) -> Layout {
        let rooms: Vec<i32> = (0..ROOMS).filter(|&r| area_of(r) == Some(name) && w.base(r) == r).collect();
        let doors = |room: i32| -> Vec<Way> { w.all_ways(room).filter(|d| d.kind == Kind::Door).copied().collect() };
        let joined: Vec<i32> = rooms.iter().copied().filter(|&r| !doors(r).is_empty()).collect();
        let seeds = if joined.is_empty() { &rooms } else { &joined };
        let mut places: HashMap<i32, Corner> = HashMap::new();
        let mut order = Vec::new();
        let mut sheets: Vec<Sheet> = Vec::new();
        for &first in seeds {
            if places.contains_key(&first) {
                continue;
            }
            let sheet = sheets.len();
            let mut taken: HashSet<(i32, i32)> = HashSet::new();
            let mut own = Sheet { left: i32::MAX, top: i32::MAX, right: i32::MIN, bottom: i32::MIN };
            let mut put = |places: &mut HashMap<i32, Corner>, room: i32, x: i32, y: i32| {
                let Some(f) = w.floor(room) else { return false };
                let cells = (0..).zip(&f.cells).filter(|(_, c)| *c & WALL == 0);
                let mine: Vec<_> = cells.map(|(k, _)| (x + k % f.cols, y + k / f.cols)).collect();
                if mine.iter().filter(|c| taken.contains(c)).count() as i32 > SHARED_CELLS {
                    return false;
                }
                taken.extend(mine);
                places.insert(room, Corner { x, y, sheet });
                order.push(room);
                (own.left, own.top) = (own.left.min(x), own.top.min(y));
                (own.right, own.bottom) = (own.right.max(x + f.cols), own.bottom.max(y + f.rows));
                true
            };
            if !put(&mut places, first, 0, 0) {
                continue;
            }
            let mut queue = VecDeque::from([first]);
            while let Some(room) = queue.pop_front() {
                let here = places[&room];
                for d in doors(room) {
                    let to = w.base(d.to);
                    if area_of(to) != Some(name) || to >= ROOMS || places.contains_key(&to) {
                        continue;
                    }
                    if put(&mut places, to, here.x + d.x - d.tx, here.y + d.y - d.ty) {
                        queue.push_back(to);
                    }
                }
            }
            sheets.push(own);
        }
        // The sheets in rows, the first ones first, about as wide as high all together.
        let area: i32 = sheets.iter().map(|b| (b.right - b.left + GAP) * (b.bottom - b.top + GAP)).sum();
        let widest = sheets.iter().map(|b| b.right - b.left).max().unwrap_or(0);
        let width = (f64::from(area).sqrt() * 1.1).max(f64::from(widest));
        let (mut x, mut y, mut tall) = (0, 0, 0);
        let mut corners = Vec::new();
        for b in &sheets {
            let wide = b.right - b.left;
            if x > 0 && f64::from(x + wide) > width {
                y += tall + GAP;
                (x, tall) = (0, 0);
            }
            corners.push((x - b.left, y - b.top));
            x += wide + GAP;
            tall = tall.max(b.bottom - b.top);
        }
        for p in places.values_mut() {
            p.x += corners[p.sheet].0;
            p.y += corners[p.sheet].1;
        }
        let mut links: Vec<End> = Vec::new();
        let mut count = 0;
        for &room in &order {
            for d in doors(room) {
                let to = w.base(d.to);
                let (a, Some(b)) = (places[&room], places.get(&to)) else { continue };
                if to < room {
                    continue;
                }
                let apart = (a.x + d.x - (b.x + d.tx)).abs() + (a.y + d.y - (b.y + d.ty)).abs();
                if apart <= 4 || links.iter().any(|l| l.room == room && (l.x - d.x).abs() + (l.y - d.y).abs() < 3) {
                    continue;
                }
                count += 1;
                links.push(End { room, x: d.x, y: d.y, n: count });
                links.push(End { room: to, x: d.tx, y: d.ty, n: count });
            }
        }
        let cells: usize = order.iter().filter_map(|&r| w.floor(r)).map(|f| f.cells.len()).sum();
        let at = order.iter().map(|&r| (r, places[&r])).collect();
        Layout { at, links, step: if cells > LARGE { 2 } else { 1 } }
    }

    fn corner(&self, room: i32) -> Option<Corner> {
        self.at.iter().find(|(r, _)| *r == room).map(|(_, p)| *p)
    }

    /// Where a cell of a room is on the map.
    fn place(&self, room: i32, x: f64, y: f64) -> Option<Spot> {
        let p = self.corner(room)?;
        Some(Spot { x: f64::from(p.x - INSET) + x, y: f64::from(p.y - INSET) + y })
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Spot {
    pub x: f64,
    pub y: f64,
}
say::fields!(Spot { x, y });

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum MarkKind {
    Chest,
    Opened,
    Key,
    Switch,
    Lock,
    Save,
    Life,
}

impl MarkKind {
    fn name(self) -> &'static str {
        match self {
            MarkKind::Chest => "chest",
            MarkKind::Opened => "opened",
            MarkKind::Key => "key",
            MarkKind::Switch => "switch",
            MarkKind::Lock => "lock",
            MarkKind::Save => "save",
            MarkKind::Life => "life",
        }
    }
}

impl say::Say for MarkKind {
    fn say(&self, at: &str, out: &mut String) {
        self.name().say(at, out);
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Mark {
    pub kind: MarkKind,
    pub x: f64,
    pub y: f64,
}
say::fields!(Mark { kind, x, y });

pub struct RoomShape {
    pub x: i32,
    pub y: i32,
    pub here: bool,
    /// Each row as runs: a level ("." for none) and a letter for the run's length, counted from "0".
    pub rows: Rc<Vec<String>>,
}
say::fields!(RoomShape { x, y, here, rows });

pub struct Exit {
    pub x: f64,
    pub y: f64,
    /// It leads into a room not seen yet; any other leads out of this place.
    pub fresh: bool,
}
say::fields!(Exit { x, y, fresh });

pub struct Link {
    pub x: f64,
    pub y: f64,
    pub n: i32,
}
say::fields!(Link { x, y, n });

pub struct Path {
    pub from: [f64; 2],
    pub to: [f64; 2],
}
say::fields!(Path { from, to });

/// The place Nigel is in, all in cells of one plane.
pub struct AreaView {
    pub name: &'static str,
    /// Rooms seen, and all there are.
    pub seen: i32,
    pub total: i32,
    /// Cells a letter of `rows` stands for, each way.
    pub step: i32,
    /// The rooms seen.
    pub rooms: Vec<RoomShape>,
    pub nigel: Spot,
    pub ways: Vec<Exit>,
    pub links: Vec<Link>,
    pub marks: Vec<Mark>,
    /// The way on, a line for each room.
    pub path: Vec<Path>,
}
say::fields!(AreaView { name, seen, total, step, rooms, nigel, ways, links, marks, path });

/// A room gone through: from where one comes in to the door out of it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hop {
    pub room: i32,
    pub from: [i32; 2],
    pub to: [i32; 2],
}
say::fields!(Hop { room, from, to });

fn runs_of(f: &Floor, step: i32) -> Vec<String> {
    let level = |i: i32, j: i32| {
        let cells = (j..f.rows.min(j + step)).flat_map(|b| (i..f.cols.min(i + step)).map(move |a| (b * f.cols + a) as usize));
        let open = cells.map(|k| f.cells[k]).filter(|c| c & WALL == 0);
        open.map(|c| u32::from(c >> 8 & 15)).max()
    };
    let row = |j: i32| {
        let mut runs: Vec<(char, u8)> = Vec::new();
        for i in (0..f.cols).step_by(step as usize) {
            let at = level(i, j).map_or('.', |l| char::from_digit(l, 16).unwrap_or('.'));
            match runs.last_mut() {
                Some((last, length)) if *last == at => *length += 1,
                _ => runs.push((at, 1)),
            }
        }
        if runs.last().is_some_and(|r| r.0 == '.') {
            runs.pop();
        }
        runs.into_iter().flat_map(|(at, length)| [at, char::from(48 + length)]).collect()
    };
    (0..f.rows).step_by(step as usize).map(row).collect()
}

const PRIEST: i32 = 0x10;
const SWITCHES: [i32; 2] = [0x54, 0x55];
/// A key, as a chest holds it.
pub const KEY: i32 = 50;

/// Reads the map of a place. The layouts and the rooms' shapes are worked out once each.
#[derive(Default)]
pub struct AreaReader {
    layouts: HashMap<&'static str, Layout>,
    shapes: HashMap<i32, Rc<Vec<String>>>,
}

impl AreaReader {
    /// `marks`: chests, keys, switches and locks too. `life`: rooms and cells of Life Stocks to be shown.
    pub fn read(&mut self, w: &World, ram: &[u8], room: i32, at: [i32; 2], marks: bool, life: &[(i32, Spot)], path: &[Hop]) -> Option<AreaView> {
        let here = w.base(room);
        let name = area_of(here)?;
        let layout = self.layouts.entry(name).or_insert_with(|| Layout::new(w, name));
        let nigel = layout.place(here, f64::from(at[0]), f64::from(at[1]))?;
        let step = layout.step;
        let known: Vec<(i32, Corner)> = layout.at.iter().filter(|(r, _)| *r == here || w.seen(ram, *r)).copied().collect();
        let in_sight = |room: i32| known.iter().any(|(r, _)| *r == room);
        let place = |room: i32, x: i32, y: i32| layout.place(room, f64::from(x), f64::from(y));
        let links = layout.links.iter().filter(|l| in_sight(l.room));
        let links = links.filter_map(|l| place(l.room, l.x, l.y).map(|p| Link { x: p.x, y: p.y, n: l.n })).collect();
        let mut out = AreaView {
            name,
            seen: known.len() as i32,
            total: layout.at.len() as i32,
            step,
            rooms: Vec::new(),
            nigel,
            ways: Vec::new(),
            links,
            marks: Vec::new(),
            path: Vec::new(),
        };
        for &(r, p) in &known {
            let shape = self.shapes.entry(r).or_insert_with(|| Rc::new(w.floor(r).map(|f| runs_of(&f, step)).unwrap_or_default()));
            out.rooms.push(RoomShape { x: p.x, y: p.y, here: r == here, rows: shape.clone() });
            let live = w.now(ram, r);
            for d in w.ways_of(live).filter(|d| d.kind == Kind::Door) {
                let to = w.base(d.to);
                let Some(at) = place(r, d.x, d.y) else { continue };
                let near = |x: f64, y: f64| (x - at.x).abs() + (y - at.y).abs() < 3.0;
                let fresh = !w.seen(ram, to);
                if (fresh || layout.corner(to).is_none()) && !out.ways.iter().any(|o| near(o.x, o.y)) {
                    out.ways.push(Exit { x: at.x, y: at.y, fresh });
                }
                if marks
                    && w.lock_of(live, d).is_some_and(|lock| !flag(ram, lock))
                    && !out.marks.iter().any(|m| m.kind == MarkKind::Lock && near(m.x, m.y))
                {
                    out.marks.push(Mark { kind: MarkKind::Lock, x: at.x, y: at.y });
                }
            }
            for t in w.things(live).iter().filter(|_| marks) {
                let kind = match t.kind {
                    CHEST if chest_open(ram, t.chest) => MarkKind::Opened,
                    CHEST if w.in_chest(t.chest) == KEY => MarkKind::Key,
                    CHEST => MarkKind::Chest,
                    PRIEST => MarkKind::Save,
                    k if SWITCHES.contains(&k) => MarkKind::Switch,
                    _ => continue,
                };
                if let Some(at) = layout.place(r, t.x, t.y) {
                    out.marks.push(Mark { kind, x: at.x, y: at.y });
                }
            }
        }
        for (room, spot) in life.iter().filter(|s| in_sight(s.0)) {
            if let Some(at) = layout.place(*room, spot.x, spot.y) {
                out.marks.push(Mark { kind: MarkKind::Life, x: at.x, y: at.y });
            }
        }
        for hop in path {
            if let (Some(a), Some(b)) = (place(hop.room, hop.from[0], hop.from[1]), place(hop.room, hop.to[0], hop.to[1])) {
                out.path.push(Path { from: [a.x, a.y], to: [b.x, b.y] });
            }
        }
        Some(out)
    }
}
