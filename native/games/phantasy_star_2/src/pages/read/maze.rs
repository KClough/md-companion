// SPDX-License-Identifier: GPL-3.0-only
//! One dungeon worked out: what can be walked, the ways between its floors with their letters, the way to a place, and what
//! the page shows of one floor.

use mdpages::say;
use super::atlas::{Atlas, Floor, Kind, Lead, HURTS, LEADS, WALL};
use super::floors::DOOR;
use crate::pages::tables::{Dungeon, CHEAP, DUNGEONS, IN_ORDER, LETTERS, STANDS, TOWNS};
use crate::ram::{chest, event, CHESTS};
use mdpages::ui::thousands;
use shared::starpages::Here;
use shared::Bytes;
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::rc::Rc;

/// A map, and a place on it in cells of 16 pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub map: i32,
    pub x: i32,
    pub y: i32,
}

/// Where the way of a dungeon leads: a place and what is there.
#[derive(Clone, Debug, PartialEq)]
pub struct Aim {
    pub what: String,
    pub at: Place,
}

/// The land of Dezolis.
const DEZOLIS: i32 = 0x03;

pub fn dungeon_of(map: i32) -> Option<&'static Dungeon> {
    DUNGEONS.iter().find(|d| d.floors.iter().any(|f| f.0 == map))
}

/// "1F", "B2"; empty where the place has one floor.
pub fn floor_label(map: i32) -> &'static str {
    dungeon_of(map).and_then(|d| d.floors.iter().find(|f| f.0 == map)).map_or("", |f| f.1)
}

/// "Shure 2F", "Paseo"; empty for a map without a name.
pub fn place_name(map: i32) -> String {
    match dungeon_of(map) {
        Some(d) => format!("{} {}", d.name, floor_label(map)).trim().into(),
        None => TOWNS.get(map).map_or(String::new(), |t| t.to_string()),
    }
}

/// The chests still shut that hold gear or a rare cure, by dungeon.
#[derive(Clone, Debug, PartialEq)]
pub struct Left {
    pub place: &'static str,
    pub left: Vec<String>,
}
say::fields!(Left { place, left });

pub fn treasure(atlas: &Atlas, ram: &[u8], item: impl Fn(i32) -> String) -> Vec<Left> {
    let of = |d: &'static Dungeon| {
        let mut left = Vec::new();
        for (map, floor) in d.floors {
            // What the shops hold cheaply is not worth a walk back.
            let worth = atlas.floor(*map).chests.iter().filter(|c| c.item != 0 && !CHEAP.contains(&c.item) && !chest(ram, c.id));
            left.extend(worth.map(|c| format!("{} {floor}", item(c.item)).trim().to_string()));
        }
        Left { place: d.name, left }
    };
    IN_ORDER.iter().filter_map(|&first| dungeon_of(first)).map(of).filter(|l| !l.left.is_empty()).collect()
}

/// A way off a floor as the page marks it.
#[derive(Clone, Debug)]
pub struct Sign {
    pub letter: String,
    pub kind: Kind,
    /// The cells that take it and can be walked up to.
    pub cells: Vec<usize>,
    /// The cell the letter stands on.
    pub x: i32,
    pub y: i32,
    pub to: Place,
}

/// The cells walked on one floor, and the number of the sign taken off it.
pub struct Leg {
    map: i32,
    cells: Vec<usize>,
    sign: Option<usize>,
}

/// How far each cell of a dungeon's floors is from a goal, by map.
type Field = HashMap<i32, Vec<u16>>;
/// A place no way leads from.
const FAR: u16 = u16::MAX;

/// Distances spreading from a goal: the cells reached at each distance, still to be gone on from.
struct Flood {
    far: Field,
    rings: Vec<Vec<(i32, usize)>>,
}

impl Flood {
    fn put(&mut self, map: i32, cell: usize, d: usize) {
        let old = &mut self.far.get_mut(&map).expect("a floor of this dungeon")[cell];
        if d < usize::from(*old) {
            *old = d as u16;
            if self.rings.len() <= d {
                self.rings.resize(d + 1, Vec::new());
            }
            self.rings[d].push((map, cell));
        }
    }
}

pub struct Maze {
    atlas: Rc<Atlas>,
    /// The dungeon's floors, in their order.
    pub maps: Vec<i32>,
    /// True where the party can stand; doors count as open.
    walk: HashMap<i32, Vec<bool>>,
    pub signs: BTreeMap<i32, Vec<Sign>>,
    /// The last goals asked for.
    fields: RefCell<Vec<(Place, Rc<Field>)>>,
}

/// The cells beside one, up, down, left and right.
fn around(c: usize, w: usize, size: usize) -> impl Iterator<Item = usize> {
    let x = c % w;
    let all = [(c >= w).then(|| c - w), (c + w < size).then_some(c + w), (x > 0).then(|| c - 1), (x < w - 1).then_some(c + 1)];
    all.into_iter().flatten()
}

/// The same with the corners.
fn near(c: usize, w: usize, size: usize) -> impl Iterator<Item = usize> {
    let (x, y, h) = ((c % w) as i32, (c / w) as i32, (size / w) as i32);
    let all = (y - 1..=y + 1).flat_map(move |y| (x - 1..=x + 1).map(move |x| (x, y)));
    let inside = move |&(x, y): &(i32, i32)| x >= 0 && y >= 0 && x < w as i32 && y < h;
    all.filter(inside).map(move |(x, y)| y as usize * w + x as usize).filter(move |&n| n != c)
}

/// Where a way taken at a cell comes up: a drop falls straight down from that cell.
fn land(l: &Lead, f: &Floor, c: usize) -> Place {
    if l.kind != Kind::Hole || f.tiles == 3 {
        return l.to;
    }
    let (first, w) = (l.cells[0], f.width);
    let step = |a: usize, b: usize| a as i32 - b as i32;
    Place { map: l.to.map, x: l.to.x + step(c % w, first % w), y: l.to.y + step(c / w, first / w) }
}

/// No cell of one is within `gap` cells of one of the other.
fn apart(a: &Sign, b: &Sign, w: usize, gap: usize) -> bool {
    let far = |c: usize, d: usize| (c % w).abs_diff(d % w).max((c / w).abs_diff(d / w)) > gap;
    a.cells.iter().all(|&c| b.cells.iter().all(|&d| far(c, d)))
}

/// The nth letter; the Control Tower's 69 chutes go on with two-figure numbers.
fn letter(n: usize) -> String {
    LETTERS.get(n..n + 1).map_or_else(|| (n - LETTERS.len() + 10).to_string(), String::from)
}

impl Maze {
    pub fn new(atlas: Rc<Atlas>, map: i32) -> Maze {
        let mut maps: Vec<i32> = dungeon_of(map).map_or(vec![map], |d| d.floors.iter().map(|f| f.0).collect());
        // Skure and the Crevice are ways between two parts of Dezolis, so the way through them runs over it.
        if maps.contains(&0x01) || maps.contains(&0x14) {
            maps.push(DEZOLIS);
        }
        let walk = maps.iter().map(|&m| (m, vec![false; atlas.floor(m).cells.len()])).collect();
        let mut maze = Maze { atlas, maps, walk, signs: BTreeMap::new(), fields: RefCell::default() };
        maze.fill(map);
        maze.mark();
        maze.name();
        maze
    }

    pub fn floor(&self, map: i32) -> &Floor {
        self.atlas.floor(map)
    }

    fn cell(&self, at: Place) -> usize {
        at.y as usize * self.floor(at.map).width + at.x as usize
    }

    /// Where a way taken at a cell ends: a pit over a pit drops the party further still.
    fn lands(&self, l: &Lead, f: &Floor, c: usize) -> Place {
        let mut at = land(l, f, c);
        for _ in &self.maps {
            if !self.maps.contains(&at.map) {
                break;
            }
            let under = self.floor(at.map);
            let cell = self.cell(at);
            let pit = under.cells.get(cell).is_some_and(|v| v & (WALL | LEADS) == LEADS);
            match under.lead(cell).filter(|l| pit && l.kind == Kind::Hole) {
                Some(next) => at = land(next, under, cell),
                None => break,
            }
        }
        at
    }

    /// Marks everything that can be walked to from every way in.
    fn fill(&mut self, map: i32) {
        let mut todo = self.atlas.ways_into(&self.maps);
        let has = |m: i32| self.maps.contains(&m);
        // Where a scene or a thing puts the party: Gaira, the space port, Noah, the sea way ($2E68, $9CDC).
        let put = [(map == 0x41, map, 0x05, 0x2b), (has(0x01), DEZOLIS, 0x3c, 0x4f), (has(0x63), 0x63, 0x21, 0x35), (has(0x13), 0x13, 0x70, 0x17)];
        todo.extend(put.into_iter().filter(|p| p.0).map(|(_, map, x, y)| Place { map, x, y }));
        let mut walk = std::mem::take(&mut self.walk);
        while let Some(at) = todo.pop() {
            let Some(seen) = walk.get_mut(&at.map) else { continue };
            let f = self.floor(at.map);
            let (w, size) = (f.width, f.cells.len());
            // Nobody walks where a thing stands.
            let things = f.things.iter().filter(|t| STANDS.contains(&t.kind)).map(|t| (t.x, t.y));
            let solid: BTreeSet<usize> = f.chests.iter().map(|c| (c.x, c.y)).chain(things).map(|(x, y)| y as usize * w + x as usize).collect();
            let start = self.cell(at);
            if start >= size || seen[start] || f.cells[start] & WALL != 0 {
                continue;
            }
            seen[start] = true;
            let mut stack = vec![start];
            while let Some(c) = stack.pop() {
                for n in around(c, w, size) {
                    if f.cells[n] & LEADS != 0 {
                        todo.extend(f.lead(n).filter(|l| self.maps.contains(&l.to.map)).map(|l| self.lands(l, f, n)));
                    } else if f.cells[n] & WALL == 0 && !seen[n] && !solid.contains(&n) {
                        seen[n] = true;
                        stack.push(n);
                    }
                }
            }
        }
        self.walk = walk;
    }

    /// Finds the signs of every floor.
    fn mark(&mut self) {
        for &m in &self.maps {
            let f = self.floor(m);
            let (w, size) = (f.width, f.cells.len());
            let walk = &self.walk[&m];
            let mut list: Vec<Sign> = Vec::new();
            for l in &f.leads {
                let mut left: Vec<usize> = l.cells.iter().copied().filter(|&c| around(c, w, size).any(|n| walk[n])).collect();
                while !left.is_empty() {
                    let mut cells = vec![left.remove(0)];
                    let mut i = 0;
                    while i < cells.len() {
                        for n in near(cells[i], w, size) {
                            if let Some(at) = left.iter().position(|&c| c == n) {
                                cells.push(left.remove(at));
                            }
                        }
                        i += 1;
                    }
                    let mut sorted = cells.clone();
                    sorted.sort_unstable();
                    let mid = sorted[cells.len() >> 1];
                    let to = self.lands(l, f, mid);
                    list.push(Sign { letter: String::new(), kind: l.kind, cells, x: (mid % w) as i32, y: (mid / w) as i32, to });
                }
            }
            // Pits side by side that drop to the same floor have one letter.
            let mut i = 0;
            while i < list.len() {
                let joins = |a: &Sign, b: &Sign| {
                    a.kind == b.kind
                        && a.to.map == b.to.map
                        && if a.kind == Kind::Hole { !apart(a, b, w, if f.tiles == 3 { 999 } else { 13 }) } else { a.to == b.to }
                };
                while let Some(k) = (i + 1..list.len()).find(|&k| joins(&list[i], &list[k])) {
                    let other = list.remove(k);
                    list[i].cells.extend(other.cells);
                }
                i += 1;
            }
            list.sort_by_key(|s| (s.y >> 2, s.x));
            self.signs.insert(m, list);
        }
    }

    /// Gives the letters: one for the two ends of a stair, the stairs before the pits.
    fn name(&mut self) {
        let outside: BTreeSet<i32> = self.signs.values().flatten().map(|s| s.to.map).filter(|m| !self.maps.contains(m)).collect();
        let mut next = 0;
        for pits in [false, true] {
            for m in self.maps.clone() {
                for i in 0..self.signs[&m].len() {
                    let s = &self.signs[&m][i];
                    if !s.letter.is_empty() || (s.kind == Kind::Hole) != pits {
                        continue;
                    }
                    let out = !self.maps.contains(&s.to.map) && outside.len() < 2;
                    let name = if out { "OUT".into() } else { letter(next) };
                    let back = if out { None } else { self.partner(m, s) };
                    next += usize::from(!out);
                    let mut give = |m: i32, i: usize| {
                        let letter = &mut self.signs.get_mut(&m).expect("a floor of this dungeon")[i].letter;
                        if letter.is_empty() {
                            letter.clone_from(&name);
                        }
                    };
                    give(m, i);
                    if let Some((m, i)) = back {
                        give(m, i);
                    }
                }
            }
        }
    }

    /// The other end of a stair: the sign beside where it comes up that leads back beside it.
    fn partner(&self, map: i32, s: &Sign) -> Option<(i32, usize)> {
        if s.kind == Kind::Hole {
            return None;
        }
        let gap = |a: Place, b: &Sign| (a.x - b.x).abs().max((a.y - b.y).abs());
        let back = |o: &Sign| o.kind != Kind::Hole && o.to.map == map && gap(s.to, o) <= 4 && gap(o.to, s) <= 4;
        let there = self.signs.get(&s.to.map)?.iter().enumerate();
        there.filter(|(_, o)| back(o)).min_by_key(|(_, o)| gap(s.to, o)).map(|(i, _)| (s.to.map, i))
    }

    /// How far every cell of the dungeon is from standing beside the goal, or on it.
    fn field(&self, goal: Place) -> Rc<Field> {
        if let Some((_, made)) = self.fields.borrow().iter().find(|(of, _)| *of == goal) {
            return made.clone();
        }
        let far = self.walk.iter().map(|(&m, cells)| (m, vec![FAR; cells.len()])).collect();
        let mut flood = Flood { far, rings: Vec::new() };
        // From where a way comes up to the cells that take it.
        let mut comes: HashMap<(i32, usize), Vec<(i32, usize)>> = HashMap::new();
        for &m in &self.maps {
            let f = self.floor(m);
            for &c in self.signs[&m].iter().flat_map(|s| &s.cells) {
                if let Some(l) = f.lead(c) {
                    let to = self.lands(l, f, c);
                    comes.entry((to.map, self.cell(to))).or_default().push((m, c));
                }
            }
        }
        if let Some(walk) = self.walk.get(&goal.map) {
            let (at, w) = (self.cell(goal), self.floor(goal.map).width);
            if walk.get(at) == Some(&true) {
                flood.put(goal.map, at, 0);
            } else {
                // A thing, or a way off: every place beside it will do.
                let sign = self.signs[&goal.map].iter().find(|s| s.cells.contains(&at));
                for &c in sign.map_or(&vec![at], |s| &s.cells) {
                    for n in around(c, w, walk.len()).filter(|&n| walk[n]) {
                        flood.put(goal.map, n, 0);
                    }
                }
            }
        }
        let mut d = 0;
        while d < flood.rings.len() {
            for (m, c) in std::mem::take(&mut flood.rings[d]) {
                if usize::from(flood.far[&m][c]) != d {
                    continue;
                }
                let (f, walk) = (self.floor(m), &self.walk[&m]);
                let cost = if f.cells[c] & HURTS != 0 { 7 } else { 1 };
                for n in around(c, f.width, walk.len()).filter(|&n| walk[n]) {
                    flood.put(m, n, d + cost);
                }
                for &(m, c) in comes.get(&(m, c)).into_iter().flatten() {
                    // The cell of the way itself, then those beside it.
                    if usize::from(flood.far[&m][c]) <= d + 1 {
                        continue;
                    }
                    flood.far.get_mut(&m).expect("a floor of this dungeon")[c] = d as u16 + 1;
                    let walk = &self.walk[&m];
                    for n in around(c, self.floor(m).width, walk.len()).filter(|&n| walk[n]) {
                        flood.put(m, n, d + 2);
                    }
                }
            }
            d += 1;
        }
        let far = Rc::new(flood.far);
        let mut fields = self.fields.borrow_mut();
        if fields.len() > 8 {
            fields.clear();
        }
        fields.push((goal, far.clone()));
        far
    }

    /// The way to a goal, floor by floor; None when there is none.
    pub fn route(&self, from: Place, goal: Place) -> Option<Vec<Leg>> {
        if !self.maps.contains(&from.map) || !self.maps.contains(&goal.map) {
            return None;
        }
        let far = self.field(goal);
        let (mut map, mut c) = (from.map, self.cell(from));
        let mut legs = vec![Leg { map, cells: vec![c], sign: None }];
        for _ in 0..6000 {
            let field = &far[&map];
            let here = *field.get(c)?;
            if here == 0 {
                return Some(legs);
            }
            let f = self.floor(map);
            let best = around(c, f.width, field.len()).filter(|&n| field[n] < FAR).min_by_key(|&n| field[n])?;
            if field[best] > here {
                return None;
            }
            let leg = legs.last_mut().expect("the first leg");
            leg.cells.push(best);
            c = best;
            if let Some(l) = f.lead(best).filter(|_| f.cells[best] & LEADS != 0) {
                leg.sign = self.signs[&map].iter().position(|s| s.cells.contains(&best));
                let to = self.lands(l, f, best);
                (map, c) = (to.map, self.cell(to));
                legs.push(Leg { map, cells: vec![c], sign: None });
            }
        }
        None
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Frame {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}
say::fields!(Frame { x, y, width, height });

#[derive(Clone, Debug, PartialEq)]
pub struct Marked {
    pub letter: String,
    pub x: i32,
    pub y: i32,
    pub to: String,
    pub at: i32,
    /// "up", "down" or "out".
    pub turn: &'static str,
    pub hole: bool,
    /// The way goes through it.
    pub on: bool,
}
say::fields!(Marked { letter, x, y, to, at, turn, hole, on });

#[derive(Clone, Debug, PartialEq)]
pub struct Box {
    pub n: usize,
    pub id: i32,
    pub x: i32,
    pub y: i32,
    /// "shut", "open" or "locked".
    pub state: &'static str,
    pub holds: String,
    pub on: bool,
}
say::fields!(Box { n, id, x, y, state, holds, on });

#[derive(Clone, Debug, PartialEq)]
pub struct Door {
    pub x: i32,
    pub y: i32,
    pub needs: &'static str,
}
say::fields!(Door { x, y, needs });

/// What the way leads to, the letters to take one after the other, and where the first comes up.
#[derive(Clone, Debug, PartialEq)]
pub struct Aimed {
    pub what: String,
    pub letters: Vec<String>,
    pub first: String,
}
say::fields!(Aimed { what, letters, first });

/// One floor as the page draws it.
#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
    pub map: i32,
    /// The floor the party is on.
    pub here: i32,
    pub title: String,
    pub above: Option<i32>,
    pub below: Option<i32>,
    /// The part of the floor that is drawn, in cells of 16 pixels. All places below count from its corner.
    pub r#box: Frame,
    /// A digit for each cell: 0 nothing known, 1 floor, 2 floor not yet seen, 3 it hurts, 4 a pit, 5 a pit not yet seen, 6 a
    /// wall.
    pub cells: String,
    /// The help asked for: letters, what is in the chests, the way.
    pub ways: bool,
    pub signs: Vec<Marked>,
    pub chests: Vec<Box>,
    pub doors: Vec<Door>,
    pub party: Option<Here>,
    /// Runs of cells of the way on this floor.
    pub route: Vec<Vec<usize>>,
    pub aim: Option<Aimed>,
}

impl say::Say for Plan {
    fn say(&self, at: &str, out: &mut String) {
        let fields: Vec<(&str, &dyn say::Say)> = vec![
            ("map", &self.map),
            ("here", &self.here),
            ("title", &self.title),
            ("above", &self.above),
            ("below", &self.below),
            ("box", &self.r#box),
            ("cells", &self.cells),
            ("ways", &self.ways),
            ("signs", &self.signs),
            ("chests", &self.chests),
            ("doors", &self.doors),
            ("party", &self.party),
            ("route", &self.route),
            ("aim", &self.aim),
        ];
        say::named(fields.into_iter().map(|(name, value)| (name.to_string(), value)).collect(), at, out);
    }
}

/// What `plan` is asked for.
pub struct Wanted<'a> {
    pub show: i32,
    pub here: Place,
    pub facing: i32,
    pub ways: bool,
    /// The blocks seen, as `Book::seen` gives them.
    pub seen: String,
    pub ram: &'a [u8],
    pub aim: Option<Aim>,
    pub item: &'a dyn Fn(i32) -> String,
    pub needs: fn(i32) -> &'static str,
}

pub fn plan(maze: &Maze, o: &Wanted) -> Plan {
    let (f, walk, all) = (maze.floor(o.show), &maze.walk[&o.show], &maze.signs[&o.show]);
    let w = f.width;
    let seen = o.seen.as_bytes();
    let known = |c: usize| seen.get(c / w / 2 * (w / 2) + c % w / 2) != Some(&b'0');
    let pits: BTreeSet<usize> = all.iter().filter(|s| s.kind == Kind::Hole).flat_map(|s| s.cells.iter().copied()).collect();
    let cell = |x: i32, y: i32| y as usize * w + x as usize;

    let (mut x0, mut y0, mut x1, mut y1) = (w, f.height, 0, 0);
    let walked = (0..walk.len()).filter(|&c| walk[c]);
    for c in walked.chain(all.iter().map(|s| cell(s.x, s.y))) {
        (x0, x1) = (x0.min(c % w), x1.max(c % w));
        (y0, y1) = (y0.min(c / w), y1.max(c / w));
    }
    let (x0, y0) = (x0.saturating_sub(1), y0.saturating_sub(1));
    let (columns, rows) = (w.min(x1 + 2).saturating_sub(x0), f.height.min(y1 + 2).saturating_sub(y0));
    let frame = Frame { x: x0 as i32, y: y0 as i32, width: columns as i32, height: rows as i32 };
    let digit = |c: usize| {
        let edge = |c: usize| near(c, w, walk.len()).any(|n| walk[n] && known(n));
        match (walk[c], known(c)) {
            (true, true) => if f.cells[c] & HURTS != 0 { '3' } else { '1' },
            (true, false) => if o.ways { '2' } else { '0' },
            (false, true) if pits.contains(&c) => '4',
            (false, false) if pits.contains(&c) => if o.ways { '5' } else { '0' },
            (false, true) if edge(c) => '6',
            _ => '0',
        }
    };
    let cells = (y0..y0 + rows).flat_map(|y| (x0..x0 + columns).map(move |x| y * w + x)).map(digit).collect();

    let order: Vec<i32> = maze.maps.iter().copied().filter(|&m| dungeon_of(m).is_some()).collect();
    let place = |map: i32| order.iter().position(|&m| m == map);
    let level = place(o.show);
    let aim = o.aim.as_ref().filter(|_| o.ways);
    let legs = aim.and_then(|aim| maze.route(o.here, aim.at));
    let taken: Vec<(i32, usize)> = legs.iter().flatten().filter_map(|l| Some((l.map, l.sign?))).collect();
    let sign = |(i, s): (usize, &Sign)| Marked {
        letter: if o.ways { s.letter.clone() } else { String::new() },
        x: s.x - frame.x,
        y: s.y - frame.y,
        to: if place(s.to.map).is_some() { floor_label(s.to.map).into() } else { place_name(s.to.map) },
        at: s.to.map,
        turn: match place(s.to.map) {
            None => "out",
            to if to > level => "up",
            _ => "down",
        },
        hole: s.kind == Kind::Hole,
        on: taken.contains(&(o.show, i)),
    };
    let shown = |s: &Sign| o.ways || known(cell(s.x, s.y)) || s.cells.iter().any(|&c| known(c));
    let chests = f.chests.iter().enumerate().filter(|(_, c)| o.ways || known(cell(c.x, c.y)));
    let chest = |(i, c): (usize, &super::atlas::Chest)| {
        let flag = o.ram.u8(CHESTS + c.id);
        let holds = match (c.item, c.meseta) {
            _ if !o.ways => String::new(),
            (0, 0) => "empty".into(),
            (0, meseta) => format!("{} MST", thousands(meseta)),
            (item, _) => (o.item)(item),
        };
        let state = if flag & 0x7f != 0 { "open" } else if flag & 0x80 != 0 { "locked" } else { "shut" };
        let on = o.aim.as_ref().is_some_and(|a| a.at == Place { map: o.show, x: c.x, y: c.y });
        Box { n: i + 1, id: c.id, x: c.x - frame.x, y: c.y - frame.y, state, holds, on }
    };
    let doors = f.things.iter().filter(|t| DOOR.contains(&t.kind) && !event(o.ram, t.id) && (o.ways || known(cell(t.x, t.y))));
    let first = taken.first().map(|&(m, i)| maze.signs[&m][i].to.map);
    let label = |map: i32| Some(floor_label(map).to_string()).filter(|l| !l.is_empty()).unwrap_or_else(|| place_name(map));
    let own = |c: usize| (c / w - y0) * columns + c % w - x0;
    Plan {
        map: o.show,
        here: o.here.map,
        title: place_name(o.show),
        above: level.and_then(|n| order.get(n + 1)).copied(),
        below: level.and_then(|n| order.get(n.checked_sub(1)?)).copied(),
        r#box: frame,
        cells,
        ways: o.ways,
        signs: all.iter().enumerate().filter(|(_, s)| shown(s)).map(sign).collect(),
        chests: chests.map(chest).collect(),
        doors: doors.map(|t| Door { x: t.x - frame.x, y: t.y - frame.y, needs: if o.ways { (o.needs)(t.id) } else { "" } }).collect(),
        party: (o.here.map == o.show).then(|| Here { x: o.here.x - frame.x, y: o.here.y - frame.y, facing: o.facing }),
        route: legs.iter().flatten().filter(|l| l.map == o.show).map(|l| corners(&l.cells, w).map(own).collect()).collect(),
        aim: legs.as_ref().zip(aim).map(|(_, aim)| Aimed {
            what: aim.what.clone(),
            letters: taken.iter().map(|&(m, i)| maze.signs[&m][i].letter.clone()).filter(|l| !l.is_empty()).collect(),
            first: first.map_or(String::new(), label),
        }),
    }
}

/// A way's cells without those in the middle of a straight stretch.
fn corners(cells: &[usize], w: usize) -> impl Iterator<Item = usize> + '_ {
    let turns = move |i: usize| {
        let step = |i: usize| cells[i] as i64 - cells[i - 1] as i64;
        i == 0 || i == cells.len() - 1 || step(i) != step(i + 1) || step(i).unsigned_abs() as usize > w
    };
    (0..cells.len()).filter(move |&i| turns(i)).map(|i| cells[i])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cells_and_corners() {
        assert_eq!(around(0, 4, 12).collect::<Vec<_>>(), [4, 1]);
        assert_eq!(near(5, 4, 12).count(), 8);
        assert_eq!(corners(&[1, 2, 3, 7, 11, 10], 4).collect::<Vec<_>>(), [1, 3, 11, 10]);
        assert_eq!([letter(0), letter(26), letter(52)], ["A", "a", "10"]);
        assert_eq!((place_name(0x18), place_name(4), floor_label(0x0d)), ("Shure 2F".into(), "Paseo".into(), ""));
    }
}
