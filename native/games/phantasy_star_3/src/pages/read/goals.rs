// SPDX-License-Identifier: GPL-3.0-only
//! What the story wants next, by its flags and the chests opened.

use crate::pages::tables::{AERO, PENDANT, STEPS};
use crate::ram::*;
use shared::Bytes;

/// Chests, by number.
const SAPPHIRE: i32 = 0x03;
const AQUA: i32 = 0x2e;
const SUB: i32 = 0x3a;
const LYLES_GIFT: i32 = 0x55;
const TEAR: i32 = 0x56;
const CLAW: i32 = 0x58;
const SHOT: i32 = 0x5a;
/// Bit 3: Nial is asked whom he will marry.
const NIAL_ASKED: i32 = 0xd007;

const SHUTTLE: &str = "Use the palace northwest of Mystoke to reach Elysium, then take Aerone's shuttle to Dahlia.";

pub fn goal(ram: &[u8]) -> Option<&'static str> {
    let (generation, scene) = (ram.u16(GENERATION), ram.u16(SCENE));
    let flag = |n: i32| event(ram, n);
    let chest = |n: i32| opened(ram, n);
    match generation {
        3..=6 => return third(ram, generation, scene),
        0 if flag(0x0c) && !chest(SAPPHIRE) && !flag(0x0e) => return Some("Open Lyle's chest in the Island Cave for the Sapphire."),
        1 if chest(LYLES_GIFT) && !chest(TEAR) => return Some("Take the Dragon's Tear from Lyle's chest in Wren's cave."),
        1 if chest(TEAR) && !flag(0x25) && !flag(0x28) => {
            return Some("Use the Dragon's Tear to reach Draconia. Visit Lensol, then speak to the rescuer in Endora to open the castle.")
        }
        2 if ram.u8(NIAL_ASKED) & 8 != 0 => return Some("Choose Laya to follow Adan or Alair to follow Aron."),
        2 if !flag(0x51) => {
            if !flag(0x4e) && flag(0x49) {
                return Some("Leave through South Divisia and meet Ryan in the rebel cave to the west.");
            }
            if chest(PENDANT) {
                return Some(SHUTTLE);
            }
            if let Some(step) = to_laya(ram, scene) {
                return Some(step);
            }
        }
        _ => {}
    }
    STEPS.get(generation)?.iter().find(|(of, _)| of.is_none_or(flag)).map(|step| step.1)
}

/// The way to Laya and her Pendant.
fn to_laya(ram: &[u8], scene: i32) -> Option<&'static str> {
    if opened(ram, PENDANT) {
        None
    } else if event(ram, 0x4f) {
        Some("Use Laya's Mystery Star in the southwest cave to Frigidia. Find her Pendant in Mystoke castle.")
    } else if opened(ram, SUB) {
        Some("Take the passage south of Ilan to Aridia. Follow the river southeast of Hazatak and dive into the whirlpool to awaken Laya.")
    } else if scene == 0x246 || event(ram, 0x4e) {
        Some("Collect Wren's Sub Parts from the chest in the rebel cave.")
    } else {
        None
    }
}

/// The third generation. Sean and Crys follow Ayn, Adan and Aron follow Nial. The latter two inherit his travel gear. Aron
/// starts with Kara but has to recruit Laya again.
fn third(ram: &[u8], generation: i32, scene: i32) -> Option<&'static str> {
    let flag = |n: i32| event(ram, n);
    let chest = |n: i32| opened(ram, n);
    let with_sword = || {
        if !chest(CLAW) {
            return if flag(0xe4) { "Pick up Miun's Claw north of Hazatak." } else { "Show Orakio's Sword to Miun north of Hazatak in Aridia." };
        }
        if chest(SHOT) {
            "Bring all five legendary weapons to the elders on the west side of Sage Isle to learn the word of power."
        } else if flag(0xe5) {
            "Pick up Siren's Shot on Sage Isle."
        } else {
            "Sail east from Rysel to Sage Isle and find Siren in the east of the cave."
        }
    };
    let late = [
        (0xea, "Defeat Dark Force to finish the journey."),
        (0xe8, "Enter LaShute's dungeon and open the chest on the east wall to face Dark Force."),
        (0xe7, "Equip the Nei weapons and fly east to Terminus. Defeat Rulakir at the back of LaShute."),
        (0xe6, "Return to Skyhaven's elders to turn the five legendary weapons into Nei weapons."),
    ];
    if let Some((_, step)) = late.into_iter().find(|(of, _)| flag(*of)) {
        return Some(step);
    }
    if flag(0xe3) {
        return Some(with_sword());
    }
    if chest(AQUA) {
        return Some("Sail from Landen's dock and dive into the sunken palace near Yaata for Orakio's Sword.");
    }
    if generation == 6 {
        if !flag(0xc0) && !flag(0xc1) {
            return None;
        }
        if !chest(AERO) {
            return Some("Aron and Kara can find Wren's Aero Parts in Dahlia's dungeon before leaving.");
        }
        if !flag(0x4f) {
            return Some("Return to Aridia and dive into the whirlpool southeast of Hazatak to recruit Laya again.");
        }
    } else if !flag(0x88) && !flag(0xa8) {
        return to_kara(ram, generation, scene);
    }
    Some(if chest(AERO) {
        "Fly to Skyhaven in Frigidia. Speak to the elders and collect Wren's Aqua Parts from the dungeon."
    } else {
        "Take Wren's Aero Parts from Dahlia's dungeon."
    })
}

/// Sean, Crys and Adan until Kara joins.
fn to_kara(ram: &[u8], generation: i32, scene: i32) -> Option<&'static str> {
    let flag = |n: i32| event(ram, n);
    if matches!(scene, 0x26e | 0x272) {
        return Some("Speak to Lune, Alair and Kara on Dahlia to recruit Kara.");
    }
    if generation == 5 {
        return if flag(0xa1) {
            Some("Take Adan and Gwyn through Elysium to Aerone. Ride the shuttle to Dahlia to meet Lune and Kara.")
        } else {
            flag(0xa0).then_some("Ask Nial and Laya in Landen castle about the earthquake.")
        };
    }
    if let Some(step) = to_laya(ram, scene) {
        return Some(step);
    }
    if opened(ram, PENDANT) {
        return Some(SHUTTLE);
    }
    match (generation, scene) {
        (_, 0x244 | 0x262 | 0x27a) => Some("Cross Divisia's dungeon to South Divisia and go west to the rebel cave for Wren's Sub Parts."),
        (3, 0x1a8) => Some("Ask Sari about Satera, then go southwest from Landen to the cave leading to Elysium."),
        (3, _) if flag(0x62) || flag(0x61) => {
            Some("Go northwest across Aridia to Landen. Visit Sari, then take the southwest cave to Elysium and go south to North Divisia.")
        }
        (3, _) => flag(0x60).then_some("Escape Azura on the shuttle with Wren and Mieu."),
        _ => (flag(0x80) || flag(0x81))
            .then_some("Investigate the attacks on Landen. Take the southwest cave to Elysium and cross Divisia to the rebel cave."),
    }
}
