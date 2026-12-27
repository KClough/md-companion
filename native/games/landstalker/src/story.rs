// SPDX-License-Identifier: GPL-3.0-only
//! Holds spoilers. What is next in the story, where it is and which door leads there; and for the room Nigel is in, a
//! word on how its gates and switches work and, one tap further, the answer.

use crate::area::{Hop, Spot, KEY};
use crate::status::held;
use crate::steps::{Done, EFFECTS, LOADS, PUZZLES, STEPS};
use crate::world::{area_of, chest_open, flag, Kind, Leg, Route, Thing, World, INSET, OPENING, ROOMS, WALL};

/// A numbered place of a puzzle.
#[derive(Clone, Debug)]
pub struct Place {
    pub x: f64,
    pub y: f64,
    pub label: String,
}
say::fields!(Place { x, y, label });

#[derive(Clone, Debug)]
pub struct RoomHelp {
    pub help: String,
    pub answer: Option<String>,
    pub spots: Vec<Place>,
}
say::fields!(RoomHelp { help, answer, spots });

struct Switch {
    at: Spot,
    /// Something must stay on it.
    hold: bool,
    does: Vec<&'static str>,
}

/// What the works of a room are, read from the scripts of its things.
#[derive(Default)]
struct Works {
    /// Effects of beating every foe.
    foes: Vec<&'static str>,
    switches: Vec<Switch>,
    /// What all switches together do.
    together: Vec<&'static str>,
    /// Things to carry, and how many.
    loads: Vec<(&'static str, i32)>,
}

const UNSEEN: i32 = 0x51;
const SWITCHES: [i32; 3] = [0x54, 0x55, UNSEEN];

/// Steps of a script: come into sight, go away (two ways), change the floor, set a flag of the room, wait for one, and
/// wait for a condition.
const SHOW: u8 = 0x45;
const GONE: [u8; 2] = [0x3e, 0x44];
const SWAP: u8 = 0x57;
const SET: u8 = 0x41;
const UNTIL: u8 = 0x42;
const WAIT: u8 = 0x36;
/// Conditions: something is on it, no foes are left, nothing is on it, all four are weighed down.
const ON_IT: u8 = 1;
const NO_FOES: u8 = 0x02;
const OFF_IT: u8 = 0x1e;
const ALL_FOUR: u8 = 0x5f;

/// What a thing does once its wait is over; none for nothing worth a word.
fn effect_of(t: &Thing, after: &[&[u8]]) -> Option<&'static str> {
    let &(_, comes, goes, moves) = EFFECTS.iter().find(|e| e.0.contains(&t.kind))?;
    match after.iter().map(|s| s[0]).find(|s| *s == SHOW || GONE.contains(s)) {
        None => Some(moves),
        Some(SHOW) => comes,
        Some(_) => Some(goes),
    }
}

fn add(to: &mut Vec<&'static str>, words: Option<&'static str>) {
    if let Some(words) = words.filter(|w| !to.contains(w)) {
        to.push(words);
    }
}

fn works_of(w: &World, room: i32) -> Works {
    let things: Vec<(Thing, Vec<&[u8]>)> = w.things(room).into_iter().map(|t| (t, w.script(t.script))).collect();
    let wait_at = |steps: &[&[u8]], on: u8| steps.iter().position(|s| s[..] == [WAIT, on]);
    let bit = |s: &[u8]| i32::from(s[1]) * 8 + i32::from(s[2]);
    let mut out = Works::default();
    for (t, steps) in &things {
        let swaps = steps.iter().any(|s| s[0] == SWAP);
        let after = |on: u8| wait_at(steps, on).map(|at| effect_of(t, &steps[at + 1..]));
        if let Some(does) = after(NO_FOES) {
            add(&mut out.foes, does.or(swaps.then_some("the way opens")));
        }
        if let Some(does) = after(ALL_FOUR) {
            add(&mut out.together, does.or(Some(if swaps { "the way opens" } else { "a lift comes" })));
        }
        if SWITCHES.contains(&t.kind) && after(ON_IT).is_some() {
            let sets: Vec<i32> = steps.iter().filter(|s| s[0] == SET && s.len() == 3).map(|s| bit(s)).collect();
            let mut does = if swaps { vec!["the way opens"] } else { Vec::new() };
            for (other, steps) in things.iter().filter(|(o, _)| o.n != t.n) {
                if let Some(at) = steps.iter().position(|s| s[0] == UNTIL && s.len() == 3 && sets.contains(&bit(s))) {
                    add(&mut does, effect_of(other, &steps[at + 1..]));
                }
            }
            let hold = after(OFF_IT).is_some();
            // An unseen spot of floor that only shuts a gate or starts a scene is no switch.
            if hold || t.kind != UNSEEN || !does.is_empty() {
                out.switches.push(Switch { at: Spot { x: t.x, y: t.y }, hold, does });
            }
        }
        if let Some(&name) = LOADS.get(t.kind).filter(|_| steps.len() <= 1) {
            match out.loads.iter_mut().find(|l| l.0 == name) {
                Some(load) => load.1 += 1,
                None => out.loads.push((name, 1)),
            }
        }
    }
    out
}

fn list<S: AsRef<str>>(words: &[S]) -> String {
    let words: Vec<&str> = words.iter().map(AsRef::as_ref).collect();
    match &words[..] {
        [] => String::new(),
        [one] => one.to_string(),
        [first @ .., last] => format!("{} and {last}", first.join(", ")),
    }
}

/// Help with the room's works or its riddle; none for a room with neither.
fn room_help(w: &World, ram: &[u8], room: i32) -> Option<RoomHelp> {
    let base = w.base(room);
    // A riddle once solved needs no help.
    let own = |rooms: &[i32], each: &[i32]| rooms.iter().zip(each).any(|(&r, &f)| r == base && flag(ram, f));
    if STEPS.iter().any(|s| s.each.is_some_and(|each| own(s.rooms, each))) {
        return None;
    }
    if let Some(p) = PUZZLES.get(base) {
        let place = |&(x, y, label): &(i32, i32, &str)| Place { x: f64::from(x), y: f64::from(y), label: label.into() };
        let spots = p.spots.unwrap_or(&[]).iter().map(place).collect();
        return Some(RoomHelp { help: p.help.into(), answer: Some(p.answer.into()), spots });
    }
    let works = works_of(w, room);
    let mut help = Vec::new();
    if !works.foes.is_empty() {
        help.push(format!("Beat every foe here: {}.", list(&works.foes)));
    }
    let held = works.switches.iter().filter(|s| s.hold).count();
    let pressed = works.switches.len() - held;
    let many = |&(name, n): &(&str, i32)| if n == 1 { format!("a {name}") } else { format!("{n} {name}s") };
    let loads = if works.loads.is_empty() {
        " Nothing here to carry: you and the foes weigh as well.".to_string()
    } else {
        format!(" Here to carry: {}.", list(&works.loads.iter().map(many).collect::<Vec<_>>()))
    };
    if !works.together.is_empty() {
        help.push(format!("Four places must be weighed down at the same time.{loads}"));
    } else if held == 1 {
        help.push(format!("A switch works only while something stays on it.{loads}"));
    } else if held > 1 {
        help.push(format!("{held} switches work only while something stays on them.{loads}"));
    }
    match pressed {
        0 => {}
        1 => help.push("One step on the switch is enough.".into()),
        _ => help.push(format!("{pressed} switches, one step each.")),
    }
    if help.is_empty() {
        return None;
    }
    let mut answer = Vec::new();
    if !works.together.is_empty() {
        answer.push(format!("All at once: {}.", list(&works.together)));
    }
    let mut spots = Vec::new();
    for (n, s) in (1..).zip(&works.switches) {
        spots.push(Place { x: s.at.x, y: s.at.y, label: n.to_string() });
        if !s.does.is_empty() {
            answer.push(format!("{n}: {}{}.", list(&s.does), if s.hold { " while weighed down" } else { "" }));
        }
    }
    let answer = (!spots.is_empty() && !answer.is_empty()).then(|| answer.join(" "));
    Some(RoomHelp { help: help.join(" "), answer, spots })
}

/// Which side of the room a place is on, as the game's picture shows it.
fn side_of(w: &World, room: i32, x: i32, y: i32) -> &'static str {
    let Some(f) = w.floor(room) else { return "" };
    let open = (0..).zip(&f.cells).filter(|(_, c)| *c & WALL == 0).map(|(k, _)| (k % f.cols + INSET, k / f.cols + INSET));
    let far = i32::MAX / 4;
    let (mut left, mut top, mut right, mut bottom) = (far, far, -far, -far);
    for (i, j) in open {
        (left, right) = (left.min(i), right.max(i));
        (top, bottom) = (top.min(j), bottom.max(j));
    }
    let near = [(x - left, "upper left"), (right - x, "lower right"), (y - top, "upper right"), (bottom - y, "lower left")];
    near.iter().min_by_key(|n| n.0).map_or("", |n| n.1)
}

/// A way out in words.
fn way_name(w: &World, leg: &Leg) -> String {
    let way = &leg.way;
    match way.kind {
        Kind::Fall => return "the drop".into(),
        Kind::Climb => return "the ladder up".into(),
        Kind::Door => {}
    }
    let side = side_of(w, leg.room, way.x, way.y);
    // Doors on the same side, a wide one counted once, from left to right as the picture shows them.
    let doors = w.ways_of(leg.room).filter(|d| d.kind == Kind::Door && side_of(w, leg.room, d.x, d.y) == side);
    let mut doors: Vec<(i32, i32)> = doors.map(|d| (d.x, d.y)).collect();
    doors.sort_by_key(|(x, y)| x - y);
    let apart = |a: (i32, i32), b: (i32, i32)| (a.0 - b.0).abs() + (a.1 - b.1).abs();
    let same: Vec<_> = (0..doors.len()).filter(|&i| i == 0 || apart(doors[i], doors[i - 1]) > 3).map(|i| doors[i]).collect();
    let at = same.iter().position(|&d| apart(d, (way.x, way.y)) <= 3);
    match (same.len(), at) {
        (4.., Some(at)) => format!("door {} of {} at the {side}", at + 1, same.len()),
        (2, Some(at)) => format!("the {} door at the {side}", ["left", "right"][at]),
        (3, Some(at)) => format!("the {} door at the {side}", ["1st", "2nd", "3rd"][at]),
        _ => format!("the door at the {side}"),
    }
}

/// Which step is next: the first one not done after the last main one that is.
fn next_step(w: &World, ram: &[u8]) -> usize {
    let is = |d: &Done| match *d {
        Done::Flag(n) => flag(ram, n),
        Done::Item(item) => held(ram, item) > 0,
        Done::Room(room) => w.seen(ram, room),
    };
    let did: Vec<bool> = STEPS.iter().map(|s| s.done.iter().any(is)).collect();
    let last = (0..STEPS.len()).rfind(|&i| did[i] && !STEPS[i].spare);
    let next = (last.map_or(0, |l| l + 1)..STEPS.len()).find(|&i| !did[i]);
    // Gear left out right before the last deed is still worth telling.
    if let Some(last) = last.filter(|&l| l > 0 && STEPS[l - 1].spare && !did[l - 1]) {
        if next == Some(last + 1) {
            return last - 1;
        }
    }
    next.unwrap_or(STEPS.len() - 1)
}

/// The way somewhere.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WayView {
    /// In words; none while it is worked out.
    pub way: Option<String>,
    /// All of a maze's doors, for its answer.
    pub whole: Option<String>,
    pub path: Vec<Hop>,
}
say::fields!(WayView { way, whole, path });

#[derive(Clone, Debug)]
pub struct StoryView {
    pub aim: &'static str,
    pub how: &'static [&'static str],
    pub help: Option<RoomHelp>,
    /// Steps done and all there are.
    pub done: usize,
    pub total: usize,
}

/// Before the first step there is nothing to find yet.
const BEGINNING: (&str, &[&str]) =
    ("See how it all begins", &["The game leads Nigel to the island by itself. Press C when somebody has spoken."]);

impl StoryView {
    pub fn read(w: &World, ram: &[u8], room: i32) -> StoryView {
        let n = next_step(w, ram);
        let (aim, how) = if area_of(room) == Some(OPENING) { BEGINNING } else { (STEPS[n].aim, STEPS[n].how) };
        StoryView { aim, how, help: room_help(w, ram, room), done: n, total: STEPS.len() }
    }
}

/// The search for a way, done a little at a time.
pub struct Search {
    /// Where Nigel came into the room.
    room: i32,
    entry: [i32; 2],
    route: Route,
    /// The way that was found first, while the nearest key is looked for.
    behind_lock: Option<Vec<Leg>>,
    keys: bool,
}

impl Search {
    /// To the nearest of some rooms.
    pub fn to(w: &World, room: i32, entry: [i32; 2], rooms: &[i32]) -> Search {
        Search { room, entry, route: Route::new(w, room, entry, rooms), behind_lock: None, keys: false }
    }

    /// To the next step of the story, or to a key where a lock bars the way.
    pub fn story(w: &World, ram: &[u8], room: i32, entry: [i32; 2]) -> Search {
        let step = &STEPS[next_step(w, ram)];
        let left = |i: usize| step.each.is_none_or(|each| !flag(ram, each[i]));
        let rooms: Vec<i32> = (0..step.rooms.len()).filter(|&i| left(i)).map(|i| step.rooms[i]).collect();
        Search { keys: true, ..Search::to(w, room, entry, &rooms) }
    }

    /// Goes on for a number of rooms. With the way comes a word on the key it leads to, if it does.
    pub fn run(&mut self, w: &World, ram: &[u8], steps: &mut u32) -> Option<(WayView, Option<&'static str>)> {
        if self.keys && area_of(self.room) == Some(OPENING) {
            return Some((WayView { way: Some("No door to look for yet.".into()), ..WayView::default() }, None));
        }
        let legs = self.route.run(w, ram, steps)?;
        if let Some(far) = self.behind_lock.take() {
            return Some(match legs.filter(|legs| !legs.iter().any(|l| l.locked)) {
                Some(legs) => {
                    let key = "A locked door bars the way further on: this leads to the nearest chest with a key.";
                    (way_words(w, self.room, Some(legs)), Some(key))
                }
                None => (way_words(w, self.room, Some(far)), None),
            });
        }
        let locked = legs.iter().flatten().find(|l| l.locked);
        if let Some(locked) = locked.filter(|_| self.keys && held(ram, KEY) == 0) {
            let place = area_of(w.base(locked.room));
            let lies = |t: &Thing| t.chest >= 0 && w.in_chest(t.chest) == KEY && !chest_open(ram, t.chest);
            let rooms: Vec<i32> = (0..ROOMS).filter(|&r| area_of(r) == place && w.things(r).iter().any(lies)).collect();
            if !rooms.is_empty() {
                (self.behind_lock, self.route) = (legs, Route::new(w, self.room, self.entry, &rooms));
                return self.run(w, ram, steps);
            }
        }
        Some((way_words(w, self.room, legs), None))
    }
}

const MAZES: [&str; 4] = ["Greenmaze", "Mir's Tower", "King Nole's Labyrinth", "Lake Shrine"];

fn way_words(w: &World, room: i32, legs: Option<Vec<Leg>>) -> WayView {
    let only = |words: &str| WayView { way: Some(words.into()), ..WayView::default() };
    let Some(legs) = legs else { return only("No door known to the map leads on from here.") };
    let (Some(first), Some(last)) = (legs.first(), legs.last()) else { return only("It is in this room.") };
    let hop = |i: usize| {
        let l = &legs[i];
        let to = [l.way.x, l.way.y];
        Hop { room: w.base(l.room), from: if i > 0 { [legs[i - 1].way.tx, legs[i - 1].way.ty] } else { to }, to }
    };
    let far = if legs.len() == 1 { "The next room".to_string() } else { format!("{} rooms on", legs.len()) };
    let here = area_of(w.base(room));
    let r#where = match area_of(w.base(last.way.to)).filter(|_| area_of(w.base(last.way.to)) != here) {
        Some("The island") => format!("{far}, out on the island"),
        Some(place) => format!("{far}, in {place}"),
        None => far,
    };
    let also = if first.locked {
        " It is locked."
    } else if first.gate {
        " A gate bars it until its work is done."
    } else if first.work {
        " Walking alone does not reach it: look for a lift, a switch or a box."
    } else {
        ""
    };
    let names: Vec<String> = legs.iter().map(|l| way_name(w, l)).collect();
    let next = if legs.len() > 1 { format!(" Then {}.", names[1..names.len().min(4)].join(", then ")) } else { String::new() };
    let count = if names.iter().take(4).any(|n| n.starts_with("door ")) { " Count doors from the left." } else { "" };
    let maze = legs.len() > 4 && here.is_some_and(|here| MAZES.contains(&here));
    let whole = maze.then(|| {
        let all = names[..names.len().min(14)].join(", then ");
        let more = if names.len() > 14 { ", and on" } else { "" };
        format!("{}{}{more}.", all[..1].to_uppercase(), &all[1..])
    });
    WayView {
        way: Some(format!("{}: take {}.{also}{next}{count}", r#where, names[0])),
        whole,
        path: (0..legs.len()).map(hop).collect(),
    }
}
