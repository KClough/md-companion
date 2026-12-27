// SPDX-License-Identifier: GPL-3.0-only
//! What the starport's shops say in the cartridge: prices, limits, damage and fuel, from its own tables and instructions.
//! Addresses are those of revision 01.

use crate::addresses::{header_revision, Addresses};
use crate::state::RACES;
use shared::sentence::title_case;
use shared::Bytes;

/// ROM $15AA8 to buy, $161FC to sell.
pub const POD_PRICE: i32 = 500;
/// $15A9E.
pub const MOST_PODS: i32 = 16;

/// A part that comes in classes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Part {
    Engines,
    Shields,
    Armor,
}

impl Part {
    pub const ALL: [Part; 3] = [Part::Engines, Part::Shields, Part::Armor];

    pub fn id(self) -> &'static str {
        ["engines", "shields", "armor"][self as usize]
    }

    pub fn name(self) -> &'static str {
        ["Engines", "Shields", "Armor"][self as usize]
    }

    /// Its prices.
    pub fn table(self) -> i32 {
        [0x18bfa, 0x18c0e, 0x18c22][self as usize]
    }

    fn sells(self) -> i32 {
        [0x18bbe, 0x18bd2, 0x18be6][self as usize]
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Price {
    pub buy: i32,
    pub sell: i32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Weapon {
    pub name: String,
    pub buy: i32,
    pub sell: i32,
    /// Hit points a full hit takes.
    pub high: i32,
    /// Fuel a shot takes, in tenths of a cubic metre. One that charges takes it at every gap while Fire is held.
    pub fuel: i32,
    /// Frames between shots with Fire held.
    pub reload: i32,
    /// Frames to charge a full shot, or 0 for one that fires at once.
    pub charge: i32,
    /// The share of its damage it still does at the distance fights are fought.
    pub far: f64,
    /// A race it does nothing to, or for the one that charges, what its part-charged shots still take from them.
    pub spared: Option<(i32, i32)>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Race {
    pub name: &'static str,
    /// Points a lesson gives, 0 for a race that cannot learn.
    pub rate: i32,
    pub start: [i32; 5],
    pub limit: [i32; 5],
}

#[derive(Clone, Debug, PartialEq)]
pub struct Thing {
    pub name: String,
    pub price: i32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Port {
    classes: [Vec<Price>; 3],
    pub weapons: Vec<Weapon>,
    /// The terrain vehicle's: bought and sold at one price.
    pub kit: Vec<Thing>,
    /// MU for a point of efficiency of each system.
    pub repair: Vec<i32>,
    pub races: Vec<Race>,
    /// The things to be found, with what the shop asks.
    pub items: Vec<Thing>,
    /// Buying and selling shields mends their system for nothing: revision 01 changed that ($15B1E, $16252).
    pub shields_mend: bool,
}

impl Port {
    pub fn classes(&self, part: Part) -> &[Price] {
        &self.classes[part as usize]
    }
}

const WEAPON_BUY: i32 = 0x18c36;
const WEAPON_SELL: i32 = 0x18c56;
/// Offsets, and the text they count from.
const WEAPON_NAMES: [i32; 2] = [0x18c76, 0x18c7e];
const KIT_NAMES: [i32; 2] = [0x18d89, 0x18d92];
const KIT_PRICES: i32 = 0x18e06;
/// `lea prices,a0`: the prices of a repair were changed in revision 01, so the code says where they are.
const REPAIR_LEA: i32 = 0x149e0;
const RACE_RATE: i32 = 0x18b8b;
const RACE_START: i32 = 0x18b90;
const RACE_LIMIT: i32 = 0x18ba9;
const ITEM_NAMES: i32 = 0x76614;
const ITEM_PRICES: i32 = 0x1905e;
/// Of each weapon in the shop's order, `move.w #value,d0`: what a full hit takes ($11AAC on), and the fuel of a shot ($107B6
/// on).
const HITS: [i32; 8] = [0x11b1a, 0x11b32, 0x11b52, 0x11b72, 0x11b72, 0x11b3a, 0x11b5a, 0x11b7a];
const SHOTS: [i32; 8] = [0x107d8, 0x10804, 0x10830, 0x108e0, 0x1085c, 0x10888, 0x108b4, 0x1090c];
const MOVE_TO_D0: i32 = 0x303c;
/// Before most hits stands `cmpi.w #race,($9CA4).w`: that race takes nothing from the shot ($11B0A on).
const SPARES: i32 = -0x10;
const COMPARE_RACE: i32 = 0x0c78;
/// What the charging weapon's fourth step takes, which has no such test.
const PART_CHARGED: i32 = 0x11b5a;
/// `move.w #frames,($B482).w`: the gap between shots, set when a weapon is chosen ($11F62 on).
const RELOADS: [i32; 8] = [0x11f68, 0x11f76, 0x11f84, 0x11fbc, 0x11f92, 0x11fa0, 0x11fae, 0x11fca];
const MOVE_TO_RAM: i32 = 0x31fc;
/// The weapon that charges: `move.w #frames,$14(a1)`, run at each of the five steps to a full shot ($111EE).
const CHARGES: usize = 3;
const CHARGE_STEP: i32 = 0x111f8;
const MOVE_TO_RECORD: i32 = 0x337c;
/// How much of its damage a weapon still does 48 pixels away, where the nearest ship stood half the time in two fights:
/// measured. Only three shots of ours fly at once, and the Buzz Bombs are slow; the Twin-Beam is never moved on ($111D6) and
/// gone after six frames ($10DA0).
const FAR: [f64; 8] = [1.0, 1.0, 0.35, 1.0, 1.0, 1.0, 0.0, 1.0];

/// Capitals up to $FF, or to a last letter with its top bit set.
pub fn words(rom: &[u8], from: i32, most: i32) -> String {
    let mut text = String::new();
    for at in from..from + most {
        let byte = rom.u8(at);
        if byte == 0xff {
            break;
        }
        text.push((byte as u8 & 0x7f) as char);
        if byte & 0x80 != 0 {
            break;
        }
    }
    text
}

/// None for a cartridge that does not hold the tables where they should be.
pub fn read(rom: &[u8], a: &Addresses) -> Option<Port> {
    if rom.len() < 0x100000 {
        return None;
    }
    let first = header_revision(rom)?;
    let has = |at: i32, code: i32| a.code(at) >= 0 && rom.u16(a.code(at)) == code;
    let value = |at: i32| rom.u16(a.code(at) + 2);
    let known = HITS.iter().chain(&SHOTS).chain(&[PART_CHARGED]).all(|&at| has(at, MOVE_TO_D0));
    if !known || !RELOADS.iter().all(|&at| has(at, MOVE_TO_RAM) && value(at) != 0) || !has(CHARGE_STEP, MOVE_TO_RECORD) {
        return None;
    }
    let long = |table: i32, i: usize| rom.address(a.code(table) + 4 * i as i32);
    let five = |table: i32, i: usize| std::array::from_fn(|k| rom.u8(a.code(table) + 5 * i as i32 + k as i32));
    // The shop's lists pad the names and add "MU".
    let name = |at: i32| {
        let text = words(rom, at, 32);
        let text = text.strip_suffix("MU").filter(|t| t.ends_with(' ')).unwrap_or(&text);
        title_case(text.trim())
    };
    let named = |[at, text]: [i32; 2], i: usize| name(a.code(text) + rom.u8(a.code(at) + i as i32));
    let classes = Part::ALL.map(|part| (0..5).map(|i| Price { buy: long(part.table(), i), sell: long(part.sells(), i) }).collect::<Vec<_>>());
    let weapon = |i: usize| {
        let spares = a.code(HITS[i]) + SPARES;
        let left = if i == CHARGES { value(PART_CHARGED) } else { 0 };
        Weapon {
            name: named(WEAPON_NAMES, i),
            buy: long(WEAPON_BUY, i),
            sell: long(WEAPON_SELL, i),
            high: value(HITS[i]),
            fuel: value(SHOTS[i]),
            reload: value(RELOADS[i]),
            charge: if i == CHARGES { 5 * (value(CHARGE_STEP) + 1) } else { 0 },
            far: FAR[i],
            spared: (rom.u16(spares) == COMPARE_RACE).then(|| (rom.u16(spares + 2), left)),
        }
    };
    let race = |i: usize| Race { name: RACES[i], rate: rom.u8(a.code(RACE_RATE) + i as i32), start: five(RACE_START, i), limit: five(RACE_LIMIT, i) };
    let repair = rom.address(a.code(REPAIR_LEA) + 2);
    let port = Port {
        classes,
        weapons: (0..8).map(weapon).collect(),
        kit: (0..9).map(|i| Thing { name: named(KIT_NAMES, i), price: long(KIT_PRICES, i) }).collect(),
        repair: (0..6).map(|i| rom.u16(repair + 2 * i)).collect(),
        races: (0..5).map(race).collect(),
        items: (0..17).map(|i| Thing { name: name(long(ITEM_NAMES, i)), price: rom.u16(a.code(ITEM_PRICES) + 2 * i as i32) }).collect(),
        shields_mend: !first,
    };
    // Every class is dearer than the last, and worth less sold than bought: else these are not the tables.
    let rises = |t: &Vec<Price>| t.iter().all(|p| p.sell > 0 && p.sell < p.buy) && t.is_sorted_by(|a, b| a.buy < b.buy);
    (port.classes.iter().all(rises) && port.repair.iter().all(|n| (1..5000).contains(n))).then_some(port)
}

/// What the ship and the hold are now.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct PortNow {
    pub mu: i32,
    /// In tenths of a cubic metre.
    pub fuel: i32,
    pub used: i32,
    pub pods: i32,
    /// By `Part`.
    pub fitted: [i32; 3],
    /// A bit for each weapon, in the shop's order, and for each piece of kit.
    pub weapons: i32,
    pub kit: i32,
    /// What the shields come back to: their points of the moment are 0 while they are lowered.
    pub shield_points: i32,
    pub armor_points: i32,
    pub systems: Vec<i32>,
    pub items: Vec<i32>,
    /// Today, for a cubic metre.
    pub fuel_price: i32,
}

impl PortNow {
    pub fn class(&self, part: Part) -> i32 {
        self.fitted[part as usize]
    }

    /// Tenths of a cubic metre free in the hold.
    pub fn room(&self) -> i32 {
        self.pods * crate::state::POD_ROOM * 10 - self.used
    }
}
