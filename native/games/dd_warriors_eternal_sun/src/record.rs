// SPDX-License-Identifier: GPL-3.0-only
//! The companion's record of one player's games.
//!
//! What happened is kept as a list of small entries, in the order it happened: squares walked, what the game marked as
//! found, ways used, the journal's events and the player's own pins. The map, the journal and the goals are all worked
//! out from that list and from nothing else.
//!
//! A game does not run in one line: the player loads an earlier save, a saved state, or rewinds. So the list is kept in
//! stretches. A stretch is play without a jump in time, and it knows which stretch it went on from and how many of that
//! one's entries had happened by then. Going back begins a new stretch there; what came after stays with the stretch it
//! belongs to.
//! - A save of the game's own is remembered as its slot, a sum of its bytes and the place in the list. Two parties with
//!   the same names on the same spot are told apart by the slot and by which of the two was written there last, as in the
//!   save memory itself.
//! - Every stretch is a run of play with a name of its own (`watch::Run`), which every state saved on it carries. So a
//!   state says for certain which stretch it is from, however alike two of them are. It gets what happened on that
//!   stretch up to its own frame, then on the one before up to where that was left, and so on. When the app was closed
//!   the last moments may not have been kept: the name also counts squares and lines, which says whether any are missing.
//!   A name that no stretch has gets nothing.
//! - A state from before such names brings back its playthrough's name and frame number; those and the moment of play find
//!   the stretch. Where several stretches fit, only what they have in common is taken, and where none does, nothing. A
//!   little too little is better than another party's map.
//! - Such a state may also be from the last moments of a stretch the app was closed on. That cannot be proved: it gets
//!   what was sure when that stretch was last kept, if the party can have come from there to where it stands, and the
//!   record says that it is not certain.
//! - A new party goes on from nothing. So does a save or a state this record has never seen, and then the record says that
//!   a part is missing.
//!
//! The form in the files is that of earlier versions of the app.

use crate::party::{party_news, Followed};
use crate::told::Slot;
use crate::watch::{Back, Did, Event, Instant, Run, Step};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// A place in the record: a stretch, and how many of its entries had happened.
type Point = (i64, usize);

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "k", rename_all = "lowercase")]
enum Entry {
    /// Walked onto a square; `size` the first time on a floor.
    Walk {
        f: i64,
        place: String,
        cell: i32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        size: Option<String>,
    },
    /// Marked by the game as found: "cell:value" by commas, with walls in the value's low digit.
    Found { f: i64, place: String, cells: String },
    /// Stairs: the square of a floor that leads off it, or the one above ground they are on.
    Way { f: i64, place: String, cell: i32 },
    /// Walked through a wall: from a square, in a direction.
    Hidden { f: i64, place: String, cell: i32, d: usize },
    /// The party as it stood when its gains were last told: each one's name, level, whether down, and experience.
    People { f: i64, place: String, who: String },
    /// For the journal.
    Event { f: i64, id: String, what: String, place: String },
    /// The player's own mark on a square; empty takes it away.
    Pin { f: i64, place: String, cell: i32, text: String },
}

impl Entry {
    fn parts(&mut self) -> (&mut i64, &mut String) {
        match self {
            Entry::Walk { f, place, .. }
            | Entry::Found { f, place, .. }
            | Entry::Way { f, place, .. }
            | Entry::Hidden { f, place, .. }
            | Entry::People { f, place, .. }
            | Entry::Event { f, place, .. }
            | Entry::Pin { f, place, .. } => (f, place),
        }
    }

    fn frame(&self) -> i64 {
        *self.clone().parts().0
    }

    /// The same but for its frame.
    fn is_like(&self, other: &Entry) -> bool {
        let mut other = other.clone();
        *other.parts().0 = self.frame();
        *self == other
    }

    /// Whether it is one this version writes.
    fn is_known(&self) -> bool {
        let mut own = self.clone();
        let (f, place) = own.parts();
        let number = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
        *f >= 0
            && (place == "land" || (place.len() <= 5 && number(place)))
            && match self {
                Entry::Walk { cell, size, .. } => *cell >= 0 && size.as_ref().is_none_or(|s| size_of(s).is_some()),
                Entry::Found { cells, .. } => {
                    cells.split(',').all(|c| c.split_once(':').is_some_and(|(cell, value)| number(cell) && number(value)))
                }
                Entry::Way { cell, .. } | Entry::Pin { cell, .. } => *cell >= 0,
                Entry::Hidden { cell, d, .. } => *cell >= 0 && *d < 4,
                Entry::People { who, .. } => !party_of(who).is_empty(),
                Entry::Event { id, .. } => ONCE.contains(&&**id) || id == "fell" || id == "gained",
            }
    }
}

fn size_of(size: &str) -> Option<[i32; 2]> {
    let side = |s: &str| s.parse().ok().filter(|n| (1..1000).contains(n));
    let (w, h) = size.split_once('x')?;
    Some([side(w)?, side(h)?])
}

fn cells_of(cells: &str) -> impl Iterator<Item = (i32, i32)> + '_ {
    cells.split(',').filter_map(|c| c.split_once(':')).filter_map(|(cell, value)| Some((cell.parse().ok()?, value.parse().ok()?)))
}

type Slots = BTreeMap<String, i64>;

fn is_false(on: &bool) -> bool {
    !on
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
struct Stretch {
    id: i64,
    tag: String,
    from: i64,
    to: i64,
    /// The stretch before it, and how many of its entries.
    #[serde(deserialize_with = "Option::deserialize")]
    after: Option<Point>,
    entries: Vec<Entry>,
    /// On a stretch of an earlier version, every change of the moment of play, eight letters each: the frames since the
    /// one before, and a word for the moment.
    moments: String,
    /// Which save each of the game's slots held when the stretch began: slot to number.
    slots: Slots,
    /// Went on from something this record had not seen, or not for certain.
    #[serde(default, skip_serializing_if = "is_false")]
    unknown: bool,
    /// Where the party was last: a place, a column, a row and the floors whose stairs come out there. Empty when
    /// nowhere, as on a stairway.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    end: Option<String>,
    /// The place and square the party was last seen on, and the squares and lines there had been in the run.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    stood: Option<(String, i64, i64)>,
    /// The app was closed on it: it may have gone on a little further than was kept.
    #[serde(default, skip_serializing_if = "is_false")]
    cut: bool,
}

impl Stretch {
    /// How many of its entries had happened by a frame.
    fn entries_by(&self, frame: i64) -> usize {
        self.entries.iter().position(|e| e.frame() > frame).unwrap_or(self.entries.len())
    }

    /// The word of the moment of play it was at in a frame.
    fn word_in(&self, frame: i64) -> &str {
        let value = |b: u8| LETTERS.iter().position(|&l| l == b).unwrap_or(0) as i64;
        let (mut at, mut word) = (self.from, "");
        for i in (0..self.moments.len()).step_by(WIDE) {
            let change = &self.moments[i..i + WIDE];
            at += change.bytes().take(3).fold(0, |n, b| n * 64 + value(b));
            if at > frame {
                break;
            }
            word = &change[3..];
        }
        word
    }
}

/// One of the game's own saves.
#[derive(Clone, Debug, Deserialize, Serialize)]
struct Save {
    n: i64,
    f: i64,
    slot: String,
    sum: String,
    id: i64,
    entries: usize,
}

#[derive(Deserialize)]
struct Kept {
    version: i64,
    stretches: Vec<Stretch>,
    now: i64,
    saves: Vec<Save>,
    slots: Slots,
}

/// The whole record as it is kept. `pair` tells that the file of what has come since should be there too.
#[derive(Serialize)]
pub struct Whole<'a> {
    version: i64,
    stretches: Vec<&'a Stretch>,
    now: i64,
    saves: &'a [Save],
    slots: &'a Slots,
    pair: bool,
}

/// What has come to the stretch under way since the whole record was kept: small enough to be kept often.
#[derive(Deserialize, Serialize)]
pub struct Latest {
    version: i64,
    now: i64,
    tag: String,
    from: i64,
    to: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    end: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    stood: Option<(String, i64, i64)>,
    /// Stands for all of the stretch that the whole record held, so that this is never put after another.
    of: String,
    /// How much of the stretch was kept already, and what has come since.
    entries: (usize, Vec<Entry>),
    moments: (usize, String),
}

const VERSION: i64 = 3;

/// Values by square, in the order the squares came.
#[derive(Clone, Debug)]
pub struct Marks<V> {
    list: Vec<(i32, V)>,
    places: HashMap<i32, usize>,
}

impl<V> Default for Marks<V> {
    fn default() -> Self {
        Marks { list: Vec::new(), places: HashMap::new() }
    }
}

impl<V> Marks<V> {
    pub fn get(&self, cell: i32) -> Option<&V> {
        self.places.get(&cell).map(|&i| &self.list[i].1)
    }

    pub fn has(&self, cell: i32) -> bool {
        self.places.contains_key(&cell)
    }

    pub fn iter(&self) -> impl DoubleEndedIterator<Item = (i32, &V)> + ExactSizeIterator {
        self.list.iter().map(|(cell, v)| (*cell, v))
    }

    pub fn cells(&self) -> impl DoubleEndedIterator<Item = i32> + ExactSizeIterator + '_ {
        self.list.iter().map(|m| m.0)
    }

    pub fn len(&self) -> usize {
        self.list.len()
    }

    pub fn is_empty(&self) -> bool {
        self.list.is_empty()
    }

    fn put(&mut self, cell: i32, v: V) {
        match self.places.get(&cell) {
            Some(&i) => self.list[i].1 = v,
            None => {
                self.places.insert(cell, self.list.len());
                self.list.push((cell, v));
            }
        }
    }

    fn take_away(&mut self, cell: i32) {
        self.list.retain(|m| m.0 != cell);
        self.places = self.list.iter().enumerate().map(|(i, m)| (m.0, i)).collect();
    }
}

/// What is known of one place on the current line of play.
#[derive(Clone, Debug, Default)]
pub struct Place {
    pub key: String,
    pub w: i32,
    pub h: i32,
    pub walked: Marks<()>,
    pub found: Marks<i32>,
    pub ways: Marks<()>,
    /// A square and a direction, both ways round.
    pub hidden: BTreeSet<(i32, usize)>,
    pub pins: Marks<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Happened {
    pub id: String,
    pub what: String,
    pub place: String,
}

#[derive(Clone, Debug, Default)]
pub struct Line {
    /// In the order they were first entered.
    pub places: Vec<Place>,
    pub events: Vec<Happened>,
    /// The party as last told, and how many events there were then.
    people: Option<(String, usize)>,
}

impl Line {
    pub fn place(&self, key: &str) -> Option<&Place> {
        self.places.iter().find(|p| p.key == key)
    }

    fn apply(&mut self, e: &Entry) {
        match e {
            Entry::Event { id, what, place, .. } => {
                return self.events.push(Happened { id: id.clone(), what: what.clone(), place: place.clone() });
            }
            Entry::People { who, .. } => return self.people = Some((who.clone(), self.events.len())),
            _ => {}
        }
        let mut own = e.clone();
        let key = std::mem::take(own.parts().1);
        let at = self.places.iter().position(|p| p.key == key).unwrap_or_else(|| {
            self.places.push(Place { key, ..Place::default() });
            self.places.len() - 1
        });
        let place = &mut self.places[at];
        match own {
            Entry::Walk { cell, size, .. } => {
                place.walked.put(cell, ());
                if let Some([w, h]) = size.as_deref().and_then(size_of) {
                    (place.w, place.h) = (w, h);
                }
            }
            Entry::Way { cell, .. } => place.ways.put(cell, ()),
            Entry::Hidden { cell, d, .. } => {
                place.hidden.insert((cell, d));
            }
            Entry::Pin { cell, text, .. } if text.is_empty() => place.pins.take_away(cell),
            Entry::Pin { cell, text, .. } => place.pins.put(cell, text),
            Entry::Found { cells, .. } => cells_of(&cells).for_each(|(cell, value)| place.found.put(cell, value)),
            Entry::Event { .. } | Entry::People { .. } => {}
        }
    }

    fn of<'a>(entries: impl IntoIterator<Item = &'a Entry>) -> Line {
        let mut line = Line::default();
        entries.into_iter().for_each(|e| line.apply(e));
        line
    }

    /// All that it amounts to, whatever the order of the squares.
    fn outline(&self) -> impl PartialEq {
        fn sorted<V: Clone + Ord>(marks: &Marks<V>) -> Vec<(i32, V)> {
            let mut list = marks.list.clone();
            list.sort();
            list
        }
        let place = |p: &Place| {
            let marks = (sorted(&p.walked), sorted(&p.found), sorted(&p.ways), p.hidden.clone(), sorted(&p.pins));
            (p.key.clone(), p.w, p.h, marks)
        };
        let mut places: Vec<_> = self.places.iter().map(place).collect();
        places.sort();
        (places, self.events.clone())
    }
}

/// How many of the latest stretches stay when no save and not the game being played lead back to them.
const LOOSE: usize = 2000;
/// How many of its latest saves are remembered for each slot, besides those a slot still holds.
const SAVES: usize = 40;
/// The record hears of the last frames of a stretch a little late.
const SLACK: i64 = 8;
/// How far a stretch may have gone on when the app was closed, though some of the last keepings came to nothing.
const LOST: i64 = 300;
/// The same when none did and the party moved: the time between two keepings while nothing happens, and a look at the
/// game's fastest.
const SOON: i64 = 100;
/// Frames from taking a stairway to the telling of it, and from the arrival.
const STAIRS: i64 = 52;
const ARRIVED: i64 = 11;
/// And how many squares: a change is kept at the next look.
const FAR: i32 = 2;
/// A longer time without news is no play that a stretch covers.
const MINUTE: i64 = 3600;
/// Events that can only be news once in a game, whatever the player walks past again.
const ONCE: [&str; 5] = ["heard", "land", "floor", "took", "level"];
const LAND_SHEET: &str = "128x128";

const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/// Eight letters for a change of moment: three for the frames gone by, five for the word.
const WIDE: usize = 8;

/// Five letters that stand for a text. The records on file hold them: the sum must stay as it is.
fn short(text: &str) -> String {
    let h = text.encode_utf16().fold(0x811c_9dc5_u32, |h, c| (h ^ u32::from(c)).wrapping_mul(0x0100_0193));
    let n = (h ^ h >> 17) & 0x3fff_ffff;
    (0..5).rev().map(|i| char::from(LETTERS[(n >> (6 * i) & 63) as usize])).collect()
}

fn is_moments(text: &str) -> bool {
    text.len() % WIDE == 0 && text.bytes().all(|b| LETTERS.contains(&b))
}

/// Whether it is the name of a run of play, without the counts.
fn is_run(tag: &str) -> bool {
    Run::read(&format!("{tag}-0-0-0-")).is_some()
}

/// Stands for the first part of a stretch: how it began, and all that it held.
fn mark_of(s: &Stretch, entries: usize, moments: usize) -> String {
    let text = serde_json::to_string(&(s.after, &s.entries[..entries])).unwrap_or_default();
    short(&(text + &s.moments[..moments]))
}

impl Kept {
    /// Whether it is whole: every part known, every stretch after one that is there.
    fn is_whole(&self) -> bool {
        let mut lengths: BTreeMap<i64, usize> = BTreeMap::new();
        for s in &self.stretches {
            let counts = s.id >= 0 && s.from >= 0 && s.to >= 0 && s.slots.values().all(|&n| n >= 0);
            // Stretches are kept in the order they began, so none can lead back to itself.
            let after = s.after.is_none_or(|(id, n)| lengths.get(&id).is_some_and(|&length| n <= length));
            let stood = s.stood.as_ref().is_none_or(|s| s.1 >= 0 && s.2 >= 0);
            let read = is_moments(&s.moments) && s.entries.iter().all(Entry::is_known);
            if !counts || !after || !stood || !read || lengths.insert(s.id, s.entries.len()).is_some() {
                return false;
            }
        }
        let known = |s: &Save| s.n >= 0 && s.f >= 0 && lengths.get(&s.id).is_some_and(|&length| s.entries <= length);
        self.version == VERSION && lengths.contains_key(&self.now) && self.slots.values().all(|&n| n >= 0) && self.saves.iter().all(known)
    }
}

impl Latest {
    /// Reads the second file; none when it is not whole.
    pub fn read(value: Value) -> Option<Latest> {
        let l: Latest = serde_json::from_value(value).ok()?;
        let counts = l.version == VERSION && l.now >= 0 && l.from >= 0 && l.to >= 0;
        let stood = l.stood.as_ref().is_none_or(|s| s.1 >= 0 && s.2 >= 0);
        let moments = l.moments.0 % WIDE == 0 && is_moments(&l.moments.1);
        (counts && stood && moments && l.entries.1.iter().all(Entry::is_known)).then_some(l)
    }

    /// Whether it is what came to this very stretch: what both hold must be the same.
    fn is_more_of(&self, s: &Stretch) -> bool {
        let (had, more) = &self.entries;
        let (told, words) = &self.moments;
        (self.now, &self.tag, self.from) == (s.id, &s.tag, s.from)
            && *had <= s.entries.len()
            && *told <= s.moments.len()
            && self.of == mark_of(s, *had, *told)
            && s.entries[*had..].iter().zip(more).all(|(a, b)| a.is_like(b))
            && (words.starts_with(&s.moments[*told..]) || s.moments[*told..].starts_with(&**words))
    }
}

/// Whether what came after the last that was kept of a run is no more than the square the party stands on now, which is
/// told again.
fn lost_nothing(s: &Stretch, from: &Run, now: &Instant) -> bool {
    let (square, squares, lines) = s.stood.clone().unwrap_or_default();
    let steps = from.squares - squares;
    if from.lines > lines || steps > 1 {
        return false;
    }
    if steps < 1 {
        return true;
    }
    let Some(now) = &now.square else { return false };
    let mut parts = square.split(' ');
    let place = parts.next() == Some(&now.place);
    let mut away = |to: i32| parts.next().and_then(|n| n.parse::<i32>().ok()).map_or(1000, |n| (n - to).abs());
    place && away(now.at[0]) + away(now.at[1]) == 1
}

/// A square in one text; empty for nowhere.
fn square_in(now: &Instant) -> String {
    let stairs = |s: &[i32]| s.iter().map(i32::to_string).collect::<Vec<_>>().join(",");
    now.square.as_ref().map_or(String::new(), |s| format!("{} {} {} {}", s.place, s.at[0], s.at[1], stairs(&s.stairs)))
}

/// Whether a party can have come from one square to another in the moments a stretch may have lost.
fn may_reach(end: &str, at: &str) -> bool {
    // On a stairway: it may lead anywhere.
    if end.is_empty() || at.is_empty() {
        return true;
    }
    let [from, to] = [end, at].map(|s| s.split(' ').collect::<Vec<_>>());
    let part = |s: &[&str], i: usize| s.get(i).copied().unwrap_or("").to_string();
    let (place, other) = (part(&from, 0), part(&to, 0));
    let leads = |s: &[&str], floor: &str| part(s, 3).split(',').any(|f| f == floor);
    if place == other {
        let away = |i| match [part(&from, i), part(&to, i)].map(|n| n.parse::<i32>()) {
            [Ok(a), Ok(b)] => (a - b).abs(),
            _ => FAR + 1,
        };
        return away(1) + away(2) <= FAR;
    }
    if place == "land" { leads(&from, &other) } else { other != "land" || leads(&to, &place) }
}

/// The party told in one text. A name may hold any letter.
fn party_of(who: &str) -> Vec<(Followed, i64)> {
    let mut out = Vec::new();
    let mut from = 0;
    let member = |at: usize| {
        let end = who[at..].find(',').map_or(who.len(), |n| at + n);
        let parts: Vec<&str> = who[at..end].split(':').collect();
        let &[_, level, down, experience] = &parts[..] else { return None };
        let digits = |s: &str| s.bytes().all(|b| b.is_ascii_digit());
        let down = [("true", true), ("false", false)].iter().find(|d| d.0 == down)?.1;
        let known = digits(level) && digits(experience);
        known.then(|| Some((level.parse().ok()?, down, experience.parse().ok()?, end)))?
    };
    for (at, _) in who.match_indices(':') {
        if at < from {
            continue;
        }
        if let Some((level, down, experience, end)) = member(at) {
            out.push((Followed { name: who[from..at].into(), level, down }, experience));
            from = end + 1;
        }
    }
    out
}

#[derive(Default)]
struct Found {
    after: Option<Point>,
    /// The stretch it was made on, if one is found.
    on: Option<i64>,
    /// Nothing of it can be missing or another's.
    sure: bool,
    /// A stairway that was taken but not told yet.
    owed: Option<Entry>,
}

#[derive(Default)]
pub struct PlayRecord {
    stretches: BTreeMap<i64, Stretch>,
    now: i64,
    saves: Vec<Save>,
    /// What the cartridge's slots hold now.
    slots: Slots,
    next_id: i64,
    /// The playthrough's name; on a run of our own only that of the run, and what the name says besides.
    tag: String,
    run: Option<Run>,
    jumped: Option<i64>,
    /// How much of the stretch under way the whole record as last kept holds.
    had: (usize, usize),
    mark: String,
    built: Line,
    /// Set by anything worth keeping.
    pub changed: bool,
    /// Set when a stretch begins: kept at once, so that what is kept always knows the line that is played.
    pub forked: bool,
}

impl PlayRecord {
    pub fn new() -> Self {
        let mut record = PlayRecord { next_id: 1, ..PlayRecord::default() };
        record.begin(None, 0, false);
        record.forked = false;
        record
    }

    /// The current line of play.
    pub fn line(&self) -> &Line {
        &self.built
    }

    /// The stretch of play under way.
    pub fn stretch_id(&self) -> i64 {
        self.now
    }

    /// Between a jump in time and the first news from there.
    pub fn is_finding(&self) -> bool {
        self.jumped.is_some()
    }

    /// True when a part of this game is not on record.
    pub fn is_partial(&self) -> bool {
        let mut at = Some(self.now);
        while let Some(s) = at.and_then(|id| self.stretches.get(&id)) {
            if s.unknown {
                return true;
            }
            at = s.after.map(|p| p.0);
        }
        false
    }

    fn entries_to(&self, mut after: Option<Point>) -> Vec<&Entry> {
        let mut parts = Vec::new();
        while let Some((s, n)) = after.and_then(|(id, n)| Some((self.stretches.get(&id)?, n))) {
            parts.push(&s.entries[..n.min(s.entries.len())]);
            after = s.after;
        }
        parts.into_iter().rev().flatten().collect()
    }

    fn begin(&mut self, after: Option<Point>, frame: i64, unknown: bool) {
        // A stretch that was left at once leaves nothing to come back to.
        if let Some(old) = self.stretches.get(&self.now) {
            let saved = self.saves.iter().any(|s| s.id == old.id);
            let empty = old.entries.is_empty() && old.to - old.from < 4 && !is_run(&old.tag);
            if empty && !saved && after.is_none_or(|p| p.0 != old.id) {
                self.stretches.remove(&self.now);
            }
        }
        self.now = self.next_id;
        self.next_id += 1;
        let (tag, slots) = (self.tag.clone(), self.slots.clone());
        let new = Stretch { id: self.now, tag, from: frame, to: frame, after, slots, unknown, ..Stretch::default() };
        self.stretches.insert(self.now, new);
        self.rebuild();
        (self.changed, self.forked) = (true, true);
        self.let_go();
    }

    fn stretch(&mut self) -> &mut Stretch {
        self.stretches.entry(self.now).or_default()
    }

    /// Whether the stretch under way has the playthrough's name.
    fn is_named(&self) -> bool {
        self.stretches.get(&self.now).is_some_and(|s| s.tag == self.tag)
    }

    fn rebuild(&mut self) {
        self.built = Line::of(self.entries_to(Some((self.now, usize::MAX))));
    }

    fn add(&mut self, e: Entry) {
        self.built.apply(&e);
        self.stretch().entries.push(e);
        self.changed = true;
    }

    /// The beginning of a stretch is a place in the one before it.
    fn place_of(&self, mut at: Point) -> Point {
        while let Some(s) = self.stretches.get(&at.0).filter(|s| at.1 == 0 && !s.unknown) {
            let Some(after) = s.after else { break };
            at = after;
        }
        at
    }

    /// What several places in the list that may each be the right one have in common; true when that is all there is to
    /// any of them.
    fn common(&self, places: impl IntoIterator<Item = Point>) -> (Option<Point>, bool) {
        let mut all: Vec<Point> = Vec::new();
        for at in places.into_iter().map(|at| self.place_of(at)) {
            if !all.contains(&at) {
                all.push(at);
            }
        }
        let Some(&at) = all.last() else { return (None, false) };
        let last = self.entries_to(Some(at));
        // The same squares, marks and lines, noted in a step more or less.
        let outline = Line::of(last.iter().copied()).outline();
        if all.iter().all(|&p| Line::of(self.entries_to(Some(p))).outline() == outline) {
            return (Some(at), true);
        }
        let (mut same, mut sure) = (last.len(), true);
        for &other in &all[..all.len() - 1] {
            let entries = self.entries_to(Some(other));
            let n = entries.iter().zip(&last).take(same).take_while(|(a, b)| a.is_like(b)).count();
            sure &= n == entries.len() && n == last.len();
            same = n;
        }
        let mut after = Some(at);
        let mut over = last.len() - same;
        while let Some((id, n)) = after.filter(|_| over > 0) {
            after = if n >= over { Some((id, n - over)) } else { self.stretches.get(&id).and_then(|s| s.after) };
            over -= n.min(over);
        }
        (after, sure)
    }

    /// The place in the list a state with a name of our own came from: its run and its frame say it all. One an older
    /// version of the app has played on is `elsewhere`: it gets what was so when it left the run, and is not sure.
    fn run_at(&self, from: &Run, frame: i64, elsewhere: bool, now: &Instant) -> Found {
        let Some(s) = self.stretches.values().rfind(|s| s.tag == from.run) else { return Found::default() };
        let at = if elsewhere { from.frame } else { frame };
        let entries = s.entries_by(at);
        let soon = at + if now.square.is_some() { ARRIVED } else { STAIRS };
        let owed = s.entries[entries..].iter().find(|e| matches!(e, Entry::Way { .. }) && e.frame() <= soon);
        Found {
            after: Some((s.id, entries)),
            on: Some(s.id),
            sure: !elsewhere && lost_nothing(s, from, now),
            owed: owed.filter(|_| !elsewhere).cloned(),
        }
    }

    /// The same for a state from before such names.
    fn moment_at(&self, tag: &str, frame: i64, now: &Instant) -> Found {
        let word = short(&now.moment);
        let square = square_in(now);
        let same = |s: &Stretch| s.word_in(frame) == word;
        let mine: Vec<&Stretch> = self.stretches.values().filter(|s| s.tag == tag && frame >= s.from).collect();
        let on_it = mine.iter().filter(|s| frame <= s.to && same(s));
        let fit: Vec<&Stretch> = on_it.copied().collect();
        // The app may have been closed on a stretch before its last moments were kept: beside one that fits, it may be the
        // right one too.
        let none = fit.is_empty();
        let tail = |s: &&&Stretch| {
            let late = s.cut && frame > s.to && frame <= s.to + LOST;
            let reached = |end: &String| (none || frame <= s.to + SOON) && may_reach(end, &square);
            late && (same(s) || s.end.as_ref().map_or(none, reached))
        };
        let tails: Vec<&Stretch> = mine.iter().filter(tail).copied().collect();
        let lost = none && !tails.iter().all(|s| same(s));
        let fit: Vec<&Stretch> = tails.into_iter().chain(fit).collect();
        let (after, sure) = self.common(fit.iter().map(|s| (s.id, s.entries_by(frame))));
        Found { after, on: fit.last().filter(|_| sure).map(|s| s.id), sure: sure && !lost, owed: None }
    }

    /// The save a slot holds: what was last written there, or, with a save memory this record did not see written, one
    /// with those bytes.
    fn save_of(&self, slot: &str, sum: &str) -> (Option<Point>, bool) {
        let same: Vec<&Save> = self.saves.iter().filter(|s| s.slot == slot && s.sum == sum).collect();
        let last = same.iter().find(|s| self.slots.get(slot) == Some(&s.n));
        let fit = last.map_or(same.clone(), |s| vec![s]);
        self.common(fit.into_iter().map(|s| (s.id, s.entries)))
    }

    /// A saved state brings the save memory of its own moment back with it.
    fn slots_at(&mut self, on: Option<i64>, frame: i64) {
        let on = on.and_then(|id| self.stretches.get(&id));
        self.slots = on.map_or(Slots::new(), |s| s.slots.clone());
        if let Some(s) = on {
            for save in self.saves.iter().filter(|save| save.id == s.id && save.f <= frame) {
                self.slots.insert(save.slot.clone(), save.n);
            }
        }
    }

    /// Another moment was put in; `frame` is the first one after it.
    pub fn jumped(&mut self, frame: i64) {
        self.jumped = Some(frame);
    }

    /// The playthrough's name from now on.
    pub fn named(&mut self, name: &str) {
        self.run = Run::read(name);
        self.tag = self.run.as_ref().map_or(name, |run| &run.run).into();
    }

    pub fn event(&mut self, frame: i64, e: &Event) {
        match &e.did {
            Did::Ended => return,
            Did::Back(back) => {
                // How far the line just left had come; then which line this is.
                let now = self.stretch();
                if back.until > now.to && back.until < now.to + MINUTE {
                    now.to = back.until;
                }
                self.jumped = Some(back.at);
            }
            _ => self.seen(frame),
        }
        match (&e.did, self.jumped) {
            (Did::New, _) => {
                self.jumped = None;
                self.begin(None, frame, false);
            }
            (Did::Loaded(Slot { slot, sum, start }), _) => {
                self.jumped = None;
                let (after, sure) = self.save_of(&slot.to_string(), sum);
                self.begin(after, frame, !sure && !start);
            }
            // The first news that names its moment says where this is.
            (Did::Back(Back { now, name, elsewhere, .. }), Some(from)) => self.find(from, now, name, *elsewhere),
            (Did::Moment(_, now), Some(from)) => self.find(from, now, "", false),
            (_, Some(_)) => return,
            (_, None) => {
                if !self.is_named() || frame < self.stretch().to - SLACK {
                    self.begin(None, frame, true);
                }
            }
        }
        let counts = self.run.as_ref().map(|run| (run.squares, run.lines));
        let now = self.stretch();
        now.to = now.to.max(frame);
        let mut at = None;
        if let Did::Back(Back { now: instant, .. }) | Did::Moment(_, instant) = &e.did {
            now.end = Some(square_in(instant));
            at = instant.square.as_ref().map(|s| format!("{} {} {}", s.place, s.at[0], s.at[1]));
        }
        if let Some((squares, lines)) = counts {
            let before = now.stood.take();
            let square = at.or_else(|| before.as_ref().map(|s| s.0.clone())).unwrap_or_default();
            now.stood = Some((square, squares, lines));
            let changed = now.stood != before;
            self.changed |= changed;
        }
        self.happened(frame, e);
    }

    fn find(&mut self, from: i64, now: &Instant, name: &str, elsewhere: bool) {
        let found = match Run::read(name) {
            Some(own) => self.run_at(&own, from, elsewhere, now),
            None => self.moment_at(if name.is_empty() { &self.tag } else { name }, from, now),
        };
        self.slots_at(found.on, from);
        self.jumped = None;
        self.begin(found.after, from, !found.sure);
        if let Some(Entry::Way { place, cell, .. }) = found.owed {
            if self.built.place(&place).is_some_and(|p| !p.ways.has(cell)) {
                self.add(Entry::Way { f: from, place, cell });
            }
        }
    }

    fn happened(&mut self, f: i64, e: &Event) {
        let place = if e.place.is_empty() { "land".to_string() } else { e.place.clone() };
        match &e.did {
            Did::Saved(Slot { slot, sum, .. }) => {
                let n = self.saves.last().map_or(0, |s| s.n) + 1;
                self.slots.insert(slot.to_string(), n);
                let (id, entries) = (self.now, self.stretch().entries.len());
                self.saves.push(Save { n, f, slot: slot.to_string(), sum: sum.clone(), id, entries });
                self.let_go();
                self.changed = true;
            }
            Did::Step(step) => self.step(f, e.place.clone(), step),
            Did::Found(cells) => self.found(f, e.place.clone(), cells),
            Did::Land(land) => self.once(f, "land", land.to_string(), "land".into()),
            Did::Heard(who) => self.once(f, "heard", who.to_string(), "land".into()),
            Did::Took(kind, cell) => self.once(f, "took", format!("{kind}:{}:{cell}", e.place), place),
            Did::Level(who, level) => self.level(f, who, *level, place),
            Did::Fell(who) => self.add(Entry::Event { f, id: "fell".into(), what: who.clone(), place }),
            Did::Gained(experience) => self.add(Entry::Event { f, id: "gained".into(), what: experience.to_string(), place }),
            Did::People(who) => self.people(f, who, place),
            _ => {}
        }
    }

    fn step(&mut self, f: i64, place: String, step: &Step) {
        if step.size.is_some() {
            self.once(f, "floor", place.clone(), place.clone());
        }
        let known = self.built.place(&place);
        if !known.is_some_and(|p| p.walked.has(step.cell)) {
            let first = known.is_none_or(|p| p.w == 0);
            let size = first.then(|| step.size.map_or(LAND_SHEET.into(), |[w, h]| format!("{w}x{h}")));
            self.add(Entry::Walk { f, place: place.clone(), cell: step.cell, size });
        }
        if let Some((from, way)) = &step.left {
            if self.built.place(from).is_some_and(|p| !p.ways.has(*way)) {
                self.add(Entry::Way { f, place: from.clone(), cell: *way });
            }
        }
        if let Some(way) = step.way.filter(|&way| self.built.place(&place).is_none_or(|p| !p.ways.has(way))) {
            self.add(Entry::Way { f, place: place.clone(), cell: way });
        }
        if let Some((from, d)) = step.hidden {
            if self.built.place(&place).is_none_or(|p| !p.hidden.contains(&(from, d))) {
                self.add(Entry::Hidden { f, place: place.clone(), cell: from, d });
                self.add(Entry::Hidden { f, place, cell: step.cell, d: d + 2 & 3 });
            }
        }
    }

    /// The game starts a floor's marks afresh on every visit: only what is new here is kept.
    fn found(&mut self, f: i64, place: String, cells: &[(i32, i32)]) {
        let have = self.built.place(&place).map(|p| &p.found);
        let news = cells.iter().filter_map(|&(cell, value)| {
            let old = have.and_then(|h| h.get(cell)).copied().unwrap_or(0);
            let [a, b] = [old & 15, value & 15];
            let both = ((old | value) & 16 | (a / 3).max(b / 3) * 3) + (a % 3).max(b % 3);
            (both != old).then(|| format!("{cell}:{both}"))
        });
        let cells = news.collect::<Vec<_>>().join(",");
        if !cells.is_empty() {
            self.add(Entry::Found { f, place, cells });
        }
    }

    /// Notes the party as it is, and what of it was never told: a state may be from between a gain and its telling.
    fn people(&mut self, f: i64, who: &str, place: String) {
        let before = self.built.people.clone();
        if before.as_ref().is_some_and(|b| b.0 == who) {
            return;
        }
        if let Some((before, events)) = before {
            let since = self.built.events[events..].to_vec();
            let [then, now] = [&*before, who].map(party_of);
            let sum = |party: &[(Followed, i64)]| party.iter().map(|m| m.1).sum::<i64>();
            let told: i64 = since.iter().filter(|e| e.id == "gained").filter_map(|e| e.what.parse::<i64>().ok()).sum();
            let owed = sum(&now) - sum(&then) - told;
            if owed > 0 {
                self.add(Entry::Event { f, id: "gained".into(), what: owed.to_string(), place: place.clone() });
            }
            let people = |party: Vec<(Followed, i64)>| party.into_iter().map(|m| m.0).collect::<Vec<_>>();
            let news = party_news(&people(then), &people(now));
            // Those that were told are taken off, one for one.
            let owing = |id: &str, mut all: Vec<(String, i32)>, text: fn(&(String, i32)) -> String| {
                for e in since.iter().filter(|e| e.id == id) {
                    if let Some(at) = all.iter().position(|one| text(one) == e.what) {
                        all.remove(at);
                    }
                }
                all
            };
            for (who, level) in owing("level", news.level, |(who, level)| format!("{who}:{level}")) {
                self.level(f, &who, level, place.clone());
            }
            for (what, _) in owing("fell", news.fell.into_iter().map(|who| (who, 0)).collect(), |(who, _)| who.clone()) {
                self.add(Entry::Event { f, id: "fell".into(), what, place: place.clone() });
            }
        }
        self.add(Entry::People { f, place, who: who.into() });
    }

    /// A level is told once for everyone of that name: the game lets several members share one.
    fn level(&mut self, f: i64, who: &str, level: i32, place: String) {
        let what = format!("{who}:{level}");
        let party = self.built.people.as_ref().map_or(vec![], |p| party_of(&p.0));
        let called = party.iter().filter(|m| m.0.name == who).count();
        if self.built.events.iter().filter(|e| e.id == "level" && e.what == what).count() < called.max(1) {
            self.add(Entry::Event { f, id: "level".into(), what, place });
        }
    }

    fn once(&mut self, f: i64, id: &str, what: String, place: String) {
        if !self.built.events.iter().any(|e| e.id == id && e.what == what) {
            self.add(Entry::Event { f, id: id.into(), what, place });
        }
    }

    /// The player's own mark; it belongs to the line of play it was made on, as the squares do.
    pub fn pin(&mut self, place: &str, cell: i32, text: &str) {
        let known = self.built.place(place).filter(|_| self.jumped.is_none());
        if known.is_some_and(|p| p.pins.get(cell).map_or("", |t| t) != text) {
            let f = self.stretch().to;
            self.add(Entry::Pin { f, place: place.into(), cell, text: text.into() });
        }
    }

    /// Play has reached this frame, so that a state saved here is found again.
    pub fn seen(&mut self, frame: i64) {
        if self.jumped.is_none() && self.is_named() {
            let now = self.stretch();
            if frame > now.to && frame < now.to + MINUTE {
                now.to = frame;
            }
        }
    }

    /// Lets go of saves no slot holds, now or in a saved state, and of stretches that no save, not the current line and
    /// none of the latest lead back to.
    fn let_go(&mut self) {
        let slots = self.stretches.values().map(|s| &s.slots).chain([&self.slots]);
        let mut held: BTreeSet<i64> = slots.flat_map(|s| s.values().copied()).collect();
        let mut later: BTreeMap<&str, usize> = BTreeMap::new();
        for s in self.saves.iter().rev() {
            let count = later.entry(&s.slot).or_default();
            *count += 1;
            if *count <= SAVES {
                held.insert(s.n);
            }
        }
        self.saves.retain(|s| held.contains(&s.n));
        let mut need = BTreeSet::new();
        let latest = self.stretches.keys().rev().take(LOOSE).copied();
        for id in [self.now].into_iter().chain(self.saves.iter().map(|s| s.id)).chain(latest) {
            let mut at = Some(id);
            while let Some(id) = at.filter(|&id| need.insert(id)) {
                at = self.stretches.get(&id).and_then(|s| s.after).map(|p| p.0);
            }
        }
        self.stretches.retain(|id, _| need.contains(id));
    }

    pub fn save(&self) -> Whole<'_> {
        let stretches = self.stretches.values().collect();
        Whole { version: VERSION, stretches, now: self.now, saves: &self.saves, slots: &self.slots, pair: true }
    }

    /// The whole record was kept: `latest` begins again from here.
    pub fn kept(&mut self) {
        let now = self.stretch();
        let had = (now.entries.len(), now.moments.len());
        self.mark = mark_of(now, had.0, had.1);
        self.had = had;
        (self.changed, self.forked) = (false, false);
    }

    /// What has come since: all that changes between two keepings of the whole.
    pub fn latest(&mut self) -> Latest {
        let ((entries, moments), of) = (self.had, self.mark.clone());
        let now = self.stretch();
        Latest {
            version: VERSION,
            now: now.id,
            tag: now.tag.clone(),
            from: now.from,
            to: now.to,
            end: now.end.clone(),
            stood: now.stood.clone(),
            of,
            entries: (entries, now.entries[entries..].to_vec()),
            moments: (moments, now.moments[moments..].into()),
        }
    }

    /// Takes back what `save` gave, and what `latest` did after it. Anything else, or a part of it, is refused whole: the
    /// record starts empty.
    pub fn load(&mut self, whole: Option<Value>, latest: Option<Latest>) -> bool {
        let kept = whole.and_then(|whole| serde_json::from_value::<Kept>(whole).ok()).filter(Kept::is_whole);
        let Some(Kept { stretches, now, saves, slots, .. }) = kept else { return false };
        self.stretches = stretches.into_iter().map(|s| (s.id, s)).collect();
        (self.now, self.saves, self.slots) = (now, saves, slots);
        self.next_id = self.stretches.keys().last().copied().unwrap_or(0) + 1;
        self.kept();
        let now = self.stretch();
        if let Some(l) = latest.filter(|l| l.is_more_of(now)) {
            now.entries.extend(l.entries.1.into_iter().skip(now.entries.len() - l.entries.0));
            let words = l.moments.1.get(now.moments.len() - l.moments.0..).unwrap_or("").to_string();
            now.moments.push_str(&words);
            if l.to >= now.to {
                (now.to, now.end, now.stood) = (l.to, l.end, l.stood);
            }
        }
        now.cut = true;
        self.tag = now.tag.clone();
        self.rebuild();
        true
    }
}
