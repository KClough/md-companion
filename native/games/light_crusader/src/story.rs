// SPDX-License-Identifier: GPL-3.0-only
//! What is next in the story, where it is and how to get there; and for the room David is in, a word of help with its
//! puzzle and the answer. Which step is next is read from the game's own flags, and four answers from the puzzle itself
//! while it runs.

use crate::dungeon::thing::*;
use crate::dungeon::{holds, is_so, Dungeon, Thing, CRYSTAL_ROOM};
use crate::floormap::visited;
use crate::names::Names;
use crate::status::ROOM;
use crate::steps::{Step, LIVES, ORBS, ROOMS, STEPS, WIZARDS};
use mdpages::say;
use shared::Bytes;

/// A place in the room, and what stands beside it: the order to take them in, or a mark.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Spot {
    pub x: i32,
    pub y: i32,
    pub label: String,
}
say::fields!(Spot { x, y, label });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct RoomHelp {
    pub help: String,
    pub answer: String,
    pub spots: Option<Vec<Spot>>,
}
say::fields!(RoomHelp { help, answer, spots });

/// A place in a room, or for -1 its middle.
#[derive(Clone, Debug, PartialEq)]
pub struct Stop {
    pub room: i32,
    pub x: i32,
    pub y: i32,
}
say::fields!(Stop { room, x, y });

#[derive(Clone, Debug, PartialEq)]
pub struct StoryView {
    pub aim: &'static str,
    pub how: Vec<&'static str>,
    /// "2 of 4": how many of a step's things are done.
    pub part: String,
    /// The next door, and how many rooms are left.
    pub way: String,
    /// The rooms of the way on this floor, for the map.
    pub path: Vec<Stop>,
    pub room: i32,
    pub goal_room: i32,
    pub help: Option<RoomHelp>,
    pub lives: i32,
    /// Life and gear on this floor not found yet, the nearest first.
    pub detours: Vec<String>,
}
say::fields!(StoryView { aim, how, part, way, path, room, goal_room, help, lives, detours });

fn is_done(ram: &[u8], s: &Step) -> bool {
    let been = |floor: i32| (0..64).any(|room| visited(ram, floor << 8 | room));
    match s.each {
        Some(each) if s.done.is_empty() => each.iter().all(|&code| is_so(ram, code)),
        _ => s.done.iter().any(|&code| if code < 0 { been(-code) } else { is_so(ram, code) }),
    }
}

// ---- Rooms ----

const BLAST: &str = "A blast opens it: push it against the door and hit it, or let its fuse run out.";
const WEIGHTS: &str = "Whatever stands on the plates holds the gate open: crates, stone balls or you.";

/// Help from what the room itself waits for, for rooms without words of their own.
fn general(d: &Dungeon, ram: &[u8], room: i32, names: &Names) -> Option<(String, &'static str)> {
    let has = |kind: i32| d.things(room).iter().any(|t| t.kind == kind);
    let leaves: Vec<_> = d.ways(room).iter().filter(|w| w.leaf != 0).collect();
    if leaves.iter().any(|w| w.waits == 0) {
        if has(BARREL) || has(BOMB) {
            let there = if has(BARREL) { "a barrel stands" } else { "a bomb lies" };
            return Some((format!("The door has no lock, and {there} in the room."), BLAST));
        }
        if has(PLATE) {
            return Some(("The gate wants a weight on the red plate.".into(), WEIGHTS));
        }
        if has(WALL_BOX) {
            return Some(("The gate has no lock.".into(), "Hit the box on the wall with your sword."));
        }
    }
    if let Some(way) = leaves.iter().find(|w| w.waits >> 12 == 2 && holds(ram, w.waits) == Some(false)) {
        let key = Some(names.item(way.waits & 0xff)).filter(|name| !name.is_empty()).unwrap_or("key");
        let door = d.door_name(room, way);
        return Some((format!("{}{} wants the {key}.", door[..1].to_uppercase(), &door[1..]), ""));
    }
    leaves.iter().any(|w| w.waits == 0xe000).then(|| ("The way on opens when every enemy in here is beaten.".into(), ""))
}

// ---- Puzzles read while they run ----

const URNS: i32 = 0x3060;
const URN: i32 = 0x305e;
const LAMPS: i32 = 0x3073;
const CANDLE: i32 = 0x3052;
const RINGS: i32 = 0x3048;

/// The addresses of the things that act, each a record whose first word holds its length and, in bit 15, that it is in
/// use.
pub fn scene(ram: &[u8]) -> impl Iterator<Item = i32> + '_ {
    let mut at = 0xd000;
    let records = std::iter::from_fn(move || {
        let size = ram.u16(at);
        let here = at;
        at += size & 0x1fff;
        (size & 0x1fff != 0 && here < 0xe880).then_some((here, size & 0x8000 != 0))
    });
    records.take(160).filter(|r| r.1).map(|r| r.0)
}

/// Where the acting thing of a kind is in work RAM, found by the program it runs.
fn running(rom: &[u8], ram: &[u8], kind: i32) -> Option<i32> {
    let code = (0x5000..0x7000).step_by(2).find(|&at| rom.u32(at) == 0x3f01_41fa)?;
    // The game's own walk through its table of kinds ($004404 in the US release).
    let mut at = code + 4 + rom.u16(code + 4);
    let mut left = kind as u64 & 0xff00;
    let mut bits = 4;
    for _ in 0..6 {
        if bits == 0 {
            break;
        }
        let v = left << bits.min(40);
        at = rom.u16(at + (v >> 16) as i32 * 2);
        left = v & 0xffff;
        bits = rom.u16(at);
        at += 2;
    }
    let program = rom.u32(rom.u16(at) + (kind & 0xff) * 8) & 0xff_ffff;
    scene(ram).find(|&at| ram.u32(at + 2) & 0xff_ffff == program)
}

/// Where a thing stands among a few others, as the picture shows it.
fn place_in(all: &[Thing], t: &Thing) -> String {
    // Twice the distance from the middle.
    let off = |f: fn(&Thing) -> i32| {
        let ends = all.iter().map(f).fold((i32::MAX, i32::MIN), |(a, b), n| (a.min(n), b.max(n)));
        2 * f(t) - ends.0 - ends.1
    };
    let (across, down) = (off(|t| t.x - t.y), off(|t| t.x + t.y));
    let (to_side, to_depth) = (if across < 0 { "left" } else { "right" }, if down < 0 { "back" } else { "front" });
    if across.abs() < 18 && down.abs() < 18 {
        "middle".into()
    } else if across.abs() >= 2 * down.abs() {
        to_side.into()
    } else if down.abs() >= 2 * across.abs() {
        to_depth.into()
    } else {
        format!("{} {to_side}", if down < 0 { "upper" } else { "lower" })
    }
}

fn spot(t: &Thing, label: impl Into<String>) -> Spot {
    Spot { x: t.x, y: t.y, label: label.into() }
}

fn urns(rom: &[u8], ram: &[u8], list: &[Thing]) -> RoomHelp {
    let help = "The urns sing a tune that grows by one each time. Hit them in the same order.".into();
    let mut urns: Vec<Thing> = list.iter().filter(|t| t.kind == URN).copied().collect();
    urns.sort_by_key(|u| u.id);
    let rounds = list.iter().find(|t| t.kind == URNS).map_or(0, |t| (t.id - 1).max(0));
    let Some(at) = running(rom, ram, URNS).filter(|_| urns.len() == 4) else { return RoomHelp { help, ..RoomHelp::default() } };
    let length = ram.u16(at + 0x3e);
    if length == 0 {
        return RoomHelp { help, answer: format!("{rounds} rounds. The order stands here as soon as they sing."), spots: None };
    }
    let order: Vec<usize> = (0..length.min(20)).map(|i| ram.u8(at + 0x4c + i) as usize & 3).collect();
    let next = if ram.u16(at + 8) == 6 { ram.u16(at + 0x40) as usize } else { 0 };
    let names: Vec<String> = order.iter().skip(next).map(|&n| place_in(&urns, &urns[n])).collect();
    let numbers = |n: usize| {
        let turns: Vec<String> = order.iter().enumerate().filter(|&(i, &o)| o == n && i >= next).map(|(i, _)| (i + 1).to_string()).collect();
        turns.join(" ")
    };
    RoomHelp {
        help,
        answer: format!("Round {length} of {rounds}. {}: {}.", if next > 0 { "Still to hit" } else { "Hit" }, names.join(", ")),
        spots: Some(urns.iter().enumerate().map(|(n, u)| spot(u, numbers(n))).collect()),
    }
}

fn lamps(rom: &[u8], ram: &[u8], list: &[Thing]) -> RoomHelp {
    let lamps: Vec<Thing> = list.iter().filter(|t| t.kind == CANDLE).copied().collect();
    let last = running(rom, ram, LAMPS).and_then(|at| usize::try_from(ram.s16(at + 0x42)).ok()).filter(|&n| n < lamps.len());
    let mut answer = "Hit the lamp that flashed last.".to_string();
    if let Some(last) = last {
        answer += &format!(" Now: the one at the {}.", place_in(&lamps, &lamps[last]));
    }
    RoomHelp {
        help: "The lamps flash one after the other, then ask you.".into(),
        answer,
        spots: last.map(|last| lamps.iter().enumerate().map(|(n, l)| spot(l, if n == last { "!" } else { "" })).collect()),
    }
}

/// None once all of them glow: the gate is open.
fn rings(rom: &[u8], ram: &[u8], middle: &Thing) -> Option<RoomHelp> {
    let help = "Nine rings: the gate opens when all of them glow.";
    let Some(at) = running(rom, ram, RINGS) else { return Some(RoomHelp { help: help.into(), ..RoomHelp::default() }) };
    let cross = ram.u16(at + 0x38) & 0xff == 2;
    let step = ring_steps(ram.u16(at + 0x48), cross);
    let turns = if cross { "a ring and those beside it" } else { "a ring" };
    let place = |i: i32| Spot {
        x: middle.x - 48 + 32 * (i % 3),
        y: middle.y - 48 + 32 * (i / 3),
        label: if step.contains(&i) { "!" } else { "" }.into(),
    };
    (!step.is_empty()).then(|| RoomHelp {
        help: format!("{help} A step turns {turns} on or off."),
        answer: "Step once on each ring marked here, in any order.".into(),
        spots: Some((0..9).map(place).collect()),
    })
}

/// The rings to step on, each once, so that all nine glow; ring 0 to 8, row by row.
fn ring_steps(glow: i32, cross: bool) -> Vec<i32> {
    let bit = |x: i32, y: i32| if (0..3).contains(&x) && (0..3).contains(&y) { 1 << (x + 4 * y) } else { 0 };
    let turns = |i: i32| {
        let (x, y) = (i % 3, i / 3);
        bit(x, y) | if cross { bit(x - 1, y) | bit(x + 1, y) | bit(x, y - 1) | bit(x, y + 1) } else { 0 }
    };
    let chosen = |set: i32| (0..9).filter(move |i| set & 1 << i != 0);
    let found = (0..512).find(|&set| chosen(set).fold(glow & 0x777, |now, i| now ^ turns(i)) == 0x777);
    found.map_or(Vec::new(), |set| chosen(set).collect())
}

fn crystal(rom: &[u8], ram: &[u8]) -> Option<RoomHelp> {
    let at = running(rom, ram, CRYSTAL)?;
    if is_so(ram, 0xb05e) || WIZARDS.iter().all(|&w| is_so(ram, w)) {
        return None;
    }
    // The world an eighth of a turn leads to, counted from the upper right as the crystal turns.
    let wizard = [4, 3, 2, 1, 0, 7, 6, 5][((ram.u8(at + 0x34) + 0x10) & 0xe0) as usize >> 5];
    let free = is_so(ram, WIZARDS[wizard]);
    let places = [(32, 64), (64, 64), (64, 32), (64, 0), (32, 0), (0, 0), (0, 32), (0, 64)];
    let label = |n: usize| match n {
        _ if n == wizard && !free => "!",
        _ if is_so(ram, WIZARDS[n]) => "X",
        _ => "",
    };
    Some(RoomHelp {
        help: "Jump into the crystal while it points at a world with a wizard still in it.".into(),
        answer: if free { "Wait: it points at a world you have freed." } else { "Jump now: a wizard waits where it points." }.into(),
        spots: Some(places.iter().enumerate().map(|(n, &(x, y))| Spot { x, y, label: label(n).into() }).collect()),
    })
}

fn live(d: &Dungeon, rom: &[u8], ram: &[u8], room: i32) -> Option<RoomHelp> {
    let list = d.things(room);
    let first = |kind: i32| list.iter().find(|t| t.kind == kind);
    if first(URNS).is_some() {
        Some(urns(rom, ram, list))
    } else if first(LAMPS).is_some() {
        Some(lamps(rom, ram, list))
    } else if let Some(middle) = first(RINGS) {
        rings(rom, ram, middle)
    } else if room == CRYSTAL_ROOM {
        crystal(rom, ram)
    } else {
        None
    }
}

/// Orders that never change, as numbers beside the things.
fn order(room: i32) -> Option<&'static [(i32, i32, &'static str)]> {
    match room {
        // Forks round the middle of the room, in the order the game sets them up: 3, 1, 2, 0, 1, 2, 3.
        0x224 => Some(&[(160, 80, "4"), (160, 176, "2 5"), (304, 80, "3 6"), (304, 176, "1 7")]),
        0x226 => Some(&[(208, 144, "1"), (240, 112, "2"), (208, 112, "3"), (240, 144, "4")]),
        0x227 => Some(&[(24, 0, "1"), (48, 24, "2"), (0, 24, "3"), (24, 48, "4")]),
        _ => None,
    }
}

pub fn room_help(d: &Dungeon, rom: &[u8], ram: &[u8], room: i32, names: &Names) -> Option<RoomHelp> {
    if let Some(now) = live(d, rom, ram, room) {
        return Some(now);
    }
    // An orb taken: nothing left to solve.
    let orb = [0x224, 0x225, 0x226, 0x227].iter().position(|&r| r == room);
    if orb.is_some_and(|orb| is_so(ram, ORBS[orb]) || is_so(ram, 0xb02c)) {
        return None;
    }
    let (help, answer) = match ROOMS.get(room) {
        Some((help, answer)) => (help.to_string(), *answer),
        None => general(d, ram, room, names)?,
    };
    let spots = order(room).map(|all| all.iter().map(|&(x, y, label)| Spot { x, y, label: label.into() }).collect());
    Some(RoomHelp { help, answer: answer.into(), spots })
}

// ---- The step ----

fn rooms_long(n: usize) -> String {
    if n == 1 { "1 room".into() } else { format!("{n} rooms") }
}

impl StoryView {
    /// Without `help`, which can change at any moment.
    pub fn read(d: &Dungeon, ram: &[u8], names: &Names) -> Option<StoryView> {
        let room = ram.u16(ROOM);
        let floor = room >> 8;
        if floor > 6 {
            return None;
        }
        let last = STEPS.iter().rposition(|s| is_done(ram, s));
        // How far the story is settles all that came before, whatever is no longer carried.
        let told = STEPS.iter().rposition(|s| s.done.iter().any(|c| c >> 12 == 0xb) && is_done(ram, s));
        let next = |(i, s): &(usize, &Step)| told.is_none_or(|told| *i > told) && !is_done(ram, s) && !(s.spare && last.is_some_and(|last| *i < last));
        let (_, step) = STEPS.iter().enumerate().find(next)?;
        let is_left = |i: usize| step.each.is_none_or(|each| !is_so(ram, each[i]));
        let left: Vec<i32> = (0..step.rooms.len()).filter(|&i| is_left(i)).map(|i| step.rooms[i]).collect();
        let all_orbs = left.is_empty() && step.each.is_some_and(|each| *each == ORBS);
        let goals = if left.is_empty() { step.rooms } else { &left[..] };
        let ways = d.route(ram, room, goals).unwrap_or_default();
        let end = ways.last().map(|w| w.to).unwrap_or(if goals.contains(&room) { room } else { goals[0] });
        let mut path = Vec::new();
        let mut at = room;
        for w in ways.iter() {
            if at >> 8 != floor {
                break;
            }
            path.push(Stop { room: at, x: w.x, y: w.y });
            at = w.to;
        }
        if at >> 8 == floor {
            path.push(Stop { room: at, x: -1, y: -1 });
        }

        let mut detours: Vec<(usize, String)> = Vec::new();
        for r in d.rooms(floor) {
            let gear = |id: i32| id >> 12 == 2 && (0x41..0x58).contains(&(id & 0xff));
            let wants: Vec<i32> = d.chests(ram, r).iter().filter(|c| !c.open && (gear(c.id) || LIVES.contains(&c.id))).map(|c| c.id).collect();
            if wants.is_empty() {
                continue;
            }
            let Some(far) = d.route(ram, room, &[r]).map(|ways| ways.len()) else { continue };
            let away = if far > 0 { format!("{} away", rooms_long(far)) } else { "in this room".into() };
            for id in wants {
                let name = if LIVES.contains(&id) { "More life" } else { Some(names.item(id & 0xff)).filter(|n| !n.is_empty()).unwrap_or("Gear") };
                detours.push((far, format!("{name}: {away}")));
            }
        }
        detours.sort_by_key(|d| d.0);
        Some(StoryView {
            aim: if all_orbs { "Stay by the last orb" } else { step.aim },
            how: if all_orbs { vec!["You have all four. A man comes for them, and the story goes on."] } else { step.how.to_vec() },
            part: step.each.map_or(String::new(), |_| format!("{} of {}", step.rooms.len() - left.len(), step.rooms.len())),
            way: match ways.first() {
                None if room == end => "It is in this room.".into(),
                None => String::new(),
                Some(_) if room == CRYSTAL_ROOM && step.each.is_some() => "Jump into the crystal.".into(),
                Some(first) => format!("Take {}. {} to go.", d.door_name(room, first), rooms_long(ways.len())),
            },
            path,
            room,
            goal_room: end,
            help: None,
            lives: LIVES.filter(|&c| is_so(ram, c)).count() as i32,
            detours: detours.into_iter().map(|d| d.1).collect(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_rings_all_glow_after_the_steps() {
        assert!(ring_steps(0x777, true).is_empty());
        assert_eq!(ring_steps(0x773, false), [2]);
        // Only the middle one and those beside it are dark.
        assert_eq!(ring_steps(0x777 ^ 0x272, true), [4]);
    }

    #[test]
    fn a_thing_is_named_by_its_place_in_the_picture() {
        let at = |x, y| Thing { kind: 0, id: 0, x, y };
        let all = [at(0, 0), at(64, 0), at(0, 64), at(64, 64), at(32, 32)];
        assert_eq!(all.map(|t| place_in(&all, &t)), ["back", "right", "left", "front", "middle"]);
    }
}
