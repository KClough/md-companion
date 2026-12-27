// SPDX-License-Identifier: GPL-3.0-only
//! What the second screen tells: the weapon in hand among all of them, the armour, the time, and what the next chest and
//! the next pot hold. Read from work RAM and the cartridge.

use crate::code::{self, Code};
use crate::map::{HALF, PLAYER, STAGE};
use shared::{Bytes, View};

const DOING: i32 = 0xf600;
/// 0 while the game plays by itself before the title.
const PLAYED: i32 = 0xb044;
const TIME: i32 = 0xb048;
/// In the player's record: 1 bare, 2 armour, 3 gold armour; the same as 1 or 2 for the chest; the weapon; rounds
/// finished.
const ARMOUR: i32 = 0x12;
const GOLDEN: i32 = 0x11;
const WEAPON: i32 = 0x2c;
const ROUNDS: i32 = 0x3b;
/// Not 0 in Practice (a word; its first half is 0 from the second round on).
const PRACTICE: i32 = 0xfec0;

pub struct Weapon {
    pub name: &'static str,
    /// What one hit takes, and how many can be under way.
    pub harm: &'static str,
    pub most: i32,
    pub does: &'static str,
}

/// By the game's own numbers. The harm is what a shot starts with, the count the test before one is thrown.
pub static WEAPONS: [Weapon; 7] = [
    Weapon { name: "Lance", harm: "1", most: 2, does: "Flies straight" },
    Weapon { name: "Dagger", harm: "1", most: 3, does: "Flies straight" },
    Weapon { name: "Torch", harm: "1", most: 2, does: "Drops and burns where it lands" },
    Weapon { name: "Sword", harm: "2", most: 1, does: "Cuts close in front" },
    Weapon { name: "Axe", harm: "1", most: 2, does: "Rises, goes through enemies" },
    Weapon { name: "Discus", harm: "1", most: 2, does: "Crouch: it follows the ground" },
    Weapon { name: "Psycho Cannon", harm: "3 to 1", most: 2, does: "Strongest up close" },
];
pub const CANNON: i32 = 6;

/// The chest: what each holds in turn, and which test each goes through ($195CA).
const TURNS: i32 = 0x1962c;
const TESTS: i32 = 0x195ca;
const FULL_TEST: i32 = 0x10;
const GOLD_TEST: i32 = 0x24;
const CANNON_TEST: i32 = 0x30;

struct Player {
    armour: i32,
    golden: bool,
    weapon: i32,
    rounds: i32,
    practice: bool,
}

/// What chest number `turn` gives this player when it is opened: the game's own decision, step by step ($195A6).
fn chest_holds(rom: &[u8], code: &Code, turn: i32, p: &Player) -> &'static str {
    let mut give = rom.u8(TURNS + code.moved + turn);
    let test = rom.u16(TESTS + code.moved + turn * 2);
    let cannon = p.armour == 3 && p.rounds > 0 && p.weapon != CANNON;
    if test == CANNON_TEST {
        give = if cannon { 12 } else { give };
    } else if test == FULL_TEST && !p.practice && p.armour == 1 {
        give = 0;
    } else if (test == FULL_TEST || test == GOLD_TEST) && p.golden {
        give = if cannon { 12 } else { 8 };
    }
    match give {
        0 => "magician",
        4 if p.armour >= 2 => "gold armour",
        4 => "armour",
        8 => "weapon",
        _ => "cannon",
    }
}

/// The next chest's number since the stage or its second half began. The game counts to 8 at most.
const TURN: i32 = 0xec6e;
const CHESTS: i32 = 8;
/// The pool the chests are in, and the handlers of a hidden chest and of one that has come up.
const POOL: i32 = 0x8000;
const POOL_SIZE: i32 = 40;
const RECORD: i32 = 0x80;
const CHEST: i32 = 0x1c;
const HIDDEN: i32 = 0x1977c;
const RISEN: i32 = 0x193ea;

/// The chest that stands nearest, or the next hidden one: its number and whether it stands; none while none is near.
fn next_chest(ram: &[u8], code: &Code) -> Option<(i32, bool)> {
    let x = ram.u16(ram.u16(PLAYER + 2));
    let mut hidden = false;
    let mut here = None;
    let mut nearest = 0x10000;
    for i in 0..POOL_SIZE {
        let at = POOL + i * RECORD;
        if ram.u8(at + 8) & 1 == 0 || ram.u8(at + 0xa) != CHEST {
            continue;
        }
        let handler = ram.address(at + 0x34) & 0xff_ffff;
        // 0 while a chest comes up, 2 while it stands, more once it is open.
        if handler == HIDDEN + code.moved {
            hidden |= ram.u8(at + 0x40) == 0;
        } else if handler == RISEN + code.moved && ram.u8(at + 0x40) <= 2 && (ram.u16(at) - x).abs() < nearest {
            nearest = (ram.u16(at) - x).abs();
            here = Some(ram.u16(at + 0x46));
        }
    }
    if let Some(here) = here {
        return (here < CHESTS).then_some((here, true));
    }
    let turn = ram.u16(TURN);
    (hidden && turn < CHESTS).then_some((turn, false))
}

/// Which weapon comes out is chance: a list of 16 by stage and weapon in hand, never the one that came last.
const DROPS: i32 = 0x1aaf4;
const LAST: i32 = 0xec54;

/// The two weapons that come most often, by the game's own list.
fn likely(rom: &[u8], ram: &[u8], code: &Code) -> Vec<String> {
    let player = ram.u16(PLAYER + 2);
    let stage = ram.u8(player + STAGE);
    if stage > 4 {
        return Vec::new();
    }
    let weapon = ram.u8(player + WEAPON);
    let lists = DROPS + code.moved + rom.u16(DROPS + code.moved + stage * 2);
    let list = lists + rom.u16(lists + weapon * 2);
    let mut times = [0; CANNON as usize];
    for i in 0..16 {
        let mut at = i;
        for _ in 0..16 {
            if rom.u8(list + at) != ram.u8(LAST) {
                break;
            }
            at = (at + 1) & 15;
        }
        if let Some(n) = times.get_mut(rom.u8(list + at) as usize) {
            *n += 1;
        }
    }
    let mut order: Vec<usize> = (0..times.len()).collect();
    order.sort_by_key(|&i| -times[i]);
    order.iter().take(2).map(|&i| WEAPONS[i].name.to_string()).collect()
}

/// What the next pot an enemy carries will hold: three counters, asked in this order ($1A65C).
const POTS: i32 = 0xe4ee;
const SECOND_PLAYER: i32 = 0xb046;

fn next_pot(ram: &[u8]) -> &'static str {
    let at = POTS + if ram.u8(SECOND_PLAYER) != 0 { 0x20 } else { 0 };
    if ram.u8(at + 0x16) == 1 {
        "an extra life"
    } else if ram.u8(at + 0x14) == 1 {
        "500 points"
    } else if ram.u8(at + 0x12) == 1 {
        "a weapon"
    } else {
        "200 points"
    }
}

#[derive(Clone)]
pub struct Status {
    /// Stage 0 to 5, and which half of it.
    pub stage: i32,
    pub half: i32,
    pub weapon: i32,
    /// 0 or 1 bare, 2 armour, 3 gold armour.
    pub armour: i32,
    pub time: String,
}
say::fields!(Status { stage, half, weapon, armour, time });

#[derive(Clone)]
pub struct Chest {
    pub here: bool,
    pub find: &'static str,
    pub likely: Vec<String>,
}
say::fields!(Chest { here, find, likely });

#[derive(Clone)]
pub struct Chests {
    pub chest: Option<Chest>,
    pub pot: &'static str,
}
say::fields!(Chests { chest, pot });

/// `chests` and `last` are what the player may be told after asking.
#[derive(Clone)]
pub struct Seen {
    pub game: Option<Status>,
    pub chests: Option<Chests>,
    pub last: bool,
}
say::fields!(Seen { game, chests, last });

fn status(rom: &[u8], ram: &[u8]) -> Option<(Status, Chests)> {
    let code = code::of(rom)?;
    let player = ram.u16(PLAYER + 2);
    if ram.u8(DOING) & 0x1c != 0xc || ram.u8(PLAYED) == 0 || (player != 0xb200 && player != 0xb260) {
        return None;
    }
    let weapon = ram.u8(player + WEAPON);
    // 0 for a moment while a life is lost.
    let armour = ram.u8(player + ARMOUR);
    if weapon > CANNON || armour > 3 {
        return None;
    }
    let now = Player {
        armour,
        golden: ram.u8(player + GOLDEN) != 1,
        weapon,
        rounds: ram.u8(player + ROUNDS),
        practice: ram.u16(PRACTICE) != 0,
    };
    let chest = next_chest(ram, code).map(|(turn, here)| {
        let find = chest_holds(rom, code, turn, &now);
        Chest { here, find, likely: if find == "weapon" { likely(rom, ram, code) } else { Vec::new() } }
    });
    let status = Status {
        stage: ram.u8(player + STAGE),
        half: ram.u8(player + HALF),
        weapon,
        armour,
        time: format!("{}:{:02x}", ram.u8(TIME) & 15, ram.u8(TIME + 1)),
    };
    Some((status, Chests { chest, pot: next_pot(ram) }))
}

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let (game, chests) = status(rom, ram).unzip();
        Seen { game, chests, last: false }
    }
}
