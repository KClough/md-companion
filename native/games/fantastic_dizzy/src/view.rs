// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read every few frames: lives, damage and stars, the pack, the next step, and the areas seen.

use crate::area::{self, AREA, CAMERA_X, HEIGHT, IN_PLAY, LOADED_WIDTH};
use crate::icons::Icons;
use crate::items::{AREA_NAMES, ERRANDS, ITEMS, PRACTICE_TIPS};
use crate::journal::{screens, slides, Journal, Record, SCREEN};
use crate::pickups::{pickups, remains, Pickup, STAR};
use crate::things::{self, Lying, Thing, Use, CARRIED, COUNT, USED_UP};
use crate::told::{self, Told};
use shared::pages::PictureShown;
use shared::{Bytes, View};
use std::collections::{BTreeMap, BTreeSet};
use widescreen::Machine;

const LIVES: i32 = 0x8148;
/// The bar under the picture: damage, or under water the air left.
const BAR: i32 = 0x8138;
/// Dizzy dies at this much ($3F08).
pub const FULL: i32 = 64;
const STARS_LEFT: i32 = 0x8112;
const DIZZY: [i32; 2] = [0x8086, 0x808a];
/// Frames of play since power-on ($D76): it goes back with a rewind and starts again after a reset.
const CLOCK: i32 = 0x8002;
/// The menu of the challenges is open, and its row; then the music's number, which is 9 in the bubbles, and the air there.
const PRACTICE: i32 = 0x90ac;
const PRACTICE_ROW: i32 = 0x90ae;
const PRACTICE_AREA: i32 = 50;
const MUSIC: i32 = 0x8020;
const AIR: i32 = 0x9126;
const MOST_AIR: i32 = 8192;

/// How much the player wants to be told of what an item is for.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Reveal {
    #[default]
    Off,
    Hints,
    Full,
}

impl Reveal {
    pub const ALL: [Reveal; 3] = [Reveal::Off, Reveal::Hints, Reveal::Full];

    /// As it is kept.
    pub fn name(self) -> &'static str {
        ["off", "hints", "full"][self as usize]
    }

    pub fn label(self) -> &'static str {
        ["Off", "Hints", "Full"][self as usize]
    }

    pub fn named(name: &str) -> Reveal {
        Reveal::ALL.into_iter().find(|r| r.name() == name).unwrap_or_default()
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum PinKind {
    Drop,
    Star,
}

/// Something to look back for: an object put down, or a star seen and not taken.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pin {
    pub kind: PinKind,
    pub index: i32,
    pub area: i32,
    pub x: i32,
    pub y: i32,
}

impl say::Say for Pin {
    fn say(&self, at: &str, out: &mut String) {
        let (kind, name) = if self.kind == PinKind::Drop { ("drop", ITEMS[self.index as usize].name) } else { ("star", "Star") };
        let numbers = [("area", self.area), ("index", self.index)];
        numbers.iter().for_each(|(field, n)| say::put(&format!("{at}.{field}"), n, out));
        [("kind", kind), ("name", name)].iter().for_each(|(field, words)| say::put(&format!("{at}.{field}"), say::quoted(words), out));
        [("x", self.x), ("y", self.y)].iter().for_each(|(field, n)| say::put(&format!("{at}.{field}"), n, out));
    }
}

pub struct Carried {
    pub slot: usize,
    pub index: i32,
    pub name: &'static str,
}
say::fields!(Carried { slot, index, name });

pub struct Quest {
    pub name: &'static str,
    pub place: String,
    pub help: String,
}
say::fields!(Quest { name, place, help });

/// Where something that is carried is used.
pub struct Spot {
    pub name: &'static str,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}
say::fields!(Spot { name, x, y, width, height });

pub struct Found {
    pub index: i32,
    pub name: &'static str,
    pub x: i32,
    pub y: i32,
}
say::fields!(Found { index, name, x, y });

pub struct Star {
    pub x: i32,
    pub y: i32,
}
say::fields!(Star { x, y });

/// The area Dizzy is in.
pub struct Here {
    pub area: i32,
    pub name: String,
    /// Dizzy's place in it, in pixels.
    pub x: i32,
    pub y: i32,
    /// 0 for an area without a layout.
    pub width: i32,
    pub height: i32,
    /// The pixel at the left edge of the console's picture; None while the area loads.
    pub screen_x: Option<i32>,
    /// The screens of it that were seen: column and row.
    pub cells: Vec<[i32; 2]>,
    pub spots: Vec<Spot>,
    pub lying: Vec<Found>,
    /// Those not taken yet, for a player who wants the full help.
    pub stars: Option<Vec<Star>>,
}
say::fields!(Here { area, name, x, y, width, height, screen_x, cells, spots, lying, stars });

pub struct Seen {
    pub area: i32,
    pub name: String,
    pub screens: usize,
    pub cells: Vec<[i32; 2]>,
    pub width: i32,
    pub height: i32,
}
say::fields!(Seen { area, name, screens, cells, width, height });

pub struct Views {
    /// The pack slides.
    pub moving: bool,
    /// The bar shows air.
    pub air: bool,
    pub pins: Vec<Pin>,
    /// The one the player asked to see.
    pub focus: Option<Pin>,
    pub picked: Option<i32>,
    /// Counts the jumps to other moments.
    pub revision: i32,
    pub on: bool,
    pub lives: i32,
    pub damage: i32,
    pub damage_max: i32,
    pub stars_left: i32,
    pub stars_total: i32,
    pub carried: Vec<Carried>,
    pub goal: Option<String>,
    pub practice: Option<String>,
    pub quests: Option<Vec<Quest>>,
    pub reveal: Reveal,
    pub map: Option<Here>,
    /// Every area seen.
    pub areas: Vec<Seen>,
    /// Land not seen yet is dark.
    pub hidden: bool,
}
say::fields!(Views {
    moving, air, pins, focus, picked, revision, on, lives, damage, damage_max, stars_left, stars_total, carried, goal, practice,
    quests, map, areas
});

pub fn area_name(area: i32) -> String {
    AREA_NAMES.get(area).map_or_else(|| format!("Area {area}"), |name| name.to_string())
}

fn numbered(area: i32) -> String {
    AREA_NAMES.get(area).map_or_else(|| format!("Area {area}"), |name| format!("{name} (area {area})"))
}

fn cell_of(x: i32, y: i32) -> [i32; 2] {
    [x / SCREEN, y / HEIGHT]
}

fn star_goal(left: i32, full: bool) -> String {
    match left {
        0 if full => "All stars found. Climb the tower, jump as Zak fires, then jump to Daisy".into(),
        0 => "All stars found".into(),
        1 => "Find 1 more star".into(),
        _ => format!("Find {left} more stars"),
    }
}

/// The answer for an object, with the areas and places where the cartridge says it is used.
fn answer(index: i32, uses: &[Use], area: i32) -> String {
    let answer = ITEMS[index as usize].answer;
    if uses.is_empty() {
        return answer.into();
    }
    let mut names: Vec<String> = Vec::new();
    uses.iter().map(|u| numbered(u.area)).for_each(|name| if !names.contains(&name) { names.push(name) });
    let place = if uses.iter().any(|u| u.area == area) { "this area".into() } else { names.join(" or ") };
    let at: Vec<String> = uses.iter().map(|u| format!("x {}", u.middle())).collect();
    format!("{answer} It is used in {place}, about {}.", at.join(" or "))
}

/// Advice while a challenge is practised.
fn practice(ram: &[u8], full: bool) -> Option<String> {
    if ram.u8(PRACTICE) != 0xff || ram.u16(AREA) != PRACTICE_AREA {
        return None;
    }
    let row = ram.u16(PRACTICE_ROW);
    let [name, tip] = PRACTICE_TIPS.get(row as usize)?;
    let air = if row == 2 && ram.u16(MUSIC) == 9 {
        let air = ram.u16(AIR).min(MOST_AIR);
        format!("Air {}%. ", (200 * air + MOST_AIR) / (2 * MOST_AIR))
    } else {
        String::new()
    };
    // The way through the tracks is an answer.
    let tip = if row == 3 && !full { "Steer at the forks and remember which tracks you have tried." } else { tip };
    Some(format!("{name}. {air}{tip}"))
}

#[derive(Default)]
pub struct Reader {
    journal: Journal,
    pub icons: Icons,
    /// From the cartridge: the objects, and each area's stars and fruit.
    things: Vec<Thing>,
    pickups: Vec<Vec<Pickup>>,
    /// The screens seen of each area, as row and column. More than the journal has: also where Dizzy stood while the picture
    /// was dark.
    visits: BTreeMap<i32, BTreeSet<[i32; 2]>>,
    /// The same from before states had a record, as earlier versions kept them.
    pub earlier: String,
    air: bool,
    revision: i32,
    clock: Option<u32>,
    pub inspect: Option<(PinKind, i32)>,
    pub reveal: Reveal,
    pub hidden: bool,
    pub picture: PictureShown,
    /// The next frame.
    next: u64,
}

impl Reader {
    fn forget(&mut self) {
        self.icons = Icons::default();
        self.inspect = None;
        self.air = false;
        self.visits.clear();
        self.revision += 1;
    }

    fn note_seen(&mut self) {
        for area in 0..area::COUNT {
            let Some(cells) = self.journal.record.seen.map(area) else { continue };
            let seen = (0..cells.width as i32).filter(|&x| cells.has(x, 0)).map(|x| [0, x]);
            self.visits.entry(area).or_default().extend(seen);
        }
    }

    /// Another moment, with the record that a saved state had, or after a rewind.
    pub fn jumped(&mut self, frame: u64, with: Option<&str>) {
        told::take();
        self.journal.jumped(frame, with);
        self.forget();
        self.clock = None;
        self.next = frame + 1;
        if with == Some("") {
            self.visits = kept_visits(&self.earlier);
        }
        self.note_seen();
    }

    pub fn record(&self) -> &Record {
        &self.journal.record
    }

    /// To be called after every frame.
    pub fn frame(&mut self, m: &Machine, frame: u64) {
        if frame != std::mem::replace(&mut self.next, frame + 1) {
            self.jumped(frame, None);
        }
        let told: Told = told::take();
        if told.new_game {
            self.forget();
        }
        if self.journal.after_frame(m, frame, &told, self.picture) {
            self.note_seen();
        }
        self.air = told.air;
        self.icons.after_frame(m);
    }

    pub fn look(&mut self, rom: &[u8], ram: &[u8]) -> Views {
        if self.pickups.is_empty() {
            self.things = things::read(rom);
            self.pickups = (0..area::COUNT).map(|area| pickups(rom, area)).collect();
        }
        let on = ram.u8(IN_PLAY) == 1 && ram.u16(AREA) < 0x40;
        let clock = ram.u32(CLOCK);
        // The console was reset.
        if on && self.clock.is_some_and(|last| clock < last) {
            self.forget();
        }
        let full = self.reveal == Reveal::Full;
        let mut views = Views {
            moving: slides(ram),
            air: self.air,
            pins: Vec::new(),
            focus: None,
            picked: None,
            revision: self.revision,
            on,
            lives: ram.u16(LIVES),
            damage: ram.u16(BAR).min(FULL),
            damage_max: FULL,
            stars_left: ram.u16(STARS_LEFT),
            stars_total: 250,
            carried: Vec::new(),
            goal: None,
            practice: if on { None } else { practice(ram, full) },
            quests: None,
            reveal: self.reveal,
            map: None,
            areas: Vec::new(),
            hidden: self.hidden,
        };
        if !on {
            return views;
        }
        self.clock = Some(clock);
        let area = ram.u16(AREA);
        let [x, y] = DIZZY.map(|at| ram.u16(at));
        let tiles = area::width(rom, area).unwrap_or(0);
        let screen_x = (tiles > 0 && ram.u16(LOADED_WIDTH) == tiles).then(|| ram.u16(CAMERA_X) + 1);
        let visits = self.visits.entry(area).or_default();
        let [column, row] = cell_of(x, y);
        visits.insert([row, column]);
        if let Some([from, to]) = screen_x.map(|left| screens(left, self.picture)) {
            // Beyond the area there is only black.
            visits.extend((from..=to.min((tiles * 8 - 1) / SCREEN)).map(|column| [0, column]));
        }

        let s = Sight { reader: self, ram, area, x, things: &self.things };
        let carried = CARRIED.iter().enumerate().map(|(slot, &at)| (slot, ram.u16(at))).filter(|(_, index)| *index < COUNT);
        views.carried = carried.map(|(slot, index)| Carried { slot, index, name: ITEMS[index as usize].name }).collect();
        let has = |index: i32| views.carried.iter().any(|c| c.index == index);
        let record = &self.journal.record;
        let drops = record.drops.iter().filter(|d| d.remains(ram) && s.knows(d.area, d.x) && !has(d.index));
        views.pins = drops.map(|d| Pin { kind: PinKind::Drop, index: d.index, area: d.area, x: d.x, y: d.y }).collect();
        views.picked = record.picked.filter(|&index| has(index));
        if views.stars_left > 0 {
            let missed = |p: &&Pickup| record.seen.knows(p.id as u32);
            for area in (0..area::COUNT).filter(|&area| record.seen.map(area).is_some_and(|cells| cells.any())) {
                let stars = s.stars(area).filter(missed).filter(|p| s.knows(area, p.x));
                views.pins.extend(stars.map(|p| Pin { kind: PinKind::Star, index: p.id, area, x: p.x, y: p.y }));
            }
        }
        views.focus = views.pins.iter().find(|p| Some((p.kind, p.index)) == self.inspect).copied();
        if self.reveal != Reveal::Off {
            views.goal = Some(s.goal(&views));
        }
        if full && screen_x.is_some() {
            views.quests = Some(s.quests(&views));
        }
        let shows = |x: i32| !self.hidden || s.knows(area, x);
        let mut spots = Vec::new();
        let mut lying = Vec::new();
        if full {
            for c in &views.carried {
                let uses = s.things.get(c.index as usize).map_or(&[][..], |t| &t.uses);
                let here = uses.iter().filter(|u| u.area == area && shows(u.x));
                spots.extend(here.map(|&Use { x, y, width, height, .. }| Spot { name: c.name, x, y, width, height }));
            }
            let all = things::lying(ram, area).filter(|t| shows(t.x));
            lying.extend(all.map(|Lying { index, x, y }| Found { index, name: ITEMS[index as usize].name, x, y }));
        }
        let stars = || s.stars(area).filter(|p| shows(p.x)).map(|p| Star { x: p.x, y: p.y }).collect();
        let size = |area: i32| area::width(rom, area).map_or((0, 0), |width| (width * 32, HEIGHT));
        let cells = |of: &BTreeSet<[i32; 2]>| of.iter().map(|&[row, column]| [column, row]).collect();
        let (width, height) = size(area);
        views.map = Some(Here {
            area,
            name: numbered(area),
            x,
            y,
            width,
            height,
            screen_x,
            cells: cells(&self.visits[&area]),
            spots,
            lying,
            stars: full.then(stars),
        });
        let seen = self.visits.iter().filter(|(_, cells)| !cells.is_empty());
        views.areas = seen
            .map(|(&area, of)| {
                let (width, height) = size(area);
                Seen { area, name: numbered(area), screens: of.len(), cells: cells(of), width, height }
            })
            .collect();
        if views.focus.is_none() {
            self.inspect = None;
        }
        views
    }
}

/// The screens of each area from the record of earlier versions: `{"areas":{"21":["0,0"]}}`.
fn kept_visits(text: &str) -> BTreeMap<i32, BTreeSet<[i32; 2]>> {
    let record: shared::serde_json::Value = shared::serde_json::from_str(text).unwrap_or_default();
    let cell = |cell: &shared::serde_json::Value| {
        let (column, row) = cell.as_str()?.split_once(',')?;
        Some([row.parse().ok()?, column.parse().ok()?])
    };
    let areas = record["areas"].as_object().into_iter().flatten();
    areas.filter_map(|(area, cells)| Some((area.parse().ok()?, cells.as_array()?.iter().filter_map(cell).collect()))).collect()
}

/// The moment as the next step is worked out from it.
struct Sight<'a> {
    reader: &'a Reader,
    ram: &'a [u8],
    area: i32,
    /// Dizzy's.
    x: i32,
    things: &'a [Thing],
}

impl Sight<'_> {
    /// The player has seen this place's screen.
    fn knows(&self, area: i32, x: i32) -> bool {
        self.reader.visits.get(&area).is_some_and(|cells| cells.contains(&[0, x / SCREEN]))
    }

    /// Those not taken yet.
    fn stars(&self, area: i32) -> impl Iterator<Item = &Pickup> {
        let all = self.reader.pickups.get(area as usize).into_iter().flatten();
        all.filter(|p| p.kind == STAR && remains(self.ram, p.id))
    }

    /// Where an object is used, but for places the player asked not to be told of.
    fn uses(&self, index: i32) -> Vec<Use> {
        let all = self.things.get(index as usize).map_or(&[][..], |t| &t.uses);
        let hides = self.reader.reveal == Reveal::Full && self.reader.hidden;
        all.iter().filter(|u| !hides || self.knows(u.area, u.x)).copied().collect()
    }

    /// The opening's steps go only as far as the objects prove them. After it, the first errand whose object can be had, and
    /// where the object at B is used nearest.
    fn goal(&self, v: &Views) -> String {
        let (area, ram) = (self.area, self.ram);
        if v.stars_left == 0 || v.reveal == Reveal::Hints {
            return star_goal(v.stars_left, v.reveal == Reveal::Full);
        }
        if v.moving {
            return "Wait for the pack to settle.".into();
        }
        let has = |index: i32| v.carried.iter().any(|c| c.index == index);
        let used = |index: i32| things::area(ram, index) == USED_UP;
        let at_start = |index: i32| {
            let start = self.things.get(index as usize);
            start.is_some_and(|t| !has(index) && t.area == things::area(ram, index) && [t.x, t.y] == things::place(ram, index))
        };
        let step = match area {
            21 if !used(0) && has(0) => "Unlock the door on the right",
            21 if !used(0) && at_start(0) => "Climb the dresser for the key",
            0 if has(2) && used(1) && has(3) => {
                let lift = if v.hidden { "the ground lift" } else { "the lift at x 1036" };
                return if v.carried.iter().any(|c| (c.slot, c.index) == (2, 2)) {
                    format!("The ground key is ready for {lift}")
                } else {
                    format!("Return to {lift} and move the ground key to the right")
                };
            }
            1 if has(3) => "Clear the weed east of the house",
            1 if used(3) && at_start(8) => "Take the rope above the weed",
            2 if has(4) && has(13) => "Climb toward Denzil’s lift past Daisy’s key",
            1 if has(1) && has(13) => "Head east past home and drop to the forest floor",
            1 if has(1) && at_start(13) => "Go west for Denzil’s lift key, then east past home",
            0 if has(1) && at_start(2) => "Go left for the ground lift key",
            0 if used(1) && has(2) && at_start(3) => "Cross the bridge for the weedkiller",
            1 if has(8) && at_start(4) => "Climb the left slope and take the lower right fork for Denzil’s key",
            0 if has(8) && has(4) && has(13) => "Jump left to the upper fork and climb past the spider",
            _ => "",
        };
        if !step.is_empty() {
            return step.into();
        }
        let is_there = |index: i32| has(index) || things::area(ram, index) < area::COUNT && things::lies(ram, index).is_some();
        let next = ERRANDS.iter().find(|(index, _)| is_there(*index));
        let errand = next.map(|(index, _)| *index);
        if let Some(left) = v.pins.iter().find(|p| p.kind == PinKind::Drop && Some(p.index) == errand) {
            return format!("You left {} in {}. Open Finds to look back.", ITEMS[left.index as usize].name, numbered(left.area));
        }
        let step = next.map(|(_, step)| step.to_string()).or_else(|| self.star(v.stars_left));
        let step = step.unwrap_or_else(|| "Check the minecart forks and bubble climb for missing stars".into());
        let Some(active) = v.carried.iter().find(|c| c.slot == 2) else { return step };
        let is_next = errand == Some(active.index);
        let uses = self.uses(active.index);
        let near = uses.iter().filter(|u| u.area == area).map(|u| u.middle()).min_by_key(|x| (x - self.x).abs());
        match near {
            Some(x) => {
                let way = if (self.x - x).abs() < 12 { "nearby" } else if x < self.x { "left" } else { "right" };
                let step = if is_next { String::new() } else { format!(" · {step}") };
                format!("{} · {way} at x {x}{step}", active.name)
            }
            None if is_next => step,
            None => format!("{step} · {} — {}", active.name, ITEMS[active.index as usize].answer),
        }
    }

    /// The nearest star by the areas' numbers, from this one on. Those of the challenges are on no list.
    fn star(&self, left: i32) -> Option<String> {
        if self.reader.hidden {
            return Some(star_goal(left, false));
        }
        let areas = (0..area::COUNT).map(|n| (self.area + n) % area::COUNT);
        areas.into_iter().find_map(|area| {
            let star = self.stars(area).next()?;
            Some(format!("Star in {} at x {}", numbered(area), star.x))
        })
    }

    /// Every object that can be had now: first those carried, then those in this area, then by area.
    fn quests(&self, v: &Views) -> Vec<Quest> {
        let has = |index: i32| v.carried.iter().any(|c| c.index == index);
        let mut all: Vec<i32> = (0..self.things.len() as i32).collect();
        all.sort_by_key(|&index| match things::area(self.ram, index) {
            _ if has(index) => -2,
            area if area == self.area => -1,
            area => area,
        });
        let quest = |index: i32| {
            let area = things::area(self.ram, index);
            let place = if has(index) {
                "Carried".into()
            } else {
                let lies = things::lies(self.ram, index).filter(|t| area < area::COUNT && (!self.reader.hidden || self.knows(area, t.x)))?;
                format!("{} · x {}", numbered(area), lies.x)
            };
            Some(Quest { name: ITEMS[index as usize].name, place, help: answer(index, &self.uses(index), self.area) })
        };
        all.into_iter().filter_map(quest).collect()
    }
}

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Views {
        self.look(rom, ram)
    }

    fn after_frame(&mut self, m: &Machine) {
        self.frame(m, self.next);
    }
}
