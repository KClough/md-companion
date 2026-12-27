// SPDX-License-Identifier: GPL-3.0-only
//! The companion's record of one player's games: every square walked, every way out used, and the journal's lines, in
//! the order they happened.
//!
//! The record must follow the line of play. A stretch of play without a jump in time is a `Run`: it knows which run it
//! carried on from and how much of that run had happened by then, so going back (a saved state, a rewind, the game's own
//! Restore) starts a new run from that moment, and what came later stays with the run it belongs to:
//! - the game's own save: the run and its length are kept with the save's slot and check sums, and a restore of that save
//!   carries on from there. Where the same bytes were saved twice in one slot, the later save counts, as in the save
//!   memory itself;
//! - a saved state or a rewind: the state brings back the playthrough's name and the frame number, and the machine's
//!   memory says which moment it is (`watch::moment_of`). Each run knows its moments, so the run is found by what the
//!   memory holds, on any screen of the game;
//! - a rewind ends with one frame in which no button is held. Where the player held one, the game may roll its dice in
//!   that frame, and the fight is one that no run ever had. A rewind only ever goes back over the play just seen, so that
//!   is where it belongs if all but the fight is as it was (`watch::ground_of`);
//! - a new game carries on from nothing;
//! - a state made in the last moments before the app was closed is on no run to the letter. It gets what was on file for
//!   the run that was cut off there, and what the state itself shows to have happened since; unless that accounts for
//!   everything, the record says that something may be missing;
//! - in a very long game the oldest moments are dropped. A state from then is known by its time alone.
//!
//! Nothing is guessed. Where several runs may be the right one, only what they have in common is taken; where none is,
//! nothing; and `is_partial` says that something may be missing.
//!
//! The form in the file is that of earlier versions of the app.

use crate::moments::{self, roughly, Moment, WIDE};
use crate::story::{crossing, MARKS};
use crate::watch::{AreaAt, Back, Did, Event, SquareAt};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, HashSet};

/// A place in the record: a run, and how many of its items had happened.
type Point = (i64, usize);

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "t", deny_unknown_fields)]
enum Item {
    /// A square walked: its floor plan, place and four sides.
    #[serde(rename = "s")]
    Square { f: i64, k: String, x: i32, y: i32, w: String },
    /// The party went on from this square to another floor plan or area.
    #[serde(rename = "x")]
    Exit { f: i64, k: String, x: i32, y: i32, to: String },
    /// An area entered.
    #[serde(rename = "a")]
    Area { f: i64, n: String },
    /// A map that is another place from now on (a boarded ship).
    #[serde(rename = "c")]
    Clear { f: i64, m: String },
    /// A journal line; for a fight won, `say` names the foes.
    #[serde(rename = "j")]
    Line { f: i64, id: String, say: String },
}

impl Item {
    fn frame(&self) -> i64 {
        match self {
            Item::Square { f, .. } | Item::Exit { f, .. } | Item::Area { f, .. } | Item::Clear { f, .. } | Item::Line { f, .. } => *f,
        }
    }

    /// The same but for its frame.
    fn is_like(&self, other: &Item) -> bool {
        let still = |item: &Item| {
            let mut item = item.clone();
            match &mut item {
                Item::Square { f, .. } | Item::Exit { f, .. } | Item::Area { f, .. } | Item::Clear { f, .. } | Item::Line { f, .. } => *f = 0,
            }
            item
        };
        still(self) == still(other)
    }

    /// Whether it is one this version writes.
    fn is_known(&self) -> bool {
        let square = |x: i32, y: i32| (0..16).contains(&x) && (0..16).contains(&y);
        self.frame() >= 0
            && match self {
                Item::Square { x, y, w, .. } => square(*x, *y) && w.len() == 4 && w.bytes().all(|b| b"owd".contains(&b)),
                Item::Exit { x, y, .. } => square(*x, *y),
                Item::Area { .. } | Item::Clear { .. } => true,
                Item::Line { id, say, .. } => name_of(id).is_some() || (NEWS.contains(&&**id) && (!say.is_empty() || id == "won")),
            }
    }
}

/// The journal's lines that no mark of the story names.
const NEWS: [&str; 7] = ["won", "away", "joined", "left", "died", "level", "crossing"];

fn name_of(id: &str) -> Option<&'static str> {
    MARKS.iter().find(|m| m.id == id).map(|m| m.say)
}

type Slots = BTreeMap<String, i64>;

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Run {
    id: i64,
    /// The playthrough's name and the frames this run covers.
    tag: String,
    from: i64,
    to: i64,
    /// The run it carries on from and how many of that run's items had happened.
    #[serde(deserialize_with = "Option::deserialize")]
    after: Option<Point>,
    items: Vec<Item>,
    /// Frame and state (place and progress) by turns, whenever the state changed; only for as long as the run knows no
    /// moments, which say more.
    states: Vec<i64>,
    /// The moments of play (`moments`), counted from `gone` or, without it, from `from`.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    moments: String,
    /// The moments before this frame were dropped.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    gone: Option<i64>,
    /// All that was so in the last frame the record heard of and that a page tells of (`watch::shown_in`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    end: Option<String>,
    /// Which save (its number) each slot of the cartridge held when the run began.
    #[serde(default)]
    slots: Slots,
    /// Begun from a save or a state that this record had not seen, or not for certain.
    #[serde(default, skip_serializing_if = "is_false")]
    partial: bool,
    /// The app was closed on it: it may have gone on a little longer than was written down.
    #[serde(default, skip_serializing_if = "is_false")]
    cut: bool,
}

fn is_false(on: &bool) -> bool {
    !on
}

impl Run {
    fn known_from(&self) -> i64 {
        self.gone.unwrap_or(self.from)
    }

    /// How many of its items had happened by a frame.
    fn items_by(&self, frame: i64) -> usize {
        self.items.iter().position(|i| i.frame() > frame).unwrap_or(self.items.len())
    }
}

/// One of the game's own saves: its slot and check sums, the place in the record, and its number and frame. Early
/// records do not have the last two.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(from = "SaveForm", into = "SaveForm")]
struct Save {
    save: String,
    at: Point,
    number: Option<(i64, i64)>,
}

#[derive(Deserialize, Serialize)]
#[serde(untagged)]
enum SaveForm {
    Old(String, i64, usize),
    New(String, i64, usize, i64, i64),
}

impl From<SaveForm> for Save {
    fn from(form: SaveForm) -> Self {
        match form {
            SaveForm::Old(save, run, items) => Save { save, at: (run, items), number: None },
            SaveForm::New(save, run, items, n, frame) => Save { save, at: (run, items), number: Some((n, frame)) },
        }
    }
}

impl From<Save> for SaveForm {
    fn from(Save { save, at: (run, items), number }: Save) -> Self {
        match number {
            None => SaveForm::Old(save, run, items),
            Some((n, frame)) => SaveForm::New(save, run, items, n, frame),
        }
    }
}

impl Save {
    fn slot(&self) -> &str {
        slot_of(&self.save)
    }

    fn n(&self) -> i64 {
        self.number.map_or(0, |n| n.0)
    }
}

fn slot_of(save: &str) -> &str {
    save.split(':').next().unwrap_or("")
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Kept {
    version: i64,
    runs: Vec<Run>,
    now: i64,
    /// Oldest first.
    saves: Vec<Save>,
    /// Which save (its number) each slot of the cartridge holds now.
    #[serde(default)]
    slots: Slots,
}

/// What has come since the whole record was kept: small enough to be kept every second.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Latest {
    version: i64,
    /// The run that was under way in the whole record, how many of its items that holds, and the frame of its last
    /// moment.
    had: (i64, usize, i64),
    /// That run from there on, and all that began after it.
    runs: Vec<Run>,
    now: i64,
    saves: Vec<Save>,
    slots: Slots,
}

/// How many of its latest saves are remembered for each slot, besides those a slot still holds (an older one may come
/// back with a copied save file).
const SAVES: usize = 40;
/// The latest runs kept though no save and no later run needs them, so that a saved state from them still finds its
/// record: those whose whole past is known, and the others.
const LOOSE_RUNS: usize = 2000;
const LOOSE_PARTIAL: usize = 100;
/// The most states kept for one run (two numbers each).
const STATES: usize = 6000;
/// The most letters of moments in all: over forty hours of play; fewer when the rest is large.
const MOMENTS: usize = 4_000_000;
const ALL: usize = 7_000_000;
const OFTEN: usize = 200_000;
/// The most grounds remembered for one run: hours of play, and a rewind goes back minutes.
const GROUNDS: usize = 40_000;
/// About the letters an item and a run take in a file.
const ITEM: usize = 80;
const RUN: usize = 200;
/// A saved state may be a few frames older or newer than the run's own last and first event.
const SLACK: i64 = 8;
/// How long a run may have gone on after it was last written down, though some of the writings came to nothing.
const LOST: i64 = 600;
/// For so long nothing can have come and gone unheard when all is as it was, and one thing at most when it is not: a
/// step takes 80 frames.
const SAME: i64 = 330;
const ONE: i64 = 150;
/// A longer time without news is no play that a run covers.
const MINUTE: i64 = 3600;

#[derive(Clone, Debug, PartialEq)]
pub struct JournalPart {
    pub title: String,
    pub lines: Vec<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PlanSquare {
    pub x: i32,
    pub y: i32,
    pub w: String,
    /// Where the party went on to from here.
    pub to: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
    pub key: String,
    pub title: String,
    pub squares: Vec<PlanSquare>,
}
say::fields!(JournalPart { title, lines });

impl Plan {
    pub fn square(&self, x: i32, y: i32) -> Option<&PlanSquare> {
        self.squares.iter().find(|s| s.x == x && s.y == y)
    }
}

/// The journal a list of items makes: one part for each stay in an area, oldest first.
fn journal_of(items: &[Item]) -> Vec<JournalPart> {
    fn fights(parts: &mut [JournalPart], (won, foes): &mut (usize, Vec<String>)) {
        if let Some(part) = parts.last_mut().filter(|_| *won > 0) {
            let count = if *won == 1 { "a fight".into() } else { format!("{won} fights") };
            let names = if foes.is_empty() { String::new() } else { format!(": {}", foes.join(", ")) };
            part.lines.push(format!("Won {count}{names}."));
        }
        (*won, *foes) = (0, vec![]);
    }
    let mut parts: Vec<JournalPart> = Vec::new();
    let mut won = (0, Vec::new());
    for item in items {
        match item {
            Item::Area { n, .. } => {
                fights(&mut parts, &mut won);
                parts.push(JournalPart { title: n.clone(), lines: vec![] });
            }
            Item::Line { id, say, .. } => {
                if parts.is_empty() {
                    parts.push(JournalPart { title: "On the way".into(), lines: vec![] });
                }
                if id == "won" {
                    won.0 += 1;
                    for foe in say.split(", ").filter(|foe| !foe.is_empty()) {
                        if !won.1.iter().any(|known| known == foe) {
                            won.1.push(foe.to_string());
                        }
                    }
                    continue;
                }
                fights(&mut parts, &mut won);
                let line = if say.is_empty() { name_of(id).unwrap_or("") } else { say };
                if let Some(part) = parts.last_mut() {
                    part.lines.push(line.into());
                }
            }
            _ => {}
        }
    }
    fights(&mut parts, &mut won);
    // Up and down a ladder with nothing to tell says nothing: such a stay is left out, but for the place's first and the
    // one now.
    let last = parts.len().saturating_sub(1);
    let mut told = HashSet::new();
    let mut i = 0;
    parts.retain(|p| {
        i += 1;
        told.insert(p.title.clone()) || !p.lines.is_empty() || i - 1 == last
    });
    parts
}

/// The floor plans a list of items makes, in the order first entered.
fn plans_of(items: &[Item]) -> Vec<Plan> {
    let mut out: Vec<Plan> = Vec::new();
    let mut title = "";
    for item in items {
        match item {
            Item::Area { n, .. } => title = n,
            Item::Clear { m, .. } => out.retain(|p| p.key.split(':').next() != Some(m)),
            Item::Square { k, x, y, w, .. } => {
                let at = out.iter().position(|p| p.key == *k).unwrap_or_else(|| {
                    out.push(Plan { key: k.clone(), title: title.into(), squares: vec![] });
                    out.len() - 1
                });
                let squares = &mut out[at].squares;
                match squares.binary_search_by_key(&(*y, *x), |s| (s.y, s.x)) {
                    Ok(at) => squares[at].w.clone_from(w),
                    Err(at) => squares.insert(at, PlanSquare { x: *x, y: *y, w: w.clone(), to: None }),
                }
            }
            Item::Exit { k, x, y, to, .. } => {
                let plan = out.iter_mut().find(|p| p.key == *k);
                if let Some(square) = plan.and_then(|p| p.squares.iter_mut().find(|s| s.x == *x && s.y == *y)) {
                    square.to = Some(to.clone());
                }
            }
            Item::Line { .. } => {}
        }
    }
    out
}

impl Kept {
    /// Whether every part is known, and every run comes after one that is there. Runs are kept in the order they began,
    /// so none can lead back to itself.
    fn is_whole(&self) -> bool {
        let mut lengths: BTreeMap<i64, usize> = BTreeMap::new();
        let there = |(run, items): Point, lengths: &BTreeMap<i64, usize>| lengths.get(&run).is_some_and(|n| items <= *n);
        for r in &self.runs {
            let whole = r.id >= 0
                && !lengths.contains_key(&r.id)
                && r.from >= 0
                && r.to >= 0
                && r.items.iter().all(Item::is_known)
                && r.states.len() % 2 == 0
                && moments::is_whole(&r.moments)
                && r.gone.is_none_or(|g| g >= 0)
                && r.after.is_none_or(|a| there(a, &lengths));
            if !whole {
                return false;
            }
            lengths.insert(r.id, r.items.len());
        }
        self.version == 1 && lengths.contains_key(&self.now) && self.saves.iter().all(|s| there(s.at, &lengths))
    }
}

/// What is so in a frame (`watch::shown_in`), in its parts.
struct Parts<'a> {
    area: &'a str,
    /// On the way to another area.
    next: Option<&'a str>,
    place: &'a str,
    at: [i32; 2],
    people: &'a str,
    doing: &'a str,
}

fn parts_of(shown: &str) -> Option<Parts<'_>> {
    let p: Vec<&str> = shown.split('|').collect();
    let &[areas, place, square, _, people, doing] = &p[..] else { return None };
    let (area, next) = areas.split_once('>').map_or((areas, None), |(area, next)| (area, Some(next)));
    let (x, y) = square.split_once(',')?;
    Some(Parts { area, next, place, at: [x.parse().ok()?, y.parse().ok()?], people, doing })
}

/// What a loaded state or a rewind says of itself.
struct Loaded {
    frame: i64,
    /// `Moment::word`.
    word: Option<String>,
    state: i64,
    /// True when the game waits for a step: only then does `state` count against a run that knows no moments.
    still: bool,
    /// All but the fight.
    ground: Option<u32>,
}

/// How well a run fits.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Fits {
    No,
    /// By the time alone, because its moments were dropped.
    Faded,
    /// By the time, though the last place noted was another.
    Elsewhere,
    Time,
    /// By place and progress alone.
    Place,
    /// The same but for how the team came there, in the frame before or in that frame.
    RoughBefore,
    Rough,
    /// The button let go for a rewind's last frame brought on early what comes next.
    Early,
    /// Exactly, in the frame before or in that frame.
    Before,
    Exact,
}

struct Found {
    run: i64,
    fits: Fits,
    /// The frame of the run it fits.
    frame: i64,
}

/// Where a loaded moment came from.
struct Origin {
    after: Option<Point>,
    /// The run, when that is certain.
    on: Option<i64>,
    /// The run the app was closed on, when only the time after its end speaks for it: how far it had come.
    cut: Option<(i64, Option<String>)>,
}

#[derive(Clone, Copy, Default)]
struct Base {
    had: (i64, usize, i64),
    /// Letters of moments its last run had; none when some have been dropped since.
    letters: Option<usize>,
    /// The number of its last save.
    save: i64,
}
/// Once so many letters have come, `latest` begins from the newer whole record at once.
const MUCH: usize = 60_000;

/// A value worked out from the current line of play, with the version it is of.
type Made<T> = (Option<u64>, T);

#[derive(Default)]
pub struct PlayRecord {
    runs: BTreeMap<i64, Run>,
    /// The run under way.
    now: i64,
    saves: Vec<Save>,
    /// What the cartridge's slots hold now: the number of each save.
    slots: Slots,
    next_id: i64,
    tag: String,
    /// A jump in time whose run is not yet found: the frame it went to.
    jump: Option<i64>,
    /// Set by anything worth keeping; the companion clears it when it has kept the record.
    pub changed: bool,
    /// Rises with every change a page would show.
    pub version: u64,
    line: Made<Vec<Item>>,
    plans: Made<Vec<Plan>>,
    parts: Made<Vec<JournalPart>>,
    /// The last moment told in the run under way: its frame and its word.
    told: i64,
    word: String,
    /// Letters of moments in all runs, about, and at how many it is time to count them and drop some.
    letters: usize,
    count: usize,
    /// About how many letters have come since the whole record was kept.
    pub grown: usize,
    /// What the whole record last kept holds, and the one before it; `latest` tells what came after the older of the two,
    /// so that it goes with either.
    base: Base,
    older: Base,
    /// Only for as long as the program runs, as a rewind goes back no further: what each run stood on and from which
    /// frame, and the run that was played before it.
    grounds: BTreeMap<i64, Vec<(i64, u32)>>,
    played: BTreeMap<i64, i64>,
    /// The last square, for the way out of it.
    last: Option<(String, i32, i32)>,
}

impl PlayRecord {
    pub fn new() -> Self {
        let nothing = Base { letters: Some(0), ..Base::default() };
        let mut record = PlayRecord { next_id: 1, count: OFTEN, base: nothing, older: nothing, ..PlayRecord::default() };
        record.begin(None, 0, false);
        record.changed = false;
        record
    }

    fn run(&mut self) -> &mut Run {
        self.runs.entry(self.now).or_default()
    }

    fn begin(&mut self, mut after: Option<Point>, frame: i64, mut partial: bool) {
        // A run in which nothing happened, and that no loaded moment could be found in, is let go; a run that would carry
        // on from it carries on from where it began itself.
        let mut before = self.runs.contains_key(&self.now).then_some(self.now);
        let idle = |r: &&Run| r.items.is_empty() && (r.to - r.from < 4 || r.moments.is_empty());
        let saved = self.saves.iter().any(|s| s.at.0 == self.now);
        if self.runs.get(&self.now).filter(idle).is_some_and(|_| !saved) {
            let old = self.runs.remove(&self.now).unwrap_or_default();
            before = self.played.remove(&old.id);
            self.grounds.remove(&old.id);
            if after.is_some_and(|a| a.0 == old.id) {
                after = old.after;
                partial |= old.partial;
            }
        }
        let id = self.next_id;
        self.next_id += 1;
        let run = Run { id, tag: self.tag.clone(), from: frame, to: frame, after, slots: self.slots.clone(), partial, ..Run::default() };
        self.runs.insert(id, run);
        self.now = id;
        if let Some(before) = before {
            self.played.insert(id, before);
        }
        self.told = frame;
        self.word.clear();
        self.grown += RUN;
        self.last = None;
        self.version += 1;
        self.changed = true;
        self.prune();
    }

    /// Everything that happened up to a place in the record.
    fn items_to(&self, after: Option<Point>) -> Vec<Item> {
        let mut parts: Vec<&[Item]> = Vec::new();
        let mut at = after;
        while let Some((run, items)) = at.and_then(|(id, n)| Some((self.runs.get(&id)?, n))) {
            parts.push(&run.items[..items.min(run.items.len())]);
            at = run.after;
        }
        parts.iter().rev().flat_map(|p| p.iter().cloned()).collect()
    }

    /// The current line of play.
    fn items(&mut self) -> &[Item] {
        if self.line.0 != Some(self.version) {
            let all = self.items_to(Some((self.now, usize::MAX)));
            self.line = (Some(self.version), all);
        }
        &self.line.1
    }

    /// True between a jump in time and the first news from the moment it went to: what is on record may still lie ahead of
    /// it.
    pub fn is_finding(&self) -> bool {
        self.jump.is_some()
    }

    /// True when the line began from a save or state the record had not seen.
    pub fn is_partial(&self) -> bool {
        let mut run = self.runs.get(&self.now);
        while let Some(r) = run {
            if r.partial {
                return true;
            }
            run = r.after.and_then(|a| self.runs.get(&a.0));
        }
        false
    }

    fn add(&mut self, item: Item) {
        self.run().items.push(item);
        self.grown += ITEM;
        self.version += 1;
        self.changed = true;
    }

    fn fit(&self, run: &Run, at: &Loaded) -> (Fits, i64) {
        let frame = at.frame;
        let no = (Fits::No, frame);
        if run.tag != self.tag || frame < run.from - SLACK {
            return no;
        }
        // Past the end of what is written down; only a run the app was closed on can have gone on.
        let after = frame > run.to + if run.cut { 0 } else { SLACK };
        if after && !run.cut {
            return no;
        }
        if let Some(word) = &at.word {
            let known = moments::around(&run.moments, run.known_from(), frame);
            if let Some(now) = known.now {
                // A rewind ends with one frame in which no button is held; where the player held one, the frame before
                // still fits.
                let before = known.before.unwrap_or(now);
                return match known.next {
                    _ if now == word => (Fits::Exact, frame),
                    _ if before == word => (Fits::Before, frame - 1),
                    Some((at, next)) if next == word => (Fits::Early, at),
                    _ if roughly(now) == roughly(word) => (Fits::Rough, frame),
                    _ if roughly(before) == roughly(word) => (Fits::RoughBefore, frame - 1),
                    _ if after && frame <= run.to + LOST => (Fits::Time, frame),
                    _ => no,
                };
            }
        }
        // Its moments from then were dropped.
        if run.gone.is_some() {
            return if after { no } else { (Fits::Faded, frame) };
        }
        // It never knew any.
        let then = run.states.chunks_exact(2).take_while(|s| s[0] <= frame).last().map(|s| s[1]);
        match then {
            Some(state) if state == at.state => (Fits::Place, frame),
            Some(_) if at.still => no,
            _ if after && frame > run.to + LOST => no,
            Some(_) if !after => (Fits::Elsewhere, frame),
            _ => (Fits::Time, frame),
        }
    }

    /// The place in the record a loaded moment came from.
    fn moment_at(&self, at: &Loaded) -> Origin {
        let fits = |run: &Run| {
            let (fits, frame) = self.fit(run, at);
            Found { run: run.id, fits, frame }
        };
        let all: Vec<Found> = self.runs.values().map(fits).filter(|f| f.fits != Fits::No).collect();
        if all.iter().all(|f| f.fits < Fits::RoughBefore) {
            if let Some(after) = self.rewound(at) {
                return Origin { after: Some(after), on: Some(after.0), cut: None };
            }
        }
        let best = all.iter().map(|f| f.fits).max().unwrap_or(Fits::No);
        let mut found: Vec<&Found> = all.iter().filter(|f| f.fits == best).collect();
        if best < Fits::Before {
            // Not to the letter: a run that only the time speaks for may be the right one too, but for those the found ones
            // carry on from.
            let mut before = HashSet::new();
            for f in &found {
                let mut run = self.runs[&f.run].after;
                while let Some((id, _)) = run {
                    before.insert(id);
                    run = self.runs.get(&id).and_then(|r| r.after);
                }
            }
            let too = |f: &&Found| f.fits == Fits::Time && best > Fits::Time && !before.contains(&f.run);
            found = all.iter().filter(too).chain(found).collect();
        }
        // A shorter go at a longer one's own walk is no other walk.
        if best > Fits::Place {
            let ended = |f: &Found| f.frame > self.runs[&f.run].to;
            let longer = |one: &Found| found.iter().any(|o| o.run != one.run && !ended(o) && self.goes_on(o.run, one.run));
            found = found.iter().copied().filter(|one| !ended(one) || !longer(one)).collect();
        }
        // One whose moments then are not known any more may be the right one too, however well another fits.
        if best > Fits::Faded {
            found = all.iter().filter(|f| f.fits == Fits::Faded).chain(found).collect();
        }
        let places: Vec<Point> = found.iter().map(|f| (f.run, self.runs[&f.run].items_by(f.frame))).collect();
        let (after, sure) = self.common(&places);
        let last = found.last().map(|f| &self.runs[&f.run]);
        Origin {
            after,
            on: last.filter(|_| sure && best > Fits::Faded).map(|r| r.id),
            cut: last.filter(|r| best == Fits::Time && at.frame > r.to).map(|r| (r.to, r.end.clone())),
        }
    }

    /// The place in the play just seen that a moment no run knows was rewound to; none when it is not of that play.
    fn rewound(&self, at: &Loaded) -> Option<Point> {
        let mut run = self.runs.get(&self.now)?;
        while at.frame < run.from {
            run = self.runs.get(self.played.get(&run.id)?)?;
        }
        let ground = at.ground?;
        if run.tag != self.tag || at.frame > run.to + SLACK {
            return None;
        }
        let known = self.grounds.get(&run.id)?;
        let stood = |f: &i64| known.iter().rev().find(|g| g.0 <= *f).is_some_and(|g| g.1 == ground);
        [at.frame, at.frame - 1].into_iter().find(stood).map(|f| (run.id, run.items_by(f)))
    }

    /// What is so in a loaded state against the end of the run the app was closed on: true when that accounts for all that
    /// can have happened between, which is then noted.
    fn went_on(&mut self, (to, end): &(i64, Option<String>), frame: i64, state: u32, shown: Option<&str>, back: Option<&Back>) -> bool {
        let gone = frame - to;
        let here = back.and_then(|b| b.here.as_ref());
        let Some(end) = end.as_deref().filter(|_| gone <= SAME) else { return false };
        let now = shown.map_or_else(|| format!("state {state}"), String::from);
        // On the screen after a fight that was not won, that it was got away from is told a little later.
        if end.ends_with("|over") || now.ends_with("|over") {
            return false;
        }
        if end == now {
            return true;
        }
        let (Some(was), Some(is)) = (parts_of(end), parts_of(&now)) else { return false };
        if gone > ONE {
            return false;
        }
        // In the opening of a game nothing has been told yet: all there is to tell can be seen.
        if was.area == "0" {
            if let Some(here) = here {
                self.square(frame, here);
            }
            return is.area == "0" || here.is_some();
        }
        if was.people != is.people {
            return false;
        }
        // Between two areas nothing is told, and at the end only that the next one was entered.
        if let Some(next) = was.next {
            if was.area == is.area && was.next == is.next {
                return true;
            }
            let Some(place) = back.and_then(|b| b.place.as_ref()).filter(|_| is.next.is_none() && is.area == next) else { return false };
            let number = |area| i32::from_str_radix(area, 16).unwrap_or(0);
            self.area(frame, &AreaAt { say: crossing(number(was.area), number(is.area)), ..place.clone() });
            if let Some(here) = here {
                self.square(frame, here);
            }
            return true;
        }
        if was.area != is.area || was.place != is.place {
            return false;
        }
        let steps = (was.at[0] - is.at[0]).abs() + (was.at[1] - is.at[1]).abs();
        if steps > 1 || (steps > 0 && here.is_none()) {
            return false;
        }
        // A fight that was not begun has not been won either: the same screen hands out what a search finds.
        let split = |doing: &str| doing.split_once(':').map_or((doing.to_string(), String::new()), |(a, b)| (a.into(), b.into()));
        let ((before, _), (after, names)) = (split(was.doing), split(is.doing));
        if before == "fight" && after != "fight" {
            if after != "won" {
                return false;
            }
            self.say(frame, "won", names);
        }
        if let Some(here) = here.filter(|_| steps > 0) {
            self.square(frame, here);
        }
        true
    }

    /// All that a place in the record shows.
    fn outline(&self, at: Point) -> (Vec<Plan>, Vec<JournalPart>) {
        let items = self.items_to(Some(at));
        (plans_of(&items), journal_of(&items))
    }

    /// True when a run had, by the end of a shorter one, the very same behind it.
    fn goes_on(&self, run: i64, shorter: i64) -> bool {
        let to = self.runs[&shorter].to;
        let n = self.runs[&run].items.iter().filter(|i| i.frame() <= to).count();
        self.outline((run, n)) == self.outline((shorter, usize::MAX))
    }

    /// The beginning of a run is a place in the one before it.
    fn place(&self, (mut id, mut n): Point) -> Point {
        while let Some(run) = self.runs.get(&id).filter(|r| n == 0 && !r.partial) {
            let Some(after) = run.after else { break };
            (id, n) = after;
        }
        (id, n)
    }

    /// What several places in the record that may each be the right one have in common, and whether that is all there is to
    /// each.
    fn common(&self, places: &[Point]) -> (Option<Point>, bool) {
        let mut all: Vec<Point> = Vec::new();
        for place in places.iter().map(|&p| self.place(p)) {
            if !all.contains(&place) {
                all.push(place);
            }
        }
        let mut after = all.last().copied();
        if all.len() <= 1 {
            return (after, after.is_some());
        }
        // The same squares and lines, noted in a frame more or less.
        let first = self.outline(all[0]);
        if all[1..].iter().all(|&p| self.outline(p) == first) {
            return (after, true);
        }
        let lists: Vec<Vec<Item>> = all.iter().map(|&p| self.items_to(Some(p))).collect();
        let last = &lists[lists.len() - 1];
        let same = lists.iter().map(|items| items.iter().zip(last).take_while(|(a, b)| a.is_like(b)).count()).min().unwrap_or(0);
        let mut over = last.len() - same;
        while let Some((id, n)) = after.filter(|_| over > 0) {
            after = if n >= over { Some((id, n - over)) } else { self.runs.get(&id).and_then(|r| r.after) };
            over -= n.min(over);
        }
        (after, false)
    }

    /// The save a slot holds: what was last written there, or, with a save memory this record did not see written, one with
    /// those bytes.
    fn save_of(&self, save: &str) -> (Option<Point>, bool) {
        let same: Vec<&Save> = self.saves.iter().filter(|s| s.save == save && self.runs.contains_key(&s.at.0)).collect();
        let held = self.slots.get(slot_of(save));
        let last = same.iter().find(|s| s.number.is_some_and(|n| Some(&n.0) == held));
        let places: Vec<Point> = last.map_or_else(|| same.iter().map(|s| s.at).collect(), |s| vec![s.at]);
        self.common(&places)
    }

    /// A saved state brings the save memory of its own moment back with it.
    fn slots_at(&mut self, run: Option<i64>, frame: i64) {
        self.slots = run.and_then(|id| self.runs.get(&id)).map_or(Slots::new(), |r| r.slots.clone());
        for s in self.saves.iter().filter(|s| Some(s.at.0) == run) {
            if let Some((n, _)) = s.number.filter(|n| n.1 <= frame) {
                self.slots.insert(s.slot().into(), n);
            }
        }
    }

    /// A saved state was loaded, or a rewind has ended, at this frame. The event that comes next says which moment it is.
    pub fn jumped(&mut self, frame: i64) {
        self.jump = Some(frame);
    }

    /// The name of the playthrough from now on.
    pub fn named(&mut self, tag: &str) {
        self.tag = tag.into();
    }

    pub fn event(&mut self, ev: &Event) {
        let back = if let Did::Back(back) = &ev.did { Some(&**back) } else { None };
        // The frame that the event's moment is of.
        let of = back.map_or(ev.frame, |b| b.at);
        if let Did::New = ev.did {
            self.jump = None;
            self.begin(None, ev.frame, false);
        } else if let Did::Restored(save) = &ev.did {
            self.jump = None;
            let (after, sure) = self.save_of(save);
            self.begin(after, ev.frame, !sure);
        } else if let Some(jump) = self.jump {
            // The first news that says which moment it is.
            let Some(state) = ev.state else { return };
            let frame = back.map_or(jump, |b| b.at);
            // How far the run just left had come; of one from before the app was closed only what is written down is known.
            let until = back.map_or(0, |b| b.until);
            let run = self.run();
            if !run.cut && until > run.to && until < run.to + MINUTE {
                run.to = until;
            }
            let word = ev.moment.map(|m| m.word());
            let still = back.is_some_and(|b| b.still);
            let Origin { after, on, cut } = self.moment_at(&Loaded { frame, word, state: state.into(), still, ground: ev.ground });
            self.slots_at(on, frame);
            self.jump = None;
            // Before the first place of a new game nothing has happened that could be missing.
            let fresh = back.is_some_and(|b| b.fresh);
            self.begin(if fresh && on.is_none() { None } else { after }, frame, on.is_none() && !fresh);
            if let Some(cut) = cut.filter(|_| on.is_some() && !fresh) {
                if !self.went_on(&cut, frame, state, ev.shown.as_deref(), back) {
                    self.run().partial = true;
                }
            }
        } else if self.runs[&self.now].tag != self.tag || ev.frame < self.runs[&self.now].to - SLACK {
            // The console was switched on again, and neither a new game nor a restore has said which game this is.
            self.begin(None, ev.frame, true);
        }
        self.run().to = ev.frame;
        if let Some(state) = ev.state {
            self.state(ev.frame, state.into());
        }
        if let Some(ground) = ev.ground {
            self.stand(of, ground);
        }
        if let Some(moment) = ev.moment {
            self.moment(of, moment);
        }
        if let Some(end) = ev.shown.clone().or(ev.state.map(|state| format!("state {state}"))) {
            self.run().end = Some(end);
        }
        let f = ev.frame;
        match &ev.did {
            Did::New | Did::Restored(_) | Did::Here | Did::State | Did::Moment => {}
            // Scenes the game has marked in the very frame a rewind ended in, or before the one under way then was over.
            Did::Back(back) => self.marks(f, back.marks.as_deref().unwrap_or(&[])),
            Did::Marks(marks) => self.marks(f, marks),
            Did::Saved(save) => {
                let n = self.last_save() + 1;
                self.slots.insert(slot_of(save).into(), n);
                let at = (self.now, self.runs[&self.now].items.len());
                self.saves.push(Save { save: save.clone(), at, number: Some((n, f)) });
                self.prune();
                self.version += 1;
                self.changed = true;
            }
            Did::Square(square) => self.square(f, square),
            Did::Area(area) => self.area(f, area),
            Did::Mark(id) => self.mark(f, id),
            Did::Won(foes) => self.say(f, "won", foes.clone()),
            Did::Away(foes) if foes.is_empty() => self.say(f, "away", "Got away from a fight.".into()),
            Did::Away(foes) => self.say(f, "away", format!("Got away from a fight: {foes}.")),
            Did::Joined(who) => self.say(f, "joined", format!("{who} joined the team.")),
            Did::Left(who) => self.say(f, "left", format!("{who} left the team.")),
            Did::Died(who) => self.say(f, "died", format!("{who} died.")),
            Did::Level(who, level) => self.say(f, "level", format!("{who} reached level {level}.")),
        }
    }

    /// Play has reached this frame: the run covers it, so a state saved here is found again.
    pub fn seen(&mut self, frame: i64) {
        let playing = self.jump.is_none() && self.runs[&self.now].tag == self.tag;
        let run = self.run();
        if playing && !run.cut && frame > run.to && frame < run.to + MINUTE {
            run.to = frame;
        }
    }

    fn state(&mut self, frame: i64, state: i64) {
        let run = self.run();
        if !run.moments.is_empty() || run.states.last() == Some(&state) {
            return;
        }
        run.states.extend([frame, state]);
        if run.states.len() > STATES * 2 {
            run.states.drain(..STATES);
        }
        self.changed = true;
    }

    fn stand(&mut self, frame: i64, ground: u32) {
        let known = self.grounds.entry(self.now).or_default();
        if known.last().is_some_and(|g| g.1 == ground) {
            return;
        }
        known.push((frame, ground));
        if known.len() > GROUNDS {
            known.drain(..GROUNDS / 2);
        }
    }

    fn moment(&mut self, frame: i64, moment: Moment) {
        let word = moment.word();
        if self.word == word {
            return;
        }
        let more = moments::entry(frame - self.told, &word, &self.word);
        self.word = word;
        self.run().moments += &more;
        self.told = self.told.max(frame);
        self.letters += more.len();
        self.grown += more.len();
        if self.letters > self.count {
            self.fade();
        }
        self.changed = true;
    }

    fn last_save(&self) -> i64 {
        self.saves.iter().map(Save::n).max().unwrap_or(0)
    }

    /// Drops the oldest moments when there are too many: first of runs that neither the game now nor a save comes from.
    fn fade(&mut self) {
        let rest: usize = self.runs.values().map(|r| RUN + r.items.len() * ITEM + r.end.as_ref().map_or(0, String::len)).sum();
        self.letters = self.runs.values().map(|r| r.moments.len()).sum();
        let most = ALL.saturating_sub(rest).clamp(MOMENTS / 4, MOMENTS);
        self.count = most.min(self.letters + OFTEN);
        if self.letters <= most {
            return;
        }
        (self.older.letters, self.base.letters) = (None, None);
        // A tenth more than need be, so that it is not to be done again at once.
        let mut over = self.letters - most / 10 * 9;
        let lines = self.behind(std::iter::once(self.now).chain(self.saves.iter().map(|s| s.at.0)));
        let of = |own: bool| self.runs.values().filter(move |r| !r.moments.is_empty()).map(|r| r.id).filter({
            let lines = &lines;
            move |id| lines.contains(id) == own
        });
        let order: Vec<i64> = of(false).chain(of(true)).collect();
        for id in order {
            if over == 0 {
                break;
            }
            let now = self.now;
            let Some(run) = self.runs.get_mut(&id) else { continue };
            let had = run.moments.len();
            let count = had.min(over.div_ceil(WIDE) * WIDE);
            let (gone, left) = moments::without(&run.moments, run.known_from(), count);
            run.gone = Some(gone);
            run.moments = if count == had && id != now { String::new() } else { left };
            over = over.saturating_sub(count);
            self.letters = self.letters + run.moments.len() - had;
        }
        self.count = most.min(self.letters + OFTEN);
    }

    /// These runs and all that they carry on from.
    fn behind(&self, from: impl Iterator<Item = i64>) -> BTreeSet<i64> {
        let mut all = BTreeSet::new();
        for id in from {
            let mut run = Some(id);
            while let Some(id) = run.filter(|&id| self.runs.contains_key(&id) && all.insert(id)) {
                run = self.runs[&id].after.map(|a| a.0);
            }
        }
        all
    }

    fn marks(&mut self, f: i64, ids: &[&'static str]) {
        if !self.is_partial() || self.runs[&self.now].after.is_some() {
            for id in ids {
                self.mark(f, id);
            }
        }
    }

    fn mark(&mut self, f: i64, id: &str) {
        let told = |i: &Item| matches!(i, Item::Line { id: known, .. } if known == id);
        if name_of(id).is_some() && !self.items().iter().any(told) {
            self.say(f, id, String::new());
        }
    }

    /// What is known of a square.
    fn known(&mut self, key: &str, x: i32, y: i32) -> Option<&PlanSquare> {
        self.plans().iter().find(|p| p.key == key)?.square(x, y)
    }

    fn square(&mut self, f: i64, e: &SquareAt) {
        if self.last.as_ref().is_some_and(|last| last.0 != e.key) {
            self.way_out(f, &e.title);
        }
        self.last = Some((e.key.clone(), e.x, e.y));
        // A deck or a cave of its own is a part of its own in the journal.
        self.enter(f, &e.title);
        if self.known(&e.key, e.x, e.y).is_none_or(|s| s.w != e.sides) {
            self.add(Item::Square { f, k: e.key.clone(), x: e.x, y: e.y, w: e.sides.clone() });
        }
    }

    fn way_out(&mut self, f: i64, to: &str) {
        let Some((k, x, y)) = self.last.clone() else { return };
        if self.known(&k, x, y).is_some_and(|s| s.to.as_deref() != Some(to)) {
            self.add(Item::Exit { f, k, x, y, to: to.into() });
        }
    }

    fn area(&mut self, f: i64, e: &AreaAt) {
        if let Some(say) = e.say {
            self.say(f, "crossing", say.into());
        }
        if let Some(map) = &e.fresh {
            self.add(Item::Clear { f, m: map.clone() });
            self.last = None;
        }
        // The way out of the last walked square, for a place that has none of its own.
        if e.open {
            self.way_out(f, &e.title);
            self.last = None;
        }
        self.enter(f, &e.title);
    }

    fn enter(&mut self, f: i64, title: &str) {
        if self.last_area() != Some(title) {
            self.add(Item::Area { f, n: title.into() });
        }
    }

    fn last_area(&mut self) -> Option<&str> {
        self.items().iter().rev().find_map(|i| if let Item::Area { n, .. } = i { Some(&**n) } else { None })
    }

    fn say(&mut self, f: i64, id: &str, say: String) {
        self.add(Item::Line { f, id: id.into(), say });
    }

    /// One part for each stay in an area, oldest first.
    pub fn journal(&mut self) -> &[JournalPart] {
        if self.parts.0 != Some(self.version) {
            self.parts = (Some(self.version), journal_of(self.items()));
        }
        &self.parts.1
    }

    /// The floor plans walked on, in the order first entered.
    pub fn plans(&mut self) -> &[Plan] {
        if self.plans.0 != Some(self.version) {
            self.plans = (Some(self.version), plans_of(self.items()));
        }
        &self.plans.1
    }

    /// The floor plan of the place last entered.
    pub fn last_floor(&mut self) -> Option<String> {
        let title = self.last_area()?.to_string();
        self.plans().iter().rev().find(|p| p.title == title).map(|p| p.key.clone())
    }

    /// Lets go of saves that no slot holds, now or in a saved state, and of runs nothing leads to: no save, not the current
    /// line, not one of the latest.
    fn prune(&mut self) {
        let held: BTreeSet<i64> = self.slots.values().chain(self.runs.values().flat_map(|r| r.slots.values())).copied().collect();
        let mut later: BTreeMap<String, usize> = BTreeMap::new();
        self.saves.reverse();
        self.saves.retain(|s| {
            let count = later.entry(s.slot().into()).or_default();
            *count += 1;
            *count <= SAVES || s.number.is_some_and(|n| held.contains(&n.0))
        });
        self.saves.reverse();
        let (mut whole, mut partial) = (0, 0);
        let latest = self.runs.values().rev().filter(|r| {
            let (count, most) = if r.partial { (&mut partial, LOOSE_PARTIAL) } else { (&mut whole, LOOSE_RUNS) };
            *count += 1;
            *count <= most
        });
        let from: Vec<i64> = std::iter::once(self.now).chain(self.saves.iter().map(|s| s.at.0)).chain(latest.map(|r| r.id)).collect();
        let need = self.behind(from.into_iter());
        self.runs.retain(|id, _| need.contains(id));
        self.grounds.retain(|id, _| need.contains(id));
        self.played.retain(|id, _| need.contains(id));
    }

    pub fn save(&self) -> Kept {
        Kept { version: 1, runs: self.runs.values().cloned().collect(), now: self.now, saves: self.saves.clone(), slots: self.slots.clone() }
    }

    fn base_now(&self) -> Base {
        let run = &self.runs[&self.now];
        Base { had: (self.now, run.items.len(), self.told), letters: Some(run.moments.len()), save: self.last_save() }
    }

    /// The whole record was kept: before long, `latest` begins from here.
    pub fn kept(&mut self) {
        self.older = if self.grown > MUCH { self.base_now() } else { self.base };
        self.base = self.base_now();
        self.grown = 0;
    }

    pub fn latest(&self) -> Latest {
        let Base { had, letters, save } = self.older;
        let since = |r: &Run| {
            if r.id != had.0 {
                return r.clone();
            }
            let moments = match letters {
                Some(letters) => r.moments.get(letters..).unwrap_or("").into(),
                None => moments::after(&r.moments, r.known_from(), had.2),
            };
            // Without the long parts, which would be copied for nothing.
            Run {
                items: r.items.get(had.1..).unwrap_or(&[]).to_vec(),
                moments,
                tag: r.tag.clone(),
                states: r.states.clone(),
                end: r.end.clone(),
                slots: r.slots.clone(),
                ..*r
            }
        };
        Latest {
            version: 1,
            had,
            runs: self.runs.range(had.0..).map(|(_, r)| since(r)).collect(),
            now: self.now,
            saves: self.saves.iter().filter(|s| s.n() > save).cloned().collect(),
            slots: self.slots.clone(),
        }
    }

    /// Takes back what `save` gave, and what `latest` did after it. Anything else, or a part of it, is refused: false is
    /// given, what cannot be read is left out, and what was kept is not this version's to write over.
    pub fn load(&mut self, kept: Option<Value>, latest: Option<Value>) -> bool {
        let there = kept.is_some();
        let own = kept.and_then(|k| serde_json::from_value::<Kept>(k).ok()).filter(Kept::is_whole);
        if there && own.is_none() {
            return false;
        }
        if let Some(own) = &own {
            self.take(own.clone());
            self.base = self.base_now();
            self.older = self.base;
            self.grown = 0;
        }
        let Some(latest) = latest else { return own.is_some() };
        let both = serde_json::from_value(latest).ok().and_then(|latest| together(own, latest));
        both.map(|both| self.take(both)).is_some()
    }

    fn take(&mut self, k: Kept) {
        self.runs = k.runs.into_iter().map(|r| (r.id, r)).collect();
        self.grounds.clear();
        self.played.clear();
        self.saves = k.saves;
        self.slots = k.slots;
        self.next_id = self.runs.keys().last().map_or(1, |id| id + 1);
        self.now = k.now;
        let run = self.run();
        run.cut = true;
        let told = moments::last_told(&run.moments, run.known_from());
        let word = run.moments.get(run.moments.len().saturating_sub(WIDE - 2)..).unwrap_or("").to_string();
        let tag = run.tag.clone();
        (self.told, self.word, self.tag) = (told, word, tag);
        self.letters = self.runs.values().map(|r| r.moments.len()).sum();
        self.count = self.letters + OFTEN;
        self.last = None;
        self.version += 1;
        self.changed = false;
    }
}

/// The whole record and what came after it, in one; none when the two do not go together.
fn together(whole: Option<Kept>, latest: Latest) -> Option<Kept> {
    let Latest { version, had, runs, now, saves, slots } = latest;
    if version != 1 || had.0 < 0 || had.2 < 0 || !runs.iter().all(|r| moments::is_whole(&r.moments)) {
        return None;
    }
    // Kept before the whole record was, and so all in it.
    if whole.as_ref().is_some_and(|w| w.now > now) {
        return whole;
    }
    if whole.is_none() && had.0 != 0 {
        return None;
    }
    let (before, mut all_saves) = whole.map_or((vec![], vec![]), |w| (w.runs, w.saves));
    let mut all: BTreeMap<i64, Run> = before.into_iter().map(|r| (r.id, r)).collect();
    for r in runs {
        if r.id != had.0 {
            if all.get(&r.id).is_none_or(|w| w.items.len() <= r.items.len()) {
                all.insert(r.id, r);
            }
            continue;
        }
        // The run that was under way: what both hold must be the same.
        let w = all.get_mut(&r.id)?;
        if w.tag != r.tag || w.from != r.from || w.items.len() < had.1 {
            return None;
        }
        let both = w.items.len() - had.1;
        if w.items[had.1..].iter().zip(&r.items).any(|(a, b)| !a.is_like(b)) {
            return None;
        }
        if w.to > r.to {
            continue;
        }
        let more = moments::after(&r.moments, had.2, moments::last_told(&w.moments, w.known_from()));
        let mut items = std::mem::take(&mut w.items);
        items.extend(r.items.into_iter().skip(both));
        let moments = std::mem::take(&mut w.moments) + &more;
        *w = Run { items, moments, gone: w.gone.or(r.gone), ..r };
    }
    let last = all_saves.iter().map(Save::n).max().unwrap_or(0);
    all_saves.extend(saves.into_iter().filter(|s| s.n() > last));
    let both = Kept { version: 1, runs: all.into_values().collect(), now, saves: all_saves, slots };
    both.is_whole().then_some(both)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A player who walks east, a square every 100 frames, each its own moment.
    struct Play {
        record: PlayRecord,
        x: i32,
        frame: i64,
    }

    fn event(frame: i64, x: i32, did: Did) -> Event {
        let moment = Moment { what: 1000 + x as u32, how: Some(7) };
        let shown = Some(format!("10|10:00ff|{x},4||Ann:2:0|"));
        Event { frame, did, shown, state: Some(x as u32), moment: Some(moment), ground: Some(x as u32) }
    }

    impl Play {
        fn new() -> Play {
            let mut play = Play { record: PlayRecord::new(), x: 0, frame: 100 };
            play.record.named("one");
            play.record.event(&event(90, 0, Did::New));
            play.tell(Did::Area(AreaAt { title: "Chicagorg".into(), ..AreaAt::default() }));
            play
        }

        fn tell(&mut self, did: Did) {
            self.record.event(&event(self.frame, self.x, did));
        }

        fn square(&self) -> SquareAt {
            SquareAt { key: "10:00ff".into(), title: "Chicagorg".into(), x: self.x, y: 4, sides: "oooo".into() }
        }

        fn walk(&mut self, steps: i32) {
            for _ in 0..steps {
                (self.x, self.frame) = (self.x + 1, self.frame + 100);
                self.tell(Did::Square(self.square()));
            }
        }

        /// A state of the play at `x` is loaded.
        fn go_back(&mut self, x: i32) {
            let until = self.frame;
            (self.x, self.frame) = (x, 100 + 100 * i64::from(x));
            self.record.jumped(self.frame + 1);
            let back = Back { at: self.frame, until, still: true, here: Some(self.square()), ..Back::default() };
            self.record.event(&Event { frame: self.frame + 1, ..event(0, x, Did::Back(Box::new(back))) });
        }

        fn walked(&mut self) -> usize {
            self.record.plans().first().map_or(0, |p| p.squares.len())
        }
    }

    #[test]
    fn a_loaded_state_finds_its_own_walk() {
        let mut play = Play::new();
        play.walk(5);
        play.go_back(2);
        assert_eq!((play.walked(), play.record.is_partial()), (2, false));
        play.tell(Did::Joined("Bob".into()));
        play.walk(1);
        assert_eq!(play.walked(), 3);
        // Forward again, onto the walk left before.
        play.go_back(5);
        assert_eq!((play.walked(), play.record.is_partial()), (5, false));
        assert_eq!(play.record.journal(), [JournalPart { title: "Chicagorg".into(), lines: vec![] }]);
        // A moment that no walk had.
        play.go_back(9);
        assert!(play.record.is_partial());
    }

    #[test]
    fn a_restored_save_carries_on_from_there() {
        let mut play = Play::new();
        play.walk(3);
        play.tell(Did::Saved("1:aa".into()));
        play.walk(4);
        play.tell(Did::Restored("1:aa".into()));
        assert_eq!((play.walked(), play.record.is_partial()), (3, false));
        play.tell(Did::Restored("2:bb".into()));
        assert_eq!((play.walked(), play.record.is_partial()), (0, true));
    }

    #[test]
    fn the_record_comes_back_from_its_two_files() {
        let json = |v: &dyn Fn() -> serde_json::Result<Value>| v().ok();
        let mut play = Play::new();
        play.walk(3);
        play.tell(Did::Saved("1:aa".into()));
        let whole = json(&|| serde_json::to_value(play.record.save()));
        play.record.kept();
        play.walk(2);
        play.tell(Did::Won("Terrine".into()));
        let latest = json(&|| serde_json::to_value(play.record.latest()));
        let journal = play.record.journal().to_vec();
        assert_eq!(journal[0].lines, ["Won a fight: Terrine."]);
        let mut again = Play { record: PlayRecord::new(), ..play };
        assert!(again.record.load(whole.clone(), latest.clone()));
        assert_eq!((again.walked(), again.record.journal()), (5, &journal[..]));
        again.go_back(4);
        assert_eq!((again.walked(), again.record.is_partial()), (4, false));
        // A part that is not known is refused, and what is left is used.
        let mut other = latest.unwrap_or_default();
        other["more"] = 1.into();
        assert!(!again.record.load(whole, Some(other)));
        assert_eq!(again.walked(), 3);
    }

    #[test]
    fn a_record_of_an_earlier_version_is_read() {
        let old = r#"{"version":1,"now":2,"saves":[["1:00",1,2]],"runs":[
            {"id":1,"tag":"t","from":0,"to":900,"after":null,"items":[{"t":"a","f":5,"n":"Chicagorg spaceport"},
                {"t":"s","f":9,"k":"10:00ff","x":5,"y":6,"w":"owdo"},{"t":"j","f":20,"id":"ward","say":""}],"states":[5,-3]},
            {"id":2,"tag":"t","from":400,"to":950,"after":[1,2],"items":[],"states":[],"partial":true,"moments":"ABabcdAAA"}]}"#;
        let mut record = PlayRecord::new();
        assert!(record.load(serde_json::from_str(old).ok(), None));
        assert!(record.is_partial() && record.journal()[0].lines.is_empty());
        assert_eq!((record.plans().len(), record.last_floor().as_deref()), (1, Some("10:00ff")));
        assert!(!record.load(serde_json::from_str(&old.replace("owdo", "owxo")).ok(), None));
    }
}
