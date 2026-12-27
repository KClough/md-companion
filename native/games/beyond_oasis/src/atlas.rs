// SPDX-License-Identifier: GPL-3.0-only
//! The rooms of the island and its dungeons, joined to a map, and the ways through them.

use crate::places::{AREAS, DOORS, SAME};
use crate::rooms::{Ground, Rooms, Thing};
use crate::status::{Spot, FIRST_KEY, KEYS};
use mdpages::say::{self, Say};
use shared::Bytes;
use std::collections::{HashMap, HashSet, VecDeque};
use std::rc::Rc;

/// A room in its place on the map of its area, in cells.
#[derive(Clone, Copy)]
pub struct Place {
    pub room: i32,
    pub area: &'static str,
    x: i32,
    y: i32,
    /// The used part of its ground: left, top, right, bottom.
    part: [i32; 4],
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Door {
    pub from: i32,
    pub to: i32,
    /// Where it is in its room, and where one comes out in the other.
    pub at: [i32; 2],
    pub out: [i32; 2],
    /// One crouches to go through.
    pub duck: bool,
    /// A hole one falls through.
    pub fall: bool,
}

/// A chest, and the four kinds of door that open with a key, in the keys' order.
pub const CHEST: i32 = 0x3c;
const LOCKS: [i32; 4] = [0x5a, 0x5c, 0x5e, 0x60];

/// What stands on the map. Spirits are called at the last four.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Sign {
    Chest,
    Opened,
    Key,
    Gem,
    Lock,
    Shut,
    Switch,
    Water,
    Fire,
    Mirror,
    Plant,
}

impl Say for Sign {
    fn say(&self, at: &str, out: &mut String) {
        format!("{self:?}").to_lowercase().say(at, out);
    }
}

pub fn is_gem(item: i32) -> bool {
    (0x12..=0x15).contains(&item)
}

fn sign_of(ram: &[u8], t: &Thing) -> Option<Sign> {
    let done = t.is_done(ram);
    match t.kind {
        CHEST if done => Some(Sign::Opened),
        CHEST if (FIRST_KEY..FIRST_KEY + 4).contains(&t.item) => Some(Sign::Key),
        CHEST if is_gem(t.item) => Some(Sign::Gem),
        CHEST => Some(Sign::Chest),
        kind if LOCKS.contains(&kind) => (!done).then_some(Sign::Lock),
        0x62 | 0x64 | 0x66 => (!done).then_some(Sign::Shut),
        0x40 | 0x42 => Some(Sign::Switch),
        0x4e | 0xb2 => Some(Sign::Water),
        0x44 | 0x4c => Some(Sign::Fire),
        0x4a | 0x7a => Some(Sign::Mirror),
        0x78 => Some(Sign::Plant),
        _ => None,
    }
}

#[derive(Clone)]
pub struct AreaRoom {
    pub room: i32,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub here: bool,
    /// The ground from its left edge, row by row; none while it was not seen. Each run is a digit for the kind (nothing,
    /// floor, a thing, water, a wall, a drop) and a character for its length, counted from `0`.
    pub rows: Option<Rc<Vec<String>>>,
}
say::fields!(AreaRoom { room, x, y, w, h, here, rows });

#[derive(Clone)]
pub struct AreaView {
    pub name: &'static str,
    pub seen: usize,
    pub total: usize,
    pub rooms: Vec<AreaRoom>,
    pub ali: Option<Spot>,
    /// Doors of seen rooms that lead to a room not seen yet, and those that leave this map.
    pub ways: Vec<Exit>,
    /// The two ends of a door between rooms that do not touch here, under one number.
    pub links: Vec<Link>,
    pub signs: Vec<Mark>,
    /// The way to the next goal, from point to point.
    pub path: Vec<Hop>,
}
say::fields!(AreaView { name, seen, total, rooms, ali, ways, links, signs, path });

#[derive(Clone)]
pub struct Exit {
    pub x: f64,
    pub y: f64,
    pub out: bool,
}
say::fields!(Exit { x, y, out });

#[derive(Clone)]
pub struct Link {
    pub x: f64,
    pub y: f64,
    pub n: usize,
}
say::fields!(Link { x, y, n });

#[derive(Clone, PartialEq)]
pub struct Mark {
    pub kind: Sign,
    pub x: f64,
    pub y: f64,
}
say::fields!(Mark { kind, x, y });

#[derive(Clone)]
pub struct Hop {
    pub from: [f64; 2],
    pub to: [f64; 2],
}
say::fields!(Hop { from, to });

/// The longest run of a row.
const RUN: usize = 60;

fn ground_rows(g: &Ground, [left, top, right, bottom]: [i32; 4]) -> Vec<String> {
    let rows = g.cells.chunks_exact(g.width).take(bottom as usize).skip(top as usize);
    let kind = |cell: &u8| if *cell >= 0x80 { b'5' } else { b'0' + crate::status::ground_kind(*cell) };
    let row = |row: &[u8]| {
        let kinds: Vec<u8> = row[..g.width.min(right as usize)].iter().skip(left as usize).map(kind).collect();
        let runs = kinds.chunk_by(|a, b| a == b).flat_map(|run| run.chunks(RUN));
        runs.flat_map(|run| [char::from(run[0]), char::from(b'0' + run.len() as u8)]).collect()
    };
    rows.map(row).collect()
}

/// A way from room to room.
#[derive(Clone, Default)]
pub struct Way {
    pub doors: Vec<Door>,
    /// A locked door on it for which no key is held: the key, and the room it stands in.
    pub lock: Option<(i32, i32)>,
}

/// The shortest ways from one room to all others.
pub struct Ways {
    from: i32,
    came: HashMap<i32, Door>,
}

pub struct Atlas {
    pub places: Vec<Place>,
    by_room: HashMap<i32, usize>,
    /// Of each place, by its number in `places`.
    doors: Vec<Vec<Door>>,
    things: Vec<Vec<Thing>>,
    rooms: Rooms,
    /// The grounds unpacked so far.
    drawn: HashMap<i32, Option<Rc<Vec<String>>>>,
}

/// The one number of a room that has two.
pub fn room_id(room: i32) -> i32 {
    SAME.iter().find(|same| same.0 == room).map_or(room, |same| same.1)
}

/// `at` within the used part of a room, on the map of its area.
fn on_map(p: &Place, at: [f64; 2]) -> [f64; 2] {
    let [left, top, right, bottom] = p.part.map(f64::from);
    [f64::from(p.x) + at[0].min(right).max(left), f64::from(p.y) + at[1].min(bottom).max(top)]
}

fn whole(at: [i32; 2]) -> [f64; 2] {
    at.map(f64::from)
}

fn read_places() -> Vec<Place> {
    let place = |area: &'static str, line: &str| {
        let (room, rest) = line.split_once(':')?;
        let numbers: Vec<i32> = rest.split(',').filter_map(|n| n.parse().ok()).collect();
        let [x, y, part @ ..] = &numbers[..] else { return None };
        Some(Place { room: i32::from_str_radix(room, 16).ok()?, area, x: *x, y: *y, part: part.try_into().ok()? })
    };
    AREAS.iter().flat_map(|&(area, rooms)| rooms.split_whitespace().filter_map(move |line| place(area, line))).collect()
}

fn read_door(line: &str) -> Option<Door> {
    let (rooms, rest) = line.split_once(':')?;
    let (from, to) = rooms.split_once('>')?;
    let numbers = rest.trim_end_matches(['d', 'f']);
    let more = &rest[numbers.len()..];
    let [x, y, tx, ty] = numbers.split(',').map(|n| n.parse().ok()).collect::<Option<Vec<i32>>>()?.try_into().ok()?;
    let room = |text| i32::from_str_radix(text, 16).ok();
    Some(Door { from: room(from)?, to: room(to)?, at: [x, y], out: [tx, ty], duck: more.contains('d'), fall: more.contains('f') })
}

impl Atlas {
    pub fn read(rom: &[u8]) -> Option<Atlas> {
        let rooms = Rooms::find(rom)?;
        let places = read_places();
        let by_room: HashMap<i32, usize> = places.iter().enumerate().map(|(i, p)| (p.room, i)).collect();
        let mut doors = vec![Vec::new(); places.len()];
        for door in DOORS.split_whitespace().filter_map(read_door) {
            if let Some(&i) = by_room.get(&door.from) {
                doors[i].push(door);
            }
        }
        let things = places.iter().map(|p| rooms.things(rom, p.room)).collect();
        Some(Atlas { places, by_room, doors, things, rooms, drawn: HashMap::new() })
    }

    pub fn place(&self, room: i32) -> Option<&Place> {
        self.by_room.get(&room).map(|&i| &self.places[i])
    }

    pub fn area_of(&self, room: i32) -> Option<&'static str> {
        self.place(room).map(|p| p.area)
    }

    fn doors(&self, room: i32) -> &[Door] {
        self.by_room.get(&room).map_or(&[], |&i| &self.doors[i])
    }

    pub fn things(&self, room: i32) -> &[Thing] {
        self.by_room.get(&room).map_or(&[], |&i| &self.things[i])
    }

    /// The key a door needs that is locked, while none is held.
    fn lock(&self, ram: &[u8], d: &Door) -> Option<i32> {
        let near = |t: &Thing| {
            let away = |place: i32, door: i32| (f64::from(place) / 8.0 - f64::from(door)).abs();
            away(t.x, d.at[0]) <= 5.0 && away(t.y, d.at[1]) <= 8.0
        };
        let which = |t: &Thing| LOCKS.iter().position(|&kind| kind == t.kind).filter(|_| !t.is_done(ram) && near(t));
        let key = self.things(d.from).iter().find_map(which)? as i32;
        (ram.u8(KEYS + key) == 0).then_some(FIRST_KEY + key)
    }

    /// The ways with the fewest rooms; a locked door without its key counts as a detour of six, and a fall as two.
    pub fn ways(&self, ram: &[u8], from: i32) -> Ways {
        let mut cost = HashMap::from([(from, 0)]);
        let mut came = HashMap::new();
        let mut open = vec![from];
        while let Some(next) = (0..open.len()).min_by_key(|&i| cost[&open[i]]) {
            let room = open.remove(next);
            for d in self.doors(room) {
                let sum = cost[&room] + 1 + if self.lock(ram, d).is_some() { 6 } else { 0 } + if d.fall { 2 } else { 0 };
                if cost.get(&d.to).is_none_or(|&was| sum < was) {
                    cost.insert(d.to, sum);
                    came.insert(d.to, *d);
                    if !open.contains(&d.to) {
                        open.push(d.to);
                    }
                }
            }
        }
        Ways { from, came }
    }

    pub fn way(&self, ram: &[u8], ways: &Ways, to: i32) -> Option<Way> {
        let mut doors = Vec::new();
        let mut room = to;
        while room != ways.from {
            let door = *ways.came.get(&room)?;
            doors.push(door);
            room = door.from;
        }
        doors.reverse();
        let lock = doors.iter().find_map(|d| Some((self.lock(ram, d)?, d.from)));
        Some(Way { doors, lock })
    }

    /// The nearest room, by the number of doors, with an unopened chest that holds this item.
    pub fn nearest_chest(&self, ram: &[u8], from: i32, item: i32) -> Option<i32> {
        let mut seen = HashSet::from([from]);
        let mut todo = VecDeque::from([from]);
        while let Some(room) = todo.pop_front() {
            if self.things(room).iter().any(|t| t.kind == CHEST && t.item == item && !t.is_done(ram)) {
                return Some(room);
            }
            todo.extend(self.doors(room).iter().map(|d| d.to).filter(|&to| seen.insert(to)));
        }
        None
    }

    /// The area a room lies in. `ali` is the place in the room; `signs`: with what is in the rooms seen.
    pub fn area(&mut self, rom: &[u8], ram: &[u8], room: i32, ali: Option<Spot>, visited: &HashSet<i32>, signs: bool, way: Option<&Way>) -> Option<AreaView> {
        let here = *self.place(room)?;
        let all: Vec<Place> = self.places.iter().filter(|p| p.area == here.area).copied().collect();
        let known = |other: i32| other == room || visited.contains(&other);
        let seen: Vec<&Place> = all.iter().filter(|p| known(p.room)).collect();
        for p in &seen {
            self.drawn.entry(p.room).or_insert_with(|| Some(Rc::new(ground_rows(&self.rooms.ground(rom, p.room)?, p.part))));
        }
        let area_room = |p: &Place| {
            let [left, top, right, bottom] = p.part;
            let rows = self.drawn.get(&p.room).filter(|_| known(p.room)).cloned().flatten();
            AreaRoom { room: p.room, x: p.x + left, y: p.y + top, w: right - left, h: bottom - top, here: p.room == room, rows }
        };
        let (ways, links) = self.ends(&seen, &all, known);
        let mut marks = Vec::new();
        for p in seen.iter().filter(|_| signs) {
            for t in self.things(p.room) {
                let [x, y] = on_map(p, [f64::from(t.x) / 8.0, f64::from(t.y) / 8.0]);
                let mark = sign_of(ram, t).map(|kind| Mark { kind, x, y });
                marks.extend(mark.filter(|mark| !marks.contains(mark)));
            }
        }
        Some(AreaView {
            name: here.area,
            seen: seen.len(),
            total: all.len(),
            rooms: all.iter().map(area_room).collect(),
            ali: ali.map(|ali| Spot { x: f64::from(here.x) + ali.x, y: f64::from(here.y) + ali.y }),
            ways,
            links,
            signs: marks,
            path: self.path(&here, ali, way),
        })
    }

    /// The doors out of the rooms seen, and the numbered pairs of those between rooms that lie apart.
    fn ends(&self, seen: &[&Place], all: &[Place], known: impl Fn(i32) -> bool) -> (Vec<Exit>, Vec<Link>) {
        let (mut ways, mut links) = (Vec::new(), Vec::new());
        let mut paired: Vec<&Door> = Vec::new();
        for p in seen {
            for d in self.doors(p.room) {
                let [x, y] = on_map(p, whole(d.at));
                let inside = all.iter().find(|p| p.room == d.to);
                let Some(to) = inside.filter(|to| known(to.room)) else {
                    ways.push(Exit { x, y, out: inside.is_none() });
                    continue;
                };
                let [tx, ty] = on_map(to, whole(d.out));
                // Rooms side by side need no number.
                if paired.iter().any(|q| std::ptr::eq(*q, d)) || (tx - x).abs() + (ty - y).abs() <= 36.0 {
                    continue;
                }
                let back = self.doors(d.to).iter().find(|q| q.to == p.room && (q.at[0] - d.out[0]).abs() + (q.at[1] - d.out[1]).abs() < 24);
                paired.extend(back);
                let n = links.len() / 2 + 1;
                let [bx, by] = back.map_or([tx, ty], |back| on_map(to, whole(back.at)));
                links.extend([Link { x, y, n }, Link { x: bx, y: by, n }]);
            }
        }
        (ways, links)
    }

    fn path(&self, here: &Place, ali: Option<Spot>, way: Option<&Way>) -> Vec<Hop> {
        let mut path = Vec::new();
        let mut from = ali.map(|ali| on_map(here, [ali.x, ali.y]));
        let on_this = |room: i32| self.place(room).filter(|p| p.area == here.area);
        for d in way.into_iter().flat_map(|way| &way.doors) {
            let Some(p) = on_this(d.from) else { break };
            let to = on_map(p, whole(d.at));
            path.extend(from.map(|from| Hop { from, to }));
            from = on_this(d.to).map(|p| on_map(p, whole(d.out)));
        }
        path
    }

    /// Where on its room's edge a door lies, in words.
    pub fn side_of(&self, d: &Door) -> String {
        let Some(p) = self.place(d.from) else { return String::new() };
        let share = |i: usize| f64::from(d.at[i] - p.part[i]) / f64::from(p.part[i + 2] - p.part[i]);
        let (x, y) = (share(0), share(1));
        let down = if y < 0.34 { "north" } else if y > 0.7 { "south" } else { "" };
        let across = if x < 0.3 { "west" } else if x > 0.7 { "east" } else { "" };
        if down.is_empty() && across.is_empty() { "middle".into() } else { format!("{down}{across}") }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_door_leads_from_a_room_to_a_room() {
        let rooms: HashSet<i32> = read_places().iter().map(|p| p.room).collect();
        let listed: usize = AREAS.iter().map(|area| area.1.split_whitespace().count()).sum();
        assert_eq!(rooms.len(), listed);
        for line in DOORS.split_whitespace() {
            let door = read_door(line).expect(line);
            assert!(rooms.contains(&door.from) && rooms.contains(&door.to), "{line}");
        }
    }
}
