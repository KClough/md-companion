// SPDX-License-Identifier: GPL-3.0-only
//! Dune's status, for the Status page: each house's credits, power made and used, units and
//! buildings, and the player's spice quota. Read from work RAM only.
//!
//! Measured on the US cartridge (buttons only; missions 2-9 entered by password):
//! - Houses are records of $46 bytes from $FF4D10, house 0 first. +$12 long credits, +$1A word power
//!   made, +$1C word power used (the radar's rule at $1A7FE compares the two).
//! - +$20 word, in the player's house: the spice quota, 1000 on mission 1 and 2700 on mission 2 for
//!   each of the three houses, 0 from mission 3 on (those missions have no quota). The other houses
//!   hold another number there (0), and one in +$1E.
//! - The ROM names houses 0 to 2 at $A697C: HARKONNEN, ATREIDES, ORDOS. Mission 9's other house is
//!   house 4, the mentat's "Emperor Frederick"; house 3, the Atreides palace's men and the worms, the Fremen.
//! - Units: records of $8C bytes from $FF1000; one is in use when its first word is its own number
//!   and its flags long (+4) is not 0 (a harvester reads $00070001: its first byte alone is 0).
//!   Types 19-24 are projectiles, not counted; sandworms (25) belong to house 3 and are counted on
//!   their own. Buildings: as build.rs counts them for the yard.

use crate::build::{BUILDINGS, BUILDING_BYTES, BUILDING_COUNT};
use crate::danger::SANDWORM;
use crate::panels::*;
use crate::sprites::UNIT_RECORDS;
use shared::Bytes;

pub const HOUSES: i32 = 0x4d10;
pub const HOUSE_BYTES: i32 = 0x46;
pub const HOUSE_COUNT: i32 = 6;
pub static HOUSE_NAMES: &[&str] = &["Harkonnen", "Atreides", "Ordos", "Fremen", "Emperor"];

pub struct HouseStatus {
    pub house: i32,
    pub name: String,
    pub mine: bool,
    pub credits: u32,
    pub power_made: i32,
    pub power_used: i32,
    pub units: i32,
    pub buildings: i32,
}
say::fields!(HouseStatus { house, name, mine, credits, power_made, power_used, units, buildings });

#[derive(Default)]
pub struct DuneStatusView {
    pub on: bool,
    /// The player's spice quota in credits, 0 when the mission has none.
    pub quota: i32,
    /// Houses with credits, units or buildings; the player's first.
    pub houses: Vec<HouseStatus>,
    pub sandworms: i32,
}
say::fields!(DuneStatusView { on, quota, houses, sandworms });

pub fn house_name(house: i32) -> String {
    HOUSE_NAMES.get(house as usize).map_or_else(|| format!("House {house}"), |name| name.to_string())
}

/// The records of the units in use.
pub fn used_units(ram: &[u8]) -> impl Iterator<Item = (i32, i32)> + '_ {
    (0..UNIT_RECORDS).map(|n| (n, UNITS + n * UNIT_BYTES)).filter(|&(n, at)| ram.u16(at) == n && ram.u32(at + 4) != 0)
}

/// The records of the buildings that stand.
pub fn used_buildings(ram: &[u8]) -> impl Iterator<Item = (i32, i32)> + '_ {
    let all = (0..BUILDING_COUNT).map(|n| (n, BUILDINGS + n * BUILDING_BYTES));
    all.filter(|&(_, at)| ram.u8(at + 4) != 0 && ram.u16(at + 4) & 4 == 0)
}

/// Only meaningful on the battlefield.
pub fn read_status(ram: &[u8]) -> DuneStatusView {
    let mine = ram.u16(PLAYER_HOUSE);
    let (mut units, mut buildings) = ([0; HOUSE_COUNT as usize], [0; HOUSE_COUNT as usize]);
    let mut sandworms = 0;
    for (_, at) in used_units(ram) {
        match ram.u8(at + 2) {
            19..=24 => {}
            SANDWORM => sandworms += 1,
            _ => {
                if let Some(count) = units.get_mut(ram.u8(at + UNIT_HOUSE) as usize) {
                    *count += 1;
                }
            }
        }
    }
    for (_, at) in used_buildings(ram) {
        if let Some(count) = buildings.get_mut(ram.u8(at + 8) as usize) {
            *count += 1;
        }
    }
    let mut houses: Vec<_> = (0..HOUSE_COUNT)
        .map(|house| {
            let at = HOUSES + house * HOUSE_BYTES;
            HouseStatus {
                house,
                name: house_name(house),
                mine: house == mine,
                credits: ram.u32(at + 0x12),
                power_made: ram.u16(at + 0x1a),
                power_used: ram.u16(at + 0x1c),
                units: units[house as usize],
                buildings: buildings[house as usize],
            }
        })
        .filter(|h| h.mine || h.credits != 0 || h.units != 0 || h.buildings != 0)
        .collect();
    houses.sort_by_key(|h| !h.mine);
    DuneStatusView { on: true, quota: ram.u16(HOUSES + mine * HOUSE_BYTES + 0x20), houses, sandworms }
}
