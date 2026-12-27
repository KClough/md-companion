// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, and what is kept between plays: the squares stood on, the pin, the ticks, the goal looked at and
//! whether its way and the names on the map are shown.
//!
//! The party's list and its ratios are read as the cartridge's save routine at $2F30E does. The meaning of the fields was
//! checked against https://github.com/Dayset/RoPSegaMD16/blob/main/docs/save.md.

use crate::figures::{self, Caster, Fight, Good, Pace, Shop, SpellRow, Supplies, Tables};
use crate::land::near;
use crate::panels::{self, Bounds, Cells, Point, Status, Stood};
use crate::quests::{self, QUESTS};
use shared::follow::{Around, Follow, Records};
use shared::serde_json::{json, Value};
use shared::{Bytes, View};
use std::sync::Arc;

/// The first errands, after the walkthrough at gamefaqs.gamespot.com/genesis/586420-rings-of-power/faqs/13940/walkthrough,
/// part one. The player ticks them off; they are never inferred from the party's place.
pub const ERRANDS: [&str; 5] = [
    "Follow the path to Mind.",
    "Meet Thalmus at the back of the academy.",
    "Visit Ak Thul in the temple for the tome.",
    "Return to Thalmus for your assignment.",
    "Pick up the map and Warn at the academy.",
];
/// The rings in the order of the cartridge's menu, each with a first lead (after the notes at
/// allconsolerpgs.blogspot.com/2014/06/game-26-rings-of-power-genesis-every.html).
pub const RINGS: [(&str, &str); 11] = [
    ("Will", "Ask about Keef in Thieves Haven."),
    ("Thought", "Start with Ak Thul in Mind."),
    ("Intuition", "Talk to El Gripa in Mind."),
    ("Division", "Help the king of Doggania."),
    ("Advancement", "Seek the queen of Richi."),
    ("Blood", "Visit the guildmaster in Blood."),
    ("Bile", "Find Curtis in Blood."),
    ("Mutation", "Ask in Kaos about a woman."),
    ("Variation", "Search the eastern desert."),
    ("Calling", "Ask Slice in Division."),
    ("Perfection", "Consult the university library."),
];

/// The rings held, a bit each. The party's own record has them; at the same place in a member's record are the spells.
fn rings(ram: &[u8]) -> Option<i32> {
    let record = 0x2b4 + ram.u16(0x2b2) * 0x34;
    let is_party = record + 0x34 <= 0xe82 && ram.u16(record) & 15 == 1;
    is_party.then(|| ram.u8(record + 46) | (ram.u8(record + 47) & 7) << 8)
}

/// Where to go next, by the rings and the first lessons.
fn direction(ram: &[u8], flags: i32) -> String {
    let missing = (0..RINGS.len()).find(|i| flags >> i & 1 == 0);
    let Some(missing) = missing else { return "All eleven rings collected.".into() };
    if flags == 0 {
        // The first lesson, tome and assignment change this field in order.
        let first = match ram.u8(0xc33a) & 15 {
            1 if [ram.u16(panels::X), ram.u16(panels::Y)] == [117, 113] => "Find Thalmus at the back of the academy.",
            1 => "Go to the academy in Mind.",
            3 => "Visit Ak Thul in the temple by the square.",
            7 if ram.u8(0xc345) & 64 != 0 => "Take the tome back to Thalmus.",
            11 if ram.u8(0xc340) & 64 == 0 && ram.u8(0xc33e) & 1 != 0 => "Open the chest in Thalmus’s room.",
            11 if ram.u8(0xc340) & 64 == 0 => "Take the key beside the bed in Thalmus’s room.",
            11 if ram.u8(0x316) & 4 == 0 => "Pick up Warn near the map chest.",
            _ => "",
        };
        if !first.is_empty() {
            return first.into();
        }
    }
    let (name, lead) = RINGS[missing];
    format!("Try {name} · {lead}")
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Member {
    /// 1 to 6.
    pub slot: i32,
    pub xp: i32,
    pub health: i32,
    pub power: i32,
    pub max_health: i32,
    pub max_power: i32,
}
say::fields!(Member { slot, xp, health, power, max_health, max_power });

fn members(ram: &[u8]) -> Vec<Member> {
    let member = |i: i32| {
        let id = ram.u16(0xe82 + 2 * i);
        let a = 0x2b4 + id * 0x34;
        (id != 0 && a + 0x34 <= 0xe82).then(|| Member {
            slot: i + 1,
            xp: ram.u16(a + 26),
            health: ram.u16(a + 28),
            power: ram.u16(a + 30),
            max_health: ram.u16(a + 32),
            max_power: ram.u16(a + 34),
        })
    };
    (0..6).filter_map(member).collect()
}

/// How far one place is from another, in words.
pub fn bearing(from: Point, to: Point) -> String {
    let way = |far: i32, more: &str, less: &str| (far != 0).then(|| format!("{} {}", far.abs(), if far > 0 { more } else { less }));
    let ways: Vec<String> = [way(to.x - from.x, "right", "left"), way(to.y - from.y, "down", "up")].into_iter().flatten().collect();
    if ways.is_empty() { "Here".into() } else { ways.join(", ") }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Journey {
    /// False when no game is in progress.
    pub on: bool,
    pub cells: Cells,
    pub bounds: Option<Bounds>,
    pub party: Option<Point>,
    pub status: Option<Status>,
    pub rings: Option<i32>,
    pub goal: String,
    pub members: Vec<Member>,
    pub pin: Option<Point>,
    /// The ticks on `ERRANDS`.
    pub done: [bool; 5],
    /// Each errand's step, in the order of `QUESTS`; the errand looked at; and whether the way is shown.
    pub steps: Vec<usize>,
    pub quest: usize,
    pub way: bool,
    /// The temple of Variation's own steps, while that errand's way is shown.
    pub pattern: Vec<String>,
    /// The cartridge's land can be drawn; and whether names stand on it.
    pub land: bool,
    pub names: bool,
    pub casters: Vec<Caster>,
    pub caster: i32,
    pub spells: Vec<SpellRow>,
    pub fight: Option<Fight>,
    pub shop: Option<Shop>,
    pub goods: Vec<Good>,
    pub town: &'static str,
    pub pace: Option<Pace>,
}
say::fields!(Journey {
    on, cells, bounds, party, status, rings, goal, members, pin, done, steps, quest, way, pattern, land, names, casters, caster,
    spells, fight, shop, goods, town, pace
});

impl Journey {
    /// Where the goal looked at leads, once its way is shown.
    pub fn goal_spot(&self) -> Option<Point> {
        let step = QUESTS[self.quest].steps.get(self.steps[self.quest]).filter(|_| self.way)?;
        Some(Point { x: step.at[0], y: step.at[1] })
    }
}

/// What the player asks of the record.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Do {
    Pin,
    Clear,
    Way,
    Names,
    Quest(usize),
    /// Whose spells are shown, who is looked at in a fight, both by place in the party, and against which foe.
    Caster(i32),
    Fighter(i32),
    Foe(i32),
    Tick(usize),
}

/// Names of the records, those of earlier versions.
const EXPLORED: &str = "explored.json";
const MARKER: &str = "marker.json";
const TICKS: &str = "errands.json";
const QUEST: &str = "quest.json";
const WAY: &str = "way.json";
const NAMES: &str = "names.json";

pub struct Book {
    records: Records,
    tables: Option<Tables>,
    pattern: Vec<String>,
    pub land: Option<Arc<mdpages::ui::Land>>,
    stood: Stood,
    pin: Option<Point>,
    here: Option<Point>,
    done: [bool; 5],
    /// The errand picked by hand, until it is over; one picked when already over stays to be `read`.
    chosen: Option<usize>,
    read: bool,
    way: bool,
    names: bool,
    caster: i32,
    fighter: Option<i32>,
    foe: Option<i32>,
    fighting: bool,
    supplies: Supplies,
    last: Vec<usize>,
}

fn is_over(steps: &[usize], n: usize) -> bool {
    steps[n] >= QUESTS[n].steps.len()
}

impl Book {
    fn open(rom: &[u8], around: Around) -> Book {
        let mut records = Records::new(around.notes);
        let stood = Stood::load(&records.value(EXPLORED));
        let marker = records.value(MARKER);
        let number = |name: &str| marker.get(name).and_then(Value::as_i64).and_then(|n| i32::try_from(n).ok());
        let pin = number("x").zip(number("y")).map(|(x, y)| Point { x, y }).filter(|&at| stood.has(at));
        let ticks = records.value(TICKS);
        let quest = records.value(QUEST);
        let mut is_on = |name| records.value(name) == true;
        let (way, names) = (is_on(WAY), is_on(NAMES));
        let tables = Tables::read(rom);
        Book {
            land: tables.as_ref().and_then(|_| crate::land::read(rom)).map(Arc::new),
            pattern: tables.as_ref().map_or(vec![], |_| figures::variation(rom)),
            tables,
            records,
            stood,
            pin,
            here: None,
            done: std::array::from_fn(|i| ticks.get(i) == Some(&Value::Bool(true))),
            chosen: QUESTS.iter().position(|q| quest == q.id),
            read: false,
            way,
            names,
            caster: 0,
            fighter: None,
            foe: None,
            fighting: false,
            supplies: Supplies::default(),
            last: vec![0; QUESTS.len()],
        }
    }

    pub fn views(&mut self, rom: &[u8], ram: &[u8]) -> Journey {
        let party = panels::party(ram);
        if party.is_some_and(|at| self.stood.mark(at)) {
            self.records.keep(EXPLORED, &self.stood.save());
        }
        self.here = party;
        let on = party.is_some();
        let rings = rings(ram).filter(|_| on);
        let steps = if on { quests::progress(ram) } else { vec![0; QUESTS.len()] };
        self.last.clone_from(&steps);
        if on && !self.read && self.chosen.is_some_and(|n| is_over(&steps, n)) {
            self.chosen = None;
        }
        let quest = self.chosen.unwrap_or_else(|| quests::next(&steps));
        let pace = if on { self.supplies.look(ram) } else { None };
        let fighting = on && figures::foes_of(ram).is_some();
        if fighting != self.fighting {
            (self.fighter, self.foe) = (None, None);
        }
        self.fighting = fighting;
        let tables = self.tables.as_ref().filter(|_| on);
        let casters = tables.map_or(vec![], |_| figures::casters(rom, ram));
        let caster = if casters.iter().any(|c| c.slot == self.caster) { self.caster } else { casters.first().map_or(0, |c| c.slot) };
        let goal = match rings {
            Some(_) if self.way && !is_over(&steps, quest) => QUESTS[quest].steps[steps[quest]].text.into(),
            Some(flags) => direction(ram, flags),
            None => String::new(),
        };
        Journey {
            on,
            cells: if on { self.stood.cells() } else { Cells(Arc::new([])) },
            bounds: party.map(|at| self.stood.bounds(at)),
            party,
            status: party.map(|_| panels::status(ram)),
            rings,
            goal,
            members: if on { members(ram) } else { vec![] },
            pin: self.pin,
            done: self.done,
            steps,
            quest,
            way: self.way,
            pattern: if self.way && QUESTS[quest].id == "ring8" { self.pattern.clone() } else { vec![] },
            land: self.land.is_some(),
            names: self.names,
            caster,
            spells: tables.map_or(vec![], |t| figures::spell_rows(t, ram, caster)),
            fight: tables.filter(|_| fighting).and_then(|t| figures::fight(t, rom, ram, self.fighter, self.foe)),
            shop: tables.and_then(|t| figures::shop(t, rom, ram, pace)),
            goods: tables.map_or(vec![], |_| figures::goods(rom, ram)),
            casters,
            town: party.map_or("", |at| near(at.x, at.y, true)),
            pace,
        }
    }

    pub fn act(&mut self, what: Do) {
        let Some(here) = self.here else { return };
        let records = &mut self.records;
        match what {
            Do::Pin | Do::Clear => {
                self.pin = (what == Do::Pin).then_some(here);
                records.keep(MARKER, &self.pin.map_or(Value::Null, |at| json!({ "x": at.x, "y": at.y })));
            }
            Do::Way => {
                self.way = !self.way;
                records.keep(WAY, &self.way);
            }
            Do::Names => {
                self.names = !self.names;
                records.keep(NAMES, &self.names);
            }
            Do::Quest(n) if n < QUESTS.len() => {
                (self.chosen, self.read) = (Some(n), is_over(&self.last, n));
                records.keep(QUEST, &QUESTS[n].id);
            }
            Do::Tick(n) if n < self.done.len() => {
                self.done[n] = !self.done[n];
                records.keep(TICKS, &self.done);
            }
            Do::Caster(slot) => self.caster = slot,
            Do::Fighter(slot) => self.fighter = Some(slot),
            Do::Foe(id) => self.foe = Some(id),
            Do::Quest(_) | Do::Tick(_) => {}
        }
    }
}

/// None before the game has started.
#[derive(Default)]
pub struct Reader(pub Option<Book>);

impl View for Reader {
    type Seen = Option<Journey>;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Option<Journey> {
        self.0.as_mut().map(|book| book.views(rom, ram))
    }

    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(self)
    }
}

impl Reader {
    /// An action in the words of earlier versions: a number for a tick, or `pin`, `quest:3` and so on.
    pub fn meant(action: &Value) -> Option<Do> {
        if let Some(n) = action.as_u64() {
            return Some(Do::Tick(n as usize));
        }
        let (what, of) = action.as_str().map(|words| words.split_once(':').unwrap_or((words, "")))?;
        Some(match (what, of.parse::<i32>().ok()) {
            ("pin", None) => Do::Pin,
            ("clear", None) => Do::Clear,
            ("way", None) => Do::Way,
            ("names", None) => Do::Names,
            ("quest", Some(n)) => Do::Quest(usize::try_from(n).ok()?),
            ("caster", Some(n)) => Do::Caster(n),
            ("fighter", Some(n)) => Do::Fighter(n),
            ("foe", Some(n)) => Do::Foe(n),
            _ => return None,
        })
    }
}

impl Follow for Reader {
    fn open(&mut self, rom: &[u8], _now: u64, around: Around) {
        self.0 = Some(Book::open(rom, around));
    }

    fn act(&mut self, action: &Value, _now: u64) {
        if let (Some(book), Some(what)) = (&mut self.0, Reader::meant(action)) {
            book.act(what);
        }
    }
}
