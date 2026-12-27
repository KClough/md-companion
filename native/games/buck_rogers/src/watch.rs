// SPDX-License-Identifier: GPL-3.0-only
//! What happens in the player's own game, noticed frame by frame and told to the record as events. It only reads the
//! machine.
//!
//! Everything is judged while the game itself runs (`facts::in_game`): behind the title the game unpacks each saved game
//! into the same memory to check it, and nothing of that may be taken for play. A save or a restore is known by its
//! traffic with the save memory (`saving`). The save is named by the number of its slot, as the game's own menu shows it
//! then, and the game's own check sums of the saved state, which it leaves in work RAM both times. The sums alone would
//! not do: a team that walks round and comes back to the same spot saves the same bytes again.

use crate::facts::{
    foes, in_game, on_square, part_rects, screen, settled, sides_of, team, team_key, under_way, waiting, Rect, AREA, BY_SQUARES, COLUMN,
    CREDITS, FIGHT_RESULT, LAST_AREA, MAP, ROW, SAVE_SLOT, SAVE_SUMS, SCREEN,
};
use crate::moments::Moment;
use crate::saving::{traffic, Traffic};
use crate::story::{crossing, place_of, Place, MARKS};
use shared::follow::Frame;
use shared::Bytes;

/// The square the team stands on.
#[derive(Clone, Debug, PartialEq)]
pub struct SquareAt {
    pub key: String,
    pub title: String,
    pub x: i32,
    pub y: i32,
    pub sides: String,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct AreaAt {
    pub title: String,
    /// There is no floor plan.
    pub open: bool,
    /// The number of the map, where the plan is another one on every visit.
    pub fresh: Option<String>,
    /// What going there says.
    pub say: Option<&'static str>,
}

/// A saved state was put in, or the player rewound: what is so then, before a frame has run.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Back {
    pub at: i64,
    /// How far play had come before.
    pub until: i64,
    /// The story's marks; none in the midst of a scene.
    pub marks: Option<Vec<&'static str>>,
    /// The game waits for a step.
    pub still: bool,
    /// In the opening of a new game.
    pub fresh: bool,
    pub here: Option<SquareAt>,
    pub place: Option<AreaAt>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Did {
    New,
    /// A game is under way that was not known of.
    Here,
    Back(Box<Back>),
    /// A slot and check sums, "1:00ff..".
    Saved(String),
    Restored(String),
    Square(SquareAt),
    State,
    Area(AreaAt),
    Mark(&'static str),
    /// All the marks at the end of a scene that play went on in the midst of.
    Marks(Vec<&'static str>),
    Won(String),
    Away(String),
    Joined(String),
    Left(String),
    Died(String),
    Level(String, i32),
    Moment,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Event {
    pub frame: i64,
    pub did: Did,
    /// `shown_in`, while a game is under way.
    pub shown: Option<String>,
    /// `state_of`, `moment_of` and `ground_of`, where they are news.
    pub state: Option<u32>,
    pub moment: Option<Moment>,
    pub ground: Option<u32>,
}

/// Bytes written in one go from which it is a save, and read (none written) from which it is a restore.
const SAVE_WRITES: u32 = 100;
const LOAD_READS: u32 = 100;
/// Quiet frames that end the traffic.
const QUIET: u32 = 2;
/// Frames the screen after a fight must stand before a fight that left foes standing is judged by its result.
const JUDGED_AFTER: u32 = 20;

/// The part of the map in use as a word, by the digits of its rectangles.
pub fn part_key(rects: &[Rect]) -> String {
    rects.iter().map(|r| r.map(|v| format!("{v:x}")).concat()).collect::<Vec<_>>().join("-")
}

fn place_in(ram: &[u8]) -> Option<Place> {
    place_of(ram, ram.u8(MAP), &part_key(&part_rects(ram)))
}

fn square_in(ram: &[u8]) -> Option<SquareAt> {
    let Place { key, title, .. } = place_in(ram)?;
    let (x, y) = (ram.u8(COLUMN), ram.u8(ROW));
    (x < 16 && y < 16).then(|| SquareAt { key, title, x, y, sides: sides_of(ram, x, y, &part_rects(ram)) })
}

fn area_in(ram: &[u8]) -> Option<AreaAt> {
    let place = place_in(ram)?;
    Some(AreaAt { title: place.title, open: !place.plan, fresh: place.fresh.then(|| format!("{:x}", ram.u8(MAP))), say: None })
}

type Parts = &'static [[usize; 2]];
/// The parts of work RAM that stay as they are while nothing happens, and change with everything that does: what a save
/// holds, the team and its foes, and two buffers that keep a trace of the last steps.
const STILL: Parts = &[[0x96f4, 0xa0f8], [0xba68, 0xca20], [0x14a0, 0x14d4], [0x2cfc, 0x2d64]];
/// And, only while the game waits for a step: what the last calls left on the stack, and a count of the walk. They tell
/// apart ways that came to the same square.
const TRACE: Parts = &[[0xb0ac, 0xb0b0], [0xfe98, 0xff44]];
/// The parts of `STILL` that no roll of the dice changes: all but how many foes are met, and who stands in the fight and
/// how.
const GROUND: Parts = &[[0x96f4, 0x9e70], [0x9e74, 0xa0f8], [0xba68, 0xc118], [0x14a0, 0x14d4], [0x2cfc, 0x2d64]];

/// The records on file hold this sum: it must stay as it is.
fn sum(ram: &[u8], parts: Parts) -> u32 {
    let (mut a, mut b) = (0x811c_9dc5_u32, 0x100_0193_u32);
    for word in parts.iter().flat_map(|&[from, to]| ram[from..to].chunks_exact(4)) {
        let word = u32::from_le_bytes([word[0], word[1], word[2], word[3]]);
        a = (a ^ word).wrapping_mul(0x100_0193);
        a ^= a >> 15;
        b = b.wrapping_add(word).wrapping_mul(0x5bd1_e995);
        b ^= b >> 13;
    }
    a ^ b
}

/// Which moment of play the machine is at, on any screen.
fn moment_of(ram: &[u8]) -> Moment {
    Moment { what: sum(ram, STILL), how: waiting(ram).then(|| sum(ram, TRACE)) }
}

/// What a fight, or the meeting that leads to it, stands on: the same however its dice fall.
fn ground_of(ram: &[u8]) -> u32 {
    sum(ram, GROUND)
}

/// The team's place and progress as one number: two moments of play with the same one hold the same story. It is on file
/// too.
fn state_of(ram: &[u8]) -> u32 {
    let marks = MARKS.iter().map(|m| u32::from(m.is_set(ram)));
    let place = [ram.u8(AREA), ram.u8(MAP), ram.u8(ROW) * 16 + ram.u8(COLUMN)].map(|n| n as u32);
    let all = place.into_iter().chain([ram.u32(CREDITS)]).chain(marks).chain([team_key(ram)]);
    all.flat_map(|n| [n & 0xffff, n >> 16]).fold(0x811c_9dc5, |h, half| (h ^ half).wrapping_mul(0x100_0193))
}

/// All that is so in a frame and that a page tells of, but for what the team owns: the area, the floor plan, the square,
/// the story's scenes, who is in the team, and how a fight stands. While it stays the same, nothing has happened that the
/// record would lack.
fn shown_in(ram: &[u8]) -> String {
    let place = place_in(ram).map_or(String::new(), |p| p.key);
    let person = |m: crate::facts::Member| format!("{}:{}:{}", m.name, m.level, i32::from(m.condition == "dead"));
    let people: Vec<String> = team(ram).into_iter().map(person).collect();
    let over = ram.u8(SCREEN) == screen::AFTER_FIGHT;
    let fallen = foes(ram, true).join(", ");
    let doing = if ram.u8(SCREEN) == screen::FIGHT {
        format!("fight:{fallen}")
    } else if over && is_won(ram) && !fallen.is_empty() {
        format!("won:{fallen}")
    } else if over {
        "over".into()
    } else {
        String::new()
    };
    let (last, next) = (ram.u8(LAST_AREA), ram.u8(AREA));
    // On the way from one area to the next, both.
    let area = if last == next { format!("{last:x}") } else { format!("{last:x}>{next:x}") };
    format!("{area}|{place}|{},{}|{}|{}|{doing}", ram.u8(COLUMN), ram.u8(ROW), marks_in(ram).join(","), people.join(","))
}

fn marks_in(ram: &[u8]) -> Vec<&'static str> {
    MARKS.iter().filter(|m| m.is_set(ram)).map(|m| m.id).collect()
}

/// On the screen after a fight: whether it was won. A lost team leaves its foes standing.
fn is_won(ram: &[u8]) -> bool {
    ram.u8(FIGHT_RESULT) == 0 && foes(ram, false).is_empty()
}

struct Fight {
    foes: Vec<String>,
    /// Frames that the screen after it has stood.
    stood: u32,
}

#[derive(Default)]
pub struct Watch {
    /// The save memory: the counts seen last, what one go has come to, and the slot it is for.
    seen: Traffic,
    wrote: u32,
    read: u32,
    quiet: u32,
    slot: String,
    /// False behind the title and menus.
    playing: bool,
    /// False until the state now has been looked at once.
    known: bool,
    marks: Vec<&'static str>,
    /// A state was put in from the midst of a scene: what the scene has marked by then may not have been told.
    midst: bool,
    /// Name, level, and whether they are dead.
    members: Vec<(String, i32, bool)>,
    members_key: Option<u32>,
    area: i32,
    square: Option<SquareAt>,
    /// The floor and the square stood on last.
    at: Option<(String, i32, i32)>,
    fight: Option<Fight>,
    state: Option<u32>,
    /// A game is under way that the companion knows of, so its moments are told.
    live: bool,
    moment: Option<Moment>,
    /// The last frame seen, to say how far play had come when a state is loaded.
    last: i64,
    /// A saved state was put in or the player rewound: which moment that is, not told yet.
    back: Option<Event>,
    out: Vec<Event>,
}

impl Watch {
    /// From power-on.
    pub fn new() -> Self {
        Watch { seen: traffic(), ..Watch::default() }
    }

    fn send(&mut self, ram: &[u8], did: Did) -> &mut Event {
        let shown = under_way(ram).then(|| shown_in(ram));
        self.out.push(Event { frame: self.last, did, shown, state: None, moment: None, ground: None });
        let last = self.out.len() - 1;
        &mut self.out[last]
    }

    fn save_memory(&mut self, ram: &[u8]) {
        let now = traffic();
        let (r, w) = (now.reads.wrapping_sub(self.seen.reads), now.writes.wrapping_sub(self.seen.writes));
        self.seen = now;
        if w > 0 || r > 0 {
            let digit = ram.u8(SAVE_SLOT) - 0x30;
            self.slot = if (1..=4).contains(&digit) { digit.to_string() } else { String::new() };
            self.wrote += w;
            self.read += r;
            self.quiet = 0;
            return;
        }
        if self.wrote == 0 && self.read == 0 {
            return;
        }
        self.quiet += 1;
        if self.quiet < QUIET {
            return;
        }
        let sums: String = ram[SAVE_SUMS].iter().map(|b| format!("{b:02x}")).collect();
        let save = format!("{}:{sums}", self.slot);
        if self.wrote >= SAVE_WRITES {
            self.send(ram, Did::Saved(save));
        } else if self.wrote == 0 && self.read >= LOAD_READS {
            self.send(ram, Did::Restored(save));
            (self.known, self.live) = (false, true);
        }
        (self.wrote, self.read, self.quiet) = (0, 0, 0);
    }

    fn story(&mut self, ram: &[u8]) {
        let before = std::mem::replace(&mut self.marks, marks_in(ram));
        if self.midst {
            self.midst = false;
            self.send(ram, Did::Marks(self.marks.clone()));
            return;
        }
        for id in self.marks.clone().into_iter().filter(|id| !before.contains(id)) {
            self.send(ram, Did::Mark(id));
        }
    }

    fn people(&mut self, ram: &[u8]) {
        let key = team_key(ram);
        if Some(key) == self.members_key {
            return;
        }
        let before = self.members.clone();
        if !self.meet(ram) {
            return;
        }
        for (who, level, dead) in self.members.clone() {
            let Some((_, was_level, was_dead)) = before.iter().find(|m| m.0 == who) else {
                self.send(ram, Did::Joined(who));
                continue;
            };
            if level > *was_level {
                self.send(ram, Did::Level(who.clone(), level));
            }
            if dead && !was_dead {
                self.send(ram, Did::Died(who));
            }
        }
        for (who, ..) in before {
            if !self.members.iter().any(|m| m.0 == who) {
                self.send(ram, Did::Left(who));
            }
        }
    }

    /// Takes the team as it is, without telling; false when there is none, and the last one stays.
    fn meet(&mut self, ram: &[u8]) -> bool {
        self.members_key = Some(team_key(ram));
        let now: Vec<_> = team(ram).into_iter().map(|m| (m.name, m.level, m.condition == "dead")).collect();
        let any = !now.is_empty();
        if any {
            self.members = now;
        }
        any
    }

    fn step(&mut self, ram: &[u8]) {
        let Some(here) = square_in(ram) else { return };
        // The square's script may move the party about; only a square walked onto from the last one counts then.
        let beside = |at: &(String, i32, i32)| at.0 == here.key && (at.1 - here.x).abs() + (at.2 - here.y).abs() == 1;
        if !waiting(ram) && !self.at.as_ref().is_some_and(beside) {
            return;
        }
        let state = Some(state_of(ram));
        let then = std::mem::replace(&mut self.state, state);
        if self.square.as_ref() != Some(&here) {
            self.at = Some((here.key.clone(), here.x, here.y));
            self.square = Some(here.clone());
            self.send(ram, Did::Square(here)).state = state;
        } else if state != then {
            self.send(ram, Did::State).state = state;
        }
    }

    fn play(&mut self, ram: &[u8]) {
        if !in_game(ram) {
            (self.playing, self.fight) = (false, None);
            return;
        }
        if !std::mem::replace(&mut self.playing, true) && ram.u8(LAST_AREA) == 0 {
            // Out of a menu with no area opened yet: a new game begins.
            self.send(ram, Did::New);
            self.known = false;
        }
        if !self.known {
            (self.known, self.live) = (true, true);
            // Which moment of play this is, for a record that has to find it again.
            self.state = Some(state_of(ram));
            let state = self.state;
            self.send(ram, Did::Here).state = state;
            self.look_round(ram);
            if self.area != 0 {
                self.enter(ram, self.area, self.area);
            }
            return;
        }
        self.fighting(ram);
        if !settled(ram) {
            return;
        }
        let area = ram.u8(AREA);
        if area != self.area {
            let from = std::mem::replace(&mut self.area, area);
            self.enter(ram, from, area);
        }
        self.story(ram);
        if waiting(ram) {
            self.people(ram);
        }
        if waiting(ram) || on_square(ram) {
            self.step(ram);
        }
    }

    fn fighting(&mut self, ram: &[u8]) {
        let now = ram.u8(SCREEN);
        if now == screen::FIGHT {
            let fight = self.fight.get_or_insert(Fight { foes: vec![], stood: 0 });
            fight.stood = 0;
            if fight.foes.is_empty() {
                fight.foes = foes(ram, false);
            }
            return;
        }
        let Some(fight) = &mut self.fight else { return };
        if now != screen::AFTER_FIGHT {
            if fight.stood > 0 {
                self.fight = None;
            }
            return;
        }
        fight.stood += 1;
        // With nobody to fight, the game only hands out what was found.
        if fight.foes.is_empty() {
            return;
        }
        if fight.stood == 1 && is_won(ram) {
            let foes = std::mem::take(&mut fight.foes).join(", ");
            self.send(ram, Did::Won(foes));
        } else if fight.stood == JUDGED_AFTER && ram.u8(FIGHT_RESULT) != 0 {
            let foes = fight.foes.join(", ");
            self.send(ram, Did::Away(foes));
        }
    }

    /// What is so now is no news: only what changes from here on is told.
    fn look_round(&mut self, ram: &[u8]) {
        self.marks = marks_in(ram);
        self.meet(ram);
        self.area = ram.u8(LAST_AREA);
        (self.at, self.square) = (None, None);
    }

    fn enter(&mut self, ram: &[u8], from: i32, to: i32) {
        let Some(area) = area_in(ram) else { return };
        let moved = from != to;
        self.send(ram, Did::Area(AreaAt { fresh: area.fresh.filter(|_| moved), say: if moved { crossing(from, to) } else { None }, ..area }));
        (self.at, self.square) = (None, None);
    }

    /// After every frame: what has happened in it.
    pub fn after_frame(&mut self, at: Frame) -> Vec<Event> {
        let ram = at.ram;
        self.last = at.number as i64;
        if let Some(mut back) = self.back.take() {
            back.frame = self.last;
            if let Did::Back(back) = &mut back.did {
                back.at = self.last - 1;
            }
            self.out.push(back);
            // Where the team walks, its next free step names the place: in the midst of a scene the numbers for it may
            // already be the next one's. An area entered in this very frame is told as such below.
            if self.at.is_none() && self.area == ram.u8(AREA) && settled(ram) {
                self.enter(ram, self.area, self.area);
            }
        }
        self.save_memory(ram);
        self.play(ram);
        // Told at every change and on every screen: a state may be saved in any frame.
        if self.live && under_way(ram) {
            let now = Some(moment_of(ram));
            if now != self.moment {
                self.moment = now;
                let event = self.send(ram, Did::Moment);
                (event.moment, event.ground) = (now, Some(ground_of(ram)));
            }
        }
        std::mem::take(&mut self.out)
    }

    /// Another moment was put in: a saved state, or the end of a rewind. Its frame number is known with the next frame.
    pub fn jumped(&mut self, at: Frame) {
        let ram = at.ram;
        let until = self.last;
        let members = std::mem::take(&mut self.members);
        *self = Watch { last: at.number as i64, members, ..Watch::new() };
        if !under_way(ram) {
            return;
        }
        // Looked at before a frame runs: the memory is still the very one of that moment.
        self.state = Some(state_of(ram));
        self.moment = Some(moment_of(ram));
        self.look_round(ram);
        // Where the team is, when the game's own numbers for it belong together: it may take its next step in the very
        // next frame.
        let whole = settled(ram);
        let here = if whole && ram.u8(BY_SQUARES) != 0 { square_in(ram) } else { None };
        self.at = here.as_ref().map(|h| (h.key.clone(), h.x, h.y));
        (self.known, self.live, self.midst, self.playing) = (true, true, !whole, in_game(ram));
        if ram.u8(SCREEN) == screen::FIGHT {
            self.fight = Some(Fight { foes: foes(ram, true), stood: 0 });
        }
        let back = Back {
            at: self.last,
            until,
            marks: whole.then(|| self.marks.clone()),
            still: waiting(ram),
            fresh: ram.u8(LAST_AREA) == 0,
            here,
            place: if whole { area_in(ram) } else { None },
        };
        self.back = Some(Event {
            frame: self.last,
            did: Did::Back(Box::new(back)),
            shown: Some(shown_in(ram)),
            state: self.state,
            moment: self.moment,
            ground: Some(ground_of(ram)),
        });
    }
}
