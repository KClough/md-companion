// SPDX-License-Identifier: GPL-3.0-only
//! Vectorman's memory and what its cartridge holds, for the US/Europe release.

use shared::facts::Table;

pub struct Weapon {
    pub name: &'static str,
    /// Hits each shot takes.
    pub harm: &'static str,
    pub rate: &'static str,
    pub reach: &'static str,
    /// Shots, or seconds, it comes with.
    pub lasts: &'static str,
    pub does: &'static str,
}

pub struct Form {
    pub id: i32,
    pub lasts: &'static str,
    pub name: &'static str,
    /// How to use it; the words between bars are buttons.
    pub r#use: &'static str,
    pub opens: &'static str,
}

pub struct GuardianFacts {
    pub name: &'static str,
    /// Hits it takes, by the level of play.
    pub full: [i32; 3],
    /// Where it keeps those left.
    pub at: i32,
    /// The code a hit runs when it does harm; and where that is a second one, where it is named.
    pub hit: &'static [i32],
    pub tip: &'static str,
    pub by: Option<i32>,
}

/// The day being played, 0 to 15; 255 outside one.
pub const DAY: i32 = 0xc47e;
/// The low word of the pointer to Vectorman, 0 when he is not there.
pub const PLAYER: i32 = 0xc476;
/// The low word of the pointer to the layer he walks on.
pub const GROUND: i32 = 0xbe5e;
/// The first of the things in the day, each with the place of the next at +4.
pub const THINGS: i32 = 0xc4f6;
/// The layouts begin here in the world ($205A).
pub const ORIGIN: i32 = 1024;
pub const BLOCK: i32 = 32;
pub static DAY_NAMES: &[&'static str] = &[
    "Terraport",
    "Metalhead",
    "Tidal Surge",
    "Absolute Zero",
    "Arctic Ridge",
    "Bamboo Mill",
    "Rock 'n' Roller",
    "Death Alley",
    "Hydroponic Lab",
    "Superstructure",
    "Stayin' Alive",
    "Nightscape",
    "Dark Ruins",
    "Underground Vault",
    "Worldlink Center",
    "Twist and Shout",
];
pub static CHECK: &[u8] = &[0x29, 0x7c, 0x00, 0x01, 0x22, 0x40, 0x08, 0xd2, 0x30, 0x38, 0xc4, 0x90];
/// How long each shape lasts, in sixtieths of a second.
pub static FORM_FRAMES: Table<i32, i32> = Table(&[(2, 600), (5, 400), (8, 600), (9, 800), (10, 450)]);
/// $61C1A shots at once, $61C20 how often a held button shoots, $69C36 how many; the shots' own code from $61ED4 to $63ABE.
pub static WEAPONS: &[Weapon] = &[
    Weapon {
        name: "Blaster",
        harm: "1",
        rate: "1 a press",
        reach: "Far",
        lasts: "Always",
        does: "Goes to the edge of the picture.",
    },
    Weapon {
        name: "Rapid fire",
        harm: "1",
        rate: "10, held",
        reach: "Near",
        lasts: "120 shots",
        does: "Falls after a third of the picture. Hold the button.",
    },
    Weapon {
        name: "Wave",
        harm: "1",
        rate: "1 a press",
        reach: "Middle",
        lasts: "64 shots",
        does: "Grows taller as it goes, and goes through walls.",
    },
    Weapon {
        name: "Bolo",
        harm: "15 a s",
        rate: "1 a press",
        reach: "Far",
        lasts: "64 shots",
        does: "Spins on through enemies. Walls stop it.",
    },
    Weapon {
        name: "Orb",
        harm: "All",
        rate: "Once",
        reach: "All round",
        lasts: "1 shot",
        does: "Destroys what is about. Halves many guardians.",
    },
    Weapon {
        name: "Nucleus",
        harm: "Nonstop",
        rate: "By itself",
        reach: "Touching",
        lasts: "20 seconds",
        does: "Two orbs round you hit all that comes close.",
    },
];
pub static FORMS: &[Form] = &[
    Form {
        id: 2,
        lasts: "10 s",
        name: "Drill",
        r#use: "|sides| to move. It digs down by itself.",
        opens: "Digs through soft floors.",
    },
    Form {
        id: 5,
        lasts: "7 s",
        name: "Bomb",
        r#use: "|sides| to move. |shoot| sets it off.",
        opens: "Blows up weak walls.",
    },
    Form {
        id: 6,
        lasts: "15 s",
        name: "Jets",
        r#use: "|all ways| to fly. Landing ends it.",
        opens: "For what is too high to jump to.",
    },
    Form {
        id: 7,
        lasts: "5 to 20 s",
        name: "Fish",
        r#use: "|all ways| to swim. Only in water.",
        opens: "Moves freely under water.",
    },
    Form {
        id: 8,
        lasts: "10 s",
        name: "Rocket",
        r#use: "|sides| to steer. It climbs by itself.",
        opens: "Breaks through weak ceilings.",
    },
    Form {
        id: 9,
        lasts: "13 s",
        name: "Rotor",
        r#use: "|sides| to move. It lets you down slowly.",
        opens: "For wide gaps and long drops.",
    },
    Form {
        id: 10,
        lasts: "7 s",
        name: "Buggy",
        r#use: "|sides| to steer. It drives by itself.",
        opens: "Drives through weak walls.",
    },
];
/// The routines of a list of things to start and of a TV set, and of the list of photons.
pub const SET_LIST: i32 = 0x6bd3a;
pub const SET: i32 = 0x6c6a8;
pub const PHOTON_LIST: i32 = 0x668b8;
pub static WAYS: Table<i32, &'static str> = Table(&[
    (7, "out"),
    (8, "drill"),
    (9, "through"),
    (10, "through"),
    (11, "buggy"),
    (12, "rocket"),
    (14, "bomb"),
]);
pub const HALF: &str = "The Orb takes half of what is left.";
pub static GUARDIANS: Table<i32, &'static [GuardianFacts]> = Table(&[
    (
        0,
        &[
            GuardianFacts {
                name: "Sludge Barge",
                full: [36, 52, 64],
                at: 0x70,
                hit: &[0x4ffba],
                tip: "Only shots going up do harm. Get under it and shoot up.",
                by: None,
            },
        ],
    ),
    (
        1,
        &[
            GuardianFacts {
                name: "Metalhead",
                full: [36, 52, 64],
                at: 0x25,
                hit: &[0x4d834],
                tip: "At times no shot counts: hold your fire until they do again.",
                by: None,
            },
        ],
    ),
    (
        3,
        &[
            GuardianFacts {
                name: "Aurora Borealis",
                full: [27, 39, 48],
                at: 0x25,
                hit: &[0x5b9d8],
                tip: "Some of its moves let no shot in: save your shots for the others. The Orb takes half of what is left.",
                by: Some(0x68),
            },
        ],
    ),
    (
        5,
        &[
            GuardianFacts {
                name: "Clockwork",
                full: [9, 13, 16],
                at: 0x60,
                hit: &[0x59a1c],
                tip: "Only shots high up on it do harm. Jump and shoot at its head. The Orb takes half of what is left.",
                by: Some(0x70),
            },
        ],
    ),
    (
        6,
        &[
            GuardianFacts {
                name: "Rock 'n' Roller",
                full: [18, 26, 32],
                at: 0x60,
                hit: &[0x5e3b4],
                tip: "Every shot counts. Climb level with it and keep shooting.",
                by: None,
            },
        ],
    ),
    (
        8,
        &[
            GuardianFacts {
                name: "Acrobat",
                full: [72, 104, 128],
                at: 0x60,
                hit: &[0x575c0],
                tip: "Its jumps let no shot in: shoot between them. The Orb takes half of what is left.",
                by: Some(0x66),
            },
        ],
    ),
    (
        10,
        &[
            GuardianFacts {
                name: "Stayin' Alive",
                full: [16, 28, 40],
                at: 0x60,
                hit: &[0x44854],
                tip: "Every shot counts, wherever it lands. Keep shooting.",
                by: None,
            },
        ],
    ),
    (
        13,
        &[
            GuardianFacts {
                name: "Spider Bomber",
                full: [9, 13, 16],
                at: 0x25,
                hit: &[0x52e9e],
                tip: "First of three. The Orb takes half of what is left.",
                by: Some(0x64),
            },
            GuardianFacts {
                name: "Piranha",
                full: [8, 10, 11],
                at: 0x60,
                hit: &[0x5237a, 0x52380],
                tip: "Second of three. The Orb takes half of what is left.",
                by: Some(0x66),
            },
            GuardianFacts {
                name: "Monkey",
                full: [18, 26, 32],
                at: 0x25,
                hit: &[0x51502, 0x51508],
                tip: "Last of three. The Orb takes half of what is left.",
                by: Some(0x64),
            },
        ],
    ),
    (
        15,
        &[
            GuardianFacts {
                name: "Warhead",
                full: [48, 64, 80],
                at: 0x25,
                hit: &[0x5f82c, 0x5f836],
                tip: "Every shot counts until it breaks up. Keep shooting.",
                by: None,
            },
        ],
    ),
]);
/// The code each of them runs when anything hits it, for those the game keeps no pointer to.
pub static ANSWERS: Table<i32, &'static [i32]> = Table(&[(3, &[0x5bc68]), (13, &[0x52e72, 0x5234c, 0x514d4])]);
/// What the end of each day brings by itself ($17F3C).
pub static DAY_POINTS: &[i32] = &[
    2000, 10000, 4000, 6000, 8000, 10000, 20000, 12000, 14000, 16000, 40000, 18000, 20000, 22000, 24000, 60000,
];
/// Where the cartridge keeps them, in tiles of 32 bytes: ten figures of two tiles, the capitals and small figures, an empty
/// and a full ball of energy, a life, and one picture of four tiles for each weapon.
pub static ART: &[[i32; 2]] = &[
    [0x19392, 20],
    [0xdd78e, 36],
    [0x1c688a, 2],
    [0xdcc6e, 4],
    [0x12d788, 4],
    [0x12db88, 4],
    [0x12de08, 4],
    [0x12e008, 4],
    [0x12e488, 4],
    [0x12e708, 4],
];
/// The bar's colours; what is under 7 there is empty.
pub static COLOURS: &[i32] = &[
    0, 0xffffff, 0xdadada, 0xb6b6b6, 0x6d6d6d, 0x484848, 0x242424, 0, 0x00ffff, 0xff00ff, 0xffff00, 0xff2020, 0x20ff20,
    0x3c78d0, 0x78a0e8, 0xc0d0ff,
];
