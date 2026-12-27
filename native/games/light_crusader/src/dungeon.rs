// SPDX-License-Identifier: GPL-3.0-only
//! The dungeon as the cartridge keeps it: every room's things (chests, keys, switches, lamps), the ways between rooms and
//! what holds each one shut, and the shortest way from room to room with what David has now.
//!
//! A room's list is a word for each thing (bit 15: a word follows that says what is in it or what it waits for), then its
//! place. A gate or door leaf is followed by the thing that works it. What is waited for is a code that the whole program
//! shares ($01B250 in the US release): $20xx a thing carried, gear or a scroll owned, $Dxxx an event that happened, $Bxxx
//! how far the story is, $E0xx the state of the room.

use crate::floormap::{visited, Kind};
use crate::status::{ITEMS, ITEMS_LONG, OWNED, STORY};
use shared::Bytes;
use std::collections::{BTreeMap, HashMap, VecDeque};

const EVENTS: i32 = 0xf200;

/// Things of a room, by the game's own number.
pub mod thing {
    pub const CHEST: i32 = 0x3010;
    pub const HIDDEN_CHEST: i32 = 0x3074;
    /// Before a chest: the event that says it was opened.
    pub const OPENED: i32 = 0x3071;
    pub const SWITCH: i32 = 0x3016;
    /// After a leaf: what it waits for. The second starts open once that is so.
    pub const GATE: i32 = 0x3015;
    pub const GATE_DONE: i32 = 0x3017;
    /// Puts another thing on top of the one before it: its number, and in `y` that thing's own word.
    pub const ON_TOP: i32 = 0x3053;
    pub const WALL_BOX: i32 = 0x3002;
    pub const PLATE: i32 = 0x3011;
    pub const BARREL: i32 = 0x3006;
    pub const BOMB: i32 = 0x303e;
    pub const FOUNTAIN: i32 = 0x3003;
    pub const BARRIER: i32 = 0x3030;
    pub const HIDDEN_DOOR: i32 = 0x300d;
    /// Iron gates, slab doors, hidden doors and bars: a blast opens the first three.
    pub const LEAVES: [i32; 6] = [0x300c, 0x3013, HIDDEN_DOOR, 0x3041, 0x3059, 0x3063];
    pub const SAVE: i32 = 0x4001;
    pub const TELEPORTER: i32 = 0x4006;
    pub const FALL: i32 = 0x4008;
    pub const CRYSTAL: i32 = 0x400c;
    /// Ways from the room of the crystal into the eight worlds are the crystal's, not doors.
    pub const WORLD_DOOR: i32 = 0x400d;
}
use thing::*;

pub const CRYSTAL_ROOM: i32 = 0x500;
/// Waits for a thing nobody is given: these doors stay out of everything.
const NEVER: i32 = 0x203a;
const FOUR_ORBS_TAKEN: i32 = 0xb02c;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Thing {
    pub kind: i32,
    /// What is in it or what it waits for; -1 when the list says nothing.
    pub id: i32,
    pub x: i32,
    pub y: i32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Way {
    pub to: i32,
    pub kind: i32,
    pub x: i32,
    pub y: i32,
    /// The wall it is in.
    pub side: Option<&'static str>,
    /// The leaf in it, 0 for an open way, and what that leaf waits for, 0 when that is no simple thing.
    pub leaf: i32,
    pub waits: i32,
}

pub struct Dungeon {
    things: BTreeMap<i32, Vec<Thing>>,
    ways: HashMap<i32, Vec<Way>>,
}

fn is_door(t: &Thing) -> bool {
    t.kind & 0xf000 == 0x4000 && t.id >= 0
}

/// By the high four bits of a door's word.
fn side(door: i32) -> Option<&'static str> {
    match door >> 12 {
        0 => Some("lower left"),
        4 => Some("upper left"),
        8 => Some("upper right"),
        12 => Some("lower right"),
        _ => None,
    }
}

impl Dungeon {
    /// Of any of the four releases; None for a cartridge that keeps none here.
    pub fn read(rom: &[u8]) -> Option<Dungeon> {
        if rom.len() < 0x200000 {
            return None;
        }
        let code = (0x6000..0x8000).step_by(2).find(|&at| rom.u32(at) == 0x41fa_0014 && rom.u32(at + 4) == 0xb058_6408)?;
        let table = code + 0x16;
        if rom.u16(table) != 8 {
            return None;
        }
        let mut things = BTreeMap::new();
        let mut pair = HashMap::new();
        for floor in 0..8 {
            let rooms = rom.address(table + 2 + floor * 4);
            if !(0x200..=rom.len() as i32 - 0x1000).contains(&rooms) || rom.u16(rooms - 2) > 64 {
                return None;
            }
            for r in 0..rom.u16(rooms - 2) {
                let at = rooms + r * 4 + 2;
                things.insert(floor << 8 | r, room_list(rom, at + rom.u16(at)));
            }
            let mut p = rooms - 4;
            p += rom.s16(p);
            for n in 0..rom.u16(p) {
                let [a, b] = [2, 4].map(|k| rom.u16(p + n * 4 + k) & 0xfff);
                pair.entry(a).or_insert(b);
                pair.entry(b).or_insert(a);
            }
        }
        let mut room_of = HashMap::new();
        for (&room, list) in &things {
            room_of.extend(list.iter().filter(|t| is_door(t)).map(|t| (t.id & 0xfff, room)));
        }
        let to = |t: &Thing| pair.get(&(t.id & 0xfff)).and_then(|door| room_of.get(door)).copied();
        let mut ways: HashMap<i32, Vec<Way>> = things.iter().map(|(&room, list)| (room, ways_of(room, list, to))).collect();
        if let Some(hub) = ways.get_mut(&CRYSTAL_ROOM) {
            for (&room, list) in &things {
                for _ in list.iter().filter(|t| t.kind == WORLD_DOOR && t.id >= 0 && room != 0x505) {
                    hub.push(Way { to: room, kind: WORLD_DOOR, x: 264, y: 264, side: None, leaf: 0, waits: 0 });
                }
            }
        }
        Some(Dungeon { things, ways })
    }

    pub fn things(&self, room: i32) -> &[Thing] {
        self.things.get(&room).map_or(&[], |list| list)
    }

    pub fn ways(&self, room: i32) -> &[Way] {
        self.ways.get(&room).map_or(&[], |list| list)
    }

    /// The rooms of a floor.
    pub fn rooms(&self, floor: i32) -> impl Iterator<Item = i32> + '_ {
        self.things.keys().copied().filter(move |room| room >> 8 == floor)
    }

    /// The doors to go through from `from` to the nearest of `to`: closed ones only when there is no other way.
    pub fn route(&self, ram: &[u8], from: i32, to: &[i32]) -> Option<Vec<Way>> {
        let pads: Vec<(i32, Thing)> =
            self.things.iter().filter_map(|(&room, list)| Some((room, *list.iter().find(|t| t.kind == TELEPORTER)?))).collect();
        let next = |room: i32| {
            let mut out = self.ways(room).to_vec();
            if let Some((_, pad)) = pads.iter().find(|p| p.0 == room) {
                let others = pads.iter().map(|p| p.0).filter(|&p| p != room && visited(ram, p));
                out.extend(others.map(|to| Way { to, kind: TELEPORTER, x: pad.x, y: pad.y, side: None, leaf: 0, waits: 0 }));
            }
            out
        };
        [true, false].into_iter().find_map(|strict| {
            let mut came: HashMap<i32, Option<(i32, Way)>> = HashMap::from([(from, None)]);
            let mut queue = VecDeque::from([from]);
            while let Some(room) = queue.pop_front() {
                if to.contains(&room) {
                    let mut out = Vec::new();
                    let mut at = room;
                    while let Some((before, way)) = came[&at] {
                        out.push(way);
                        at = before;
                    }
                    out.reverse();
                    return Some(out);
                }
                for way in next(room) {
                    if !came.contains_key(&way.to) && !(strict && way.is_shut(ram)) {
                        came.insert(way.to, Some((room, way)));
                        queue.push_back(way.to);
                    }
                }
            }
            None
        })
    }

    /// A door in words, told apart from the others on its side.
    pub fn door_name(&self, room: i32, way: &Way) -> String {
        let Some(side) = way.side else {
            let name = match way.kind {
                TELEPORTER => "the teleporter",
                WORLD_DOOR | CRYSTAL => "the crystal",
                FALL => "the way down by the orb",
                _ => "the stairs",
            };
            return name.into();
        };
        let mut same: Vec<&Way> = self.ways(room).iter().filter(|w| w.side == way.side).collect();
        same.sort_by_key(|w| w.x - w.y);
        let names: &[&str] = match same.len() {
            0 | 1 => &[],
            2 => &["left", "right"],
            _ => &["left", "middle", "right"],
        };
        let place = same.iter().position(|w| *w == way).and_then(|n| names.get(n)).map_or(String::new(), |place| format!(", the {place} one"));
        format!("the {}door at the {side}{place}", if way.leaf == HIDDEN_DOOR { "hidden " } else { "" })
    }

    /// The chests of a room. Food comes back, and is not told of.
    pub fn chests(&self, ram: &[u8], room: i32) -> Vec<Chest> {
        let list = self.things(room);
        let chest = |(i, t): (usize, &Thing)| {
            if t.kind != CHEST && t.kind != HIDDEN_CHEST {
                return None;
            }
            let open = match list.get(i + 1) {
                Some(after) if after.kind == OPENED => holds(ram, after.id),
                _ if t.id & 0xfff >= 0x27 || t.id >= 0xd000 => holds(ram, t.id),
                _ => None,
            };
            Some(Chest { id: t.id, at: [t.x, t.y], open: open == Some(true) })
        };
        list.iter().enumerate().filter_map(chest).collect()
    }

    /// What is worth a mark on the map, in the room's own measure.
    pub fn marks(&self, ram: &[u8], room: i32) -> Vec<(Kind, [i32; 2])> {
        let kind = |c: &Chest| match c.id {
            _ if c.open => Kind::Opened,
            0x2028..=0x202d => Kind::Key,
            _ => Kind::Chest,
        };
        let mut out: Vec<(Kind, [i32; 2])> = self.chests(ram, room).iter().map(|c| (kind(c), c.at)).collect();
        for t in self.things(room) {
            let kind = match t.kind {
                SWITCH | WALL_BOX => Kind::Switch,
                SAVE => Kind::Save,
                FOUNTAIN => Kind::Fountain,
                _ => continue,
            };
            // A box and what it works stand as two things in one place.
            if !out.iter().any(|(k, [x, y])| *k == kind && (x - t.x).abs() + (y - t.y).abs() < 64) {
                out.push((kind, [t.x, t.y]));
            }
        }
        out.extend(self.ways(room).iter().filter(|w| w.is_shut(ram)).map(|w| (Kind::Lock, [w.x, w.y])));
        out
    }
}

pub struct Chest {
    pub id: i32,
    pub at: [i32; 2],
    pub open: bool,
}

fn room_list(rom: &[u8], mut p: i32) -> Vec<Thing> {
    let mut list: Vec<Thing> = Vec::new();
    for _ in 0..200 {
        let word = rom.u16(p);
        if word == 0xffff {
            break;
        }
        let more = if word & 0x8000 != 0 { 2 } else { 0 };
        let id = if more != 0 { rom.u16(p + 2) } else { -1 };
        let t = Thing { kind: word & 0x7fff, id, x: rom.u16(p + 2 + more), y: rom.u16(p + 4 + more) };
        match list.last() {
            Some(&under) if t.kind == ON_TOP => list.push(Thing { kind: t.id, id: t.y, ..under }),
            _ => list.push(t),
        }
        p += 6 + more;
    }
    list
}

fn ways_of(room: i32, list: &[Thing], to: impl Fn(&Thing) -> Option<i32>) -> Vec<Way> {
    let way = |t: &Thing| {
        let to = to(t).filter(|&to| to != room && to >> 8 != 7)?;
        let in_wall = [0x4000, 0x4004, 0x400e].contains(&t.kind);
        let waits = if t.kind == FALL { FOUR_ORBS_TAKEN } else { 0 };
        Some(Way { to, kind: t.kind, x: t.x, y: t.y, side: side(t.id).filter(|_| in_wall), leaf: 0, waits })
    };
    let mut out: Vec<Way> = list.iter().filter(|t| is_door(t) && ![SAVE, TELEPORTER, 0x4009].contains(&t.kind)).filter_map(way).collect();
    for (i, t) in list.iter().enumerate() {
        let near = |w: &Way| (w.x - t.x).abs() + (w.y - t.y).abs() < 36;
        if t.kind == BARRIER {
            out.iter_mut().filter(|w| near(w)).for_each(|w| w.waits = t.id);
        }
        if !LEAVES.contains(&t.kind) {
            continue;
        }
        if let Some(way) = out.iter_mut().find(|w| near(w)).filter(|w| w.leaf == 0) {
            way.leaf = t.kind;
            if let Some(by) = list.get(i + 1).filter(|by| by.kind == GATE || by.kind == GATE_DONE) {
                way.waits = by.id;
            }
        }
    }
    out.retain(|w| w.waits != NEVER);
    out
}

/// Whether something waited for is so. None for what only the room itself can tell.
pub fn holds(ram: &[u8], code: i32) -> Option<bool> {
    let n = code & 0xfff;
    let bit = |at: i32, n: i32| ram.u8(at + (n >> 3)) & 1 << (n & 7) != 0;
    match code >> 12 {
        0xb => Some(ram.u8(STORY) >= n),
        0xd => Some(bit(EVENTS, n)),
        2 if code & 0xff >= 0x40 => Some(bit(OWNED, (code & 0xff) - 0x40)),
        2 => Some((ITEMS..ITEMS + ITEMS_LONG).any(|at| ram.u8(at) == code & 0xff)),
        _ => None,
    }
}

/// The same, with a plain no for what only the room can tell.
pub fn is_so(ram: &[u8], code: i32) -> bool {
    holds(ram, code) == Some(true)
}

impl Way {
    pub fn is_shut(&self, ram: &[u8]) -> bool {
        self.waits != 0 && holds(ram, self.waits) == Some(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_way_goes_round_what_is_shut() {
        let way = |to, waits| Way { to, kind: 0x4000, x: to, y: 0, side: Some("upper left"), leaf: 0, waits };
        // From 1 to 4 behind a door that waits for an event, or over 2 and 3.
        let ways = HashMap::from([(1, vec![way(4, 0xd001), way(2, 0)]), (2, vec![way(3, 0)]), (3, vec![way(4, 0)])]);
        let d = Dungeon { things: BTreeMap::new(), ways };
        let mut ram = vec![0u8; 0x10000];
        let rooms = |ram: &[u8]| d.route(ram, 1, &[4]).unwrap().iter().map(|w| w.to).collect::<Vec<_>>();
        assert_eq!(rooms(&ram), [2, 3, 4]);
        ram[0xf200] = 2;
        assert_eq!(rooms(&ram), [4]);
        assert_eq!(d.door_name(1, &d.ways(1)[1]), "the door at the upper left, the left one");
        assert_eq!(d.route(&ram, 1, &[9]), None);
    }
}
