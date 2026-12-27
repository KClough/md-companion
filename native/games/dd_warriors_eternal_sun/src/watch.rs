// SPDX-License-Identifier: GPL-3.0-only
//! What happens in the player's own game, noticed as it runs and told to the record as events. It only reads the
//! machine.
//!
//! A new game, a save, a load, a conversation and a thing picked up are known by the game's own routine for each
//! (`told`). Steps are taken from the party's place, and only while the game lets it walk.
//!
//! Every saved state carries the playthrough's name. Each run of play without a jump in time gets a name of its own,
//! which also counts what has happened in it: so a state says for certain which run it came from and how far that run had
//! come (`record`).

use crate::party::{party_news, party_view, Followed, PARTY, RECORD_BYTES};
use crate::places::{beside, side_of, stairs_by, ways_out, where_is, Where, FOUND, WALKING};
use crate::told::{self, Slot, Told};
use mdpages::explored::base36;
use shared::follow::Frame;
use shared::Bytes;

/// Frames the party must be seen in one place, standing or walking on, before its place counts, after a load, a new game
/// or a stairway.
const SETTLE: i32 = 10;
/// Frames the party must stay as it is before a gain, a level or a fall counts.
const STEADY: i32 = 45;
/// $FF from the frame somebody begins to speak until they have done.
const SPEAKING: i32 = 0x8f44;
/// Frames with nobody in the party after which the game is over: a lost party ends with the console starting again.
const GONE: i32 = 60;

/// 16 hex digits. The records on file hold them: the sum must stay as it is.
pub fn hash(values: impl Iterator<Item = u32>) -> String {
    let (mut a, mut b) = (0x811c_9dc5_u32, 0x0100_0193_u32);
    for v in values {
        a = (a ^ v).wrapping_mul(0x0100_0193);
        b = b.wrapping_add(v).wrapping_mul(0x5bd1_e995) ^ (b >> 13);
    }
    format!("{a:08x}{b:08x}")
}

/// One word for a moment of play: the party's square, its people, the story's marks, whether somebody speaks and what
/// the floor has been seen of. Empty with nobody in the party.
fn moment_of(ram: &[u8], at: Option<Where>) -> String {
    if at.is_none() && party_view(ram).is_empty() {
        return String::new();
    }
    let seen = match at {
        Some(Where::Floor { w, h, .. }) => 2 * w as usize * h as usize,
        _ => 0,
    };
    let part = |at: i32, length: usize| &ram[at as usize..][..length];
    let mut m = part(PARTY, 4 * RECORD_BYTES as usize).to_vec();
    // Not their exact places above ground, as the square says enough, nor the numbers their walking pictures go by.
    for member in m.chunks_exact_mut(RECORD_BYTES as usize) {
        member[0x20..0x26].fill(0);
        member[0x74] = 0;
    }
    // The marks of what is done, without the ones that change while nothing happens.
    m.extend_from_slice(part(0x8f52, 0x20));
    m.extend_from_slice(part(FOUND, seen));
    m.resize(m.len() - seen + (seen + 11 & !3), 0);
    let end = m.len() - 6;
    m[end] = ram.u8(SPEAKING) as u8;
    if let Some(at) = at {
        let (floor, facing) = match at {
            Where::Floor { floor, facing, .. } => (floor as u8, facing as u8),
            Where::Land { .. } => (255, 0),
        };
        m[end + 1..].copy_from_slice(&[1, floor, facing, (at.cell() >> 8) as u8, at.cell() as u8]);
    }
    let mut word = hash(m.chunks_exact(4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]])));
    word.truncate(11);
    word
}

/// A run of play as its name tells it: a name no other run has; then how many squares the party has come onto in it, and
/// how many lines for the journal and marks for the map only the frame itself could tell. Last the frame the name was
/// made and a word for the moment then: an older version of the app plays on under the same name, and a state from there
/// is not where the name says.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Run {
    pub run: String,
    pub squares: i64,
    pub lines: i64,
    pub frame: i64,
    pub word: String,
}

impl Run {
    pub fn read(name: &str) -> Option<Run> {
        let parts: Vec<&str> = name.split('-').collect();
        let &[run, squares, lines, frame, word] = &parts[..] else { return None };
        let small = |s: &str| s.bytes().all(|b| b.is_ascii_digit() || b.is_ascii_lowercase());
        let number = |s: &str| i64::from_str_radix(s, 36).ok().filter(|_| small(s));
        let known = run.len() == 15 && run.starts_with("run") && small(run);
        if !known || !word.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
            return None;
        }
        Some(Run { run: run.into(), squares: number(squares)?, lines: number(lines)?, frame: number(frame)?, word: word.into() })
    }

    fn name(&self) -> String {
        let [squares, lines, frame] = [self.squares, self.lines, self.frame].map(|n| base36(n.max(0) as u64));
        format!("{}-{squares}-{lines}-{frame}-{}", self.run, self.word)
    }
}

/// A run's name is made again after so many frames without a change.
const SIGN_EVERY: i64 = 60;
fn word_of(moment: &str) -> &str {
    &moment[..moment.len().min(5)]
}

/// The party's square, and above ground the floors whose stairs come out there.
#[derive(Clone, Debug, PartialEq)]
pub struct Square {
    pub place: String,
    pub at: [i32; 2],
    pub stairs: Vec<i32>,
}

/// What finds a moment of play again: its word and the party's square.
#[derive(Clone, Debug, PartialEq)]
pub struct Instant {
    pub moment: String,
    pub square: Option<Square>,
}

pub fn instant(ram: &[u8], rom: &[u8]) -> Instant {
    let at = where_is(ram);
    let square = |at: Where| {
        let [x, y] = at.at();
        Square { place: at.key(), at: [x, y], stairs: if at.is_land() { stairs_by(rom, x, y) } else { vec![] } }
    };
    Instant { moment: moment_of(ram, at), square: at.map(square) }
}

/// A saved state was put in, or the player rewound.
#[derive(Clone, Debug, PartialEq)]
pub struct Back {
    pub at: i64,
    pub now: Instant,
    /// How far play had come before.
    pub until: i64,
    /// The name the state brought; empty for none.
    pub name: String,
    /// It is not where its name says.
    pub elsewhere: bool,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Step {
    pub cell: i32,
    /// The sheet's size, on a floor.
    pub size: Option<[i32; 2]>,
    /// The stairs taken from the last place: that place and the square.
    pub left: Option<(String, i32)>,
    /// The way off this floor the party came in by.
    pub way: Option<i32>,
    /// A wall gone through: from a square, in a direction.
    pub hidden: Option<(i32, usize)>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Did {
    Ended,
    New,
    /// The party's place is known.
    Here,
    Back(Back),
    /// At a frame, for one that is not the event's own.
    Moment(Option<i64>, Instant),
    Loaded(Slot),
    Saved(Slot),
    Step(Step),
    Land(i32),
    /// Squares marked by the game as found, with what it notes of each.
    Found(Vec<(i32, i32)>),
    Heard(i32),
    /// A thing's type and its square.
    Took(i32, String),
    Gained(i64),
    Level(String, i32),
    Fell(String),
    /// The party as it is, for the record to compare: a state may be from between a gain and the telling of it.
    People(String),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Event {
    pub did: Did,
    /// Where it happened; empty when that is not known.
    pub place: String,
}

/// Whether the party could have gone from one place to the other in one frame of walking.
fn near(a: Where, b: Where) -> bool {
    match (a, b) {
        (Where::Land { px, py, .. }, Where::Land { px: to_x, py: to_y, .. }) => (px - to_x).abs() + (py - to_y).abs() <= 32,
        (Where::Floor { floor, x, y, .. }, Where::Floor { floor: to, x: to_x, y: to_y, .. }) => {
            floor == to && (x - to_x).abs() + (y - to_y).abs() <= 1
        }
        _ => false,
    }
}

fn who_is(ram: &[u8]) -> Vec<Followed> {
    party_view(ram).into_iter().map(|m| Followed { name: m.name, level: m.level, down: m.hp == 0 }).collect()
}

fn total(ram: &[u8]) -> i64 {
    party_view(ram).iter().map(|m| i64::from(m.experience)).sum()
}

#[derive(Default)]
pub struct Watch {
    /// Where the party was last seen to stand.
    at: Option<Where>,
    news: Vec<Event>,
    /// A game is under way: begun or loaded here, or found running in a saved state.
    playing: bool,
    /// The moment has been told once, so that what comes after it is news.
    known: bool,
    /// A save is always made above ground: after a load the floor in memory is still the old game's.
    land_first: bool,
    steady: i32,
    gone: i32,
    spot: Option<Where>,
    found: Option<Vec<i32>>,
    people: Vec<Followed>,
    experience: i64,
    shown: String,
    told: String,
    quiet: i32,
    land: Option<i32>,
    moment: String,
    /// The last frame seen, to say how far play had come when a state is loaded.
    last: Option<i64>,
    /// A saved state was put in or the player rewound: where it is and what it left, not told yet; then what the frame
    /// shown by a rewind changed.
    back: Vec<Did>,
    /// The party on hand came with that state, whole: what happens to it is news before it has walked.
    whole: bool,
    talking: i32,
    /// The run of play under way; none until its first frame has been seen.
    run: Option<Run>,
    /// The square the party was last on.
    square: Option<(String, i32)>,
    signed: Option<(String, i64, i64, String)>,
    /// The squares beside the party that lead off its floor, by direction.
    exits: [Option<i32>; 4],
}

impl Watch {
    fn send(&mut self, did: Did) {
        let place = self.at.map_or(String::new(), |at| at.key());
        self.news.push(Event { did, place });
    }

    /// Begins afresh; what stays is said.
    fn forget(&mut self) {
        let news = std::mem::take(&mut self.news);
        let (people, run) = (std::mem::take(&mut self.people), self.run.take());
        let Watch { playing, experience, last, exits, gone, quiet, ref signed, .. } = *self;
        *self = Watch { news, people, run, playing, experience, last, exits, gone, quiet, signed: signed.clone(), ..Watch::default() };
    }

    /// Another moment was put in, kept as frame `at.number` under `name`.
    pub fn jumped(&mut self, at: Frame, name: &str) {
        let Told { drawn, .. } = told::take();
        self.forget();
        self.run = None;
        // It may have come from any moment: the next one with a party in it is play.
        self.playing = true;
        let now = instant(at.ram, at.rom);
        // After a rewind one frame more has run than was gone back to, with no button held.
        let frame = at.number as i64;
        let rewound = drawn.is_some();
        let from = drawn.unwrap_or_else(|| now.clone());
        self.moment = now.moment.clone();
        if now.moment.is_empty() || from.moment.is_empty() {
            return;
        }
        self.whole = true;
        self.people = who_is(at.ram);
        self.experience = total(at.ram);
        // The word of a rewind's moment is taken in the frame after it, which now and then is a little too late.
        let other = |own: Run| frame - own.frame > SIGN_EVERY || (!rewound && own.word != word_of(&from.moment));
        let elsewhere = Run::read(name).is_some_and(other);
        let same = from.moment == now.moment;
        let until = self.last.unwrap_or(-1);
        self.back = vec![Did::Back(Back { at: frame, now: from, until, name: name.into(), elsewhere })];
        if !same {
            self.back.push(Did::Moment(Some(frame + 1), now));
        }
    }

    /// After every frame: what happened in it, and the new name of the run, if it has one. `new_run` gives a name no
    /// other run has.
    pub fn after_frame(&mut self, at: Frame, new_run: &mut dyn FnMut() -> String) -> (Vec<Event>, Option<String>) {
        let frame = at.number as i64;
        self.see(at, new_run);
        let only_then = |e: &&Event| match &e.did {
            Did::Heard(_) | Did::Took(..) => true,
            Did::Step(step) => step.hidden.is_some() || step.left.is_some(),
            _ => false,
        };
        let lines = self.news.iter().filter(only_then).count() as i64;
        let run = self.run.get_or_insert_with(Run::default);
        run.lines += lines;
        let word = word_of(&self.moment);
        let counts = Some((run.run.clone(), run.squares, run.lines, word.to_string()));
        let sign = counts != self.signed || frame - run.frame >= SIGN_EVERY;
        if sign {
            self.signed = counts;
            (run.frame, run.word) = (frame, word.into());
        }
        (std::mem::take(&mut self.news), sign.then(|| run.name()))
    }

    fn renew(&mut self, new_run: &mut dyn FnMut() -> String) {
        self.run = Some(Run { run: new_run(), frame: -SIGN_EVERY, ..Run::default() });
    }

    fn see(&mut self, at: Frame, new_run: &mut dyn FnMut() -> String) {
        let Told { begins, mut saved, loaded, mut heard, mut picked, .. } = told::take();
        let Frame { ram, rom, number, .. } = at;
        self.last = Some(number as i64);
        let mut begun = self.run.is_none();
        if begun {
            self.renew(new_run);
            // A new console: the page may still show the game before.
            if self.back.is_empty() {
                self.send(Did::Ended);
            }
        }
        for did in std::mem::take(&mut self.back) {
            self.send(did);
        }
        let (mut begins, mut loaded) = (begins, loaded);
        if std::mem::take(&mut begins) {
            self.forget();
            (saved, loaded) = (None, None);
            heard.clear();
            picked.clear();
            (self.playing, self.gone, begun) = (true, 0, true);
            self.renew(new_run);
            self.send(Did::New);
        }
        if let Some(slot) = loaded.take() {
            self.forget();
            saved = None;
            heard.clear();
            picked.clear();
            (self.playing, self.land_first, begun) = (true, true, true);
            self.renew(new_run);
            self.send(Did::Loaded(slot));
        }
        if !self.playing {
            return;
        }
        let nobody = (self.known || self.whole) && party_view(ram).is_empty();
        self.gone = if nobody { self.gone + 1 } else { 0 };
        if self.gone == GONE {
            self.forget();
            self.playing = false;
            return self.send(Did::Ended);
        }
        let seen = where_is(ram);
        let here = seen.filter(|at| at.is_land() || !self.land_first);
        // Told at every change, in menus and fights too: a state may be saved at any frame.
        let now = instant(ram, rom);
        let moment = now.moment.clone();
        if !moment.is_empty() && moment != self.moment {
            let square = seen.map(|at| (at.key(), at.cell())).or_else(|| self.square.clone());
            if let (false, Some(before), Some(run)) = (begun, &self.square, &mut self.run) {
                run.squares += i64::from(square.as_ref() != Some(before));
            }
            self.square = square;
            self.send(Did::Moment(None, now));
        }
        self.moment = moment;
        if let Some(slot) = saved {
            self.send(Did::Saved(slot));
        }
        let here = here.filter(|_| ram.u8(WALKING) == 0xff).ok_or(here);
        let here = match here {
            Ok(here) => here,
            Err(here) => {
                if self.known || self.whole {
                    self.happenings(ram, &heard, &picked);
                }
                // Gone back to a talk or a menu: the map need not wait for its end.
                if self.whole && !self.known && here.is_some() {
                    self.talking += 1;
                    if self.talking == SETTLE {
                        self.send(Did::Here);
                    }
                }
                return;
            }
        };
        // One step moves the party a little way; anything else is a new place that has to hold for a moment first.
        let on = self.at.is_some_and(|at| at.key() == here.key() && (!here.is_land() || near(at, here)));
        if !self.known || !on {
            self.steady = if self.spot.is_some_and(|spot| near(spot, here)) { self.steady + 1 } else { 0 };
            self.spot = Some(here);
            if self.steady < SETTLE {
                if self.whole {
                    self.happenings(ram, &heard, &picked);
                }
                return;
            }
            self.steady = 0;
        }
        if !self.known {
            (self.known, self.land_first) = (true, false);
            if !self.whole {
                self.people = who_is(ram);
                self.experience = total(ram);
            }
            self.send(Did::Here);
        }
        let same_place = self.at.is_some_and(|at| at.key() == here.key());
        let moved = !same_place || self.at.is_some_and(|at| at.cell() != here.cell());
        if self.at.is_some() && !same_place {
            self.found = None;
        }
        if moved {
            self.step(ram, here);
        }
        self.at = Some(here);
        if let Where::Land { land, .. } = here {
            if self.land.replace(land) != Some(land) {
                self.send(Did::Land(land));
            }
        }
        if moved || number % 8 == 0 {
            self.look(ram, here);
        }
        self.happenings(ram, &heard, &picked);
    }

    /// The party's levels, falls and experience: told once they have stood still, as the game shuffles its four records
    /// when somebody falls.
    fn party(&mut self, ram: &[u8]) {
        let members = party_view(ram);
        let mut now: Vec<String> =
            members.iter().map(|m| format!("{}:{}:{}:{}", m.name, m.level, m.hp == 0, m.experience)).collect();
        now.sort();
        let now = now.join(",");
        if now != self.shown {
            (self.shown, self.quiet) = (now, 0);
            return;
        }
        self.quiet += 1;
        if self.quiet != STEADY || members.is_empty() {
            return;
        }
        let before = std::mem::replace(&mut self.people, who_is(ram));
        let sum = total(ram);
        if sum > self.experience {
            self.send(Did::Gained(sum - self.experience));
        }
        self.experience = sum;
        let news = party_news(&before, &self.people);
        for (who, level) in news.level {
            self.send(Did::Level(who, level));
        }
        for who in news.fell {
            self.send(Did::Fell(who));
        }
        if now != self.told {
            self.send(Did::People(now.clone()));
        }
        self.told = now;
    }

    /// What the game has marked as found since the last look.
    fn look(&mut self, ram: &[u8], here: Where) {
        let Where::Floor { w, h, .. } = here else { return };
        let now: Vec<i32> = (0..w * h).map(|i| ram.u16(FOUND + 2 * i)).collect();
        let found = self.found.get_or_insert_with(|| vec![0; now.len()]);
        if now.iter().any(|v| *v > 24 || v & 15 > 8) {
            return;
        }
        let news = now.iter().zip(&*found).enumerate().filter(|(_, (now, before))| now != before && **now != 0);
        let cells: Vec<(i32, i32)> = news.map(|(i, (now, _))| (i as i32, *now)).collect();
        *found = now;
        if !cells.is_empty() {
            self.news.push(Event { did: Did::Found(cells), place: here.key() });
        }
    }

    /// The stairs taken from the last place.
    fn left_by(&self) -> Option<(String, i32)> {
        let at = self.at?;
        let way = match at {
            Where::Land { .. } => at.cell(),
            Where::Floor { facing, .. } => self.exits[facing as usize].or(self.exits[facing as usize + 2 & 3])?,
        };
        Some((at.key(), way))
    }

    fn step(&mut self, ram: &[u8], here: Where) {
        let from = self.at.filter(|at| at.key() == here.key());
        let left = if from.is_some() { None } else { self.left_by() };
        self.exits = [None; 4];
        let mut step = Step { cell: here.cell(), left, ..Step::default() };
        if let Where::Floor { w, h, .. } = here {
            step.size = Some([w, h]);
            let ways = ways_out(ram, w);
            self.exits = [0, 1, 2, 3].map(|d| {
                let to = beside(w, h, step.cell, d);
                (ways.contains(&to) && side_of(ram, w, h, step.cell, d) != b'w').then_some(to)
            });
            match from.map(|from| from.cell()) {
                // The party came in by the way out beside it.
                None => step.way = self.exits.iter().flatten().next().copied(),
                Some(last) => {
                    let way = (0..4).find(|&d| beside(w, h, last, d) == step.cell);
                    step.hidden = way.filter(|&d| side_of(ram, w, h, last, d) == b'h').map(|d| (last, d));
                }
            }
        }
        self.news.push(Event { did: Did::Step(step), place: here.key() });
    }

    fn happenings(&mut self, ram: &[u8], heard: &[i32], picked: &[(i32, String)]) {
        self.party(ram);
        for &who in heard {
            self.send(Did::Heard(who));
        }
        let place = self.at.or_else(|| where_is(ram)).map_or(String::new(), |at| at.key());
        for (kind, cell) in picked {
            self.news.push(Event { did: Did::Took(*kind, cell.clone()), place: place.clone() });
        }
    }
}
