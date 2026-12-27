// SPDX-License-Identifier: GPL-3.0-only
//! A floor plan for games walked square by square in the first person: walls, doors, hidden ways, stairs, the squares
//! walked and those only seen, the player's arrow, and the way back over walked squares. A game makes a `Sheet` from its
//! own record. North is up, or the direction the player faces.

use crate::map::Point;
use mdui::{Colour, Gesture, Pen};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum How {
    Walked,
    /// Seen from another square.
    Seen,
    /// Known only from the full layout that the player asked for.
    Layout,
}

/// Its sides north, east, south, west: `o` open, `w` a wall, `d` a door, `h` a way through a wall that was found. Any
/// other letter is drawn open, but the way back never goes through it.
pub type Sides = [u8; 4];

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Square {
    pub x: i32,
    pub y: i32,
    pub how: How,
    pub sides: Option<Sides>,
}

/// `facing`: 0 north, 1 east, 2 south, 3 west; below 0 it is not known.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Party {
    pub x: i32,
    pub y: i32,
    pub facing: i32,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Sheet {
    pub w: i32,
    pub h: i32,
    pub squares: Vec<Square>,
    pub party: Option<Party>,
    /// Where the floor can be left.
    pub stairs: Vec<[i32; 2]>,
    pub pins: Vec<[i32; 2]>,
    /// The letters of notes on their squares.
    pub letters: Vec<([i32; 2], String)>,
}

const STEPS: [[i32; 2]; 4] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const WAYS: [&str; 4] = ["north", "east", "south", "west"];

/// The way from the player to an exit.
#[derive(Clone, Debug, PartialEq)]
pub struct Way {
    /// From the player's square to the end, both included.
    pub path: Vec<[i32; 2]>,
    pub doors: i32,
}

impl Way {
    pub fn steps(&self) -> usize {
        self.path.len() - 1
    }

    /// In one line; `end` names where it leads.
    pub fn words(&self, end: &str) -> String {
        let steps = self.steps();
        let [Some(from), Some(to)] = [0, 1].map(|n| self.path.get(n)) else { return format!("You are at {end}.") };
        let first = STEPS.iter().position(|step| [from[0] + step[0], from[1] + step[1]] == *to).map_or("", |d| WAYS[d]);
        let doors = match self.doors {
            0 => String::new(),
            1 => ", through 1 door, which may be locked".into(),
            n => format!(", through {n} doors, which may be locked"),
        };
        format!("{steps} {} to {end}, first {first}{doors}.", if steps == 1 { "step" } else { "steps" })
    }
}

impl Sheet {
    /// What the player faces, in words; empty when they are not on a square of the sheet.
    pub fn ahead(&self) -> &'static str {
        let on = |p: &Party| self.squares.iter().find(|q| (q.x, q.y) == (p.x, p.y)).map(|q| q.sides.map_or(b'o', |s| s[p.facing as usize & 3]));
        match self.party.as_ref().and_then(on) {
            Some(b'w') => "a wall",
            Some(b'd') => "a door",
            Some(b'h') => "a way through the wall",
            Some(b'o') => "open",
            _ => "",
        }
    }

    /// The shortest way from the player to the nearest of `ends`, over walked squares; of ways as long, the one with
    /// fewer doors. Only the end itself may be a square never walked.
    pub fn way_back(&self, ends: &[[i32; 2]]) -> Option<Way> {
        let p = self.party?;
        let walked: HashMap<[i32; 2], &Square> = self.squares.iter().filter(|q| q.how == How::Walked).map(|q| ([q.x, q.y], q)).collect();
        let start = [p.x, p.y];
        if !walked.contains_key(&start) {
            return None;
        }
        let goal: HashSet<[i32; 2]> = ends.iter().copied().collect();
        // Steps count first and doors second.
        let mut cost = HashMap::from([(start, (0, 0))]);
        let mut from: HashMap<[i32; 2], [i32; 2]> = HashMap::new();
        let mut open = vec![start];
        while !open.is_empty() {
            open.sort_by_key(|at| cost[at]);
            let at = open.remove(0);
            let (steps, doors) = cost[&at];
            if goal.contains(&at) {
                let mut path = vec![at];
                while let Some(before) = from.get(&path[path.len() - 1]) {
                    path.push(*before);
                }
                path.reverse();
                return Some(Way { path, doors });
            }
            let Some(q) = walked.get(&at) else { continue };
            for (d, step) in STEPS.iter().enumerate() {
                let side = q.sides.map_or(b'o', |s| s[d]);
                let to = [at[0] + step[0], at[1] + step[1]];
                let inside = (0..self.w).contains(&to[0]) && (0..self.h).contains(&to[1]);
                if !b"odh".contains(&side) || !inside || !(walked.contains_key(&to) || goal.contains(&to)) {
                    continue;
                }
                let next = (steps + 1, doors + i32::from(side == b'd'));
                if cost.get(&to).is_some_and(|c| *c <= next) {
                    continue;
                }
                cost.insert(to, next);
                from.insert(to, at);
                if !open.contains(&to) {
                    open.push(to);
                }
            }
        }
        None
    }

    /// The turn that has the player's direction up; 0 while it is not known.
    pub fn facing(&self) -> i32 {
        self.party.map_or(0, |p| p.facing.max(0) & 3)
    }

    /// Where a square goes when direction `turn` is up.
    pub fn turned(&self, [x, y]: [i32; 2], turn: i32) -> [i32; 2] {
        match turn & 3 {
            0 => [x, y],
            1 => [y, self.w - 1 - x],
            2 => [self.w - 1 - x, self.h - 1 - y],
            _ => [self.h - 1 - y, x],
        }
    }

    /// The square of this sheet that `turned` puts at a place.
    pub fn turned_back(&self, [x, y]: [i32; 2], turn: i32) -> [i32; 2] {
        match turn & 3 {
            0 => [x, y],
            1 => [self.w - 1 - y, x],
            2 => [self.w - 1 - x, self.h - 1 - y],
            _ => [y, self.h - 1 - x],
        }
    }

    /// The sheet with direction `turn` up.
    pub fn turn(&self, turn: i32) -> Sheet {
        let t = turn & 3;
        let at = |q: [i32; 2]| self.turned(q, t);
        let square = |q: &Square| {
            let [x, y] = at([q.x, q.y]);
            let sides = q.sides.map(|s| std::array::from_fn(|d| s[(d + t as usize) & 3]));
            Square { x, y, how: q.how, sides }
        };
        let party = |p: Party| {
            let [x, y] = at([p.x, p.y]);
            Party { x, y, facing: if p.facing < 0 { p.facing } else { (p.facing - t) & 3 } }
        };
        Sheet {
            w: if t % 2 == 1 { self.h } else { self.w },
            h: if t % 2 == 1 { self.w } else { self.h },
            squares: self.squares.iter().map(square).collect(),
            party: self.party.map(party),
            stairs: self.stairs.iter().map(|&q| at(q)).collect(),
            pins: self.pins.iter().map(|&q| at(q)).collect(),
            letters: self.letters.iter().map(|(q, text)| (at(*q), text.clone())).collect(),
        }
    }

    /// The same for a way on it.
    pub fn turn_way(&self, way: &Way, turn: i32) -> Way {
        Way { path: way.path.iter().map(|&q| self.turned(q, turn)).collect(), doors: way.doors }
    }

    /// What the marks that are on the sheet now mean. `stairs` names where the floor is left.
    pub fn key(&self, way: Option<&Way>, stairs: &str) -> String {
        let side = |letter: u8| self.squares.iter().any(|q| q.sides.is_some_and(|s| s.contains(&letter)));
        let how = |how: How| self.squares.iter().any(|q| q.how == how);
        let green = format!("Green: {stairs}.");
        let all = [
            (side(b'd'), "Amber: a door, which may be locked."),
            (side(b'h'), "Violet: a way through a wall."),
            (!self.stairs.is_empty(), &green),
            (how(How::Seen), "Darker: seen, not walked."),
            (how(How::Layout), "Dim: the full layout, not walked."),
            (way.is_some_and(|w| w.steps() > 0), "Gold dots: the way back."),
            (!self.pins.is_empty(), "Red: your pins."),
        ];
        all.iter().filter(|k| k.0).map(|k| k.1).collect::<Vec<_>>().join(" ")
    }
}

/// A game's colours. `paper` is what was never seen: far darker than `seen`, so that nobody takes one for the other.
#[derive(Clone, Copy, Debug)]
pub struct Look {
    pub paper: Colour,
    pub line: Colour,
    pub walked: Colour,
    pub seen: Colour,
    pub layout: Colour,
    pub wall: Colour,
    pub faint_wall: Colour,
    pub door: Colour,
    pub hidden: Colour,
    pub stairs: Colour,
    pub pin: Colour,
    pub party: Colour,
    pub letter: Colour,
    pub way: Colour,
}

/// Squares across the view when the map opens.
const ACROSS: f32 = 11.0;
/// How many times larger than that a square may be pinched.
const LARGEST: f32 = 3.0;

/// The size of a square in pixels, and the place of the sheet in the middle of the view, in squares.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Plan {
    cell: f32,
    centre: Point,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
enum Zoom {
    /// As it opens: large squares, with the player in the very middle, also at the floor's edge.
    #[default]
    Opening,
    Whole,
    /// This size, round the player, or round the place dragged to.
    At(f32, Option<Point>),
}

#[derive(Default)]
struct State {
    key: String,
    size: Point,
    room: Point,
    party: Option<[i32; 2]>,
    turn: i32,
    zoom: Zoom,
}

impl State {
    fn opening(&self) -> f32 {
        (self.room[0] / ACROSS).round().max(1.0)
    }

    /// The size at which all of the floor shows; a small floor is not made larger than the opening view.
    fn whole(&self) -> f32 {
        (self.room[0] / self.size[0]).min(self.room[1] / self.size[1]).floor().min(self.opening()).max(1.0)
    }

    fn plan(&self) -> Plan {
        let whole = Plan { cell: self.whole(), centre: self.size.map(|s| s / 2.0) };
        let (cell, place) = match self.zoom {
            Zoom::Opening => (self.opening(), None),
            Zoom::Whole => return whole,
            Zoom::At(cell, place) => (cell, place),
        };
        if cell <= whole.cell {
            return whole;
        }
        let centre = match place {
            Some(place) => std::array::from_fn(|i| {
                let half = self.room[i] / cell / 2.0;
                if half * 2.0 >= self.size[i] { self.size[i] / 2.0 } else { place[i].clamp(half, self.size[i] - half) }
            }),
            None => self.party.map_or(whole.centre, |p| p.map(|at| at as f32 + 0.5)),
        };
        Plan { cell, centre }
    }

    /// The page position of the sheet's corner, and the size of a square, both in whole pixels.
    fn lay(&self) -> (Point, f32) {
        let Plan { cell, centre } = self.plan();
        let cell = cell.round();
        ([0, 1].map(|i| (self.room[i] / 2.0 - centre[i] * cell).round()), cell)
    }
}

/// The map on a page: dragged with a finger, pinched out to the whole floor. With `Shown::track` it goes back to the
/// player, at the size they chose, when they take a step.
#[derive(Default)]
pub struct CrawlView(RefCell<State>);

/// What is shown now.
pub struct Shown<'a> {
    /// Another key is another floor: the view starts over.
    pub key: &'a str,
    pub sheet: &'a Sheet,
    /// How the sheet was turned.
    pub turn: i32,
    pub way: Option<&'a Way>,
    pub look: &'a Look,
    pub track: bool,
    /// Opens on the whole floor.
    pub whole: bool,
}

/// A floor that the game draws itself.
pub struct Plain<'a> {
    pub key: &'a str,
    /// Squares across and down, and the party's, both as turned.
    pub size: [i32; 2],
    pub party: Option<[i32; 2]>,
    pub turn: i32,
    pub track: bool,
    pub whole: bool,
    pub paper: Colour,
}

impl CrawlView {
    /// Fills the pen's box.
    pub fn draw(&self, pen: &mut Pen, v: &Shown) {
        let Shown { key, sheet, turn, track, whole, look, .. } = *v;
        let party = sheet.party.map(|p| [p.x, p.y]);
        let plain = Plain { key, size: [sheet.w, sheet.h], party, turn, track, whole, paper: look.paper };
        self.draw_own(pen, &plain, |pen, corner, cell| draw(pen, v, corner, cell));
    }

    /// The same with `draw`, which is given the place of the floor's corner and the size of a square, in whole pixels.
    pub fn draw_own(&self, pen: &mut Pen, v: &Plain, draw: impl FnOnce(&mut Pen, Point, f32)) {
        let s = &mut *self.0.borrow_mut();
        s.show(v, [pen.width.max(1.0), pen.height.max(1.0)]);
        let (corner, cell) = s.lay();
        pen.fill(0.0, 0.0, pen.width, pen.height, v.paper);
        pen.within([0.0, 0.0, pen.width, pen.height], |pen| draw(pen, corner, cell));
    }

    pub fn moved(&self, gesture: Gesture) {
        let s = &mut *self.0.borrow_mut();
        if s.key.is_empty() {
            return;
        }
        let now = s.plan();
        let cell = (now.cell * gesture.zoom).min(s.opening() * LARGEST);
        if cell <= s.whole() {
            s.zoom = Zoom::Whole;
            return;
        }
        // The place under the fingers goes with them.
        let centre = std::array::from_fn(|i| {
            let off = gesture.at[i] - s.room[i] / 2.0;
            now.centre[i] + off / now.cell - (off + gesture.by[i]) / cell
        });
        s.zoom = Zoom::At(cell, Some(centre));
        // Held at the edge, so that the way back begins at once.
        s.zoom = Zoom::At(cell, Some(s.plan().centre));
    }

    /// The square of the sheet as shown under a point of the map.
    pub fn square(&self, at: Point) -> Option<[i32; 2]> {
        let s = self.0.borrow();
        if s.key.is_empty() {
            return None;
        }
        let (corner, cell) = s.lay();
        let on: [i32; 2] = std::array::from_fn(|i| ((at[i] - corner[i]) / cell).floor() as i32);
        (0..2).all(|i| on[i] >= 0 && (on[i] as f32) < s.size[i]).then_some(on)
    }
}

impl State {
    fn show(&mut self, v: &Plain, room: Point) {
        if self.key != v.key {
            self.key = v.key.into();
            self.zoom = if v.whole { Zoom::Whole } else { Zoom::Opening };
        }
        let party = v.party;
        let turned = v.turn != self.turn;
        if let Zoom::At(cell, _) = self.zoom {
            if party.is_some() && ((v.track && party != self.party) || turned) {
                self.zoom = Zoom::At(cell, None);
            }
        }
        (self.party, self.turn, self.room) = (party, v.turn, room);
        self.size = v.size.map(|side| side as f32);
    }
}

fn draw(pen: &mut Pen, v: &Shown, [left, top]: Point, s: f32) {
    let look = v.look;
    let thin = (s / 24.0).round().max(1.0);
    let thick = (s / 8.0).round().max(2.0);
    let corner = |x: i32, y: i32| [left + x as f32 * s, top + y as f32 * s];
    // A box in parts of a square.
    let part = |pen: &mut Pen, [x, y]: [i32; 2], [px, py, w, h]: [f32; 4], colour: Colour| {
        let [cx, cy] = corner(x, y);
        pen.fill((cx + px * s).round(), (cy + py * s).round(), (w * s).round(), (h * s).round(), colour);
    };
    let (wide, high) = (pen.width, pen.height);
    let shown = |q: &&Square| {
        let [x, y] = corner(q.x, q.y);
        x + s > 0.0 && y + s > 0.0 && x < wide && y < high
    };
    let squares: Vec<&Square> = v.sheet.squares.iter().filter(shown).collect();
    for q in &squares {
        let [x, y] = corner(q.x, q.y);
        let ground = match q.how {
            How::Walked => look.walked,
            How::Seen => look.seen,
            How::Layout => look.layout,
        };
        pen.fill(x, y, s, s, ground);
        pen.fill(x, y, s, thin, look.line);
        pen.fill(x, y, thin, s, look.line);
    }
    // The walls of walked squares lie over the paler ones.
    let walked = |q: &&&Square| q.how == How::Walked;
    for q in squares.iter().filter(|q| !walked(q)).chain(squares.iter().filter(walked)) {
        let Some(sides) = q.sides else { continue };
        let wall = if walked(&q) { look.wall } else { look.faint_wall };
        for (d, side) in sides.into_iter().enumerate() {
            let [cx, cy] = corner(q.x, q.y);
            let (x, y) = (cx + if d == 1 { s - thick } else { 0.0 }, cy + if d == 2 { s - thick } else { 0.0 });
            let mut bar = |from: f32, long: f32, colour| {
                if d % 2 == 1 { pen.fill(x, y + from, thick, long, colour) } else { pen.fill(x + from, y, long, thick, colour) }
            };
            match side {
                b'w' => bar(0.0, s, wall),
                b'd' | b'h' => {
                    let post = (s / 4.0).round();
                    bar(0.0, post, wall);
                    bar(s - post, post, wall);
                    bar(post, s - 2.0 * post, if side == b'd' { look.door } else { look.hidden });
                }
                _ => {}
            }
        }
    }
    // Stairs: a ladder of two rails and three rungs.
    for &at in &v.sheet.stairs {
        let rail = (s * 0.08).round().max(2.0) / s;
        part(pen, at, [0.3, 0.2, rail, 0.6], look.stairs);
        part(pen, at, [0.7 - rail, 0.2, rail, 0.6], look.stairs);
        for rung in 0..3 {
            part(pen, at, [0.3, 0.28 + 0.2 * rung as f32, 0.4, rail], look.stairs);
        }
    }
    for &at in v.way.iter().flat_map(|w| &w.path[1..]) {
        let dot = (s * 0.16).round().max(3.0) / s;
        part(pen, at, [0.5 - dot / 2.0, 0.5 - dot / 2.0, dot, dot], look.way);
    }
    for &at in &v.sheet.pins {
        part(pen, at, [0.34, 0.12, 0.32, 0.32], look.pin);
        part(pen, at, [0.46, 0.44, 0.08, 0.3], look.pin);
    }
    let size = (s * 0.5).round();
    for ([x, y], text) in &v.sheet.letters {
        let [cx, cy] = corner(*x, *y);
        let width = pen.width_of(text, size);
        pen.text(text, cx + (s - width) / 2.0, cy + s * 0.54 + size * 0.35, size, look.letter);
    }
    let Some(p) = v.sheet.party else { return };
    if p.facing < 0 {
        return part(pen, [p.x, p.y], [0.2, 0.2, 0.6, 0.6], look.party);
    }
    // An arrowhead with a notch at its back, pointing up before it is turned.
    let [cx, cy] = corner(p.x, p.y).map(|at| at + s / 2.0);
    let turn = |[x, y]: Point| match p.facing & 3 {
        0 => [cx + x * s, cy + y * s],
        1 => [cx - y * s, cy + x * s],
        2 => [cx - x * s, cy - y * s],
        _ => [cx + y * s, cy - x * s],
    };
    pen.polygon(&[[0.0, -0.35], [0.32, 0.35], [0.0, 0.175], [-0.32, 0.35]].map(turn), look.party);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn square(x: i32, y: i32, how: How, sides: &[u8; 4]) -> Square {
        Square { x, y, how, sides: Some(*sides) }
    }

    /// Four walked squares in a row, a door between the second and the third; the exit lies north of the last.
    fn row() -> Sheet {
        let squares = vec![
            square(0, 1, How::Walked, b"wowo"),
            square(1, 1, How::Walked, b"wdwo"),
            square(2, 1, How::Walked, b"wowd"),
            square(3, 1, How::Walked, b"owwo"),
        ];
        Sheet { w: 5, h: 3, squares, party: Some(Party { x: 0, y: 1, facing: 1 }), stairs: vec![[3, 0]], ..Sheet::default() }
    }

    #[test]
    fn the_way_back_is_short_and_told() {
        let mut sheet = row();
        let way = sheet.way_back(&sheet.stairs).unwrap();
        assert_eq!((way.steps(), way.doors), (4, 1));
        assert_eq!(way.words("the stairs"), "4 steps to the stairs, first east, through 1 door, which may be locked.");
        assert_eq!(sheet.ahead(), "open");
        assert_eq!(sheet.key(Some(&way), "stairs"), "Amber: a door, which may be locked. Green: stairs. Gold dots: the way back.");
        assert_eq!(sheet.way_back(&[[0, 1]]).unwrap().words("the stairs"), "You are at the stairs.");
        sheet.squares[2].how = How::Seen;
        assert!(sheet.way_back(&sheet.stairs).is_none());
    }

    #[test]
    fn a_turned_sheet_keeps_its_places_together() {
        let sheet = row();
        for turn in 0..4 {
            let turned = sheet.turn(turn);
            let p = turned.party.unwrap();
            assert_eq!((p.facing, sheet.turned_back([p.x, p.y], turn)), ((1 - turn) & 3, [0, 1]));
            assert_eq!(turned.ahead(), "open");
            let way = turned.way_back(&turned.stairs).unwrap();
            assert_eq!(way.path, sheet.turn_way(&sheet.way_back(&sheet.stairs).unwrap(), turn).path);
        }
    }

    #[test]
    fn it_opens_at_the_party_and_is_pinched_out_to_the_whole_floor() {
        let (sheet, mut state) = (row(), State::default());
        let big = Sheet { w: 16, h: 16, ..sheet };
        let shown = |party: &Sheet, state: &mut State| {
            let at = party.party.map(|p| [p.x, p.y]);
            state.show(&Plain { key: "a", size: [16, 16], party: at, turn: 0, track: true, whole: false, paper: [0; 4] }, [880.0, 640.0]);
        };
        shown(&big, &mut state);
        assert_eq!(state.plan(), Plan { cell: 80.0, centre: [0.5, 1.5] });
        let view = CrawlView(RefCell::new(state));
        view.moved(Gesture { at: [440.0, 320.0], by: [0.0, 0.0], zoom: 0.75 });
        assert_eq!(view.0.borrow().plan().cell, 60.0);
        // A step brings it back to the party, at the size chosen.
        let mut on = big.clone();
        on.party = Some(Party { x: 8, y: 8, facing: 0 });
        shown(&on, &mut view.0.borrow_mut());
        assert_eq!(view.0.borrow().plan(), Plan { cell: 60.0, centre: [8.5, 8.5] });
        assert_eq!(view.square([440.0, 320.0]), Some([8, 8]));
        view.moved(Gesture { at: [0.0, 0.0], by: [0.0, 0.0], zoom: 0.1 });
        assert_eq!(view.0.borrow().plan(), Plan { cell: 40.0, centre: [8.0, 8.0] });
    }
}
