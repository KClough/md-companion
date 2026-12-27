// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: it follows the play for the record, keeps that, and reads the rest from work RAM.
//!
//! The record is changed by the events of real play alone. The full layout, the guide notes and the choice of a floor
//! plan to look at are worked out for the pages and never go into it.

use crate::advice::{fight_view, gear_now, gear_table, ship_view, skills_view, training, FightView, ShipView, SkillsView};
use crate::facts::{
    in_rects, item_name, on_square, part_rects, screen, settled, sides_of, team, under_way, waiting, Member, Rect, AREA, BY_SQUARES, COLUMN,
    CREDITS, FACING, LAST_AREA, MAP, ROW, SCREEN, STEPS,
};
use crate::goals::{goals, GoalsView};
use crate::guide::{layout_checked, notes_for, Level, ShownNote};
use crate::record::{JournalPart, Plan, PlanSquare, PlayRecord};
use crate::rules::{aim_key, handing, in_hand, ACTOR};
use crate::story::place_of;
use crate::watch::{part_key, Did, Watch};
use serde_json::Value;
use shared::comparetable::CompareTable;
use shared::follow::{Around, Follow, Frame, Record, Records};
use shared::{Bytes, View};
use std::collections::BTreeMap;

#[derive(Clone, Debug, PartialEq)]
pub struct MapSquare {
    pub x: i32,
    pub y: i32,
    pub w: String,
    pub to: Option<String>,
    /// False for a square only the full layout shows.
    pub walked: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Party {
    pub x: i32,
    pub y: i32,
    pub facing: i32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct MapView {
    pub key: String,
    pub title: String,
    pub squares: Vec<MapSquare>,
    pub party: Option<Party>,
    /// "explored" or "full", and whether this floor has a checked layout to show.
    pub layer: &'static str,
    pub checked: bool,
    pub walked: usize,
}

#[derive(Clone, Debug, PartialEq)]
pub struct MemberView {
    pub name: String,
    pub career: i32,
    pub race: i32,
    pub level: i32,
    pub experience: u32,
    pub hits: i32,
    pub most_hits: i32,
    pub armour: i32,
    pub condition: &'static str,
    pub weapon: String,
    pub wears: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct FloorName {
    pub key: String,
    pub title: String,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct BuckViews {
    /// False until a game is under way.
    pub on: bool,
    /// Where the party is, when that place has no floor plan.
    pub elsewhere: Option<String>,
    pub map: Option<MapView>,
    /// Every floor walked on, to look back at; `here` is the party's.
    pub plans: Vec<FloorName>,
    pub here: Option<String>,
    pub notes: Vec<ShownNote>,
    pub note_level: &'static str,
    pub journal: Vec<JournalPart>,
    /// True when a part of this game is not on record, or not for certain.
    pub partial: bool,
    /// True when what was kept, or a part of it, could not be read: it is left as it is, and a new record begins beside
    /// it.
    pub unread: bool,
    pub team: Vec<MemberView>,
    pub credits: u32,
    /// The team before and after with the thing under the player's hand, or as it stands.
    pub gear: Option<CompareTable>,
    pub fight: Option<FightView>,
    pub ship: Option<ShipView>,
    pub skills: Option<SkillsView>,
    pub goals: Option<GoalsView>,
    /// The page this moment is for; none leaves the one on show.
    pub moment: Option<&'static str>,
}
say::fields!(MapSquare { x, y, w, to, walked });
say::fields!(Party { x, y, facing });
say::fields!(MapView { key, title, squares, party, layer, checked, walked });
say::fields!(MemberView { name, career, race, level, experience, hits, most_hits, armour, condition, weapon, wears });
say::fields!(FloorName { key, title });
say::fields!(BuckViews {
    on, elsewhere, map, plans, here, notes, note_level, journal, partial, unread, team, credits, gear, fight, ship, skills, goals, moment,
});

/// The two choices for the map, from the player's menu.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Choices {
    /// The whole floor, not only the squares walked.
    pub full: bool,
    pub notes: Level,
}

/// After a fight or a shop the map comes back, for this many frames of walking; then the page on show is left alone.
const BACK_TO_MAP: i64 = 300;

/// The two names of a record: the whole of it, and what has come since. A later number begins beside one that cannot be
/// read.
fn names_of(n: u32) -> [String; 2] {
    if n == 1 { ["record.json".into(), "latest.json".into()] } else { [format!("record-{n}.json"), format!("latest-{n}.json")] }
}
const MOST: u32 = 99;
/// Frames between two keepings of what has come since, while things happen and while nothing does; whatever a page tells
/// of is kept at once.
const KEEP_EVERY: i64 = 60;
const KEEP_STILL: i64 = 240;
/// So many letters of that, and the whole is kept again.
const GROWN: usize = 12_000;

struct Here {
    key: String,
    title: String,
    plan: bool,
    party: Party,
    /// The floor as the game holds it, only what can be reached from the party's square.
    layout: Vec<PlanSquare>,
    /// The walked squares' sides as they are now: a door may have opened, or been shut for good, since.
    sides: BTreeMap<(i32, i32), String>,
}

/// The floor the party is on, square by square, from where it stands through every open side and door.
fn layout_from(ram: &[u8], x: i32, y: i32, rects: &[Rect]) -> Vec<PlanSquare> {
    let mut out: BTreeMap<(i32, i32), PlanSquare> = BTreeMap::new();
    let mut next = vec![(x, y)];
    while let Some((x, y)) = next.pop() {
        if out.contains_key(&(y, x)) {
            continue;
        }
        let w = sides_of(ram, x, y, rects);
        for (side, step) in w.bytes().zip(STEPS) {
            let to = (x + step[0], y + step[1]);
            if side != b'w' && in_rects(rects, to.0, to.1) {
                next.push(to);
            }
        }
        out.insert((y, x), PlanSquare { x, y, w, to: None });
    }
    out.into_values().collect()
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
    /// The name of a playthrough just gone back to; empty for a state that has none.
    renamed: Option<String>,
    here: Option<Here>,
    /// A floor the player chose to look at, until the party moves to another.
    looking: Option<String>,
    /// From the title on, until the watch tells which game begins: the record is still the older one's.
    starting: bool,
    kept_at: Option<i64>,
    kept_version: u64,
    /// Which files the record is kept in; none until a new one has to begin beside one that cannot be read.
    number: Option<u32>,
    /// The whole record is there, so what has come since is enough.
    whole: bool,
    /// What was kept, or a part of it, could not be read.
    unread: bool,
    /// The member who moved last in a fight.
    fighter: Option<i32>,
    /// Whose turn it was at the last look, and the numbers of an aim that stood there when it began.
    turn: i32,
    old_aim: Option<Vec<u8>>,
    /// When the walk began after a page of the moment: none when no page was called for, and `Some(None)` until it begins.
    walked_from: Option<Option<i64>>,
    /// The player's own game was seen under way.
    played: bool,
}

impl Companion {
    fn open(rom: &[u8], around: Around) -> Self {
        let mut records = Records::new(around.notes);
        // Numbers are given in order, so the first pair of names without a file ends them.
        let mut found = (1, [None, None], false);
        for n in 1..=MOST {
            let mut free = true;
            let kept = names_of(n).map(|name| match records.read(&name) {
                Record::Kept(value) => Some(value),
                Record::None => None,
                Record::Unreadable => {
                    free = false;
                    None
                }
            });
            if kept.iter().any(Option::is_some) || n == 1 {
                found = (n, kept, !free);
            } else if free {
                break;
            }
        }
        let (n, [whole, latest], damaged) = found;
        let (there, has_whole) = (whole.is_some() || latest.is_some(), whole.is_some());
        let mut record = PlayRecord::new();
        let read = record.load(whole, latest);
        let unread = (there && !read) || damaged;
        Companion {
            rom: rom.to_vec(),
            records,
            random: around.random,
            watch: Watch::new(),
            kept_version: record.version,
            record,
            choices: Choices::default(),
            frame: None,
            renamed: None,
            here: None,
            looking: None,
            starting: false,
            kept_at: None,
            number: (!unread).then_some(n),
            whole: !unread && has_whole,
            unread,
            fighter: None,
            turn: -1,
            old_aim: None,
            walked_from: None,
            played: false,
        }
    }

    fn new_name(&mut self) -> String {
        let mut bytes = [0; 8];
        (self.random)(&mut bytes);
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    /// After every frame; the new name of the playthrough, if it has one.
    fn after_frame(&mut self, at: Frame) -> Option<String> {
        let number = at.number as i64;
        if self.renamed.is_none() && self.frame.is_some_and(|last| number <= last) {
            // The console was switched on again.
            self.watch = Watch::new();
            self.frame = None;
        }
        let jumped = self.renamed.take();
        let given = jumped.clone().filter(|name| !name.is_empty());
        let new = if self.frame.is_none() || jumped.is_some() { given.is_none().then(|| self.new_name()) } else { None };
        self.frame = Some(number);
        let events = self.watch.after_frame(at);
        if jumped.is_some() {
            self.here = None;
            self.record.jumped(number);
        }
        if let Some(name) = new.as_ref().or(given.as_ref()) {
            self.record.named(name);
        }
        for event in &events {
            self.record.event(event);
            if matches!(event.did, Did::New | Did::Here | Did::Back(_)) {
                self.starting = false;
            }
            // Kept at once, so that what is kept never lacks a square or a line: the app may be closed right after it.
            if self.record.version != self.kept_version {
                self.keep(number);
            }
        }
        new
    }

    fn jumped(&mut self, at: Frame, name: &str) {
        self.watch.jumped(at);
        self.renamed = Some(name.into());
    }

    /// Looks back at another floor; none for the party's own.
    pub fn look_at(&mut self, plan: Option<&str>) {
        match plan {
            None => self.looking = None,
            Some(key) if self.record.plans().iter().any(|p| p.key == key) => self.looking = Some(key.into()),
            _ => {}
        }
    }

    pub fn views(&mut self, ram: &[u8]) -> BuckViews {
        let frame = self.frame.unwrap_or(0);
        self.record.seen(frame);
        if !under_way(ram) {
            self.starting = true;
        }
        let on = !self.starting && !self.record.is_finding();
        if on && !std::mem::replace(&mut self.played, true) && self.unread {
            self.keep(frame);
        }
        let wait = if self.record.changed { KEEP_EVERY } else { KEEP_STILL };
        if (self.record.changed || on) && self.kept_at.is_none_or(|at| (frame - at).abs() >= wait) {
            self.keep(frame);
        }
        let note_level = match self.choices.notes {
            Level::Off => "off",
            Level::Seen => "seen",
            Level::Hints => "hints",
            Level::Full => "full",
        };
        if !on {
            self.here = None;
            // A team is made before its game is under way.
            let skills = skills_view(ram, &self.rom, false);
            let moment = handing(ram).map(|_| "skills");
            return BuckViews { note_level: "off", unread: self.unread, skills: Some(skills), moment, ..BuckViews::default() };
        }
        self.look(ram);
        if self.looking.as_ref().is_some_and(|key| !self.record.plans().iter().any(|p| p.key == *key)) {
            self.looking = None;
        }
        // Loaded into the midst of a scene, the game's numbers for the place may not belong together: until the next free
        // step, the floor of the walk.
        let key = self.looking.clone().or_else(|| match &self.here {
            Some(here) => here.plan.then(|| here.key.clone()),
            None => self.record.last_floor(),
        });
        let plan = self.record.plans().iter().find(|p| Some(&p.key) == key.as_ref()).cloned();
        let walked: &[PlanSquare] = plan.as_ref().map_or(&[], |p| &p.squares);
        let here = self.here.as_ref();
        let map = key.as_deref().map(|key| {
            let title = plan.as_ref().map(|p| &p.title).or(here.map(|h| &h.title));
            self.map(key, title.cloned().unwrap_or_default(), walked)
        });
        let reached = |x, y| walked.iter().any(|s| s.x == x && s.y == y);
        let member = |m: Member| MemberView {
            name: m.name,
            career: m.career,
            race: m.race,
            level: m.level,
            experience: m.experience,
            hits: m.hits,
            most_hits: m.most_hits,
            armour: m.armour,
            condition: m.condition,
            weapon: item_name(&self.rom, &m.weapon),
            wears: item_name(&self.rom, &m.wears),
        };
        let mut views = BuckViews {
            on: true,
            elsewhere: here.filter(|h| !h.plan).map(|h| h.title.clone()),
            map,
            here: here.filter(|h| h.plan).map(|h| h.key.clone()),
            notes: key.as_deref().map_or(vec![], |key| notes_for(key, self.choices.notes, reached)),
            note_level,
            partial: self.record.is_partial(),
            unread: self.unread,
            team: team(ram).into_iter().map(member).collect(),
            credits: ram.u32(CREDITS),
            goals: Some(goals(ram)),
            ..BuckViews::default()
        };
        let floor = |p: &Plan| FloorName { key: p.key.clone(), title: p.title.clone() };
        views.plans = self.record.plans().iter().map(floor).collect();
        views.journal = self.record.journal().to_vec();
        self.advice(ram, frame, views)
    }

    /// Adds the pages of what a choice does, and which of them this moment is for.
    fn advice(&mut self, ram: &[u8], frame: i64, views: BuckViews) -> BuckViews {
        let rom = &self.rom;
        let (open, hand) = in_hand(ram, rom);
        let (turn, aim) = (ram.u8(ACTOR), aim_key(ram));
        if turn != self.turn {
            (self.turn, self.old_aim) = (turn, Some(aim));
        } else if self.old_aim.as_ref() != Some(&aim) {
            self.old_aim = None;
        }
        let (fight, actor) = fight_view(ram, rom, self.fighter, self.old_aim.is_none()).unzip();
        self.fighter = actor;
        let ship = ship_view(ram, rom);
        let skills = skills_view(ram, rom, true);
        let mut moment = if fight.is_some() || ship.is_some() {
            Some("fight")
        } else if open.is_some() {
            Some("gear")
        } else {
            (skills.hand.is_some() || training(ram)).then_some("skills")
        };
        if moment.is_some() {
            self.walked_from = Some(None);
        } else if let Some(from) = self.walked_from.filter(|_| ram.u8(SCREEN) == screen::WALKING && ram.u8(BY_SQUARES) != 0) {
            // A loaded state may lie before the walk began.
            let from = from.map_or(frame, |from| from.min(frame));
            let back = frame - from < BACK_TO_MAP;
            self.walked_from = back.then_some(Some(from));
            moment = back.then_some("map");
        }
        let gear = hand.map_or_else(|| gear_now(ram, rom), |hand| gear_table(ram, rom, &hand));
        BuckViews { gear: Some(gear), fight, ship, skills: Some(skills), moment, ..views }
    }

    fn keep(&mut self, frame: i64) {
        // Beside a record that cannot be read a new one begins when the player plays, not before.
        if self.unread && !self.played {
            return;
        }
        let number = self.number.unwrap_or_else(|| {
            let records = &mut self.records;
            let mut is_free = |n: &u32| names_of(*n).iter().all(|name| matches!(records.read(name), Record::None));
            (2..MOST).find(|n| is_free(n)).unwrap_or(MOST)
        });
        self.number = Some(number);
        let [whole, latest] = names_of(number);
        self.records.keep(&latest, &self.record.latest());
        if !self.whole || self.record.grown > GROWN {
            self.records.keep(&whole, &self.record.save());
            self.record.kept();
            self.whole = true;
        }
        self.record.changed = false;
        self.kept_at = Some(frame);
        self.kept_version = self.record.version;
    }

    /// Where the party stands, read only while the game's own numbers for it belong together.
    fn look(&mut self, ram: &[u8]) {
        let rects = part_rects(ram);
        let Some(place) = place_of(ram, ram.u8(MAP), &part_key(&rects)) else { return };
        let before = self.here.as_ref().map(|h| h.key.clone());
        let (x, y) = (ram.u8(COLUMN), ram.u8(ROW));
        let mut party = Party { x: 0, y: 0, facing: 0 };
        let (mut layout, mut sides) = (vec![], BTreeMap::new());
        if place.plan {
            let same = before.as_ref() == Some(&place.key);
            let sure = waiting(ram) || (on_square(ram) && same) || (before.is_none() && self.stood(ram, &place.key));
            if !sure || x > 15 || y > 15 {
                return;
            }
            party = Party { x, y, facing: ram.u8(FACING) & 3 };
            layout = layout_from(ram, x, y, &rects);
            let plan = self.record.plans().iter().find(|p| p.key == place.key);
            let walked = plan.map_or(&[][..], |p| &p.squares);
            sides = walked.iter().map(|s| ((s.y, s.x), sides_of(ram, s.x, s.y, &rects))).collect();
        } else if !settled(ram) {
            return;
        }
        if before.is_some_and(|before| before != place.key) {
            self.looking = None;
        }
        self.here = Some(Here { key: place.key, title: place.title, plan: place.plan, party, layout, sides });
    }

    /// After a loaded state, before the team can step: whether the square the game names is one the team stood on.
    fn stood(&mut self, ram: &[u8], key: &str) -> bool {
        let plan = self.record.plans().iter().find(|p| p.key == key);
        ram.u8(AREA) == ram.u8(LAST_AREA) && plan.is_some_and(|p| p.square(ram.u8(COLUMN), ram.u8(ROW)).is_some())
    }

    fn map(&self, key: &str, title: String, walked: &[PlanSquare]) -> MapView {
        let here = self.here.as_ref().filter(|h| h.key == key);
        let checked = layout_checked(key);
        let square = |s: &PlanSquare| {
            let now = here.and_then(|h| h.sides.get(&(s.y, s.x)));
            MapSquare { x: s.x, y: s.y, w: now.unwrap_or(&s.w).clone(), to: s.to.clone(), walked: true }
        };
        let mut squares: Vec<MapSquare> = walked.iter().map(square).collect();
        if let Some(here) = here.filter(|_| self.choices.full && checked) {
            let new = here.layout.iter().filter(|s| !walked.iter().any(|w| w.x == s.x && w.y == s.y));
            squares.extend(new.map(|s| MapSquare { x: s.x, y: s.y, w: s.w.clone(), to: None, walked: false }));
        }
        MapView {
            key: key.into(),
            title,
            squares,
            party: here.map(|h| h.party),
            layer: if self.choices.full { "full" } else { "explored" },
            checked,
            walked: walked.len(),
        }
    }
}

/// The companion as the program drives it. It is empty until `open`.
#[derive(Default)]
pub struct Reader(pub Option<Companion>);

impl View for Reader {
    type Seen = Option<BuckViews>;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Self::Seen {
        Some(self.0.as_mut()?.views(ram))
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
            c.jumped(at, name);
        }
    }

    fn act(&mut self, action: &Value, _now: u64) {
        if let (Some(c), Some(plan)) = (&mut self.0, action.get("plan")) {
            c.look_at(plan.as_str());
        }
    }

    fn close(&mut self, _now: u64) {
        if let Some((c, frame)) = self.0.as_mut().and_then(|c| c.frame.map(|frame| (c, frame))) {
            if c.record.changed {
                c.keep(frame);
            }
        }
    }
}
