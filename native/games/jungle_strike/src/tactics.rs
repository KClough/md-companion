// SPDX-License-Identifier: GPL-3.0-only
//! Jungle Strike's facts for the tables of `desert_strike::tactics`. In its code:
//!
//! - A hit takes the damage off at $42960. While an enemy stands in a danger zone ($44E84) its shots of 20 or more take
//!   double, come twice as fast ($44BAC) and from up to twice as far ($44F0C), and the player's take a quarter off anything
//!   armed ($4298C).
//! - A placement has a list of events, run once it is shot or picked up ($3F7C2). Event $1A adds to a mission's count
//!   ($44A30), event $26 takes a danger zone off the maps.
//! - Fuel is taken at $3C610, sometimes not while the game is busy, so the time given is the least it lasts.
//! - The co-pilots' words are at $7E6D6 (reach), $7E6E0 (winch) and $7E6EA (how often the reload is halved).
//! - A code is checked at $3886C, $3889E and $388EC.

use desert_strike::level::in_rom;
use desert_strike::objects::text;
use desert_strike::tactics::{guns_of, zone_squares, CopilotStats, Craft, Effect, TacticsFacts};
use desert_strike::words::plain_name;
use shared::Bytes;

/// The names of the classes, a long each.
const CLASS_NAMES: i32 = 0xe4662;
/// Those the game shortens or leaves vague.
const NAMES: &[(i32, &str)] = &[
    (1, "Enemy gun"),
    (2, "Armoured car"),
    (9, "Enemy building"),
    (17, "Enemy commander"),
    (28, "Executive building"),
    (35, "Government building"),
    (49, "Washington Monument"),
    (64, "Bazooka soldier"),
    (72, "Car bomb"),
    (83, "The other vehicle"),
];
/// The vehicles' records: the placement of the kind, and the seats at +8.
const VEHICLES: i32 = 0xebfa8;
const VEHICLE_SIZE: i32 = 0x5a;
/// The kind numbers of the vehicles.
const VEHICLE_NAMES: &[(i32, &str)] = &[(6, "Helicopter"), (0x12, "Hovercraft"), (0x16, "Motorbike"), (JET, "Stealth jet")];
const JET: i32 = 0x1a;
const COPILOTS: i32 = 0x7ec48;
/// A code's 25 letters in order, and in the order the shifted ones have.
const LETTERS: i32 = 0x38757;
const SHIFTED: i32 = 0x38771;

/// Capitals and spellings that the game's shortened words need.
fn properly(name: &str) -> String {
    let name = match name {
        "Air force 1" | "Air force one" => "Air Force One",
        "Acar" => "ACAR",
        "POW's" => "POWs",
        "Missle" | "Missles" => "Missiles",
        "Rocket" => "Rockets",
        "Ironbombs" => "Iron bombs",
        "White house" => "White House",
        "Library of congress" => "Library of Congress",
        "Jefferson memorial" => "Jefferson Memorial",
        _ if name.eq_ignore_ascii_case("pows") => "POWs",
        _ => name,
    };
    let name = name.strip_prefix("Un ").map_or(name.into(), |rest| format!("UN {rest}"));
    for (from, to) in [(" akbar", " Akbar"), (" bldg.", " building")] {
        if let Some(first) = name.strip_suffix(from) {
            return first.to_string() + to;
        }
    }
    name
}

fn class_name(rom: &[u8], class: i32, campaign: i32) -> String {
    // The words for losing campaign 5 call what the class calls plutonium explosives.
    if (campaign, class) == (4, 55) {
        return "Explosives".into();
    }
    if let Some(name) = NAMES.iter().find(|n| n.0 == class) {
        return name.1.into();
    }
    let at = if (1..86).contains(&class) { rom.address(CLASS_NAMES + class * 4) } else { 0 };
    if in_rom(rom, at, 4) { properly(&plain_name(&text(rom, at, 40))) } else { String::new() }
}

/// The events of a placement: the code of what ended it, a length, two bytes that say what happens, and its figures.
fn effects(rom: &[u8], mut at: i32, row: i32) -> Vec<Effect> {
    let mut out = Vec::new();
    for _ in 0..40 {
        let code = rom.u8(at);
        if !in_rom(rom, at, 17) || code == 0 {
            break;
        }
        // The winch.
        let pickup = code == 0x2a;
        let figures = at + 4;
        match (rom.u8(at + 2), rom.u8(at + 3)) {
            (6 | 10, _) => {}
            (_, 0x1a) => {
                let mission = Some((rom.u8(figures), i32::from(rom.u8(figures + 1) as u8 as i8)));
                out.push(Effect { pickup, mission, ends: Vec::new() });
            }
            (_, 0x26) if row > 0 && rom.u16(figures) != 0 => out.push(Effect { pickup, mission: None, ends: zone_squares(rom, figures + 4) }),
            _ => {}
        }
        at += 2 + rom.u8(at + 1);
    }
    out
}

fn crafts(rom: &[u8]) -> Vec<Craft> {
    let mut out = Vec::new();
    for at in (0..8).map(|n| VEHICLES + n * VEHICLE_SIZE) {
        let kind = rom.address(at);
        if !in_rom(rom, kind, 0x36) {
            break;
        }
        let code = rom.u8(kind + 0xc);
        out.push(Craft {
            code,
            name: VEHICLE_NAMES.iter().find(|v| v.0 == code).map_or("Vehicle", |v| v.1).into(),
            armour: rom.u16(kind + 4),
            seats: rom.u8(at + 8),
            guns: guns_of(rom, kind, properly),
            // Its rounds are never taken off ($3BFDA) and it burns no fuel ($3BFC4).
            free: code == JET,
        });
    }
    out
}

fn copilots(rom: &[u8]) -> Vec<CopilotStats> {
    let one = |i: i32| {
        let at = rom.address(COPILOTS + i * 4);
        let words = if in_rom(rom, at, 4) { text(rom, at + 3, 40) } else { String::new() };
        CopilotStats {
            name: words.split(':').next().unwrap_or("").into(),
            reach: 200 + rom.s16(0x7e6d6 + i * 2),
            winch: 0x17 + rom.s16(0x7e6e0 + i * 2),
            rate: Some(1 << (rom.u16(0x7e6ea + i * 2) & 15)),
            missing: false,
            chosen: false,
        }
    };
    (0..5).map(one).collect()
}

/// Each letter of a code is moved on by those before it, and the last is a sum of the rest. The first holds the campaign.
fn code_of(rom: &[u8], letters: &str) -> i32 {
    if letters.len() != 11 {
        return 0;
    }
    let (plain, moved) = (text(rom, LETTERS, 25), text(rom, SHIFTED, 25));
    let mut out = Vec::new();
    let mut sum = 0;
    for c in letters.chars() {
        let Some(n) = moved.find(c) else { return 0 };
        let was = (n as i32 - sum - 1).rem_euclid(25);
        out.push(was);
        sum += was + 1;
    }
    let total: i32 = out[..10].iter().map(|&n| plain.as_bytes().get(n as usize).map_or(0, |&b| i32::from(b) - 65)).sum();
    if total % 25 == out[10] && out[0] < 9 { out[0] + 1 } else { 0 }
}

pub static TACTICS: TacticsFacts = TacticsFacts {
    weapons: [0x34, 0x38, 0x3c],
    gun_names: None,
    free_at: Some(0x14),
    clock: 0x1288,
    burns: Some((0x104a, 0x20)),
    speed: 3.0,
    zone_maps: [0x2848, 0x284c],
    zone_row: 0x2850,
    losses: 0xe6bbc,
    losses_left: 0x110e,
    near_by: 400.0,
    // $44AF2.
    far: |dx, dy| dx.max(dy) + dx.min(dy) / 2.0,
    class_name,
    kind_names: &[],
    own_names: &[],
    zones_first: true,
    properly,
    thing_effects: |rom, ram, t, row| if t.flags & 0x8000 != 0 && !t.taken { effects(rom, ram.address(t.at) + 0x1a, row) } else { Vec::new() },
    structure_effects: |rom, ram, s, row| {
        if ram.u8(s.at + 0x19) & 0x80 != 0 { effects(rom, ram.address(s.at + 0xc) + 0x22, row) } else { Vec::new() }
    },
    is_fuel: |t| t.pickup == 1,
    is_landing: |t| matches!(t.pickup, 6 | 7 | 15),
    mend: 0x13a2,
    copilots,
    crew: 0x1098,
    crafts,
    craft_at: Some(0x12e2),
    code_at: 0x1088,
    code_length: 11,
    code_of,
};
