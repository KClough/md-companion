// SPDX-License-Identifier: GPL-3.0-only
//! Desert Strike's facts for `tactics`. In its code:
//!
//! - A hit takes the damage off at $A70C, off a building at $A57E. While an enemy stands in a danger zone ($D76E) its shots
//!   of 20 or more take double ($A6D2) and come twice as fast ($D54E), and the player's take a quarter off anything armed
//!   ($A6EE).
//! - A placement names its zones by a word (a thing's at +$22, a building's at +$1C): a place in the level header's list at
//!   +$5E, plus 14. Once it is destroyed they are taken off the maps ($974A).
//! - A placement's +$16 is twice the mission it counts for when destroyed ($D3C0, $D436), or minus that when the winch
//!   takes it ($DB2E); +$17 is how much.
//! - Fuel is taken at $688C. The co-pilots' words are at $374, added to the square of the reach, and at $37E, to that of the
//!   winch's. The code is made at $3992 and read at $3A58.

use crate::level::in_rom;
use crate::objects::text;
use crate::tactics::{guns_of, zone_squares, CopilotStats, Craft, Effect, TacticsFacts};
use shared::Bytes;

const GUNS: [&str; 3] = ["Guns", "Hydras", "Hellfires"];
/// The records whose byte at +$F says it is landed at: the landing zone, the trap door, the bunker, the oil tanks.
const LANDINGS: [i32; 4] = [0x94df6, 0x94ebc, 0x94f82, 0x94fc4];
/// The helicopter's own record.
const HELICOPTER: i32 = 0x92762;
/// The names of the classes, a long each to a byte of colour, a column and a row, and the name.
const CLASS_NAMES: i32 = 0x2bc3e;
/// Those that read better in full.
const NAMES: &[(i32, &str)] = &[
    (1, "Enemy gun"),
    (2, "Airport building"),
    (7, "Enemy building"),
    (8, "Enemy commander"),
    (10, "Enemy aircraft"),
    (11, "Enemy weapon"),
    (12, "Civilian building"),
    (14, "Chemical plant"),
    (15, "Biochemist"),
    (17, "Command center"),
    (19, "your co-pilot"),
    (20, "C-130 transport"),
    (23, "Garbage truck"),
    (30, "Landing zone"),
    (31, "Landing zone"),
    (32, "Missing co-pilot"),
    (33, "ICBM missile"),
    (41, "Radar site"),
    (48, "Missile silo"),
    (51, "The Madman"),
    (60, "Madman's yacht"),
];
/// Classes that stand for someone else in one campaign, as its own words for losing them say: campaign from 0, class.
const STANDS_FOR: &[((i32, i32), &str)] = &[((2, 36), "Pilot"), ((2, 38), "UN inspector"), ((3, 36), "Commandos"), ((3, 38), "Hostage")];
/// The letters of a code in the order of their numbers.
const CODE_LETTERS: i32 = 0x3976;

fn class_name(rom: &[u8], class: i32, campaign: i32) -> String {
    let other = STANDS_FOR.iter().find(|s| s.0 == (campaign, class)).map(|s| s.1);
    if let Some(name) = other.or(NAMES.iter().find(|n| n.0 == class).map(|n| n.1)) {
        return name.into();
    }
    let at = if (1..61).contains(&class) { rom.address(CLASS_NAMES + class * 4) } else { 0 };
    if in_rom(rom, at, 4) { properly(&text(rom, at + 3, 40)) } else { String::new() }
}

/// Only the first word begins with a capital.
fn properly(name: &str) -> String {
    let is_name = |word: &str| word.len() > 1 && word.as_bytes()[0].is_ascii_uppercase() && word.as_bytes()[1].is_ascii_lowercase();
    match name.split_once(' ') {
        Some((first, rest)) if is_name(first) && first[1..].bytes().all(|b| b.is_ascii_lowercase()) && is_name(rest) => {
            name[..1].to_string() + &name[1..].to_ascii_lowercase()
        }
        _ if name.eq_ignore_ascii_case("MIA's") => "MIAs".into(),
        _ => name.into(),
    }
}

/// A true code's letters sum to a multiple of 26. The first and the sixth hold the campaign and the last figure of the
/// score, those between the score's four figures, moved on by four for each campaign.
pub fn code_of(rom: &[u8], letters: &str) -> i32 {
    if letters.len() != 7 || !letters.bytes().all(|b| b.is_ascii_uppercase()) {
        return 0;
    }
    let order = text(rom, CODE_LETTERS, 26);
    let at: Vec<i32> = letters.chars().map(|c| order.find(c).map_or(-1, |n| n as i32)).collect();
    let sum: i32 = letters.bytes().map(|b| i32::from(b - b'A')).sum();
    let word = (at[0] - at[5]) / 2;
    if sum % 26 != 0 || (at[0] - at[5]) % 2 != 0 || !(1..=3).contains(&word) {
        return 0;
    }
    let figures: Vec<i32> = at[1..5].iter().map(|n| n - (word - 1) * 4).collect();
    if figures.iter().any(|n| !(0..=9).contains(n)) || figures[3] * 2 != at[0] + at[5] - 8 {
        return 0;
    }
    if figures.iter().fold(0, |all, n| all * 10 + n) < word * 2000 { word + 1 } else { 0 }
}

/// What a placement does, with the word that names its danger zones at `zone`.
fn effects(rom: &[u8], ram: &[u8], placement: i32, zone: i32, row: i32) -> Vec<Effect> {
    let mut out = Vec::new();
    let signed = |at: i32| crate::pause::signed(rom, at);
    let mission = signed(placement + 0x16);
    if mission != 0 {
        let number = if mission % 2 == 0 { mission.abs() / 2 } else { -1 };
        out.push(Effect { pickup: mission < 0, mission: Some((number, signed(placement + 0x17))), ends: Vec::new() });
    }
    let from = rom.u16(placement + zone);
    let header = ram.address(crate::desert::STRIKE.pause.score.header);
    if from != 0 && row > 0 && in_rom(rom, header, 0x62) {
        let first = rom.address(header + 0x5e) + from - 14;
        let mut ends = Vec::new();
        for at in (0..16).map(|n| first + n * 14).take_while(|&at| in_rom(rom, at, 14)) {
            ends.extend(zone_squares(rom, at + 2));
            if rom.u8(at) & 0x80 == 0 {
                break;
            }
        }
        out.push(Effect { ends, ..Effect::default() });
    }
    out
}

fn copilots(rom: &[u8]) -> Vec<CopilotStats> {
    let root = |square: i32| f64::from(square).sqrt().round() as i32;
    let one = |i: i32| CopilotStats {
        name: text(rom, rom.address(0xef4 + i * 4) + 3, 40),
        reach: root(15000 + rom.s16(0x374 + i * 2)),
        winch: root(0x200 + rom.s16(0x37e + i * 2)),
        rate: None,
        missing: false,
        chosen: false,
    };
    (0..5).map(one).collect()
}

/// The winch lets six on board at most ($DEAC); the full armour is set at $49CE.
fn crafts(rom: &[u8]) -> Vec<Craft> {
    let mut guns = guns_of(rom, HELICOPTER, |name| name.into());
    guns.iter_mut().zip(GUNS).for_each(|(gun, name)| gun.name = name.into());
    vec![Craft { code: 0, name: "Helicopter".into(), armour: rom.u16(0x49d0), seats: 6, guns, free: false }]
}

pub static TACTICS: TacticsFacts = TacticsFacts {
    weapons: [0x3a, 0x3e, 0x42],
    gun_names: Some(GUNS),
    free_at: None,
    clock: 0x19f0,
    burns: None,
    speed: 2.2,
    zone_maps: [0x24c6, 0x24ca],
    zone_row: 0x24ce,
    losses: 0x2d6ac,
    losses_left: 0x10f6,
    // They fire from 122 at most.
    near_by: 200.0,
    // Its square is what $D468 gives.
    far: |dx, dy| (dx / 2.0).hypot(dy),
    class_name,
    // As the Mission page names them.
    kind_names: &[(2, "Aphid SAM"), (3, "Speedboat"), (4, "Helicopter")],
    own_names: &[
        (0x956ce, "Scud launcher"),
        (0x94f82, "the bunker with your co-pilot"),
        (0x94fc4, "the oil tanks with the commandos"),
        (0x59c02, "Oil pipe"),
    ],
    // Its first briefing says to take them in order, and the oil fields are under attack from the start.
    zones_first: false,
    properly,
    thing_effects: |rom, ram, t, row| {
        // The byte that says what ended it.
        if ram.u8(t.at + 0x26) != 0 {
            return Vec::new();
        }
        let mut out = effects(rom, ram, ram.address(t.at), 0x22, row);
        // Each commando landed at the oil tanks counts ($DB40); their briefing says a team of six.
        if rom.u8(t.record + 0xf) == 0x4b {
            out.iter_mut().filter_map(|e| e.mission.as_mut()).for_each(|mission| mission.1 = 6);
        }
        out
    },
    structure_effects: |rom, ram, s, row| effects(rom, ram, ram.address(s.at + 0x10), 0x1c, row),
    is_fuel: |t| t.kind == 0x0c,
    // $E144: where people are set down.
    is_landing: |t| LANDINGS.contains(&t.record),
    mend: 0x1b14,
    copilots,
    crew: 0x107e,
    crafts,
    craft_at: None,
    code_at: 0x1074,
    code_length: 7,
    code_of,
};
