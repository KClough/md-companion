// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: it follows the play for the record, keeps that, and reads the rest from work RAM.
//!
//! Only events of play and the player's own pins change the record. The full layout and the guide notes are worked out
//! for the pages and never go into it.

use crate::compare::{found_card, kits, members, shop_card, shop_front, Card, Kit};
use crate::guide::{goals_of, is_checked, journal_of, notes_for, paper_of, place_name, Goal, JournalLine, Level, ShownNote, PAPER};
use crate::party::{party_view, MemberView};
use crate::places::{beside, ground_of, ways_out, where_is, whole_floor, Sides, Where, CASTLE, LAND_SIDE};
use crate::record::{Latest, Line, Marks, Place, PlayRecord};
use crate::shop::{front_table, shop_table, ShopTable};
use crate::survey::{survey, Survey};
use crate::watch::{Did, Event, Watch};
use mdpages::explored::base36;
use serde_json::Value;
use shared::follow::{Around, Follow, Frame, Record, Records};
use shared::{Bytes, View};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum How {
    Walked,
    /// Only seen from another square.
    Seen,
    /// Shown by the full layout.
    Layout,
}

#[derive(Clone, Debug, PartialEq)]
pub struct SheetSquare {
    pub x: i32,
    pub y: i32,
    pub how: How,
    /// The four sides below ground, or the ground above it (36 marks).
    pub sides: Option<Sides>,
    pub ground: Option<String>,
}

impl say::Say for SheetSquare {
    fn say(&self, at: &str, out: &mut String) {
        let how = match self.how {
            How::Walked => "walked",
            How::Seen => "seen",
            How::Layout => "layout",
        };
        let sides = self.sides.map(|s| s.iter().map(|&b| char::from(b)).collect::<String>());
        let fields: [(&str, &dyn say::Say); 5] =
            [("x", &self.x), ("y", &self.y), ("how", &how), ("sides", &sides), ("ground", &self.ground)];
        say::named(fields.into_iter().map(|(name, field)| (name.into(), field)).collect(), at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Pin {
    pub x: i32,
    pub y: i32,
    pub text: String,
}
say::fields!(Pin { x, y, text });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Party {
    pub x: i32,
    pub y: i32,
    /// -1 above ground.
    pub facing: i32,
}
say::fields!(Party { x, y, facing });

/// Every square of the land the party has seen, row by row.
#[derive(Clone, Debug, PartialEq)]
pub struct Seen(pub Arc<[bool]>);

impl say::Say for Seen {
    /// As runs in base 36, unseen first.
    fn say(&self, at: &str, out: &mut String) {
        let mut runs: Vec<String> = self.0.chunk_by(|a, b| a == b).map(|run| base36(run.len() as u64)).collect();
        if self.0.first() == Some(&true) {
            runs.insert(0, "0".into());
        }
        if self.0.last() == Some(&false) {
            runs.pop();
        }
        runs.join(".").say(at, out);
    }
}

/// How far round a walked square the console's picture has shown the land: two squares each way (224 pixels across).
const SEEN_ROUND: i32 = 2;

fn seen_squares(walked: &Marks<()>) -> Seen {
    let mut out = vec![false; (LAND_SIDE * LAND_SIDE) as usize];
    for cell in walked.cells() {
        let around = |at: i32| (at - SEEN_ROUND).max(0)..=(at + SEEN_ROUND).min(LAND_SIDE - 1);
        for y in around(cell / LAND_SIDE) {
            around(cell % LAND_SIDE).for_each(|x| out[(y * LAND_SIDE + x) as usize] = true);
        }
    }
    Seen(out.into())
}

/// For the land above ground, beyond the window of squares: what has been seen of the whole of it, and every pin and
/// stairway by its square on the land.
#[derive(Clone, Debug, PartialEq)]
pub struct LandView {
    pub seen: Seen,
    pub pins: Vec<Pin>,
    pub ways: Vec<[i32; 2]>,
}
say::fields!(LandView { seen, pins, ways });

/// One sheet of graph paper. Squares count from the paper's own corner; `left` and `top` say where that is on the floor
/// or the land.
#[derive(Clone, Debug, PartialEq)]
pub struct SheetView {
    pub key: String,
    pub title: &'static str,
    pub w: i32,
    pub h: i32,
    pub left: i32,
    pub top: i32,
    pub squares: Vec<SheetSquare>,
    pub ways: Vec<[i32; 2]>,
    pub pins: Vec<Pin>,
    pub party: Option<Party>,
    pub walked: usize,
    /// "explored" or "full".
    pub layer: &'static str,
    /// The full layout of this place was checked in the running game.
    pub checked: bool,
    /// The full layout is on this sheet now.
    pub full: bool,
    pub land: Option<LandView>,
}
say::fields!(SheetView { key, title, w, h, left, top, squares, ways, pins, party, walked, layer, checked, full, land });

#[derive(Clone, Debug, PartialEq)]
pub struct PlaceName {
    pub key: String,
    pub title: &'static str,
}
say::fields!(PlaceName { key, title });

#[derive(Clone, Debug, PartialEq)]
pub struct Book {
    /// False until a game is under way, and while a loaded moment is being looked up.
    pub on: bool,
    pub sheet: Option<SheetView>,
    /// In the order they were first entered.
    pub places: Vec<PlaceName>,
    pub here: Option<String>,
    pub notes: Vec<ShownNote>,
    pub hint: &'static str,
    pub note_level: &'static str,
    pub journal: Vec<JournalLine>,
    pub goals: Vec<Goal>,
    pub partial: bool,
    /// Something kept from before could not be read. It is left as it is, and a new record is kept beside it.
    pub unread: bool,
}
say::fields!(Book { on, sheet, places, here, notes, hint, note_level, journal, goals, partial, unread });

impl Default for Book {
    fn default() -> Self {
        Book {
            on: false,
            sheet: None,
            places: vec![],
            here: None,
            notes: vec![],
            hint: "",
            note_level: "off",
            journal: vec![],
            goals: vec![],
            partial: false,
            unread: false,
        }
    }
}

/// The party's exact place above ground, in pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub px: i32,
    pub py: i32,
}
say::fields!(Spot { px, py });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct LandNow {
    pub at: Option<Spot>,
}
say::fields!(LandNow { at });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Views {
    pub party: Vec<MemberView>,
    pub map: Option<Survey>,
    pub book: Book,
    pub card: Option<Card>,
    /// In a shop, from the keeper's first word: its list, or the table for the thing under the hand.
    pub compare: Option<ShopTable>,
    /// An enemy is on the screen.
    pub fight: bool,
    pub kit: Vec<Kit>,
    pub land: LandNow,
}
say::fields!(Views { party, map, book, card, compare, fight, kit, land });

/// The two choices for the map, from the player's menu.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Choices {
    /// The whole place, not only the squares walked.
    pub full: bool,
    pub notes: Level,
}

/// The names of a record: the whole, and what has come since. The first is number 1; a later one begins beside one that
/// cannot be read.
fn names_of(n: u32) -> [String; 2] {
    if n == 1 { ["record.json".into(), "latest.json".into()] } else { [format!("record-{n}.json"), format!("latest-{n}.json")] }
}
const MOST: u32 = 99;
/// Frames between two keepings of the whole record while things happen; a save, a load, a rewind and a new game are kept
/// at once.
const KEEP_EVERY: i64 = 3600;
/// Frames between two keepings of what has come since: while things happen, and while nothing does.
const LATEST_EVERY: i64 = 4;
const STILL_EVERY: i64 = 60;
/// The valley's sheet follows the party: this many squares each way.
const WINDOW: i32 = 25;
pub const PIN_LENGTH: usize = 40;
/// How long a find's card stays, in frames of play.
const FOUND_FRAMES: i64 = 900;
const FIGHT: i32 = 0x8f40;

/// The thing picked up last, until its time is over, a shop opens or play jumps.
struct Find {
    id: i32,
    frame: i64,
    /// Each record's bag at the look before it, to tell who picked it up.
    bags: HashMap<usize, Vec<i32>>,
    by: Option<usize>,
}

pub struct Companion {
    rom: Vec<u8>,
    records: Records,
    random: Box<dyn FnMut(&mut [u8])>,
    watch: Watch,
    record: PlayRecord,
    pub choices: Choices,
    /// The last frame played; none before the first.
    frame: Option<i64>,
    /// A jump the record has not heard of yet, with the name of the playthrough gone back to.
    renamed: Option<String>,
    here: Option<Where>,
    /// The land last stood on, to name it from below.
    land: Option<i32>,
    /// A place the player turned to, until the party moves to another.
    looking: Option<String>,
    kept_at: Option<i64>,
    latest_at: Option<i64>,
    /// Something has come since the whole record was kept.
    grown: bool,
    /// The files it is kept in, and whether the second is there.
    names: [String; 2],
    pair: bool,
    /// False on the title, where the record still holds the last game played.
    begun: bool,
    unread: bool,
    grounds: HashMap<i32, String>,
    /// Made for so many walked squares of one stretch of play, which only grow.
    seen: Option<((i64, usize), Seen)>,
    find: Option<Find>,
    bags: HashMap<usize, Vec<i32>>,
}

impl Companion {
    /// Takes up the latest record there is. One that cannot be read whole is never written over: the next free number is
    /// used from then on.
    fn open(rom: &[u8], around: Around) -> Self {
        let mut records = Records::new(around.notes);
        let mut found = (1, [None, None]);
        let mut free = 1;
        // Numbers are given in order, so the first pair of names without a file ends them.
        for n in 1..=MOST {
            let read = names_of(n).map(|name| records.read(&name));
            let none = read.iter().all(|r| matches!(r, Record::None));
            free = n;
            if none {
                break;
            }
            let kept = read.map(|r| if let Record::Kept(value) = r { Some(value) } else { None });
            if kept.iter().any(Option::is_some) {
                found = (n, kept);
            }
        }
        let (n, [whole, latest]) = found;
        let there = whole.is_some() || latest.is_some();
        let mut record = PlayRecord::new();
        let (mut unread, mut pair) = (false, latest.is_some());
        if there {
            let paired = whole.as_ref().is_some_and(|w| w.get("pair") == Some(&Value::Bool(true)));
            let missing = latest.is_none() && paired;
            let read = latest.and_then(Latest::read);
            let broken = pair && read.is_none();
            // A file the page itself could not read is missing here, though the other one tells of it.
            unread = !record.load(whole, read) || broken || missing;
        }
        let beside = if there { n + 1 } else { n };
        unread |= free > beside;
        pair &= !unread;
        Companion {
            rom: rom.to_vec(),
            records,
            random: around.random,
            watch: Watch::default(),
            record,
            choices: Choices::default(),
            frame: None,
            renamed: None,
            here: None,
            land: None,
            looking: None,
            kept_at: None,
            latest_at: None,
            grown: false,
            names: names_of(if there && !unread { n } else { free.max(beside) }),
            pair,
            begun: false,
            unread,
            grounds: HashMap::new(),
            seen: None,
            find: None,
            bags: HashMap::new(),
        }
    }

    /// After every frame; the new name of the run, if it has one.
    fn after_frame(&mut self, at: Frame) -> Option<String> {
        let number = at.number as i64;
        if self.renamed.is_none() && self.frame.is_some_and(|last| number <= last) {
            // The console was switched on again.
            self.watch = Watch::default();
        }
        self.frame = Some(number);
        let random = &mut self.random;
        let mut new_run = || {
            let mut bytes = [0; 12];
            random(&mut bytes);
            let letter = |b: &u8| char::from(b"0123456789abcdefghijklmnopqrstuvwxyz"[usize::from(*b) % 36]);
            format!("run{}", bytes.iter().map(letter).collect::<String>())
        };
        let (events, name) = self.watch.after_frame(at, &mut new_run);
        if self.renamed.take().is_some() {
            self.record.jumped(number);
            self.leave();
        }
        if let Some(name) = &name {
            self.record.named(name);
        }
        let last = events.len().wrapping_sub(1);
        for (i, event) in events.iter().enumerate() {
            self.event(number, event, i == last);
        }
        name
    }

    /// Play went to another moment or another game.
    fn leave(&mut self) {
        (self.here, self.looking, self.find) = (None, None, None);
        self.begun = false;
    }

    fn event(&mut self, frame: i64, e: &Event, last: bool) {
        self.record.event(frame, e);
        match &e.did {
            Did::Loaded(_) | Did::New | Did::Ended => self.leave(),
            Did::Here => self.begun = true,
            Did::Took(id, _) => self.find = Some(Find { id: *id, frame, bags: self.bags.clone(), by: None }),
            _ => {}
        }
        // The console may be switched off right after a save, and a new line of play must not be taken for the one before.
        if matches!(e.did, Did::Saved(_)) || self.record.forked {
            self.keep(frame);
        } else if last && self.record.changed {
            // All that a frame told is in: kept now, as the pages may not look again for a second of play when it runs
            // fast.
            self.keep_news(frame);
        }
    }

    /// Turns to a place of the book; none for the party's own.
    pub fn look_at(&mut self, place: Option<&str>) {
        match place {
            Some(key) if self.record.line().place(key).is_none() => {}
            _ => self.looking = place.map(str::to_string),
        }
    }

    /// Sets the player's own mark on a square; no text takes it away.
    pub fn pin(&mut self, place: &str, [x, y]: [i32; 2], text: &str) {
        let Some(p) = self.record.line().place(place) else { return };
        if x < 0 || y < 0 || x >= p.w || y >= p.h {
            return;
        }
        let cell = y * p.w + x;
        self.record.pin(place, cell, &text.trim().chars().take(PIN_LENGTH).collect::<String>());
        // Kept at once: nothing else tells of it.
        if self.record.changed {
            self.keep_news(self.frame.unwrap_or(0));
        }
    }

    fn keep_news(&mut self, frame: i64) {
        self.grown |= self.record.changed;
        if self.grown && self.kept_at.is_none_or(|at| (frame - at).abs() >= KEEP_EVERY) {
            self.keep(frame);
        } else {
            self.keep_latest(frame);
        }
    }

    fn keep(&mut self, frame: i64) {
        // Each tells that the other should be there.
        if !self.pair {
            self.keep_latest(frame);
        }
        self.records.keep(&self.names[0], &self.record.save());
        self.record.kept();
        self.grown = false;
        (self.kept_at, self.latest_at) = (Some(frame), Some(frame));
    }

    fn keep_latest(&mut self, frame: i64) {
        self.records.keep(&self.names[1], &self.record.latest());
        self.record.changed = false;
        self.pair = true;
        self.latest_at = Some(frame);
    }

    pub fn views(&mut self, ram: &[u8]) -> Views {
        let frame = self.frame.unwrap_or(0);
        let party = party_view(ram);
        let some = !party.is_empty();
        let mut card = None;
        if some {
            card = shop_card(&self.rom, ram);
            let now = members(ram);
            if card.is_some() || self.find.as_ref().is_some_and(|f| frame < f.frame || frame > f.frame + FOUND_FRAMES) {
                self.find = None;
            }
            if let Some(find) = &mut self.find {
                let count = |bag: Option<&Vec<i32>>| bag.map_or(0, |bag| bag.iter().filter(|&&b| b == find.id).count());
                let more = |m: &&crate::compare::Member| count(Some(&m.bag)) > count(find.bags.get(&m.slot));
                let by = now.iter().find(more).map(|m| m.slot);
                find.by = find.by.or(by);
                card = found_card(&self.rom, ram, find.id, find.by);
            }
            self.bags = now.into_iter().map(|m| (m.slot, m.bag)).collect();
        }
        let shop = card.as_ref().and_then(shop_table);
        let compare = shop.or_else(|| front_table(&shop_front(&self.rom, ram)?));
        let at = match where_is(ram) {
            Some(Where::Land { px, py, .. }) => Some(Spot { px, py }),
            _ => None,
        };
        Views {
            map: if some { survey(ram) } else { None },
            book: self.book(ram, frame),
            card,
            compare,
            fight: some && ram.u8(FIGHT) != 0,
            kit: if some { kits(&self.rom, ram) } else { vec![] },
            land: LandNow { at },
            party,
        }
    }

    fn book(&mut self, ram: &[u8], frame: i64) -> Book {
        self.record.seen(frame);
        let wait = if self.record.changed { LATEST_EVERY } else { STILL_EVERY };
        if (self.record.changed || self.begun) && self.latest_at.is_none_or(|at| (frame - at).abs() >= wait) {
            self.keep_news(frame);
        }
        if !self.begun || self.record.is_finding() || self.record.line().places.is_empty() {
            return Book::default();
        }
        // Only a square the record holds: while a stairway or a load is under way the numbers are half changed.
        let walked = |at: &Where| self.record.line().place(&at.key()).is_some_and(|p| p.walked.has(at.cell()));
        if let Some(now) = where_is(ram).filter(walked) {
            if self.here.is_some_and(|here| here.key() != now.key()) {
                self.looking = None;
            }
            self.here = Some(now);
            if let Where::Land { land, .. } = now {
                self.land = Some(land);
            }
        }
        let line = self.record.line();
        if self.looking.as_ref().is_some_and(|key| line.place(key).is_none()) {
            self.looking = None;
        }
        let here = self.here.map(|here| here.key());
        let key = self.looking.clone().or(here.clone());
        let Some(place) = key.map_or(line.places.last(), |key| line.place(&key)) else { return Book::default() };
        let sheet = (place.w > 0).then(|| {
            if place.key == "land" {
                let made_for = (self.record.stretch_id(), place.walked.len());
                let known = self.seen.take().filter(|s| s.0 == made_for);
                let seen = known.map_or_else(|| seen_squares(&place.walked), |s| s.1);
                self.seen = Some((made_for, seen.clone()));
                land_sheet(place, self.here, self.land, self.choices.full, &self.rom, &mut self.grounds, seen)
            } else {
                floor_sheet(place, self.here, self.choices.full, ram)
            }
        });
        let on = |x: i32, y: i32| place.walked.has(y * place.w + x);
        let (notes, hint) = notes_for(&place.key, on, self.choices.notes);
        let named = |p: &Place| PlaceName { key: p.key.clone(), title: place_name(&p.key, None) };
        let Line { places, .. } = line;
        Book {
            on: true,
            sheet,
            places: places.iter().map(named).collect(),
            here,
            notes,
            hint,
            note_level: self.choices.notes.name(),
            journal: journal_of(line, &self.rom),
            goals: goals_of(line),
            partial: self.record.is_partial(),
            unread: self.unread,
        }
    }
}

/// The four sides of a square as the party found them.
fn sides_of(p: &Place, cell: i32) -> Sides {
    [0, 1, 2, 3].map(|d| {
        // North and west walls are kept with a square, south and east ones with the next square.
        let at = if d == 1 || d == 2 { beside(p.w, p.h, cell, d) } else { cell };
        let v = p.found.get(at).copied().unwrap_or(0) & 15;
        let wall = if d % 2 == 0 { v % 3 } else { v / 3 };
        if p.hidden.contains(&(cell, d)) { b'h' } else { *b"owd".get(wall as usize).unwrap_or(&b'o') }
    })
}

/// A sheet's paper: where it lies and how big it is.
#[derive(Clone, Copy)]
struct Paper {
    left: i32,
    top: i32,
    w: i32,
    h: i32,
}

impl Paper {
    fn inside(&self, p: &Place, cell: i32) -> Option<[i32; 2]> {
        let (x, y) = (cell % p.w - self.left, cell / p.w - self.top);
        ((0..self.w).contains(&x) && (0..self.h).contains(&y)).then_some([x, y])
    }

    fn sheet(&self, p: &Place, squares: Vec<SheetSquare>, ways: impl IntoIterator<Item = i32>) -> SheetView {
        let pin = |(cell, text): (i32, &String)| self.inside(p, cell).map(|[x, y]| Pin { x, y, text: text.clone() });
        SheetView {
            key: p.key.clone(),
            title: "",
            w: self.w,
            h: self.h,
            left: self.left,
            top: self.top,
            squares,
            ways: ways.into_iter().filter_map(|cell| self.inside(p, cell)).collect(),
            pins: p.pins.iter().filter_map(pin).collect(),
            party: None,
            walked: p.walked.len(),
            layer: "explored",
            checked: false,
            full: false,
            land: None,
        }
    }
}

fn layer(full: bool) -> &'static str {
    if full { "full" } else { "explored" }
}

fn floor_sheet(p: &Place, here: Option<Where>, full: bool, ram: &[u8]) -> SheetView {
    let at = here.filter(|here| !here.is_land() && here.key() == p.key);
    let checked = is_checked(&p.key);
    let layout = at.filter(|_| full && checked).map(|at| whole_floor(ram, p.w, p.h, at.cell()));
    let known: BTreeMap<i32, Sides> = layout.iter().flatten().copied().collect();
    let corner = paper_of(&p.key);
    let [left, top] = corner.unwrap_or([0, 0]);
    let [w, h] = corner.map_or([p.w, p.h], |_| [PAPER, PAPER]);
    let square = |cell: i32, how: How, sides: Sides| SheetSquare {
        x: cell % p.w - left,
        y: cell / p.w - top,
        how,
        sides: Some(sides),
        ground: None,
    };
    let mut squares: Vec<SheetSquare> = Vec::new();
    let unwalked = layout.iter().flatten().filter(|(cell, _)| !p.walked.has(*cell));
    squares.extend(unwalked.map(|&(cell, sides)| square(cell, How::Layout, sides)));
    let seen = p.found.iter().filter(|(cell, v)| *v & 16 != 0 && !p.walked.has(*cell) && !known.contains_key(cell));
    squares.extend(seen.map(|(cell, _)| square(cell, How::Seen, sides_of(p, cell))));
    squares.extend(p.walked.cells().map(|cell| square(cell, How::Walked, known.get(&cell).copied().unwrap_or_else(|| sides_of(p, cell)))));
    let mut ways: Vec<i32> = p.ways.cells().collect();
    if layout.is_some() {
        for cell in ways_out(ram, p.w) {
            let reached = (0..4).any(|d| known.contains_key(&beside(p.w, p.h, cell, d)));
            if reached && !ways.contains(&cell) {
                ways.push(cell);
            }
        }
    }
    let party = at.map(|at| {
        let facing = if let Where::Floor { facing, .. } = at { facing } else { -1 };
        Party { x: at.at()[0] - left, y: at.at()[1] - top, facing }
    });
    let sheet = Paper { left, top, w, h }.sheet(p, squares, ways);
    SheetView { title: place_name(&p.key, None), party, layer: layer(full), checked, full: layout.is_some(), ..sheet }
}

fn land_sheet(
    p: &Place,
    here: Option<Where>,
    last_land: Option<i32>,
    full: bool,
    rom: &[u8],
    grounds: &mut HashMap<i32, String>,
    seen: Seen,
) -> SheetView {
    let at = here.filter(Where::is_land);
    let last = p.walked.cells().next_back().unwrap_or(0);
    let [cx, cy] = at.map_or([last % LAND_SIDE, last / LAND_SIDE], |at| at.at());
    let [left, top, w, h] = CASTLE;
    let in_castle = (left..left + w).contains(&cx) && (top..top + h).contains(&cy);
    let corner = |v: i32| (v - WINDOW / 2).clamp(0, LAND_SIDE - WINDOW);
    let paper = if in_castle { Paper { left, top, w, h } } else { Paper { left: corner(cx), top: corner(cy), w: WINDOW, h: WINDOW } };
    let mut squares = Vec::new();
    for (x, y) in (0..paper.h).flat_map(|y| (0..paper.w).map(move |x| (x, y))) {
        let cell = (paper.top + y) * LAND_SIDE + paper.left + x;
        let walked = p.walked.has(cell);
        if walked || (full && in_castle) {
            let ground = grounds.entry(cell).or_insert_with(|| ground_of(rom, cell % LAND_SIDE, cell / LAND_SIDE));
            let how = if walked { How::Walked } else { How::Layout };
            squares.push(SheetSquare { x, y, how, sides: None, ground: Some(ground.clone()) });
        }
    }
    let land = match at {
        Some(Where::Land { land, .. }) => Some(land),
        _ if last_land == Some(0) => Some(1),
        _ => last_land,
    };
    let square = |cell: i32| [cell % LAND_SIDE, cell / LAND_SIDE];
    let pin = |(cell, text): (i32, &String)| Pin { x: square(cell)[0], y: square(cell)[1], text: text.clone() };
    let whole = LandView { seen, pins: p.pins.iter().map(pin).collect(), ways: p.ways.cells().map(square).collect() };
    SheetView {
        title: place_name("land", if in_castle { Some(0) } else { land }),
        party: at.map(|at| Party { x: at.at()[0] - paper.left, y: at.at()[1] - paper.top, facing: -1 }),
        layer: layer(full),
        checked: in_castle,
        full: full && in_castle,
        land: Some(whole),
        ..paper.sheet(p, squares, p.ways.cells())
    }
}

/// The reader the pages and the program use; empty until it is opened.
#[derive(Default)]
pub struct Reader(pub Option<Companion>);

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Views {
        self.0.as_mut().map_or(Views::default(), |c| c.views(ram))
    }

    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(self)
    }
}

impl Follow for Reader {
    fn open(&mut self, rom: &[u8], _now: u64, around: Around) {
        self.0 = Some(Companion::open(rom, around));
    }

    fn after_frame(&mut self, at: Frame) -> Option<String> {
        self.0.as_mut()?.after_frame(at)
    }

    fn jumped(&mut self, at: Frame, name: &str) {
        if let Some(c) = &mut self.0 {
            c.watch.jumped(at, name);
            c.renamed = Some(name.into());
        }
    }

    /// `{"look": place or null}`, or `{"pin": {"place", "x", "y", "text"}}`.
    fn act(&mut self, action: &Value, _now: u64) {
        let Some(c) = &mut self.0 else { return };
        match action.get("look") {
            Some(Value::Null) => c.look_at(None),
            Some(Value::String(place)) => c.look_at(Some(place)),
            _ => {}
        }
        let Some(pin) = action.get("pin") else { return };
        let number = |name| pin.get(name).and_then(Value::as_i64).and_then(|n| i32::try_from(n).ok());
        let word = |name| pin.get(name).and_then(Value::as_str);
        if let (Some(place), Some(text), Some(x), Some(y)) = (word("place"), word("text"), number("x"), number("y")) {
            c.pin(place, [x, y], text);
        }
    }

    fn close(&mut self, _now: u64) {
        if let Some(c) = &mut self.0 {
            if c.record.changed {
                c.keep_news(c.frame.unwrap_or(0));
            }
        }
    }
}
