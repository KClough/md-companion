// SPDX-License-Identifier: GPL-3.0-only
//! The rooms as the cartridge describes them: every way out and where it leads, every chest and what is in it.
//!
//! A room has two lists of commands. The first, read at $C806, builds it as Asha comes in. The second, read at $12F8A once a
//! frame, holds the doors, the edges, the signs and the hidden chests. Both can branch on the story's flags. They are read
//! here, never run: both sides of a branch are followed, and the flags met on the way are kept, so that a way still shut is
//! known as well as an open one.

use crate::goals::has_flag;
use crate::names::Names;
use crate::rooms::AREAS;
use shared::facts::Table;
use shared::Bytes;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::rc::Rc;

const AREA_LISTS: i32 = 0x7c000;
const DOORS: i32 = 0x7c020;
/// The areas with rooms of their own; the others point at the first one's list.
const AREA_LIST: [i32; 14] = [0, 1, 4, 5, 6, 7, 8, 10, 12, 13, 14, 15, 16, 17];
/// It has no room 0.
const TOWER: i32 = 13;
/// Flags below this are forgotten when Asha leaves the room.
const KEPT: i32 = 0x100;

/// Bytes that follow a command below $C0, by its number: in the second list, from the cartridge's table of 28.
fn live(rom: &[u8], code: i32) -> Option<i32> {
    (code < 28).then(|| rom.u8(0x1303a + code))
}
/// The same in the first list, as the code for each reads them ($C86A).
const BUILD: [i32; 33] =
    [3, 4, 2, 2, 0, 0, 4, 2, 3, 4, 2, 0, 0, 0, 2, 2, 2, 2, 1, 1, 2, 1, 2, 0, 2, 0, 1, 2, 4, 11, 0, 1, 6];
/// The same for the commands both lists have, from $FF down ($13056). After those of a branch come two more, for the way.
const SHARED: [i32; 31] =
    [0, 0, 2, 2, 1, 2, 0, 2, 8, 8, 4, 5, 5, 5, 5, 1, 1, 2, 8, 9, 2, 10, 2, 1, 1, 4, 9, 2, 0, 0, 1];
const END: i32 = 0xff;
const GOTO: i32 = 0xfe;
const UNLESS: i32 = 0xfd;
const IF: i32 = 0xfc;
/// The others that branch: in a box, has a thing, lacks it (two), by chance.
const BRANCHES: [i32; 5] = [0xf2, 0xf0, 0xe8, 0xe7, 0xe4];
const CHEST: i32 = 0xed;
const SIGN: i32 = 0xf1;
/// The words of the sign at a tree with a chest at its roots.
const ROOTS: i32 = 0x105;
/// Of the first list: where the second one is, a part from elsewhere, the way back from it, and one of any length.
const LIST_AT: i32 = 2;
const CALL: i32 = 4;
const RETURN: i32 = 5;
const PIECES: i32 = 0x17;

/// A flag of the story met on the way to a command: it must be set, or clear.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
struct Test {
    flag: i32,
    set: bool,
}

/// One list of tests for each way there is to a thing. It is there when all of one hold.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Ways(Vec<Vec<Test>>);

impl Ways {
    pub fn hold(&self, ram: &[u8]) -> bool {
        self.0.iter().any(|all| all.iter().all(|t| has_flag(ram, t.flag) == t.set))
    }

    /// They hold, or can still come to: no flag that forbids it is set.
    pub fn may_come(&self, ram: &[u8]) -> bool {
        self.0.iter().any(|all| all.iter().all(|t| t.set || !has_flag(ram, t.flag)))
    }

    fn add(&mut self, way: Vec<Test>) {
        if !self.0.contains(&way) {
            self.0.push(way);
        }
    }
}

struct Command {
    code: i32,
    /// After its number.
    at: i32,
    tests: Vec<Test>,
}

/// Where the word at `at` leads, counted from there.
fn there(rom: &[u8], at: i32) -> i32 {
    at + rom.s16(at)
}

/// Follows a list down every branch.
fn commands(rom: &[u8], start: i32, build: bool) -> Vec<Command> {
    struct Path {
        at: i32,
        tests: Vec<Test>,
        /// Where the parts from elsewhere were called.
        back: Vec<i32>,
    }
    let mut out: Vec<Command> = Vec::new();
    let mut seen = HashSet::new();
    let mut todo = vec![Path { at: start, tests: Vec::new(), back: Vec::new() }];
    while let Some(Path { mut at, mut tests, mut back }) = todo.pop().filter(|_| out.len() < 4000) {
        while at > 0 && at < rom.len() as i32 - 16 {
            if !seen.insert((at, back.clone(), tests.clone())) {
                break;
            }
            let code = rom.u8(at);
            at += 1;
            match code {
                END => break,
                CALL if build => {
                    back.push(at + 2);
                    at = there(rom, at);
                    continue;
                }
                RETURN if build => {
                    at = back.pop().unwrap_or(0);
                    continue;
                }
                PIECES if build => {
                    at += 3;
                    while (at as usize) < rom.len() && rom.u8(at) != END {
                        at += 6;
                    }
                    at += 1;
                    continue;
                }
                _ => {}
            }
            let size = match code {
                0xc0.. => SHARED.get((END - code) as usize).copied(),
                _ if build => BUILD.get(code as usize).copied(),
                _ => live(rom, code),
            };
            let Some(size) = size else { break };
            out.push(Command { code, at, tests: tests.clone() });
            at += size;
            let to = there(rom, at);
            match code {
                GOTO => at = to,
                IF | UNLESS => {
                    let flag = rom.u16(at - 2);
                    at += 2;
                    let jumps = code == IF;
                    // A test made already on this way has one answer.
                    match tests.iter().find(|t| t.flag == flag) {
                        Some(known) if known.set == jumps => at = to,
                        Some(_) => {}
                        None => {
                            let mut other = tests.clone();
                            other.push(Test { flag, set: jumps });
                            todo.push(Path { at: to, tests: other, back: back.clone() });
                            tests.push(Test { flag, set: !jumps });
                        }
                    }
                }
                _ if BRANCHES.contains(&code) => {
                    at += 2;
                    todo.push(Path { at: to, tests: tests.clone(), back: back.clone() });
                }
                _ => {}
            }
        }
    }
    out
}

/// A door, or the room's edge that a way out goes over.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum By {
    Up,
    Down,
    Left,
    Right,
    Door,
}

#[derive(Clone, Debug)]
pub struct WayOut {
    /// The room it leads to, by its key.
    pub to: i32,
    pub by: By,
    /// A door's foot, or the middle of the stretch of edge, in pixels of the room.
    pub x: i32,
    pub y: i32,
    /// The length of that stretch; 0 for a door.
    pub long: i32,
    pub when: Ways,
}

#[derive(Clone, Debug)]
pub struct Chest {
    /// Set once it is open.
    pub flag: i32,
    pub x: i32,
    pub y: i32,
    /// A thing's number, or what falls out.
    pub item: Option<i32>,
    drops: i32,
    hearts: i32,
    /// The least that falls out.
    gold: i32,
    /// It shows only once something has been done in the room.
    pub hidden: bool,
    /// At the roots of a tree: Up brings it out.
    pub roots: bool,
    pub when: Ways,
}

#[derive(Debug, Default)]
pub struct Plan {
    pub ways: Vec<WayOut>,
    pub chests: Vec<Chest>,
}

/// Life Drops, hearts and the least gold that fall out of a chest: a pause and a kind each, to a zero ($2988A).
fn contents(rom: &[u8], at: i32) -> [i32; 3] {
    let mut all = [0; 3];
    for kind in (at..).step_by(2).take_while(|&at| rom.u8(at) != 0).map(|at| rom.u8(at + 1) & 15) {
        match kind {
            8 => all[0] += 1,
            6 | 7 => all[1] += 1,
            // The table of what a coin or bag gives: a mask for the chance part, and the least.
            _ => all[2] += rom.u16(0x298c6 + 4 * kind + 2),
        }
    }
    all
}

/// The area's list of rooms.
fn rooms_of(rom: &[u8], area: i32) -> i32 {
    rom.address(rom.address(AREA_LISTS) + 4 * area)
}

fn read_plan(rom: &[u8], key: i32) -> Plan {
    let mut plan = Plan::default();
    let (area, number) = (key >> 16, key & 0xffff);
    if key == TOWER << 16 {
        return plan;
    }
    let rooms = rooms_of(rom, area);
    let doors = rom.address(DOORS);
    let mut all = commands(rom, rooms + rom.s16(rooms + 2 * number), true);
    let built: HashSet<i32> = all.iter().map(|c| c.at).collect();
    let lists: Vec<(i32, Vec<Test>)> = all.iter().filter(|c| c.code == LIST_AT).map(|c| (c.at, c.tests.clone())).collect();
    for (at, before) in lists {
        for c in commands(rom, there(rom, at), false) {
            all.push(Command { tests: [&before[..], &c.tests].concat(), ..c });
        }
    }
    let roots = all.iter().any(|c| c.code == SIGN && rom.u16(c.at + 3) == ROOTS);
    let mut way = |to: i32, by: By, [x, y, long]: [i32; 3], when: Vec<Test>| {
        match plan.ways.iter_mut().find(|w| (w.to, w.by, w.x, w.y) == (to, by, x, y)) {
            Some(old) => old.when.add(when),
            None => plan.ways.push(WayOut { to, by, x, y, long, when: Ways(vec![when]) }),
        }
    };
    for Command { code, at, tests } in all {
        let kept: Vec<Test> = tests.iter().copied().filter(|t| t.flag >= KEPT).collect();
        let room_at = |at: i32| rom.u8(at) << 16 | rom.u8(at + 1);
        match code {
            CHEST => {
                let flag = rom.u16(at + 4) & 0x7fff;
                let item = (rom.u8(at + 4) & 0x80 == 0).then(|| rom.u16(at + 6));
                let [drops, hearts, gold] = if item.is_none() { contents(rom, there(rom, at + 6)) } else { [0; 3] };
                let hidden = tests.iter().any(|t| t.set && t.flag < KEPT);
                // Its own flag means that it is open, not that it is missing.
                let when: Vec<Test> = kept.into_iter().filter(|t| t.flag != flag).collect();
                match plan.chests.iter_mut().find(|c| (c.flag, c.item, c.drops) == (flag, item, drops)) {
                    Some(old) => {
                        old.when.add(when);
                        old.hidden &= hidden;
                    }
                    None => plan.chests.push(Chest {
                        flag,
                        x: rom.u16(at) - 0x1000,
                        y: rom.u16(at + 2) - 0x1000,
                        item,
                        drops,
                        hearts,
                        gold,
                        hidden,
                        roots: hidden && roots,
                        when: Ways(vec![when]),
                    }),
                }
            }
            _ if built.contains(&at) => {}
            0..=3 => {
                // Places are in cells of 8 pixels, with a border of 16 cells.
                let high = rom.u8(at);
                let x = ((high >> 4) << 8 | rom.u8(at + 1)) * 8 - 128;
                let y = ((high & 15) << 8 | rom.u8(at + 2)) * 8 - 128;
                let long = rom.u8(at + 3) * 16;
                let by = [By::Up, By::Down, By::Left, By::Right][code as usize];
                let [x, y] = if code < 2 { [x + (long >> 1), y] } else { [x, y - (long >> 1)] };
                way(room_at(at + 4), by, [x, y, long], kept);
            }
            6..=8 => {
                let door = |at: i32| doors + 8 * rom.u16(at);
                let to = match code {
                    6 => at + 2,
                    7 => door(at) + 2,
                    _ => door(at + 2) + 2,
                };
                let place = |at: i32| (rom.u8(at) - 8) * 16;
                way(room_at(to), By::Door, [place(door(at)), place(door(at) + 1), 0], kept);
            }
            _ => {}
        }
    }
    plan
}

impl Plan {
    /// The chests still shut, one for each flag: of several with one flag, the one the story puts there now.
    pub fn left(&self, ram: &[u8]) -> Vec<&Chest> {
        let mut out: Vec<&Chest> = Vec::new();
        for c in self.chests.iter().filter(|c| !has_flag(ram, c.flag) && c.when.may_come(ram)) {
            match out.iter_mut().find(|o| o.flag == c.flag) {
                None => out.push(c),
                Some(old) if !old.when.hold(ram) && c.when.hold(ram) => *old = c,
                Some(_) => {}
            }
        }
        out
    }
}

/// What is in a chest, in a player's words.
pub fn insides(names: &Names, c: &Chest) -> String {
    match c.item {
        Some(0x37) => return "All hearts back".into(),
        Some(item) if item < 0x30 => return names.of(item),
        Some(_) => return "The spirit".into(),
        None => {}
    }
    let some = |n: i32, one: &str, more: &str| (n > 0).then(|| format!("{n} {}", if n == 1 { one } else { more }));
    let parts = [
        some(c.drops, "Life Drop", "Life Drops"),
        some(c.hearts, "heart", "hearts"),
        some(c.gold, "gold or more", "gold or more"),
    ];
    parts.into_iter().flatten().collect::<Vec<_>>().join(", ")
}

/// The flag that shuts an area for good: a spirit's freeing, or the ride out of the tower.
static SHUT_BY: Table<i32, i32> = Table(&[
    (0, 0x3eb),
    (5, 0x3eb),
    (13, 0x3eb),
    (8, 0x10b),
    (15, 0x10b),
    (7, 0x10c),
    (14, 0x10c),
    (10, 0x10d),
    (17, 0x10d),
    (6, 0x10e),
    (16, 0x10e),
]);

/// What the chests of an area still hold.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AreaLeft {
    pub area: i32,
    pub chests: usize,
    pub drops: i32,
}
say::fields!(AreaLeft { area, chests, drops });

impl AreaLeft {
    pub fn words(&self) -> String {
        let chests = if self.chests == 1 { "1 chest".into() } else { format!("{} chests", self.chests) };
        let drops = if self.drops > 0 { format!(", {} Life Drops", self.drops) } else { String::new() };
        format!("{}: {chests}{drops}", AREAS.get(self.area).unwrap_or(&""))
    }
}

/// The plans of rooms, each read once.
#[derive(Default)]
pub struct Plans(HashMap<i32, Rc<Plan>>);

impl Plans {
    pub fn of(&mut self, rom: &[u8], key: i32) -> Rc<Plan> {
        self.0.entry(key).or_insert_with(|| Rc::new(read_plan(rom, key))).clone()
    }

    /// For the areas that Asha can still get to.
    pub fn chests_left(&mut self, rom: &[u8], ram: &[u8]) -> Vec<AreaLeft> {
        let is_shut = |area: i32| SHUT_BY.get(area).is_some_and(|&flag| has_flag(ram, flag));
        let mut out = Vec::new();
        for area in AREA_LIST.into_iter().filter(|&area| !is_shut(area)) {
            let (mut flags, mut drops) = (BTreeSet::new(), 0);
            for room in 0..room_count(rom, area) {
                for c in self.of(rom, area << 16 | room).left(ram) {
                    if flags.insert(c.flag) {
                        drops += c.drops;
                    }
                }
            }
            if !flags.is_empty() {
                out.push(AreaLeft { area, chests: flags.len(), drops });
            }
        }
        out
    }
}

/// The first of an area's rooms begins where the table of them ends.
fn room_count(rom: &[u8], area: i32) -> i32 {
    let rooms = rooms_of(rom, area);
    let (mut first, mut n) = (0x7fff, 0);
    while 2 * n < first {
        let at = rom.s16(rooms + 2 * n);
        if at > 0 {
            first = first.min(at);
        }
        n += 1;
    }
    n
}
