// SPDX-License-Identifier: GPL-3.0-only
//! The record of walked squares. The game is watched on every frame (watch.rs), so every step is in it, whatever the
//! speed.
//!
//! Play is kept in runs: stretches without a break, each with a name of its own that every saved state and every
//! rewind point carries. A run records which other run it left, and at which frame, and the squares that were new on
//! it. So the squares of a state are those of its run up to its frame, and of the runs before it up to where they
//! were left. Where that is not certain:
//! - The state's run is not on record (it was made before this record, or could not be written): only the square the
//!   party stands on is marked.
//! - The state is later than the last thing noted on its run, as when the app was closed: it gets the run's squares
//!   all the same. The game's clock counts the steps since; if there was more than one, some may be missing.
//! - An inn's save has no name. It is recognised by the clock, the square and all it holds; when several fit, only
//!   the squares all of them share are shown.
//! The page says so where squares may be missing.
//!
//! The squares walked before this record began belong to no single walk. Every state without a name shows them, and
//! all play that goes on from it; the page says so while they are shown.
//!
//! There are two files. The whole record is written at the start of a session and when enough is new; what is new
//! since goes into the second one, soon after each step. They are joined run by run, so that it does not matter which
//! was written last. When one of them is missing, cannot be read or does not belong to the other, both are left as
//! they are, and a new record is begun beside them (visits-2.json and so on) with all that could be read.

use crate::layout::AREAS;
use crate::panels::{area_of, AreaRecord, SQUARES};
use crate::story::LastTime;
use crate::visits::{bright_of, older_squares, Mark, Facts, MAX_SAVES, VISITS_OLDER};
use crate::watch::{is_run_name, Did, How, Seen, Spot};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use shared::follow::{Record, Records};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

/// The files of a record: the whole, and what is new.
fn files_of(n: i64) -> [String; 2] {
    if n == 1 { ["visits.json".into(), "visits-now.json".into()] } else { [format!("visits-{n}.json"), format!("visits-now-{n}.json")] }
}

pub const WALKS_MISSED: &str = "Squares may be missing here: this play goes back to a moment the map has no record of, or that is past what the map can remember.";
pub const WALKS_UNSURE: &str = "Squares may be missing here: this play goes back to a moment that is past what the map can remember, or that fits more than one walk.";
pub const WALKS_CUT: &str = "Squares may be missing here: the app was closed before the last steps were noted.";
pub const WALKS_OLDER: &str = "This save is from before each save kept its own map: squares may be from other play, or missing.";
/// In a list of members: the squares are those from before this record. No member's key is the same, because a key
/// has a slash.
pub const OLDER: &str = "older";
fn walks_lost(file: &str) -> String {
    format!("The file {file} is missing, cannot be read or is not this map's. It stays as it is, and a new record was begun beside it: some squares walked earlier may not be marked.")
}

/// The most runs (one begins at each load, rewind and start), and the most numbers in all runs, about 5 MB. The app
/// takes no file over 8 MB.
pub const MAX_RUNS: i32 = 20000;
pub const MAX_NUMBERS: i32 = 500000;
pub const MAX_GONE: i32 = 500;
/// The second file is merged into the whole when it holds more than this many numbers, and at least this many
/// milliseconds, or frames, after the last merge.
pub const PART: i32 = 6000;
pub const WHOLE_EVERY: i32 = 60000;
pub const WHOLE_FRAMES: i32 = 28800;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Run {
    pub tag: String,
    /// The playthrough: the name of its first run.
    pub play: String,
    /// The run it left, and at which frame. None when it is not certain which it left.
    pub from: Option<(String, i64)>,
    /// Walked before, when `from` is None: pairs of a square and a party.
    pub base: Vec<i64>,
    /// Threes: the frame, the square (area * 256 + y * 16 + x), the party.
    pub marks: Vec<i64>,
    /// In the second file: how many earlier marks are in the whole, which also has `base`.
    pub skip: usize,
    /// The last thing noted: the frame, the clock, the square.
    pub last: [i64; 3],
    /// Why squares may be missing on it: 1 it goes back to play not on record, 2 it fits more than one walk, 3 the
    /// app was closed before the last steps were noted.
    pub gap: usize,
}

impl Run {
    fn is_older(&self) -> bool {
        self.tag.strip_prefix(OLDER).is_some_and(|rest| rest.starts_with(' '))
    }
}

/// An inn's save: its key (`save_key`), the run, its frame, the square.
type Save = (String, String, i64, i64);

/// The squares walked before this record began, and the names of the party that played last.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Before {
    names: Vec<String>,
    squares: Vec<i64>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Book {
    version: i32,
    /// Identifies this record.
    id: String,
    /// Identifies one writing of the whole: a count, and in `stamp` also the name of the newest run, which no copy of
    /// the folder shares.
    serial: i64,
    stamp: String,
    /// The stamp of the writing before.
    after: String,
    /// The parties that walked, each a list of members.
    parties: Vec<Vec<String>>,
    /// In the order they began.
    runs: Vec<Run>,
    saves: Vec<Save>,
    /// The keys of dropped saves. They are not recognised again, nor is another save with the same key.
    gone: Vec<String>,
    before: Option<Before>,
}

impl Book {
    fn empty(id: String) -> Self {
        Book { version: 2, id, ..Default::default() }
    }

    /// A saved file, if it is of this version and its numbers are in range.
    fn from(kept: Record) -> Option<Self> {
        let Record::Kept(value) = kept else { return None };
        let book: Book = serde_json::from_value(value).ok()?;
        let square = |n: &i64| (0..(AREAS as usize * SQUARES) as i64).contains(n);
        let party = |n: &i64| (0..book.parties.len() as i64).contains(n);
        let whole = |n: &i64| *n >= 0;
        let run = |r: &Run| {
            r.base.len() % 2 == 0
                && r.base.chunks(2).all(|m| square(&m[0]) && party(&m[1]))
                && r.marks.len() % 3 == 0
                && r.marks.chunks(3).all(|m| whole(&m[0]) && square(&m[1]) && party(&m[2]))
                && r.from.as_ref().is_none_or(|f| whole(&f.1))
                && r.last.iter().all(whole)
                && r.gap <= 3
        };
        let good = book.version == 2
            && book.serial >= 0
            && book.before.as_ref().is_none_or(|b| b.squares.iter().all(square))
            && book.runs.iter().all(run)
            && book.saves.iter().all(|s| whole(&s.2) && square(&s.3));
        good.then_some(book)
    }

    /// The number of a party, a list of members in order.
    fn party_of(&mut self, members: &[String]) -> i64 {
        let at = self.parties.iter().position(|p| p == members).unwrap_or_else(|| {
            self.parties.push(members.to_vec());
            self.parties.len() - 1
        });
        at as i64
    }

    /// Adds what a second file holds to this whole record, run by run.
    fn join(&mut self, part: Book) {
        let party: Vec<_> = part.parties.iter().map(|p| self.party_of(p)).collect();
        let renumber = |numbers: &mut [i64], by: usize| {
            numbers.chunks_mut(by).for_each(|m| m[by - 1] = party[m[by - 1] as usize]);
        };
        let mut at: HashMap<String, usize> = self.runs.iter().enumerate().map(|(i, r)| (r.tag.clone(), i)).collect();
        let mut holes = HashSet::new();
        for mut r in part.runs {
            renumber(&mut r.marks, 3);
            let had = at.get(&r.tag).copied();
            // The marks before this part's are in neither file.
            if r.skip * 3 > had.map_or(0, |i| self.runs[i].marks.len()) {
                holes.insert(r.tag.clone());
            }
            let Some(had) = had else {
                renumber(&mut r.base, 2);
                at.insert(r.tag.clone(), self.runs.len());
                self.runs.push(Run { skip: 0, ..r });
                continue;
            };
            let had = &mut self.runs[had];
            let since = if had.marks.is_empty() { -1 } else { had.marks[had.marks.len() - 3] };
            for (i, mark) in r.marks.chunks(3).enumerate() {
                if i + r.skip >= had.marks.len() / 3 || mark[0] > since {
                    had.marks.extend(mark);
                }
            }
            if r.last[0] > had.last[0] {
                had.last = r.last;
            }
        }
        self.gone.extend(part.gone);
        self.shorten_gone();
        for save in part.saves {
            if !self.saves.contains(&save) {
                self.saves.push(save);
            }
        }
        let gone = &self.gone;
        self.saves.retain(|s| !gone.contains(&s.0) && at.contains_key(&s.1));
        for r in &mut self.runs {
            let from = r.from.as_ref().map(|f| &f.0);
            if from.is_some_and(|f| !at.contains_key(f)) {
                holes.insert(r.tag.clone());
                r.from = None;
            } else if from.is_some_and(|f| holes.contains(f)) {
                holes.insert(r.tag.clone());
            }
            if holes.contains(&r.tag) && r.gap == 0 {
                r.gap = 1;
            }
        }
    }

    /// Removes duplicates and keeps the newest `MAX_GONE`.
    fn shorten_gone(&mut self) {
        let mut seen = HashSet::new();
        self.gone.retain(|key| seen.insert(key.clone()));
        self.gone.drain(..self.gone.len().saturating_sub(MAX_GONE as usize));
    }
}

/// What the whole on disk does not have yet.
#[derive(Default)]
struct Fresh {
    saves: Vec<Save>,
    gone: Vec<String>,
    numbers: usize,
}

/// A run that has begun and has no square yet, and how squares may be missing on it.
struct Next {
    tag: String,
    gap: usize,
    cartridge: bool,
}

pub struct Walks {
    /// The number of the record in use.
    pub n: i64,
    book: Book,
    /// Where each run is in the book, by its name.
    runs: HashMap<String, usize>,
    /// The file that is missing, cannot be read or belongs to another record; "" for none.
    lost: String,
    /// Squares of Middlegate that the automap's old record had; those not in `before` were taken out of it (mend.rs), walked or not.
    way: Vec<i64>,
    now: Option<String>,
    known: BTreeSet<Mark>,
    party: Vec<String>,
    next: Option<Next>,
    /// The run name kept with the state being played; "" when it had none, or none is known.
    origin: String,
    /// The runs of this session: nothing is missing on them after the last thing noted.
    live: HashSet<String>,
    noted: (String, String),
    frame: i64,
    changed: bool,
    /// How many marks of each run the whole on disk has.
    disk: HashMap<String, usize>,
    fresh: Fresh,
    touched: HashSet<String>,
    numbers: usize,
    begun: bool,
    /// When the whole was last written: by the player's clock, and the frame.
    whole_at: (i64, i64),
}

impl Walks {
    /// `known` is the number of the last record that was begun, as noted beside it; 0 when none was.
    pub fn open(records: &mut Records, known: i64, last_time: Option<&LastTime>, older: &BTreeMap<i32, AreaRecord>, way: Vec<i64>) -> Self {
        let mut kept = files_of(1).map(|name| records.read(&name));
        let mut n = 1;
        let is_there = |r: &Record| !matches!(r, Record::None);
        let mut there = kept.iter().any(is_there);
        // The newest record: they are numbered one after the other.
        for next in 2.. {
            let files = files_of(next).map(|name| records.read(&name));
            let some = files.iter().any(is_there);
            if next > known && !some {
                break;
            }
            there |= some;
            (n, kept) = (next, files);
        }
        let [name, latest] = files_of(n);
        let [saved, part] = kept.map(Book::from);
        let has_whole = saved.is_some();
        let mut book = saved.unwrap_or_else(|| Book::empty(part.as_ref().map(|p| p.id.clone()).unwrap_or_default()));
        let mut disk: HashMap<_, _> = book.runs.iter().map(|r| (r.tag.clone(), r.marks.len() / 3)).collect();
        let mut touched = HashSet::new();
        let mut fresh = Fresh::default();
        let mut goes = false;
        if let Some(part) = part.filter(|p| p.id == book.id) {
            // They belong together when both were written, when writing stopped after the first of the two, or when
            // the first was lost.
            goes = has_whole && (part.stamp == book.stamp || part.stamp == book.after || part.after == book.stamp);
            if !has_whole {
                book.before = part.before.clone();
            }
            touched.extend(part.runs.iter().map(|r| r.tag.clone()));
            fresh = Fresh { saves: part.saves.clone(), gone: part.gone.clone(), numbers: 0 };
            book.join(part);
        }
        let mut lost = String::new();
        if !there && known == 0 {
            let squares = older_squares(older);
            // Day 0 is the title's demonstration, not a party that played.
            let names = last_time.filter(|l| l.day > 0).map(|l| l.party.iter().map(|m| m.name.clone()).collect()).unwrap_or_default();
            book.before = (!squares.is_empty()).then_some(Before { names, squares });
        } else if !goes {
            // It goes on in two new files, and the ones before stay as they are.
            lost = if has_whole { latest } else { name };
            n += 1;
            book.id.clear();
            disk.clear();
            touched.extend(book.runs.iter().map(|r| r.tag.clone()));
            fresh = Fresh { saves: book.saves.clone(), gone: book.gone.clone(), numbers: 0 };
        }
        let numbers = book.runs.iter().map(|r| r.marks.len() + r.base.len()).sum();
        let mut walks = Walks {
            n, book, lost, way, disk, fresh, touched, numbers,
            runs: HashMap::new(),
            now: None,
            known: BTreeSet::new(),
            party: vec![],
            next: None,
            origin: String::new(),
            live: HashSet::new(),
            noted: Default::default(),
            frame: 0,
            changed: false,
            begun: false,
            whole_at: (0, 0),
        };
        walks.number_runs();
        walks
    }

    fn number_runs(&mut self) {
        self.runs = self.book.runs.iter().enumerate().map(|(i, r)| (r.tag.clone(), i)).collect();
    }

    fn run(&self, tag: &str) -> Option<&Run> {
        self.runs.get(tag).map(|&i| &self.book.runs[i])
    }

    fn now(&mut self) -> Option<&mut Run> {
        let at = *self.runs.get(self.now.as_ref()?)?;
        Some(&mut self.book.runs[at])
    }

    /// The warning to show with the map of the area in a snapshot; "" for none.
    pub fn notice(&self, ram: &[u8]) -> String {
        let gap = self.now.as_ref().and_then(|tag| self.run(tag)).map_or(0, |r| r.gap);
        let in_area = |s: &&i64| **s / SQUARES as i64 == area_of(ram) as i64;
        let before = self.book.before.as_ref().map_or(&[][..], |b| &b.squares);
        let here: Vec<_> = before.iter().filter(in_area).collect();
        let is_older = |p: &[String]| p.first().is_some_and(|m| m == OLDER);
        let has = |s: i64, older: bool| {
            self.book.parties.iter().zip(0..).any(|(p, i)| is_older(p) == older && self.known.contains(&(s, i)))
        };
        let shown = before.iter().any(|&s| has(s, true));
        let taken = self.way.iter().filter(in_area).filter(|s| !before.contains(s));
        // Only while an older square is shown, or was taken out, that was not walked since.
        let older = shown && here.iter().copied().chain(taken).any(|&s| !has(s, false));
        let missing = match gap {
            1 if !here.is_empty() && !shown && !is_run_name(&self.origin) => VISITS_OLDER.into(),
            1 | 3 if !self.lost.is_empty() => walks_lost(&self.lost),
            _ => ["", WALKS_MISSED, WALKS_UNSURE, WALKS_CUT][gap].to_string(),
        };
        [missing.as_str(), if older { WALKS_OLDER } else { "" }].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" ")
    }

    /// The squares of the area in the snapshot that a member of the party has walked; with a Cartographer in the
    /// party, also those on the game's own Auto-Map of the area.
    pub fn visited(&self, ram: &[u8]) -> [bool; SQUARES] {
        match self.now {
            Some(_) => bright_of(ram, &self.known, &self.book.parties, &self.party),
            None => [false; SQUARES],
        }
    }

    /// Takes in one report of the watch.
    pub fn event(&mut self, seen: Seen) {
        self.frame = seen.at;
        match seen.did {
            Did::Run { how, tag } => self.begin_run(how, tag),
            Did::Look { stand, key, open } => self.look(seen.at, seen.spot, stand, &key, open),
        }
    }

    fn begin_run(&mut self, how: How, tag: String) {
        if self.book.id.is_empty() {
            // The name of the first run is unique, so it becomes the record's.
            self.book.id.clone_from(&tag);
        }
        self.now = None;
        self.live.insert(tag.clone());
        self.origin.clear();
        self.next = (how != How::Menu).then(|| Next { tag: tag.clone(), gap: 1, cartridge: how == How::Cartridge });
        let How::Back { from, to, spot, stand } = how else { return };
        self.origin.clone_from(&from);
        if let Some(r) = self.run(&from) {
            let missing = to > r.last[0] && !self.live.contains(&from) && steps_missing(r.last, spot);
            self.begin(tag, vec![(from, to)], if missing { 3 } else { 0 });
            if let Some(now) = self.now() {
                now.last = [to, spot.clock, spot.place];
            }
        }
        // The party stands there, whether or not the run is on record.
        if stand.is_some() {
            self.look(to, spot, stand, "", false);
        }
    }

    fn look(&mut self, at: i64, spot: Spot, stand: Option<Facts>, key: &str, open: bool) {
        if let Some(Facts { square, party, fresh }) = stand {
            self.party = party;
            let mut first = false;
            if let Some(next) = self.next.take_if(|_| self.now.is_none()) {
                first = next.cartridge;
                let dropped = self.book.gone.iter().any(|g| g == key);
                let new = fresh || dropped;
                let mut can = if next.cartridge && !new { self.find_save(key, square) } else { vec![] };
                if can.is_empty() && !new && !is_run_name(&self.origin) {
                    can = self.older();
                }
                let gap = if !can.is_empty() || fresh { 0 } else { next.gap };
                self.begin(next.tag, can, gap);
            }
            if self.now.is_none() {
                return;
            }
            self.mark(at, square);
            if !key.is_empty() && (first || open) {
                self.note(at, square, key);
            }
        }
        let Some(now) = self.now() else { return };
        now.last = [at, spot.clock, spot.place];
        let tag = now.tag.clone();
        self.touched.insert(tag);
        self.changed = true;
    }

    fn find_save(&self, key: &str, square: i64) -> Vec<(String, i64)> {
        self.book.saves.iter().filter(|s| s.0 == key && s.3 == square).map(|s| (s.1.clone(), s.2)).collect()
    }

    /// The squares from before this record, as a run of their own that others go on from: for the members of the party that played last.
    fn older(&mut self) -> Vec<(String, i64)> {
        let Some(before) = &self.book.before else { return vec![] };
        // A key is the name, a slash and the class.
        let is_before = |m: &&String| m.rfind('/').is_some_and(|end| before.names.iter().any(|n| *n == m[..end]));
        let members: Vec<_> = self.party.iter().filter(is_before).cloned().collect();
        if members.is_empty() {
            return vec![];
        }
        let squares = before.squares.clone();
        let group = self.book.party_of(&[&[OLDER.to_string()][..], &members].concat());
        let tag = format!("{OLDER} {group}");
        if self.run(&tag).is_none() {
            let base = squares.iter().flat_map(|&square| [square, group]).collect();
            self.add(Run { tag: tag.clone(), play: tag.clone(), from: None, base, marks: vec![], skip: 0, last: [0; 3], gap: 0 });
        }
        vec![(tag, 0)]
    }

    fn add(&mut self, run: Run) {
        self.numbers += run.base.len();
        self.fresh.numbers += run.base.len() + 20;
        self.touched.insert(run.tag.clone());
        self.changed = true;
        self.runs.insert(run.tag.clone(), self.book.runs.len());
        self.book.runs.push(run);
    }

    /// Begins a run that goes on from one of the moments in `can`, with the squares they all share.
    fn begin(&mut self, tag: String, can: Vec<(String, i64)>, gap: usize) {
        let sets: Vec<_> = can.iter().map(|(from, frame)| self.walked(from, *frame)).collect();
        let shared = |all: BTreeSet<Mark>, s: &BTreeSet<Mark>| all.intersection(s).copied().collect();
        let all = sets.split_first().map(|(first, rest)| rest.iter().fold(first.clone(), shared)).unwrap_or_default();
        let one = sets.iter().position(|s| s.len() == all.len());
        let unsure = if sets.iter().any(|s| s.len() != all.len()) { 2 } else { 0 };
        let from_gap = can.iter().filter_map(|c| self.run(&c.0)).map(|r| r.gap).max().unwrap_or(0);
        let play = can.first().and_then(|c| self.run(&c.0)).filter(|r| !r.is_older()).map(|r| r.play.clone());
        let new = Run {
            play: play.unwrap_or_else(|| tag.clone()),
            tag: tag.clone(),
            from: one.map(|i| can[i].clone()),
            base: if one.is_some() { vec![] } else { pairs(&all) },
            marks: vec![],
            skip: 0,
            last: [self.frame, 0, 0],
            gap: [gap, unsure, from_gap].into_iter().find(|&g| g != 0).unwrap_or(0),
        };
        self.add(new);
        self.now = Some(tag);
        self.next = None;
        self.known = all;
        self.tidy();
    }

    /// Every square walked up to a frame of a run, each with its party.
    fn walked(&self, tag: &str, up_to: i64) -> BTreeSet<Mark> {
        let mut out = BTreeSet::new();
        let (mut at, mut end) = (self.run(tag), up_to);
        while let Some(r) = at {
            out.extend(r.marks.chunks(3).take_while(|m| m[0] <= end).map(|m| (m[1], m[2])));
            out.extend(r.base.chunks(2).map(|m| (m[0], m[1])));
            let Some((from, frame)) = &r.from else { break };
            (at, end) = (self.run(from), *frame);
        }
        out
    }

    /// Records a square, if it is new to this party.
    fn mark(&mut self, frame: i64, square: i64) {
        let party = std::mem::take(&mut self.party);
        let who = self.book.party_of(&party);
        self.party = party;
        if !self.known.insert((square, who)) {
            return;
        }
        if let Some(now) = self.now() {
            now.marks.extend([frame, square, who]);
        }
        self.numbers += 3;
        self.fresh.numbers += 3;
    }

    /// Records a moment at which the game may be saving.
    fn note(&mut self, frame: i64, square: i64, key: &str) {
        let Some((tag, play)) = self.now().map(|r| (r.tag.clone(), r.play.clone())) else { return };
        if self.noted == (key.to_string(), tag.clone()) {
            return;
        }
        self.noted = (key.into(), tag.clone());
        // Saves with this key move to the end, as the newest. One with the same squares as another adds nothing and
        // is left out.
        let (same, mut saves): (Vec<_>, Vec<_>) = std::mem::take(&mut self.book.saves).into_iter().partition(|s| s.0 == key);
        let alike = same.iter().any(|s| s.3 == square && self.walked(&s.1, s.2) == self.known);
        saves.extend(same);
        if !alike {
            let save = (key.to_string(), tag, frame, square);
            saves.push(save.clone());
            self.fresh.saves.push(save);
            self.fresh.numbers += 8;
        }
        self.book.saves = saves;
        let here = self.book.saves.iter().filter(|s| s.3 == square && self.run(&s.1).is_some_and(|r| r.play == play));
        let mut keys: Vec<_> = here.map(|s| s.0.clone()).collect();
        let oldest = keys.iter().take(1).cloned().collect();
        keys.sort();
        keys.dedup();
        if keys.len() > MAX_SAVES as usize {
            self.forget(oldest);
        }
    }

    /// Drops every save with one of these keys.
    fn forget(&mut self, keys: Vec<String>) {
        self.book.saves.retain(|s| !keys.contains(&s.0));
        self.fresh.saves.retain(|s| !keys.contains(&s.0));
        self.book.gone.extend(keys.iter().cloned());
        self.book.shorten_gone();
        self.fresh.gone.extend(keys);
    }

    /// Keeps the record within its limits: other playthroughs go first, the longest unplayed before the rest; then this one's oldest runs.
    fn tidy(&mut self) {
        let (most_runs, most_numbers) = (MAX_RUNS as usize, MAX_NUMBERS as usize);
        if self.book.runs.len() <= most_runs && self.numbers <= most_numbers {
            return;
        }
        let runs = &self.book.runs;
        let last_of: HashMap<_, _> = runs.iter().enumerate().map(|(i, r)| (&r.play, i)).collect();
        let playing = self.now.as_ref().and_then(|tag| self.run(tag)).map(|r| &r.play);
        let mut order: Vec<_> = (0..runs.len()).collect();
        order.sort_by_key(|&i| if Some(&runs[i].play) == playing { (usize::MAX, i) } else { (last_of[&runs[i].play], i) });
        let mut gone = HashSet::new();
        let mut numbers = self.numbers;
        for i in order {
            if runs.len() - gone.len() <= most_runs / 10 * 9 && numbers <= most_numbers / 10 * 9 {
                break;
            }
            if Some(&runs[i].tag) != self.now.as_ref() && !runs[i].is_older() {
                gone.insert(runs[i].tag.clone());
                numbers -= runs[i].marks.len() + runs[i].base.len();
            }
        }
        let left = |r: &Run| r.from.clone().filter(|(from, _)| !gone.contains(&r.tag) && gone.contains(from));
        let cut: Vec<_> = runs.iter().enumerate().filter_map(|(i, r)| Some((i, left(r)?))).collect();
        // Worked out while all runs are still there, because the way back may pass through several that go.
        let bases: Vec<_> = cut.into_iter().map(|(i, (from, frame))| (i, pairs(&self.walked(&from, frame)))).collect();
        for (i, base) in bases {
            numbers += base.len();
            self.book.runs[i].base = base;
            self.book.runs[i].from = None;
        }
        self.forget(self.book.saves.iter().filter(|s| gone.contains(&s.1)).map(|s| s.0.clone()).collect());
        self.book.runs.retain(|r| !gone.contains(&r.tag));
        self.numbers = numbers;
        self.number_runs();
        // The files on disk no longer match, so the whole is written next.
        self.begun = false;
    }

    /// What to write now, by the names of the files. `all`: the game is being left, so a merge need not wait.
    pub fn due(&mut self, ms: i64, all: bool) -> Vec<(String, Value)> {
        if !std::mem::take(&mut self.changed) {
            return vec![];
        }
        let [name, latest] = files_of(self.n);
        let long = all || ms - self.whole_at.0 >= WHOLE_EVERY as i64 || (self.frame - self.whole_at.1).abs() >= WHOLE_FRAMES as i64;
        if self.begun && !(self.fresh.numbers > PART as usize && long) {
            return vec![(latest, self.latest())];
        }
        self.whole_at = (ms, self.frame);
        let book = &mut self.book;
        book.serial += 1;
        book.after = std::mem::take(&mut book.stamp);
        book.stamp = format!("{} {}", book.serial, book.runs.last().map_or("", |r| &r.tag));
        // At the start of a session the second file also keeps what it had, because writing the whole may fail.
        let more: usize = self.touched.iter().map(|tag| 20 + self.run(tag).map_or(0, |r| r.marks.len())).sum();
        if self.begun || more > PART as usize {
            // The whole on disk now has everything.
            self.disk = self.book.runs.iter().map(|r| (r.tag.clone(), r.marks.len() / 3)).collect();
            self.touched.clear();
            self.fresh = Fresh::default();
        }
        self.begun = true;
        vec![(name, value(&self.book)), (latest, self.latest())]
    }

    /// What is new since the whole was written.
    fn latest(&self) -> Value {
        let run = |r: &Run| match self.disk.get(&r.tag) {
            None => r.clone(),
            Some(&skip) => Run { base: vec![], skip, marks: r.marks[skip * 3..].to_vec(), ..r.clone() },
        };
        let gone = &self.fresh.gone;
        value(&Book {
            version: self.book.version,
            id: self.book.id.clone(),
            serial: self.book.serial,
            stamp: self.book.stamp.clone(),
            after: self.book.after.clone(),
            parties: self.book.parties.clone(),
            runs: self.book.runs.iter().filter(|r| self.touched.contains(&r.tag)).map(run).collect(),
            saves: self.fresh.saves.clone(),
            gone: gone[gone.len().saturating_sub(MAX_GONE as usize)..].to_vec(),
            before: self.book.before.clone(),
        })
    }
}

fn value(book: &Book) -> Value {
    serde_json::to_value(book).unwrap_or_default()
}

fn pairs(marks: &BTreeSet<Mark>) -> Vec<i64> {
    marks.iter().flat_map(|&(square, party)| [square, party]).collect()
}

/// Whether steps may be missing between the last thing noted of a run and a later moment of it.
fn steps_missing([_, was, from]: [i64; 3], now: Spot) -> bool {
    let to = now.place;
    let far = if from >> 8 == to >> 8 { ((from & 15) - (to & 15)).abs() + ((from >> 4 & 15) - (to >> 4 & 15)).abs() } else { 2 };
    !(now.clock - was <= 1 && far <= now.clock - was)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use shared::follow::Notes;
    use std::cell::RefCell;
    use std::rc::Rc;

    #[derive(Clone, Default)]
    pub(crate) struct Folder(pub Rc<RefCell<HashMap<String, Vec<u8>>>>);

    impl Notes for Folder {
        fn note(&self, name: &str) -> Result<Option<Vec<u8>>, ()> {
            Ok(self.0.borrow().get(name).cloned())
        }
        fn keep_note(&mut self, name: &str, bytes: Vec<u8>) {
            self.0.borrow_mut().insert(name.into(), bytes);
        }
    }

    const A: &str = "mm2AAAAAAAAAAAAAAA";
    const B: &str = "mm2BBBBBBBBBBBBBBB";

    fn stand(square: i64) -> Option<Facts> {
        Some(Facts { square, party: vec!["Anna/0".into()], fresh: false })
    }

    fn run(at: i64, tag: &str, how: How) -> Seen {
        Seen { at, spot: Spot::default(), did: Did::Run { how, tag: tag.into() } }
    }

    fn look(at: i64, square: i64) -> Seen {
        Seen { at, spot: Spot { clock: at / 100, place: square }, did: Did::Look { stand: stand(square), key: String::new(), open: false } }
    }

    fn back(from: &str, to: i64, square: i64) -> How {
        How::Back { from: from.into(), to, spot: Spot { clock: to / 100, place: square }, stand: stand(square) }
    }

    /// The squares shown in the first area.
    fn shown(walks: &Walks) -> Vec<usize> {
        let bright = walks.visited(&[0; 0x10000]);
        (0..SQUARES).filter(|&i| bright[i]).collect()
    }

    fn open(folder: &Folder, known: i64) -> (Walks, Records) {
        let mut records = Records::new(Box::new(folder.clone()));
        (Walks::open(&mut records, known, None, &BTreeMap::new(), vec![]), records)
    }

    /// A session in which a new party walks from square 1 to 3, and what it leaves in the folder.
    fn walked() -> Folder {
        let folder = Folder::default();
        let (mut walks, mut records) = open(&folder, 0);
        let mut first = look(100, 1);
        if let Did::Look { stand: Some(facts), .. } = &mut first.did {
            facts.fresh = true;
        }
        for seen in [run(0, A, How::Cartridge), first, look(200, 2), look(300, 3)] {
            walks.event(seen);
            walks.due(0, false).iter().for_each(|(name, value)| records.keep(name, value));
        }
        assert_eq!(shown(&walks), [1, 2, 3]);
        folder
    }

    #[test]
    fn a_state_shows_the_squares_walked_up_to_it() {
        let (mut walks, _) = open(&walked(), 1);
        walks.event(run(500, B, back(A, 200, 2)));
        assert_eq!((shown(&walks), walks.notice(&[0; 0x10000])), (vec![1, 2], String::new()));
        walks.event(look(600, 18));
        assert_eq!(shown(&walks), [1, 2, 18]);
    }

    #[test]
    fn a_state_of_an_unknown_walk_shows_its_own_square_and_says_so() {
        let (mut walks, _) = open(&walked(), 1);
        walks.event(run(500, B, back("mm2CCCCCCCCCCCCCCC", 200, 2)));
        assert_eq!((shown(&walks), walks.notice(&[0; 0x10000])), (vec![2], WALKS_MISSED.into()));
    }

    #[test]
    fn a_damaged_record_stays_as_it_is() {
        let folder = walked();
        folder.0.borrow_mut().insert("visits.json".into(), b"{\"version\":2".to_vec());
        let before = folder.0.borrow().clone();
        let (mut walks, mut records) = open(&folder, 1);
        walks.event(run(500, B, back(A, 300, 3)));
        // The second file still had the walk.
        assert_eq!((walks.n, shown(&walks)), (2, vec![1, 2, 3]));
        walks.due(0, true).iter().for_each(|(name, value)| records.keep(name, value));
        for (name, bytes) in before {
            assert_eq!(folder.0.borrow()[&name], bytes);
        }
        let (mut again, _) = open(&folder, 2);
        again.event(run(700, "mm2DDDDDDDDDDDDDDD", back(B, 500, 3)));
        assert_eq!((again.n, shown(&again)), (2, vec![1, 2, 3]));
    }
}
