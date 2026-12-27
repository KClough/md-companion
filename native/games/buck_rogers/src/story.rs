// SPDX-License-Identifier: GPL-3.0-only
//! What the journal can say, and the names of the places.
//!
//! SPOILERS: a line reaches the player only once the running game has set the mark beside it.
//!
//! The game's scripts keep their story in work RAM: a bit or a byte is set as a scene plays and is tested before the scene
//! could play again. Which mark belongs to which scene was read from the scripts, unpacked by the game's own loader, and
//! each was then seen to happen in play. A scene that has not been seen has no line here; the areas entered, the fights
//! and the team's own news are told everywhere. A line says only what is true whichever way the player answered.

use crate::facts::{AREA, DECK, FLOOR, PORT, SITE};
use shared::facts::Table;
use shared::Bytes;

struct AreaFacts {
    name: &'static str,
    /// False in space and in the wilderness, where there is no floor plan.
    plan: bool,
    /// The area is a different place at each visit (a boarded ship), so its map starts again.
    fresh: bool,
}

pub struct Mark {
    pub id: &'static str,
    /// Work RAM, and the bits that say so.
    at: i32,
    bits: i32,
    pub say: &'static str,
    /// Only while this area is loaded (its marks are cleared or used again elsewhere).
    area: i32,
}

static AREAS: Table<i32, AreaFacts> = Table(&[
    (0x10, AreaFacts { name: "Chicagorg spaceport", plan: true, fresh: false }),
    (0x11, AreaFacts { name: "Salvation III", plan: true, fresh: false }),
    (0x20, AreaFacts { name: "Derelict ship", plan: true, fresh: false }),
    (0x21, AreaFacts { name: "Derelict ship", plan: true, fresh: false }),
    (0x22, AreaFacts { name: "The team's rocket", plan: false, fresh: false }),
    (0x23, AreaFacts { name: "Mined asteroid", plan: true, fresh: false }),
    (0x30, AreaFacts { name: "RAM asteroid base", plan: true, fresh: false }),
    (0x31, AreaFacts { name: "RAM asteroid base, lower level", plan: true, fresh: false }),
    (0x32, AreaFacts { name: "Talon's cruiser", plan: true, fresh: false }),
    (0x34, AreaFacts { name: "Boarded ship", plan: true, fresh: true }),
    (0x40, AreaFacts { name: "Martian desert", plan: false, fresh: false }),
    (0x41, AreaFacts { name: "Desert runner village", plan: true, fresh: false }),
    (0x42, AreaFacts { name: "Gradivus Mons", plan: true, fresh: false }),
    (0x43, AreaFacts { name: "Asteroid site", plan: true, fresh: false }),
    (0x50, AreaFacts { name: "Venusian lowlands", plan: false, fresh: false }),
    (0x51, AreaFacts { name: "Lowlander village", plan: true, fresh: false }),
    (0x52, AreaFacts { name: "RAM base on Venus", plan: true, fresh: false }),
    (0x53, AreaFacts { name: "Tunnels under Venus", plan: true, fresh: false }),
    (0x60, AreaFacts { name: "Mariposa Three", plan: true, fresh: false }),
    (0x61, AreaFacts { name: "Mariposa Three, inner ring", plan: true, fresh: false }),
    (0x62, AreaFacts { name: "Mariposa Three, the weapon", plan: true, fresh: false }),
    (0x63, AreaFacts { name: "Spaceport", plan: true, fresh: false }),
]);
static PORTS: &[&str] = &[
    "Hielo",
    "New Elysium",
    "Tycho",
    "Pavonis",
    "Ceres",
    "Vesta",
    "Fortuna",
    "Pallas",
    "Psyche",
    "Juno",
    "Hygeia",
    "Aurora",
    "Thule",
];
static SITES: Table<i32, &str> = Table(&[
    (9, "Rendezvous near Juno"),
    (10, "Listening post near Hygeia"),
    (11, "Talon's base near Aurora"),
    (12, "Thule prison"),
]);
pub static MARKS: &[Mark] = &[
    // Chicagorg: the area's own marks, cleared when it is left.
    Mark { id: "officer", at: 0x97f7, bits: 0x01, say: "A dying officer said the missile defences are down and must be switched back on.", area: 0x10 },
    Mark { id: "transports", at: 0x97f7, bits: 0x04, say: "RAM transports landed Terrine troops on the tarmac.", area: 0x10 },
    Mark { id: "wounded-officer", at: 0x97f7, bits: 0x40, say: "A wounded officer said the manual missile controls are in the east.", area: 0x10 },
    Mark { id: "ward", at: 0x97f8, bits: 0x08, say: "Found the ward full of wounded.", area: 0x10 },
];

#[derive(Clone, Debug, PartialEq)]
pub struct Place {
    /// The map it is drawn on: the same key is the same floor plan.
    pub key: String,
    pub title: String,
    /// False where there is no floor plan.
    pub plan: bool,
    pub fresh: bool,
}

/// The place the party is in. `part` tells apart the decks and caves that share one map.
pub fn place_of(ram: &[u8], map: i32, part: &str) -> Option<Place> {
    let area = ram.u8(AREA);
    let facts = AREAS.get(area)?;
    let (mut title, mut key) = (facts.name.to_string(), format!("{map:x}"));
    let (deck, floor, port, site) = (ram.u8(DECK), ram.u8(FLOOR), ram.u8(PORT), ram.u8(SITE));
    match area {
        0x20 | 0x21 => title += &format!(", deck {deck}"),
        0x52 if (1..=4).contains(&floor) => title += &format!(", floor {floor}"),
        0x63 => {
            title = PORTS.get(port as usize).map_or(title, |name| name.to_string());
            key += &format!("p{port}");
        }
        0x43 => {
            title = SITES.get(site).map_or(title, |name| name.to_string());
            key += &format!("s{site}");
        }
        _ => {}
    }
    Some(Place { key: format!("{key}:{part}"), title, plan: facts.plan, fresh: facts.fresh })
}

impl Mark {
    pub fn is_set(&self, ram: &[u8]) -> bool {
        ram.u8(AREA) == self.area && ram.u8(self.at) & self.bits != 0
    }
}

/// What going from one area to another says that no mark does.
pub fn crossing(from: i32, to: i32) -> Option<&'static str> {
    let saved = "Saved the missile defences. RAM's attack on Chicagorg failed, and the team was taken to Salvation III.";
    (from == 0x10 && to == 0x11).then_some(saved)
}
