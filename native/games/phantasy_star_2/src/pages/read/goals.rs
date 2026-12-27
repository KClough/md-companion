// SPDX-License-Identifier: GPL-3.0-only
//! What the story wants next, what opens a door, and whom it brings to the house: told by the event bytes, the towns seen,
//! the things carried and the map (`ps2.asm` of jon13doe/SEGA_ps2_disasm; the route from Gaira on after
//! fantasyanime.com/phantasystar2/walkthrough).

use mdpages::say;
use super::maze::{Aim, Place};
use crate::pages::tables::{DAMS, FRIENDS, NEI, STEPS};
use crate::ram::*;
use shared::Bytes;

/// $C700 and a town's map number: holds that number once the town was visited.
const ARIMA_SEEN: i32 = 0xc705;
pub const AUKBA_SEEN: i32 = 0xc70a;
/// The North Bridge scene with Darum ends with this set (ROM $EAB0).
const DARUM_DONE: i32 = 0xc715;
/// Set with the Jet Scooter at Roron.
pub const SCOOTER: i32 = 0xc716;
/// Bit 0: the Key Tube put in the bridge south of the lab.
const BRIDGE_OPEN: i32 = 0xc72b;
/// Musik played in the Dam Control Tower.
const MUSIK_PLAYED: i32 = 0xc734;
/// The Commander's talk after Climatrol (ROM $CA58).
const DAM_MISSION: i32 = 0xc736;
pub const CLIMATROL_DONE: i32 = 0xc737;

/// Things, by number.
const KEY_TUBE: i32 = 0x03;
const GUM: i32 = 0x04;
const LETTER: i32 = 0x09;
const RECORDER: i32 = 0x0a;
const LEAF: i32 = 0x0b;
const PRISM: i32 = 0x0d;
const NEI_SWORD: i32 = 0x6c;
const TEIM: i32 = 0x7c;

/// The next step; None where the bytes cannot tell it.
pub fn goal(ram: &[u8]) -> Option<String> {
    let set = |at: i32| ram.u8(at) != 0;
    let map = ram.u16(MAP);
    if let Some(late) = late_goal(ram) {
        return Some(late);
    }
    if set(MUSIK_PLAYED) {
        let shut: Vec<&str> = DAMS.iter().filter(|(at, _)| ram.u8(*at) & 1 == 0).map(|(_, name)| *name).collect();
        let words = format!("Open the dams: put each card in its dam's console ({} still shut).", shut.join(", "));
        return (!shut.is_empty()).then_some(words);
    }
    let words = if set(DAM_MISSION) {
        "Learn Musik from Ustvestia, outside Oputa, and play it in the Dam Control Tower across the river from Piata to free the dam cards."
    } else if set(CLIMATROL_DONE) {
        "Go back to the Commander in Paseo's Central Tower."
    } else if map == 0x13 {
        "Follow the underwater passage into Climatrol."
    } else if (0x36..=0x3d).contains(&map) {
        "Climb to the top of Climatrol and confront Neifirst."
    } else if set(SCOOTER) {
        if has(ram, GUM) {
            "Chew the Maruera Gum at the discoloured water south of Uzo and go down into Climatrol."
        } else if has(ram, LEAF) {
            "Take the Maruera Leaf to the inventor in Kueri."
        } else {
            "The inventor in Kueri wants a Maruera Leaf from the tree on Uzo island, east of Piata."
        }
    } else if ram.u8(BRIDGE_OPEN) & 1 != 0 {
        "Cross to Zema; the Jet Scooter is at Roron, the dump south-east of Zema."
    } else if has(ram, KEY_TUBE) {
        "Put the Key Tube in the bridge south of the Biosystems Lab and cross to Zema."
    } else if has(ram, RECORDER) {
        "Take the Recorder to the Commander in Paseo's Central Tower."
    } else if set(DARUM_DONE) {
        "Get the Recorder from the basement of the Biosystems Lab, just south of Oputa (Dynamite opens its door)."
    } else if has(ram, TEIM) {
        "Take Teim to her father Darum at the North Bridge."
    } else if has(ram, LETTER) {
        "Free Darum's daughter Teim from Nido Tower, past the bridge south of Shure (Dynamite opens its door)."
    } else if set(ARIMA_SEEN) {
        "Search Shure, the thieves' tower north-east of Arima."
    } else {
        "Go to Arima, the town the thieves raided."
    };
    Some(words.into())
}

/// The steps from Gaira on.
fn late_goal(ram: &[u8]) -> Option<String> {
    let set = |at: i32| ram.u8(at) != 0;
    let map = ram.u16(MAP);
    let words = match map {
        // Noah. $C745 is tested before the trap chest is made.
        0x63 | 0x64 if set(0xc747) => "Continue past Mother Brain to the Earthmen beyond her.",
        0x63 | 0x64 if set(0xc745) => "Go north past the chest site, then east and upstairs. Face Mother Brain and refuse to turn back.",
        0x63 | 0x64 => "Climb through Noah and open the chest blocking the way north. Defeat Dark Force.",
        0x41 | 0x42 if set(0xc73e) => "Follow the passage south and east, then turn north and check Gaira's control panel.",
        0x41 | 0x42 => "Cross Gaira's damage zones going north, then head east and south to reach the control panel.",
        // Both chests of the mansion start closed off, with their bytes set. Lutz clears a byte to make its chest
        // appear, and opening the chest sets it again (ROM $CF0A and $CF58).
        _ if has(ram, NEI_SWORD) => "Equip the Nei Sword on Rolf and ask Lutz to send you to Noah.",
        _ if set(0xc744) && !set(0xc78f) => "Take the Nei Sword from the chest upstairs in Esper Mansion.",
        _ if set(0xc744) => "Bring the Nei Sword back to Lutz.",
        _ if has(ram, PRISM) => {
            let missing: Vec<&str> = NEI.iter().filter(|&&(_, a, b)| !has(ram, a) || !has(ram, b)).map(|n| n.0).collect();
            if !missing.is_empty() {
                return Some(format!("Carry both Nei pieces from each dungeon. Still needed: {}.", missing.join(", ")));
            }
            "Bring all eight Nei pieces to Lutz in Esper Mansion."
        }
        _ if set(0xc743) && !set(0xc78e) => "Open the chest upstairs in Esper Mansion for the Aeroprism.",
        _ if ram.u8(0xc743) >= 2 => "Bring the Aeroprism along to reveal the four dungeons on Dezolis.",
        0x10 | 0x11 => "Go downstairs in Esper Mansion and speak to Lutz.",
        0x14..=0x16 => "Cross the Crevice by the northern route to Esper Mansion. Keep Rolf alive.",
        0x0a => "Go southwest from Aukba through the Crevice to Esper Mansion.",
        _ if ram.u8(AUKBA_SEEN) == 0x0a => "Go southwest from Aukba through the Crevice to Esper Mansion.",
        0x01..=0x03 | 0x0b | 0x0c => "Travel from Skure to Aukba on Dezolis.",
        _ if ram.u16(PLANET) == 1 => "Travel from Skure to Aukba on Dezolis.",
        _ if set(0xc73f) => "Take the spaceship on the roof of Paseo's Central Tower to Skure on Dezolis.",
        // The check at $81E6 reads both bytes of every dam before the fight with the Army Eyes.
        _ if DAMS.iter().all(|(at, _)| ram.u16(at - 1) == 0x0101) => "Survive the Army Eyes until they capture the party and take you to Gaira.",
        _ => return None,
    };
    Some(words.into())
}

/// What opens a locked door, by the number of its event (ROM $9C30 to $9D3A).
pub fn door_needs(event: i32) -> &'static str {
    match event {
        0x18..=0x1a => "DYNAMITE",
        0x1b => "KEY TUBE",
        0x1c => "GREEN CARD",
        0x1e => "BLUE CARD",
        0x20 => "YELLOWCARD",
        0x22 => "RED CARD",
        0x24 => "MUSIK",
        _ => "",
    }
}

/// Where the story sends the party in the dungeon with these floors; None when nothing is left there.
pub fn story_aim(ram: &[u8], maps: &[i32]) -> Option<Aim> {
    // Map 3 is the land of Dezolis, over which some ways lead.
    let first = maps.iter().copied().filter(|&m| m != 3).min()?;
    let next = STEPS.get(first)?.iter().find(|s| !(s.done)(ram))?;
    let [map, x, y] = next.at;
    Some(Aim { what: next.what.into(), at: Place { map, x, y } })
}

#[derive(Clone, Debug, PartialEq)]
pub struct Friend {
    pub name: String,
    pub level: i32,
    /// "with you", "waits at your house", "at your house", or what brings them there.
    pub state: &'static str,
    pub waits: bool,
    pub gear: String,
    pub note: &'static str,
}
say::fields!(Friend { name, level, state, waits, gear, note });

/// The last member the story has brought to the house, and the last one met.
const COME: i32 = 0xc606;
const MET: i32 = 0xc604;

/// Whom the story brings and when, and what each has on: their records are filled from the start.
pub fn friends(ram: &[u8], item: impl Fn(i32) -> String) -> Vec<Friend> {
    let party = members(ram);
    let (met, come) = (ram.u16(MET), ram.u16(COME));
    let friend = |&(id, when, note): &(i32, &'static str, &'static str)| {
        let at = RECORDS + id * RECORD_BYTES;
        let waits = id == met + 1 && id <= come;
        let mut gear: Vec<String> = Vec::new();
        for worn in (0..5).map(|i| ram.u8(at + WORN + i) & 0x7f).filter(|&id| id != 0).map(&item) {
            if !gear.contains(&worn) {
                gear.push(worn);
            }
        }
        let state = if party.contains(&at) {
            "with you"
        } else if id <= met {
            "at your house"
        } else if id > come {
            when
        } else if waits {
            "waits at your house"
        } else {
            "comes next"
        };
        Friend { name: member_name(ram, at), level: ram.u16(at + LEVEL), state, waits, gear: gear.join(", "), note }
    };
    FRIENDS.iter().map(friend).collect()
}
