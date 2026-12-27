// SPDX-License-Identifier: GPL-3.0-only
//! Where the game keeps what the pages show, and its own figures. The figures and the addresses in the cartridge are the
//! US build's.

use shared::facts::Table;
use shared::Bytes;

/// The first player's lives, those after the one in play plus one; the second's are $20 further, like all that follows.
pub const LIVES: i32 = 0xfa0c;
/// The weapon in hand, by slot, and at the next byte a bit for each slot held.
pub const WEAPONS: i32 = 0xfa0e;
pub const HELD: i32 = 0xfa0f;
/// The number under the fifth box.
pub const BOMBS: i32 = 0xfa11;
pub const CHARACTER: i32 = 0xfa15;
pub const SECOND: i32 = 0x20;
pub const STAGE: i32 = 0xfa48;
/// Continues left plus one: 6 at the start in the US build, one less as each continue screen opens.
pub const CONTINUES: i32 = 0xfa44;
/// The first player's object.
pub const PLAYER: i32 = 0xd700;

/// The game's main step, a word every change of scene sets (ROM $69E): $0D is play, $0A the choice of a hero.
pub const GAME_STEP: i32 = 0xa002;
/// 1 while a demo plays, 2 as it ends, 0 in a game.
pub const DEMO: i32 = 0xa008;
/// Bits 0 and 1: which players are in the game.
pub const PLAYERS: i32 = 0xa081;
/// 3 while a player chooses a hero for a new life after the last one was lost; one byte a player.
pub const CHOOSES: i32 = 0xfa16;

pub struct Weapon {
    pub name: &'static str,
    pub does: &'static str,
    /// Its place in the game's table of harm; for the one weapon whose harm its own code sets, `at` says where.
    pub shot: i32,
    /// Harm a second with fire held, one player and two: close to a big enemy, and a third of the screen away. Measured
    /// on the running game, since beams and flames hit on every turn and shots wait for one another.
    pub one: [i32; 2],
    pub two: [i32; 2],
    pub at: Option<i32>,
}

pub struct Hero {
    pub name: &'static str,
    pub size: &'static str,
    pub moves: &'static str,
    /// By the game's own number: the gun of the start, then boxes A to D.
    pub weapons: [Weapon; 5],
}

pub static HEROES: [Hero; 4] = [
    Hero {
        name: "Ray",
        size: "Normal",
        moves: "One jump",
        weapons: [
            Weapon {
                name: "Machine gun",
                does: "15 shots a second",
                shot: 1,
                one: [149, 149],
                two: [119, 119],
                at: None,
            },
            Weapon {
                name: "Vulcan laser",
                does: "15 shots a second",
                shot: 0x07,
                one: [180, 178],
                two: [150, 148],
                at: None,
            },
            Weapon {
                name: "Crash gun",
                does: "Bursts, 6 a second",
                shot: 0x06,
                one: [156, 171],
                two: [104, 114],
                at: None,
            },
            Weapon {
                name: "Spread gun",
                does: "5 at once in a fan",
                shot: 0x05,
                one: [321, 188],
                two: [229, 135],
                at: None,
            },
            Weapon {
                name: "Homing gun",
                does: "Finds the enemy itself",
                shot: 0x08,
                one: [75, 74],
                two: [45, 44],
                at: None,
            },
        ],
    },
    Hero {
        name: "Sheena",
        size: "Normal",
        moves: "One jump",
        weapons: [
            Weapon {
                name: "Machine gun",
                does: "15 shots a second",
                shot: 1,
                one: [149, 149],
                two: [119, 119],
                at: None,
            },
            Weapon {
                name: "Genocide vulcan",
                does: "15 shots a second",
                shot: 0x1e,
                one: [180, 178],
                two: [150, 148],
                at: None,
            },
            Weapon {
                name: "Shower crash",
                does: "Bursts, 6 a second",
                shot: 0x1f,
                one: [173, 170],
                two: [115, 113],
                at: None,
            },
            Weapon {
                name: "Break laser",
                does: "A steady beam",
                shot: 0x20,
                one: [281, 218],
                two: [187, 145],
                at: None,
            },
            Weapon {
                name: "Axe laser",
                does: "Many blades in a fan",
                shot: 0x21,
                one: [96, 72],
                two: [48, 36],
                at: None,
            },
        ],
    },
    Hero {
        name: "Fang",
        size: "Taller and wider",
        moves: "One jump",
        weapons: [
            Weapon {
                name: "Machine gun",
                does: "15 shots a second",
                shot: 1,
                one: [149, 149],
                two: [119, 119],
                at: None,
            },
            Weapon {
                name: "Beast shooter",
                does: "40 shots a second",
                shot: 0x0b,
                one: [240, 238],
                two: [160, 159],
                at: None,
            },
            Weapon {
                name: "Power punch",
                does: "Strong, short reach",
                shot: 0x0c,
                one: [295, 84],
                two: [177, 50],
                at: None,
            },
            Weapon {
                name: "Flame thrower",
                does: "A steady flame",
                shot: 0x0d,
                one: [180, 178],
                two: [60, 59],
                at: None,
            },
            Weapon {
                name: "Psychic blaster",
                does: "Hold 1.5 seconds, let go",
                shot: 0x0e,
                one: [300, 165],
                two: [200, 110],
                at: None,
            },
        ],
    },
    Hero {
        name: "Browny",
        size: "Half as high",
        moves: "Jumps twice, hovers",
        weapons: [
            Weapon {
                name: "Machine gun",
                does: "15 shots a second",
                shot: 1,
                one: [149, 149],
                two: [119, 119],
                at: None,
            },
            Weapon {
                name: "Victory laser",
                does: "Goes through enemies",
                shot: 0x10,
                one: [180, 179],
                two: [120, 119],
                at: None,
            },
            Weapon {
                name: "Gemini scatter",
                does: "7 big shots a second",
                shot: 0x11,
                one: [165, 163],
                two: [143, 141],
                at: None,
            },
            Weapon {
                name: "Electric yo-yo",
                does: "Strong, short reach",
                shot: 0x12,
                one: [343, 23],
                two: [268, 0x12],
                at: None,
            },
            Weapon {
                name: "Shield chaser",
                does: "6 balls fly around you",
                shot: 0x14,
                one: [15, 0],
                two: [15, 0],
                at: Some(0x4a3b),
            },
        ],
    },
];
/// The bomb: harm on one big target, one player and two.
pub const BOMB: Weapon = Weapon { name: "Bomb", does: "Hits the whole screen", shot: 0x15, one: [750, 750], two: [640, 640], at: None };
pub const BOMB_SLOT: i32 = 5;

/// The routine that changes the weapon, in the US build and in Probotector.
const CHANGES: [i32; 2] = [0xcbc6, 0xce94];

fn changes_at(rom: &[u8], at: i32) -> bool {
    [(0, 0x0202), (2, 7), (8, 0x0801), (10, 6)].iter().all(|&(more, word)| rom.u16(at + more) == word)
}

/// Whether the cartridge has the game's code at one of the places known.
pub fn known_code(rom: &[u8]) -> bool {
    CHANGES.iter().any(|&at| changes_at(rom, at))
}

/// The US build: Probotector has other characters.
pub fn is_us(rom: &[u8]) -> bool {
    changes_at(rom, CHANGES[0])
}

/// What one hit takes, by shot: the table for one player, and the weaker one for two.
const HARM: i32 = 0x5342;
const HARM_TWO: i32 = 0x5364;

pub fn hit_of(rom: &[u8], weapon: &Weapon, both: bool) -> i32 {
    rom.u8(weapon.at.unwrap_or(if both { HARM_TWO } else { HARM }) + weapon.shot)
}

/// The game's list of moving things.
const THINGS: std::ops::Range<i32> = 0xb000..0xd700;
const THING_SIZE: usize = 0x80;

/// Whether a thing is in the picture or less than `edge` outside. Its place is 128 more than on the screen.
fn on_screen(ram: &[u8], at: i32, edge: i32) -> bool {
    let place = |field| i32::from((ram.u16(at + field) - 128) as i16);
    let (x, y) = (place(6), place(0x0a));
    x > -edge && x < 320 + edge && y > -edge && y < 224 + edge
}

/// The first of the five kinds of flying case, A to D and the bomb.
const FIRST_CASE: i32 = 0x1d;
/// What lies there once a case is shot open: its word at $40 is 1 to 5.
const LIES: i32 = 0x0c;
const KIND: i32 = 0x40;

/// The enemies that keep a strength of their own from 300 up, by the thing's number: what they start with. Each one's own
/// code sets it at $36, takes the harm of a hit from it and ends the enemy at 0. The game says no names.
static GUARDIANS: Table<i32, i32> = Table(&[
    (0x081, 300),
    (0x08c, 2250),
    (0x08e, 750),
    (0x08f, 2250),
    (0x091, 2250),
    (0x095, 2250),
    (0x097, 1050),
    (0x09a, 750),
    (0x09c, 2400),
    (0x0ab, 600),
    (0x0ac, 900),
    (0x0ad, 1200),
    (0x0b5, 450),
    (0x0b6, 450),
    (0x0b7, 2100),
    (0x0bf, 1500),
    (0x0e5, 3000),
    (0x0f1, 2500),
    (0x0f8, 450),
    (0x0f9, 750),
    (0x101, 1500),
    (0x107, 800),
    (0x108, 1000),
    (0x109, 1200),
    (0x112, 350),
    (0x116, 1800),
    (0x131, 800),
    (0x144, 3000),
    (0x286, 1000),
    (0x28a, 1000),
    (0x293, 1024),
    (0x295, 1000),
    (0x296, 800),
    (0x29e, 600),
    (0x2a1, 800),
    (0x3a5, 640),
    (0x3ad, 640),
    (0x3b2, 768),
    (0x3b7, 640),
]);
const STRENGTH: i32 = 0x36;

#[derive(Clone, Copy)]
pub struct Guardian {
    pub left: i32,
    pub full: i32,
}
say::fields!(Guardian { left, full });

/// What is in the picture now: the weapons that can be picked up, by slot, and the strong enemies, the strongest first.
pub fn in_picture(ram: &[u8]) -> (Vec<i32>, Vec<Guardian>) {
    let (mut cases, mut guardians) = (Vec::new(), Vec::new());
    for at in THINGS.step_by(THING_SIZE) {
        let id = ram.u16(at);
        let slot = if id == LIES { ram.u16(at + KIND) } else { id - FIRST_CASE + 1 };
        if (1..=5).contains(&slot) && !cases.contains(&slot) && on_screen(ram, at, 0) {
            cases.push(slot);
        }
        let left = ram.u16(at + STRENGTH);
        if let Some(&full) = GUARDIANS.get(id).filter(|&&full| left > 0 && left <= full && on_screen(ram, at, 64)) {
            guardians.push(Guardian { left, full });
        }
    }
    cases.sort();
    guardians.sort_by_key(|g| (-g.full, -g.left));
    guardians.truncate(3);
    (cases, guardians)
}

/// The parts of the game, for the page of its ways, each with its stages.
static PARTS: &[(&str, &[i32])] = &[
    ("city", &[0x30, 0x0c, 0x0d, 0x0e, 0x0f, 0x10]),
    ("highway", &[0x11, 0x12, 0x44]),
    ("research", &[0x13, 0x14]),
    ("junkyard", &[0x31, 0x01, 0x02, 0x2d, 0x03, 0x04, 0x05]),
    ("arena", &[0x2c, 0x41, 0x42]),
    ("jungle", &[0x32, 0x06, 0x07, 0x09, 0x0a, 0x0b, 0x08]),
    ("nest", &[0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x3b, 0x3c, 0x3d]),
    ("station", &[0x26, 0x27, 0x28, 0x29, 0x2a, 0x2b, 0x3e, 0x3f, 0x40]),
    ("train", &[0x15, 0x16, 0x17, 0x18, 0x2e, 0x45, 0x46, 0x2f, 0x35, 0x36]),
    ("base", &[0x33, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x34]),
];
/// Bit 0: the research centre was chosen, not the highway. It is set as that part begins.
const CHOSEN: i32 = 0xa088;

#[derive(Clone, Copy)]
pub struct Way {
    pub part: &'static str,
    /// The first choice, once it is made: highway or research.
    pub first: Option<&'static str>,
}
say::fields!(Way { part, first });

pub fn way_of(ram: &[u8]) -> Option<Way> {
    let &(part, _) = PARTS.iter().find(|(_, stages)| stages.contains(&ram.u8(STAGE)))?;
    let chosen = if ram.u8(CHOSEN) & 1 != 0 { "research" } else { "highway" };
    Some(Way { part, first: (part != "city").then_some(chosen) })
}
