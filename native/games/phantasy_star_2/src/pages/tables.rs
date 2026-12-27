// SPDX-License-Identifier: GPL-3.0-only
//! Names, sentences and lists. Map and item names are those of a public disassembly (jon13doe/SEGA_ps2_disasm), the steps
//! of the story those of its event bytes; the descriptions are our own words.

use crate::ram::{chest, event, has};
use crate::pages::read::goals::{AUKBA_SEEN, CLIMATROL_DONE, SCOOTER};
use shared::facts::Table;
use shared::Bytes;

/// Map numbers that are the field or a town, so the panel stays blank there.
pub static NOT_A_DUNGEON: &[i32] = &[0x00, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x12, 0x41, 0x42];

/// The names are the public disassembly's (MapID_* in ps2.constants.asm), the ground floor counted
/// as 1F as the Map tab always has. Guaron's upper floors are in the order its stairs join them.
pub static TOWNS: Table<i32, &str> = Table(&[
    (0x00, "Motavia"),
    (0x03, "Dezolis"),
    (0x04, "Paseo"),
    (0x05, "Arima"),
    (0x06, "Oputa"),
    (0x07, "Zema"),
    (0x08, "Kueri"),
    (0x09, "Piata"),
    (0x0a, "Aukba"),
    (0x0b, "Zosa"),
    (0x0c, "Ryuon"),
]);

pub struct Dungeon {
    pub name: &'static str,
    /// Each floor's map number and its short name.
    pub floors: &'static [(i32, &'static str)],
}

pub static DUNGEONS: &[Dungeon] = &[
    Dungeon { name: "Skure", floors: &[(0x01, "B2"), (0x02, "B1")] },
    Dungeon { name: "Tube", floors: &[(0x0d, "")] },
    Dungeon { name: "Bridge", floors: &[(0x0e, "")] },
    Dungeon { name: "Tube", floors: &[(0x0f, "")] },
    Dungeon { name: "Tube", floors: &[(0x40, "")] },
    Dungeon { name: "Esper", floors: &[(0x10, "B1"), (0x11, "1F")] },
    Dungeon { name: "Uzo", floors: &[(0x12, "")] },
    Dungeon { name: "Sea way", floors: &[(0x13, "")] },
    Dungeon { name: "Crevice", floors: &[(0x14, "B2"), (0x15, "B1"), (0x16, "1F")] },
    Dungeon { name: "Shure", floors: &[(0x17, "1F"), (24, "2F"), (25, "3F"), (26, "4F")] },
    Dungeon { name: "Nido", floors: &[(0x1b, "1F"), (28, "2F"), (29, "3F")] },
    Dungeon {
        name: "Roron",
        floors: &[(0x1e, "B5"), (0x1f, "B4"), (0x20, "B3"), (0x21, "B2"), (0x22, "B1"), (0x23, "1F")],
    },
    Dungeon { name: "Yellow Dam", floors: &[(0x24, "1F"), (37, "2F"), (38, "3F"), (39, "4F")] },
    Dungeon { name: "Red Dam", floors: &[(0x28, "1F"), (41, "2F"), (42, "3F")] },
    Dungeon { name: "Blue Dam", floors: &[(0x2b, "1F"), (44, "2F"), (45, "3F"), (46, "4F"), (47, "5F")] },
    Dungeon { name: "Green Dam", floors: &[(0x30, "1F"), (49, "2F")] },
    Dungeon { name: "Biolab", floors: &[(0x32, "B1"), (0x33, "1F"), (52, "2F"), (53, "3F")] },
    Dungeon {
        name: "Climatrol",
        floors: &[(0x36, "1F"), (55, "2F"), (56, "3F"), (57, "4F"), (58, "5F"), (59, "6F"), (60, "7F"), (61, "8F")],
    },
    Dungeon { name: "Tower", floors: &[(0x3e, "1F"), (63, "2F")] },
    Dungeon { name: "Gaira", floors: &[(0x41, "")] },
    Dungeon { name: "Naval", floors: &[(0x43, "1F"), (68, "2F"), (69, "3F"), (70, "4F"), (71, "5F")] },
    Dungeon { name: "Menobe", floors: &[(0x48, "1F"), (73, "2F"), (74, "3F"), (75, "4F")] },
    Dungeon {
        name: "Ikuto",
        floors: &[(0x4c, "B6"), (0x4d, "B5"), (0x4e, "B4"), (0x4f, "B3"), (0x50, "B2"), (0x51, "B1"), (0x52, "1F")],
    },
    Dungeon {
        name: "Guaron",
        floors: &[
            (0x53, "1F"),
            (0x54, "2F"),
            (0x55, "3F"),
            (0x58, "4F"),
            (0x56, "5F"),
            (0x59, "6F"),
            (0x57, "7F"),
            (0x5a, "8F"),
            (0x5b, "9F"),
            (0x5c, "10F"),
            (0x5f, "11F"),
            (0x5d, "12F"),
            (0x60, "13F"),
            (0x5e, "14F"),
            (0x61, "15F"),
            (0x62, "16F"),
        ],
    },
    Dungeon { name: "Noah", floors: &[(0x63, "1F"), (100, "2F")] },
];

/// Dungeons in the order the story comes to them, by their first floor.
pub static IN_ORDER: &[i32] = &[
    0x17, 0x1b, 0x32, 0x1e, 0x36, 0x3e, 0x28, 0x24, 0x2b, 0x30, 0x01, 0x14, 0x43, 0x48, 0x4c, 0x53, 0x63,
];

/// What the shops hold cheaply is not worth a walk back.
pub static CHEAP: &[i32] = &[0x0e, 0x0f, 0x10, 0x11, 0x12, 0x14];

pub const LETTERS: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZabdefghijkmnpqrtyz23456789";

/// Kinds that stay in the way: the bodies in Shure, Teim, Lutz and his chair, Neifirst, and what holds a place shut unseen (consoles, the piano).
pub static STANDS: &[i32] = &[0x2a, 0x2f, 0x31, 0x32, 0x33, 0x37, 0x38];

/// What a technique does, by its number.
pub static ART_EFFECTS: &[&str] = &[
    "",
    "Fire against one enemy.",
    "Stronger fire against one enemy.",
    "Strongest fire against one enemy.",
    "Wind against one enemy group.",
    "Stronger wind against one group.",
    "Strongest wind against one group.",
    "Gravity against all enemies.",
    "Stronger gravity against all enemies.",
    "Strongest gravity against all enemies.",
    "Light against one enemy.",
    "Stronger light against one enemy.",
    "Strongest light against one enemy.",
    "Raises the caster's attack power.",
    "Drains health from one enemy.",
    "Corrodes one group of robots.",
    "May destroy one robot.",
    "Blocks special attacks by one robot.",
    "Damages one robot.",
    "Heavy damage to one robot.",
    "Strongest attack on one robot.",
    "Damages all robots.",
    "Heavy damage to all robots.",
    "Strongest attack on all robots.",
    "Ages one bio-monster, causing damage.",
    "Ages all bio-monsters, causing damage.",
    "May kill one bio-monster.",
    "May kill a group of bio-monsters.",
    "Stops one bio-monster using special attacks.",
    "Disrupts one bio-monster's attacks.",
    "May paralyse one bio-monster.",
    "May frighten bio-monsters into fleeing.",
    "Disrupts attacks by a group of robots.",
    "May paralyse one robot.",
    "Raises one ally's defence.",
    "Raises the whole party's defence.",
    "Shields the party from enemy techniques.",
    "Raises one ally's agility.",
    "Raises the whole party's agility.",
    "Heals one ally by up to 20 HP.",
    "Heals one ally by up to 60 HP.",
    "Fully heals one ally.",
    "Heals up to 20 HP per ally.",
    "Heals up to 60 HP per ally.",
    "Fully heals the party.",
    "The caster dies to fully heal one ally.",
    "The caster dies to fully heal the party.",
    "Cures poison in one ally.",
    "Revives one fallen ally.",
    "Returns the party to town.",
    "Takes the party out of a dungeon.",
    "Plays music.",
    "Uses your companions' HP to attack all enemies.",
];

/// How far a technique reaches: one foe, its group or all, by the routine that carries it out ($1FF8 on).
pub static REACHES: Table<i32, &str> = Table(&[
    (1, "one"),
    (2, "one"),
    (3, "one"),
    (4, "group"),
    (5, "group"),
    (6, "group"),
    (7, "all"),
    (8, "all"),
    (9, "all"),
    (0x0a, "one"),
    (0x0b, "one"),
    (0x0c, "one"),
    (0x0e, "one"),
    (0x0f, "group"),
    (0x10, "one"),
    (0x12, "one"),
    (0x13, "one"),
    (0x14, "one"),
    (0x15, "all"),
    (0x16, "all"),
    (0x17, "all"),
    (0x18, "one"),
    (0x19, "all"),
    (0x1a, "one"),
    (0x1b, "group"),
    (0x34, "all"),
]);

/// By bits 5 and 6 of an enemy's second byte.
pub static FOE_KINDS: Table<i32, &str> = Table(&[(0x20, "Bio-monster"), (0x40, "Robot"), (0x60, "Bio and robot")]);

pub static WORN_SLOTS: &[&str] = &["Head", "Right hand", "Left hand", "Body", "Feet"];

pub static ITEM_KINDS: &[&str] = &["Item", "Headgear", "One-handed", "Two-handed", "Body armour", "Footwear"];

/// What each cure and pipe does: the routines from $9FC0 on ($9FFE and $A00A hold the amounts), pipes from $A200.
pub static TOOL_EFFECTS: Table<i32, &str> = Table(&[
    (0x0e, "Takes the party back to a town."),
    (0x0f, "Takes the party out of a dungeon."),
    (0x10, "Keeps foes away for a while."),
    (0x13, "Fills one member's HP."),
    (0x14, "Cures poison."),
    (0x15, "Fills everyone's HP."),
    (0x16, "Revives one member with full HP."),
]);

/// Events $1D, $1F, $21, $23, bit 0: a card in each dam's console (Green, Blue, Yellow, Red); each drains part of the flooded field (ROM `$9258`).
pub static DAMS: &[(i32, &str)] = &[(0xc733, "Red"), (0xc731, "Yellow"), (0xc72f, "Blue"), (0xc72d, "Green")];

/// ItemID_* from ps2.constants.asm. The treasure list in ps2.asm pairs the pieces
/// with their dungeons. Lutz checks the active party, including equipped items
/// (equipment check at $CF38, NeiEquipmentArray). The four dungeons can be visited in any order.
pub static NEI: &[(&str, i32, i32)] = &[
    ("Menobe", 0x27, 0x28),
    ("Guaron", 0x3d, 0x3e),
    ("Ikuto", 0x6d, 0x7a),
    ("Naval", 0x54, 0x55),
];

/// By member number: what raises $C606 to it, and what they are for.
pub static FRIENDS: &[(i32, &str, &str)] = &[
    (2, "after Arima", "Guns and heavy armour, no techniques."),
    (3, "after Oputa", "Heals the party."),
    (4, "after the RECORDER", "Techniques against bio-monsters."),
    (5, "after Zema", "Slashers: one blow strikes a whole group."),
    (6, "after Kueri", "Techniques against robots."),
    (7, "after Piata", "Steals now and then when a shop is left. Needs room in the bag."),
];

pub struct Step {
    pub what: &'static str,
    /// The map, and the place on it in cells of 16 pixels, from the game's own lists of what stands where.
    pub at: [i32; 3],
    pub done: fn(&[u8]) -> bool,
}

/// By a dungeon's first floor: what the story wants there, in order.
pub static STEPS: Table<i32, &[Step]> = Table(&[
    (0x17, &[
        Step { what: "SMALL KEY, LETTER", at: [0x1a, 0x15, 0x23], done: |ram| ram.u8(0xc721) >= 2 },
        Step { what: "DYNAMITE", at: [0x17, 0x11, 0x21], done: |ram| chest(ram, 0x12) },
        Step { what: "DYNAMITE", at: [0x17, 0x4b, 0x21], done: |ram| chest(ram, 0x13) },
    ]),
    (0x1b, &[
        Step { what: "Teim", at: [0x1d, 0x2f, 0x1f], done: |ram| event(ram, 0x17) },
    ]),
    (0x32, &[
        Step { what: "DYNAMITE", at: [0x35, 0x2f, 0x41], done: |ram| chest(ram, 0x3f) || event(ram, 0x1a) || event(ram, 0x12) },
        Step { what: "RECORDER", at: [0x32, 0x50, 0x14], done: |ram| event(ram, 0x12) },
    ]),
    (0x1e, &[
        Step { what: "Motavians", at: [0x1e, 0x0b, 0x39], done: |ram| ram.u8(SCOOTER) != 0 },
    ]),
    (0x13, &[
        Step { what: "Climatrol", at: [0x13, 0x04, 0x1d], done: |ram| ram.u8(CLIMATROL_DONE) != 0 },
    ]),
    (0x36, &[
        Step { what: "Neifirst", at: [0x3d, 0x30, 0x19], done: |ram| ram.u8(CLIMATROL_DONE) != 0 },
    ]),
    (0x3e, &[
        Step { what: "Musik door", at: [0x3f, 0x2f, 0x0f], done: |ram| event(ram, 0x24) },
        Step { what: "RED CARD", at: [0x3f, 0x35, 0x06], done: |ram| event(ram, 0x16) },
        Step { what: "YELLOWCARD", at: [0x3f, 0x31, 0x06], done: |ram| event(ram, 0x15) },
        Step { what: "BLUE CARD", at: [0x3f, 0x2d, 0x06], done: |ram| event(ram, 0x14) },
        Step { what: "GREEN CARD", at: [0x3f, 0x29, 0x06], done: |ram| event(ram, 0x13) },
    ]),
    (0x24, &[
        Step { what: "Console", at: [0x26, 0x33, 0x18], done: |ram| event(ram, 0x21) },
    ]),
    (0x28, &[
        Step { what: "Console", at: [0x2a, 0x2d, 0x14], done: |ram| event(ram, 0x23) },
    ]),
    (0x2b, &[
        Step { what: "Console", at: [0x2e, 0x15, 0x20], done: |ram| event(ram, 0x1f) },
    ]),
    (0x30, &[
        Step { what: "Console", at: [0x31, 0x71, 0x1c], done: |ram| event(ram, 0x1d) },
    ]),
    (0x41, &[
        Step { what: "Control panel", at: [0x41, 0x36, 0x1a], done: |ram| event(ram, 0x2f) },
    ]),
    (0x01, &[
        Step { what: "MOGIC CAP", at: [0x01, 0x27, 0x1b], done: |ram| chest(ram, 0x02) },
        Step { what: "Aukba", at: [0x03, 0x3e, 0x06], done: |ram| ram.u8(AUKBA_SEEN) != 0 },
    ]),
    (0x14, &[
        Step { what: "Esper Mansion", at: [0x03, 0x08, 0x34], done: |_| false },
    ]),
    (0x10, &[
        Step { what: "Lutz", at: [0x10, 0x0f, 0x08], done: |ram| ram.u8(0xc743) != 0 },
        Step { what: "PRISM", at: [0x11, 0x0d, 0x0f], done: |ram| ram.u8(0xc78e) != 0 },
        Step { what: "Lutz", at: [0x11, 0x11, 0x0f], done: |ram| ram.u8(0xc744) != 0 || NEI.iter().any(|&(_, a, b)| !has(ram, a) || !has(ram, b)) },
        Step { what: "NEISWORD", at: [0x11, 0x0d, 0x0f], done: |ram| ram.u8(0xc744) == 0 || ram.u8(0xc78f) != 0 },
    ]),
    (0x43, &[
        Step { what: "NEISHIELD", at: [0x44, 0x23, 0x0b], done: |ram| chest(ram, 0x47) },
        Step { what: "NEIEMEL", at: [0x44, 0x23, 0x23], done: |ram| chest(ram, 0x48) },
    ]),
    (0x48, &[
        Step { what: "NEICROWN", at: [0x48, 0x37, 0x25], done: |ram| chest(ram, 0x4e) },
        Step { what: "NEIMET", at: [0x4a, 0x29, 0x2f], done: |ram| chest(ram, 0x50) },
    ]),
    (0x4c, &[
        Step { what: "NEISHOT", at: [0x4d, 0x25, 0x0f], done: |ram| chest(ram, 0x53) },
        Step { what: "NEISLASHER", at: [0x4d, 0x53, 0x4d], done: |ram| chest(ram, 0x52) },
    ]),
    (0x53, &[
        Step { what: "NEICAPE", at: [0x5a, 0x0f, 0x15], done: |ram| chest(ram, 0x5b) },
        Step { what: "NEIARMOR", at: [0x62, 0x0f, 0x0f], done: |ram| chest(ram, 0x5d) },
    ]),
    (0x63, &[
        Step { what: "The chest in the way", at: [0x63, 0x21, 0x0d], done: |ram| ram.u8(0xc745) != 0 },
        Step { what: "Mother Brain", at: [0x64, 0x21, 0x1f], done: |ram| ram.u8(0xc747) != 0 },
    ]),
]);
