// SPDX-License-Identifier: GPL-3.0-only
//! Dune's mission: what it asks for and how far it is, what the enemy has and expects, and the
//! warnings a player misses. Read from work RAM only.
//!
//! Read from the game's code, each figure compared with the running game:
//!   - $C060 the ways a mission ends, one bit each: bit 2 the spice quota (the player's house, +$20).
//!     From mission 2 on it also ends when the other houses have no building left ($229B8). Turrets,
//!     walls and slabs are not counted ($D65A leaves them out of $DBEC), nor is any unit.
//!   - $16 of a house: the credits its refineries and silos hold. A refinery cuts the credits off
//!     there ($D18A), or at the mission's first credits ($C054) while those are more.
//!   - $C0A2: up to 16 units on their way, 10 bytes each: unit number ($FFFF none), where, tens of
//!     seconds left, tens of seconds between, whether they come again.
//!   - a harvester's load is the byte +$5E, 100 when full; +$54 what a unit is doing (3 stands guard,
//!     7 stopped). A building's +$5E is the strength it can hold with the power there is.

use crate::build::{Catalogue, CAMPAIGN, STRUCTURE_TYPES, UNIT_TYPES};
use crate::danger::{apart, units_in_play, SANDWORM};
use crate::facts::Table;
use crate::panels::*;
use crate::status::*;
use shared::Bytes;
use std::collections::{BTreeMap, HashMap};

/// Long: the game's own clock, 60 a second, from the mission's start.
pub const CLOCK: i32 = 0xc598;
pub const ENDS: i32 = 0xc060;
pub const FIRST_CREDITS: i32 = 0xc054;
pub const COMING: i32 = 0xc0a2;
pub const HARVESTER: i32 = 16;
pub const REFINERY: i32 = 12;
pub const WINDTRAP: i32 = 9;
/// Building types that need not fall: the slabs, walls and turrets.
pub static NOT_COUNTED: &[i32] = &[0, 1, 14, 15, 16];
/// What the buildings that make units are called in a sentence: the game names two of them "Vehicle" and two "Barracks".
pub static FACTORIES: Table<i32, &'static str> = Table(&[
    (2, "Palace"),
    (3, "Trike factory"),
    (4, "Tank factory"),
    (5, "Hi-Tech building"),
    (7, "Trooper barracks"),
    (10, "Soldier barracks"),
    (11, "Starport"),
]);
/// A sandworm within this many squares of one of the player's units gives a warning.
pub const WORM_SQUARES: i32 = 8;
/// Ticks of the game's clock (ten seconds): how long an attack is shown, and how long a harvester is full or idle before it is.
pub const LASTS: i32 = 600;

/// What the turrets are called in a sentence.
static TURRET_WORDS: Table<i32, &str> = Table(&[(15, "gun turret"), (16, "rocket turret")]);

pub struct Named {
    pub name: String,
    pub count: i32,
}
say::fields!(Named { name, count });

pub struct EnemyHouse {
    pub name: String,
    pub units: Vec<Named>,
    pub turrets: Vec<Named>,
    /// The buildings more units come from.
    pub factories: Vec<Named>,
}
say::fields!(EnemyHouse { name, units, turrets, factories });

pub struct ComingUnits {
    pub house: String,
    /// True when they are the player's.
    pub mine: bool,
    pub units: Vec<Named>,
    pub seconds: i32,
    /// They come again and again.
    pub again: bool,
}
say::fields!(ComingUnits { house, mine, units, seconds, again });

#[derive(Default)]
pub struct GoalView {
    pub on: bool,
    pub mission: i32,
    /// Credits asked for, 0 for none.
    pub quota: i32,
    pub credits: u32,
    /// What the refineries and silos hold together.
    pub room: u32,
    /// Enemy buildings that must still fall; None on the mission that asks for credits alone.
    pub left: Option<i32>,
    /// The game's own seconds since the mission began.
    pub seconds: u32,
    pub enemies: Vec<EnemyHouse>,
    pub coming: Vec<ComingUnits>,
}
say::fields!(GoalView { on, mission, quota, credits, room, left, seconds, enemies, coming });

/// How many there are of each type.
type Counts = BTreeMap<i32, i32>;

/// The most first; types without a name are left out.
fn named(counts: &Counts, name: impl Fn(i32) -> Option<String>) -> Vec<Named> {
    let mut all: Vec<_> = counts.iter().filter_map(|(&t, &count)| Some(Named { name: name(t)?, count })).collect();
    all.sort_by_key(|n| -n.count);
    all
}

/// Units that come together: their house, tens of seconds left, whether they come again, and how many of each type.
type Group = (i32, i32, bool, Counts);

/// Only meaningful on the battlefield.
pub fn read_goal(ram: &[u8], cat: &Catalogue) -> GoalView {
    let mine = ram.u16(PLAYER_HOUSE);
    let me = HOUSES + mine * HOUSE_BYTES;
    let campaign = ram.u16(CAMPAIGN);
    let used: BTreeMap<i32, i32> = used_units(ram).collect();
    let mut waiting = Vec::new();
    let mut groups: Vec<Group> = Vec::new();
    for at in (0..16).map(|i| COMING + i * 10) {
        let (n, left, again) = (ram.u16(at), ram.u16(at + 4), ram.u16(at + 8) != 0);
        let Some(&unit) = used.get(&n).filter(|_| left != 0) else { continue };
        waiting.push(n);
        let (house, r#type) = (ram.u8(unit + 8), ram.u8(unit + 2));
        let g = groups.iter().position(|g| (g.0, g.1, g.2) == (house, left, again)).unwrap_or_else(|| {
            groups.push((house, left, again, Counts::new()));
            groups.len() - 1
        });
        *groups[g].3.entry(r#type).or_default() += 1;
    }
    groups.sort_by_key(|g| g.1);

    // By house: its units and its buildings.
    let mut houses: BTreeMap<i32, [Counts; 2]> = BTreeMap::new();
    for (_, &at) in used.iter().filter(|(n, _)| !waiting.contains(n)) {
        let (house, r#type) = (ram.u8(at + 8), ram.u8(at + 2));
        if house != mine && r#type < UNIT_TYPES - 1 {
            *houses.entry(house).or_default()[0].entry(r#type).or_default() += 1;
        }
    }
    let mut left = 0;
    for (_, at) in used_buildings(ram) {
        let (house, r#type) = (ram.u8(at + 8), ram.u8(at + 2));
        if house != mine && r#type < STRUCTURE_TYPES {
            left += !NOT_COUNTED.contains(&r#type) as i32;
            *houses.entry(house).or_default()[1].entry(r#type).or_default() += 1;
        }
    }
    let unit = |t: i32| cat.units.get(t as usize).map(|u| u.name.clone());
    let turret = |t: i32| TURRET_WORDS.get(t).map(|word| word.to_string());
    let factory = |t: i32| FACTORIES.get(t).map(|word| word.to_string());
    let enemy = |(house, [units, buildings]): (i32, [Counts; 2])| EnemyHouse {
        name: house_name(house),
        units: named(&units, unit),
        turrets: named(&buildings, turret),
        factories: named(&buildings, factory),
    };
    let coming = |(house, left, again, units): Group| ComingUnits {
        house: house_name(house),
        mine: house == mine,
        units: named(&units, unit),
        seconds: left * 10,
        again,
    };
    GoalView {
        on: true,
        mission: campaign + 1,
        quota: if ram.u16(ENDS) & 4 != 0 { ram.u16(me + 0x20) } else { 0 },
        credits: ram.u32(me + 0x12),
        room: ram.u32(me + 0x16),
        left: (campaign != 0).then_some(left),
        seconds: ram.u32(CLOCK) / 60,
        enemies: houses.into_iter().map(enemy).collect(),
        coming: groups.into_iter().map(coming).collect(),
    }
}

pub struct Warning {
    /// Stays the same while the warning lasts.
    pub id: String,
    pub text: String,
    /// What to do about it, or "".
    pub help: &'static str,
    /// The place, in the battlefield's pixels from the mission's first square.
    pub x: i32,
    pub y: i32,
}
say::fields!(Warning { id, text, help, x, y });

/// A unit or a building, by its record's number.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Thing {
    Unit(i32),
    Building(i32),
}

/// Compares the battlefield with the last look and lists what needs the player now, the most urgent first.
#[derive(Default)]
pub struct WarningWatch {
    clock: u32,
    /// The player's house and the campaign's number.
    mission: (i32, i32),
    /// Last armour seen, and the clock at the last loss.
    life: HashMap<Thing, i32>,
    hurt: HashMap<Thing, u32>,
    /// Since when a harvester is full, or stands about.
    full: HashMap<i32, u32>,
    idle: HashMap<i32, u32>,
}

impl WarningWatch {
    /// True for ten seconds after a loss of more than `least`, from `held` or less.
    fn attacked(&mut self, thing: Thing, life: i32, least: i32, held: i32) -> bool {
        if self.life.insert(thing, life).is_some_and(|before| before - life > least && before <= held) {
            self.hurt.insert(thing, self.clock);
        }
        self.hurt.get(&thing).is_some_and(|at| self.clock - at < LASTS as u32)
    }

    pub fn update(&mut self, ram: &[u8], cat: &Catalogue, bounds: Bounds) -> Vec<Warning> {
        let now = ram.u32(CLOCK);
        let mine = ram.u16(PLAYER_HOUSE);
        let mission = (mine, ram.u16(CAMPAIGN));
        if now < self.clock || mission != self.mission {
            *self = WarningWatch::default();
        }
        (self.clock, self.mission) = (now, mission);
        let middle = |x: i32, y: i32| ((x - bounds.left) * SQUARE_PIXELS + 16, (y - bounds.top) * SQUARE_PIXELS + 16);
        let mut out = Vec::new();
        let mut warn = |rank: i32, id: String, text: String, help, (x, y)| out.push((rank, Warning { id, text, help, x, y }));

        let mut ground = Vec::new();
        for (n, at) in used_units(ram).filter(|&(_, at)| ram.u8(at + 8) == mine) {
            let (r#type, x, y) = (ram.u8(at + 2), ram.u8(at + 0xc), ram.u8(at + 0xa));
            // In a refinery or under a Carryall it has no square.
            let away = ram.u16(at + 0xc) == 0xffff || x >= GRID_SIDE || y >= GRID_SIDE;
            if (2..=17).contains(&r#type) && !away {
                ground.push((x, y));
            }
            if r#type != HARVESTER {
                continue;
            }
            let (load, doing) = (ram.u8(at + 0x5e), ram.u8(at + 0x54));
            let hit = self.attacked(Thing::Unit(n), ram.u16(at + 0x12), 0, i32::MAX);
            let steady = |since: &mut HashMap<i32, u32>, on: bool| {
                if !on {
                    since.remove(&n);
                }
                on && now - *since.entry(n).or_insert(now) >= LASTS as u32
            };
            let full = steady(&mut self.full, !away && load >= 100);
            let idle = steady(&mut self.idle, !away && load < 100 && (doing == 3 || doing == 7));
            let place = middle(x, y);
            if away {
                continue;
            } else if hit {
                warn(0, format!("u{n} hit"), "Harvester under attack".into(), "", place);
            } else if full {
                warn(5, format!("u{n} full"), "Full harvester still out".into(), "Send it to a refinery.", place);
            } else if idle {
                warn(6, format!("u{n} idle"), "Harvester stands still".into(), "Send it to the spice.", place);
            }
        }

        let (mut refinery, mut trap, mut home) = (None, None, None);
        for (n, at) in used_buildings(ram).filter(|&(_, at)| ram.u8(at + 8) == mine) {
            let r#type = ram.u8(at + 2);
            if !(2..STRUCTURE_TYPES).contains(&r#type) {
                continue;
            }
            let place = middle(ram.u8(at + 0xc), ram.u8(at + 0xa));
            home = home.or(Some(place));
            match r#type {
                REFINERY => refinery = refinery.or(Some(place)),
                WINDTRAP => trap = trap.or(Some(place)),
                _ => {}
            }
            let (life, held) = (ram.u16(at + 0x12), ram.u16(at + 0x5e));
            let name = &cat.structures[r#type as usize].name;
            // Bare rock costs a building a point or three now and then, and too little power more: neither is an attack.
            if self.attacked(Thing::Building(n), life, 3, held) {
                warn(2, format!("b{n} hit"), format!("{name} under attack"), "", place);
            } else if life > 0 && life * 4 < held && !NOT_COUNTED.contains(&r#type) {
                warn(4, format!("b{n} weak"), format!("{name} nearly lost"), "Repair it: soldiers can take it.", place);
            }
        }

        for u in units_in_play(ram).iter().filter(|u| u.r#type == SANDWORM && u.seen) {
            if ground.iter().any(|&at| apart(at, (u.x, u.y)) <= WORM_SQUARES) {
                warn(1, format!("worm{}", u.n), "Sandworm near".into(), "Drive onto rock.", middle(u.x, u.y));
            }
        }

        let me = HOUSES + mine * HOUSE_BYTES;
        let (made, used) = (ram.u16(me + 0x1a), ram.u16(me + 0x1c));
        if let Some(place) = trap.or(home).filter(|_| used > made) {
            warn(3, "power".into(), format!("Power {made} of {used}: build a Windtrap"), "", place);
        }
        let room = ram.u32(me + 0x16).max(ram.u32(FIRST_CREDITS));
        if let Some(place) = refinery.filter(|_| ram.u32(me + 0x12) >= room) {
            warn(3, "silos".into(), "Spice is lost: build a Spice Silo".into(), "", place);
        }
        out.sort_by_key(|w| w.0);
        out.into_iter().map(|w| w.1).collect()
    }
}
