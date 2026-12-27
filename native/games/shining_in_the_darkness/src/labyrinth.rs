// SPDX-License-Identifier: GPL-3.0-only
//! SPOILERS: names places and things of the game.
//!
//! Where things lead and what they hold: the stairs, holes, doors and chests of the floor on show, the way from the party to
//! its goal over all the floors, what lies unopened behind the party, and what the smith makes of MITHRIL ORE.
//!
//! From the cartridge: the floors by its own loader at $4AEA, given the saved records, so that opened chests and doors are
//! as they stand; the stairs' pairs at $6144; the chests' contents at $84C6, floor by floor in reading order, and which are
//! opened at $FF1620; the smith's list at $2004C, four pieces for each member.

use crate::compare::{bag_of, change, put_on, DARK_BLOCK};
use crate::goals::{carries, flag, reached, Missed, Place, ITEM, TRIALS};
use crate::options::MapChoices;
use crate::panels::{
    in_dungeon, is_visited, name_of, party, BARRED, FACING_ADDR, FLOOR_ADDR, FLOOR_NAMES, FLOOR_NUMBERS, GRID_SIZE, HP_MAX_ADDR, MAP_RAM,
    POS_X_ADDR, POS_Y_ADDR, SECRET_WALLS,
};
use crate::tables::Cart;
use mdpages::crawl::{How, Party, Sheet, Square};
use shared::facts::Table;
use shared::Bytes;
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::rc::Rc;

struct Guard {
    at: [i32; 3],
    name: &'static str,
    beaten: [i32; 2],
}

const LOADER: u32 = 0x4aea;
const RECORDS: std::ops::Range<usize> = 0x1600..0x2000;
const STAIRS: i32 = 0x6144;
const STAIR_COUNT: i32 = 19;
const CONTENTS: i32 = 0x84c6;
const OPENED: i32 = 0x1620;
const SMITH: i32 = 0x2004c;
const FLOORS: i32 = 13;
/// Floors that share another's map and are never walked.
static UNUSED: &[i32] = &[7, 12];
static GOLD: &[i32] = &[50, 100, 200, 300, 500, 1000, 2000];
const CHEST: i32 = 0x86;
const ROPE: i32 = 0x14;
static DOORS: Table<i32, &'static str> = Table(&[(0x81, "Dwarf's Key"), (0x82, "Rune Key"), (0x83, "Cell Key")]);
static PLACES: Table<i32, &'static str> = Table(&[
    (0x8f, "Fountain"),
    (0x90, "Gold Fountain"),
    (0x96, "Altar"),
    (0x98, "Fairy Fountain"),
]);
/// Those who stand in the way until they are beaten: the flag set then.
static GUARDS: &[Guard] = &[
    Guard { at: [0, 11, 18], name: "Kaiser Krab", beaten: [0x163f, 1] },
    Guard { at: [11, 28, 15], name: "Tortolyde", beaten: [0x163f, 2] },
    Guard { at: [8, 23, 9], name: "Doppler", beaten: [0x1608, 2] },
    Guard { at: [3, 7, 14], name: "Dark Knight", beaten: [0x163d, 2] },
    Guard { at: [4, 15, 11], name: "Dark Sol", beaten: [0x1607, 7] },
];
const LETTERS: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
/// Marks a square come to by the rope or a fall: its own hole does not take the party.
const HELD_UP: i32 = 1 << 14;
/// Things worth a detour that are not worn: the seeds that raise IQ are in the shops' lists or not at all.
static RARE: &[i32] = &[ITEM.rope];

/// "Level 3" in the Labyrinth, the cave's name elsewhere.
fn place_name(floor: i32) -> String {
    let (name, level) = (FLOOR_NAMES[floor as usize], FLOOR_NUMBERS[floor as usize]);
    match level {
        _ if floor < 5 => format!("Level {level}"),
        1 => name.into(),
        _ => format!("{name}, Level {level}"),
    }
}

/// As short as the list beside the map needs it: "Level 3", "Wisdom", "Strength 2".
fn short_name(floor: i32) -> String {
    if floor < 5 {
        return place_name(floor);
    }
    let name = FLOOR_NAMES[floor as usize].replace("Cave of ", "").replace(" / Courage", "");
    let level = FLOOR_NUMBERS[floor as usize];
    if level > 1 { format!("{name} {level}") } else { name }
}

/// The floors as the cartridge unpacks them for one set of records, each made when it is first asked for.
pub struct Floors {
    records: Vec<u8>,
    maps: [Option<Rc<[u8]>>; FLOORS as usize],
}

fn live(ram: &[u8]) -> Rc<[u8]> {
    ram[MAP_RAM as usize..][..1024].into()
}

/// A floor's squares as they stand by the saved records; those of the floor the party is on, as they are now.
fn floor_of(ram: &[u8], cart: &Cart, floor: i32) -> Rc<[u8]> {
    if in_dungeon(ram) && floor == ram.u8(FLOOR_ADDR) {
        return live(ram);
    }
    // A fight marks the first byte for as long as it stands: that opens nothing.
    let mut records = ram[0x1600..0x1650].to_vec();
    records[0] &= !4;
    records.push(carries(ram, ITEM.orb).into());
    let mut kept = cart.floors.borrow_mut();
    if kept.as_ref().is_none_or(|k| k.records != records) {
        *kept = Some(Floors { records, maps: Default::default() });
    }
    let map = &mut kept.as_mut().expect("just filled").maps[floor as usize];
    map.get_or_insert_with(|| {
        let mut scratch = vec![0; 0x10000];
        scratch[RECORDS].copy_from_slice(&ram[RECORDS]);
        scratch[FLOOR_ADDR as usize] = floor as u8;
        shared::scratch::run(&cart.rom, scratch, LOADER, floor as u32, 60_000).map_or_else(|| [0x40; 1024].into(), |ram| live(&ram))
    })
    .clone()
}

/// The other end of each pair of stairs.
fn stairs_of(rom: &[u8]) -> HashMap<Place, Place> {
    let mut out = HashMap::new();
    for i in 0..STAIR_COUNT {
        let [ax, ay, af, bx, by, bf] = std::array::from_fn(|n| rom.u8(STAIRS + i * 6 + n as i32));
        out.insert([af, ax, ay], [bf, bx, by]);
        out.insert([bf, bx, by], [af, ax, ay]);
    }
    out
}

/// A hole drops to the level before in the Labyrinth and to the next in a cave; the rope climbs the other way.
fn under(floor: i32) -> i32 {
    if floor < 5 { floor - 1 } else { floor + 1 }
}

fn above(floor: i32) -> i32 {
    if floor < 5 { floor + 1 } else { floor - 1 }
}

fn is_hole(tile: i32) -> bool {
    tile == 7 || tile == 8
}

fn is_stairs(tile: i32) -> bool {
    tile == 0x84 || tile == 0x85
}

/// What lies in each chest of a floor still shut: its square and what it is.
fn chests_of(ram: &[u8], rom: &[u8], map: &[u8], floor: i32) -> Vec<(i32, i32)> {
    let mut p = CONTENTS;
    for _ in 0..floor {
        while rom.u8(p) != 0xff {
            p += 1;
        }
        p += 1;
    }
    let mut out = Vec::new();
    let chests = (0..1024).filter(|&at| map.u8(at) == CHEST || map.u8(at) == 0x8d);
    for (n, at) in (0..).zip(chests) {
        let id = rom.u8(p + n);
        if id == 0xff {
            break;
        }
        if map.u8(at) == CHEST && ram.u16(OPENED + floor * 2) >> n & 1 == 0 {
            out.push((at, id));
        }
    }
    out
}

/// "ROYAL TIARA" as "Royal Tiara".
fn title(words: &str) -> String {
    let mut start = true;
    let letter = |c: char| {
        let out = if start { c.to_ascii_uppercase() } else { c.to_ascii_lowercase() };
        start = c == ' ' || c == '-';
        out
    };
    words.chars().map(letter).collect()
}

fn contents(cart: &Cart, id: i32) -> String {
    if id < 0x80 {
        return cart.item(id).map_or(String::new(), |item| title(&item.name));
    }
    GOLD.get(id as usize - 0x80).map_or("A foe hides".into(), |gold| format!("{gold} gold"))
}

#[derive(Clone, Debug, PartialEq)]
pub struct MapMark {
    pub x: i32,
    pub y: i32,
    /// "way", "hole", "door", "wall", "chest", "place" or "foe".
    pub kind: &'static str,
    /// The letter it has on the map and in the list; things that say the same share one.
    pub letter: &'static str,
    pub words: String,
}
say::fields!(MapMark { x, y, kind, letter, words });

/// What the player asked to have named on the party's floor, found or not, each by its own choice: the places and where
/// they lead, the secret walls, what the shut chests hold. Nothing else is in the list.
pub fn marks_of(ram: &[u8], cart: &Cart, show: &MapChoices) -> Vec<MapMark> {
    if !in_dungeon(ram) {
        return Vec::new();
    }
    let floor = ram.u8(FLOOR_ADDR);
    let map = floor_of(ram, cart, floor);
    let stairs = stairs_of(&cart.rom);
    let mut found: Vec<MapMark> = Vec::new();
    let mut add = |at: i32, kind, words: String| found.push(MapMark { x: at % GRID_SIZE, y: at / GRID_SIZE, kind, letter: "", words });
    let mut guarded = HashSet::new();
    for g in GUARDS.iter().filter(|g| g.at[0] == floor && !flag(ram, g.beaten[0], g.beaten[1])) {
        let at = g.at[2] * GRID_SIZE + g.at[1];
        // The Tortolyde stands on the square beside its own.
        guarded.extend([at, at + GRID_SIZE]);
        add(at, "foe", g.name.into());
    }
    let brief = |floor| short_name(floor).replace("Level", "Lv");
    for at in 0..1024 {
        let tile = map.u8(at);
        let (x, y) = (at % GRID_SIZE, at / GRID_SIZE);
        if is_stairs(tile) {
            if let Some(to) = stairs.get(&[floor, x, y]) {
                add(at, "way", format!("To {}", short_name(to[0])));
            }
        } else if is_hole(tile) {
            add(at, "hole", format!("Hole, {}", brief(under(floor))));
        } else if tile == ROPE {
            add(at, "way", format!("Rope, {}", brief(above(floor))));
        } else if [floor, x, y] == [0, 16, 31] {
            add(at, "way", "Way out".into());
        } else if let Some(key) = DOORS.get(tile) {
            add(at, "door", key.to_string());
        } else if SECRET_WALLS.contains(&tile) {
            add(at, "wall", if tile == 0xdb { "Orb's wall" } else { "False wall" }.into());
        } else if BARRED.contains(&tile) && !guarded.contains(&at) {
            add(at, "foe", "Foe on guard".into());
        } else if let Some(place) = PLACES.get(tile) {
            add(at, "place", if tile == 0x96 && floor == 0 { "Altar, Lv 2" } else { place }.into());
        }
    }
    for (at, id) in chests_of(ram, &cart.rom, &map, floor) {
        add(at, "chest", contents(cart, id));
    }
    found.retain(|m| match m.kind {
        "chest" => show.chests == "what",
        "wall" => show.walls,
        _ => show.names,
    });
    found.sort_by_key(|m| ["way", "hole", "door", "wall", "place", "foe", "chest"].iter().position(|k| *k == m.kind));
    let mut letters: BTreeMap<String, &'static str> = BTreeMap::new();
    for m in &mut found {
        let next = letters.len();
        m.letter = letters.entry(m.words.clone()).or_insert(LETTERS.get(next..next + 1).unwrap_or(""));
    }
    found
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct At {
    pub x: i32,
    pub y: i32,
}
say::fields!(At { x, y });

#[derive(Clone, Debug, PartialEq)]
pub struct WayView {
    /// The squares to walk on this floor, from the party on.
    pub path: Vec<At>,
    /// Where they end.
    pub words: String,
}
say::fields!(WayView { path, words });

/// The way to the goal, or in words why none is drawn; a secret wall is never drawn through unless those are shown or it
/// was found.
pub fn goal_way(ram: &[u8], cart: &Cart, goals: &[Place], walls: bool) -> WayView {
    way_to(ram, cart, goals, walls).unwrap_or_else(|| {
        let hidden = !walls && way_to(ram, cart, goals, true).is_some();
        let words = if hidden { "No open way to the goal: Secret walls may show one" } else { "No way to the goal from here yet" };
        WayView { path: Vec::new(), words: words.into() }
    })
}

/// A square of all floors as one number.
fn number([floor, x, y]: Place) -> i32 {
    floor * 1024 + y * GRID_SIZE + x
}


/// The shortest way from the party to one of these squares (or beside it, where it cannot be stood on). Without `walls`,
/// a secret wall not yet walked through is a wall.
fn way_to(ram: &[u8], cart: &Cart, goals: &[Place], walls: bool) -> Option<WayView> {
    if !in_dungeon(ram) || goals.is_empty() {
        return None;
    }
    let mut maps: HashMap<i32, Rc<[u8]>> = HashMap::new();
    let mut tile = |square: i32| match square >> 10 {
        floor @ 0..FLOORS => maps.entry(floor).or_insert_with(|| floor_of(ram, cart, floor)).u8(square & 1023),
        _ => 0x40,
    };
    let stairs = stairs_of(&cart.rom);
    // The altar of Level 1 carries the party to Level 2 once the four trials are passed, and back.
    let mut carried = HashMap::from([([1, 13, 11], [0, 12, 12])]);
    if ram.u8(TRIALS) & 15 == 15 {
        carried.insert([0, 12, 12], [1, 13, 11]);
    }
    let keys = [(0x81, ITEM.dwarf), (0x82, ITEM.rune), (0x83, ITEM.cell)].map(|(door, key)| (door, carries(ram, key)));
    let (orb, rope) = (carries(ram, ITEM.orb), carries(ram, ITEM.rope));
    let wanted: HashSet<i32> = goals.iter().map(|&g| number(g)).collect();
    let start = number([FLOOR_ADDR, POS_X_ADDR, POS_Y_ADDR].map(|at| ram.u8(at))) | HELD_UP;
    // A door that swings one way is taken only when there is no other way.
    for swings in [false, true] {
        let open = |square: i32, t: i32| {
            if !walls && SECRET_WALLS.contains(&t) && !is_visited(ram, square >> 10, square % GRID_SIZE, square >> 5 & 31) {
                return false;
            }
            let door = keys.iter().find(|(door, _)| *door == t).map(|(_, held)| *held);
            t == 0xd3
                || BARRED.contains(&t)
                || (t == 0xdb && orb)
                || is_stairs(t)
                || (t == 0x8b && swings)
                || door.unwrap_or(t < 0x80 && t & 0x40 == 0)
        };
        let mut from = HashMap::from([(start, -1)]);
        let mut queue = VecDeque::from([start]);
        while let Some(at) = queue.pop_front() {
            let square = at & (HELD_UP - 1);
            let floor = square >> 10;
            let (x, y) = (square % GRID_SIZE, square >> 5 & 31);
            let beside = [(y > 0, -GRID_SIZE), (x < 31, 1), (y < 31, GRID_SIZE), (x > 0, -1)];
            let beside: Vec<i32> = beside.into_iter().filter(|b| b.0).map(|b| square + b.1).collect();
            if wanted.contains(&square) || beside.iter().any(|&n| wanted.contains(&n) && !open(n, tile(n))) {
                let mut back = Vec::new();
                let mut p = at;
                while p >= 0 {
                    back.push(p & (HELD_UP - 1));
                    p = from[&p];
                }
                back.reverse();
                return Some(way_view(&back, tile));
            }
            let mut next = Vec::new();
            let t = tile(square);
            let here = [floor, x, y];
            if is_hole(t) && at & HELD_UP == 0 {
                next.push(number([under(floor), x, y]) | HELD_UP);
            } else {
                next.extend(stairs.get(&here).filter(|_| is_stairs(t)).or(carried.get(&here)).map(|&to| number(to)));
                if t == ROPE && rope {
                    next.push(number([above(floor), x, y]) | HELD_UP);
                }
                next.extend(beside.into_iter().filter(|&n| open(n, tile(n))));
            }
            for n in next {
                from.entry(n).or_insert_with(|| {
                    queue.push_back(n);
                    at
                });
            }
        }
    }
    None
}

fn way_view(back: &[i32], mut tile: impl FnMut(i32) -> i32) -> WayView {
    let floor = back[0] >> 10;
    let leaves = back.iter().position(|at| at >> 10 != floor);
    let here = &back[..leaves.unwrap_or(back.len())];
    let path = here.iter().map(|at| At { x: at % GRID_SIZE, y: at >> 5 & 31 }).collect();
    let Some(leaves) = leaves else { return WayView { path, words: "Green: goal".into() } };
    let how = match tile(back[leaves - 1]) {
        t if is_stairs(t) => "stairs to",
        t if is_hole(t) => "drop to",
        ROPE => "rope to",
        _ => "altar to",
    };
    WayView { path, words: format!("Green: {how} {}", short_name(back[leaves] >> 10)) }
}

/// The way back to the stairs the party has used, or out of the labyrinth, over squares it has walked and no others: every
/// square and every end of it is one of those. Never over a hole, and by a door that swings one way only when there is no
/// other way.
pub fn back_way(ram: &[u8]) -> Option<WayView> {
    if !in_dungeon(ram) {
        return None;
    }
    let floor = ram.u8(FLOOR_ADDR);
    let party = Party { x: ram.u8(POS_X_ADDR), y: ram.u8(POS_Y_ADDR), facing: ram.u8(FACING_ADDR) & 3 };
    // The way out of Level 1 is at the map's edge, beside the square every adventure begins on.
    let mut ends = if floor == 0 { vec![[16, 31]] } else { vec![] };
    let mut walked = Vec::new();
    for (x, y) in (1..=30).flat_map(|y| (1..=30).map(move |x| (x, y))) {
        let here = (x, y) == (party.x, party.y);
        if !here && !is_visited(ram, floor, x, y) {
            continue;
        }
        let tile = ram.u8(MAP_RAM + y * GRID_SIZE + x);
        if is_stairs(tile) {
            ends.push([x, y]);
        }
        let shut = is_hole(tile) || DOORS.get(tile).is_some() || (tile & 0x40 != 0 && !SECRET_WALLS.contains(&tile));
        if here || !shut {
            walked.push((Square { x, y, how: How::Walked, sides: None }, !here && tile == 0x8b));
        }
    }
    for swings in [false, true] {
        let squares = walked.iter().filter(|(_, swing)| swings || !swing).map(|(square, _)| *square).collect();
        let sheet = Sheet { w: GRID_SIZE, h: GRID_SIZE, squares, party: Some(party), ..Sheet::default() };
        let Some(way) = sheet.way_back(&ends) else { continue };
        let out = way.path.last().is_some_and(|at| at[1] == 31);
        let mut words = way.words(if out { "the way out" } else { "the stairs" });
        if swings {
            words = format!("{}, by a door that may swing one way only", words.trim_end_matches('.'));
        }
        return Some(WayView { path: way.path.iter().map(|&[x, y]| At { x, y }).collect(), words });
    }
    Some(WayView { path: Vec::new(), words: "No way back over the squares you have walked".into() })
}

/// The floors that are walked, with the chests still shut on each.
fn shut_chests<'r>(ram: &'r [u8], cart: &'r Cart, wanted: impl Fn(i32) -> bool + 'r) -> impl Iterator<Item = (i32, Vec<(i32, i32)>)> + 'r {
    let floors = (0..FLOORS).filter(move |floor| !UNUSED.contains(floor) && wanted(*floor));
    floors.map(|floor| (floor, chests_of(ram, &cart.rom, &floor_of(ram, cart, floor), floor)))
}

/// Rare pieces and MITHRIL ORE still in their chests on the floors walked, floor by floor.
pub fn left_behind(ram: &[u8], cart: &Cart) -> Vec<Missed> {
    let rare = |id: i32| id == ITEM.ore || RARE.contains(&id) || cart.item(id).is_some_and(|item| item.is_gear() && !cart.is_listed(id));
    let mut out = Vec::new();
    for (floor, chests) in shut_chests(ram, cart, |floor| reached(ram, floor)) {
        let things: Vec<String> = chests
            .into_iter()
            .filter(|&(_, id)| id < 0x80 && rare(id))
            .map(|(at, id)| format!("{} ({},{})", contents(cart, id), at % GRID_SIZE, at / GRID_SIZE))
            .collect();
        if !things.is_empty() {
            out.push(Missed { place: place_name(floor), things });
        }
    }
    out
}

#[derive(Clone, Debug, PartialEq)]
pub struct OrderRow {
    pub name: String,
    pub price: i32,
    /// "Wpn" for a blow's factor, "Amr" for armour's.
    pub what: &'static str,
    pub now: i32,
    pub after: i32,
    pub worn: bool,
}
say::fields!(OrderRow { name, price, what, now, after, worn });

#[derive(Clone, Debug, PartialEq)]
pub struct OrdersOf {
    pub name: String,
    pub rows: Vec<OrderRow>,
}
say::fields!(OrdersOf { name, rows });

#[derive(Clone, Debug, PartialEq)]
pub struct Ore {
    pub place: String,
    pub at: String,
}
say::fields!(Ore { place, at });

#[derive(Clone, Debug, PartialEq)]
pub struct OrdersView {
    pub ores: i32,
    pub dark: bool,
    pub gold: u32,
    /// The smith opens once the Trial of Wisdom is passed.
    pub open: bool,
    pub members: Vec<OrdersOf>,
    /// Ores still in their chests on every floor, and where; none until the player asks.
    pub left: Option<Vec<Ore>>,
}
say::fields!(OrdersView { ores, dark, gold, open, members, left });

/// What MITHRIL ORE becomes in the smith's hands, before and after for each member; `ores` to tell where it lies.
pub fn orders_view(ram: &[u8], cart: &Cart, gold: u32, ores: bool) -> Option<OrdersView> {
    if ram.u16(HP_MAX_ADDR) == 0 {
        return None;
    }
    let slots = party(ram);
    let bags: Vec<Vec<i32>> = slots.iter().map(|&slot| bag_of(ram, slot)).collect();
    let count = |id: i32| bags.iter().flatten().filter(|&b| b & 0x7f == id).count() as i32;
    let row = |slot: i32, bag: &[i32], n: i32| {
        let item = cart.item(cart.rom.u8(SMITH + slot * 4 + n))?;
        let c = change(ram, cart, slot, bag, &put_on(cart, bag, item.kind, Some(item.id)));
        let blow = item.kind == crate::tables::WEAPON;
        let (now, after) = if blow { (c.now.attack, c.after.attack) } else { (c.now.defense, c.after.defense) };
        let what = if blow { "Wpn" } else { "Amr" };
        Some(OrderRow { name: title(&item.name), price: item.price, what, now, after, worn: bag.contains(&(item.id | 0x80)) })
    };
    let member = |(&slot, bag): (&i32, &Vec<i32>)| OrdersOf { name: name_of(ram, slot), rows: (0..4).filter_map(|n| row(slot, bag, n)).collect() };
    let left = || {
        let each = |(floor, chests): (i32, Vec<(i32, i32)>)| {
            let ore = move |(at, _)| Ore { place: place_name(floor), at: format!("({},{})", at % GRID_SIZE, at / GRID_SIZE) };
            chests.into_iter().filter(|&(_, id)| id == ITEM.ore).map(ore)
        };
        shut_chests(ram, cart, |_| true).flat_map(each).collect()
    };
    Some(OrdersView {
        ores: count(ITEM.ore),
        dark: count(DARK_BLOCK) > 0,
        gold,
        open: flag(ram, TRIALS, 3),
        members: slots.iter().zip(&bags).map(member).collect(),
        left: ores.then(left),
    })
}
