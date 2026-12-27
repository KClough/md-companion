// SPDX-License-Identifier: GPL-3.0-only
//! Player 1's status, from work RAM.

use crate::a5;
use shared::Bytes;

/// g_Player1. +$68 is the health now, +$9E the power of a mutant.
pub const PLAYER: i32 = 0xeaa8;
const LIVES: i32 = a5(0x38a8);
const CHARACTER: i32 = a5(0x3bbc);
/// 1 while the character has the second bar.
const HAS_METER: i32 = a5(0x18a8);
pub const SCENE: i32 = a5(0x359c);
/// An attract demonstration plays.
const DEMO: i32 = a5(0x3a1a);

/// By the game's number, in the order of its choice.
pub static CHARACTERS: [&str; 7] = ["Beast", "Cyclops", "Gambit", "Nightcrawler", "Psylocke", "Wolverine", "Magneto"];
pub const METER_FULL: i32 = 0x20;
/// Health counts in $100s. The game draws at most 9 bars.
pub const HEALTH_BARS: i32 = 9;

pub const CHAMBER: &str = "Savage Land, chamber";
pub const BANI_MAZA: &str = "Bani Maza, outside";
pub const CORRIDOR: &str = "Clone factory, corridor";
pub const BROOD: &str = "Clone factory, Brood boss";

/// The parts of the stages by the variable (g_Scn...) that holds the number of each. Scene_RegisterAll gives them their
/// numbers when the console is switched on.
static SCENES: [(i32, &str); 23] = [
    (0x3b70, "Siberia"),
    (0x3b72, "Sentinel factory, outside 1"),
    (0x3b74, "Sentinel factory, outside 2"),
    (0x3b76, "Sentinel factory, coolant core"),
    (0x3b78, "Sentinel factory, escape"),
    (0x3b4a, "Avalon, outside"),
    (0x3b4c, "Avalon, inner shell"),
    (0x3b4e, "Avalon, falling room"),
    (0x3b50, "Avalon, Exodus"),
    (0x3b52, "Avalon, throne room"),
    (0x3b54, BANI_MAZA),
    (0x3b56, "Bani Maza, moving blocks"),
    (0x3b58, "Bani Maza, Apocalypse"),
    (0x3b5a, "Savage Land, jungle 1"),
    (0x3b5e, "Savage Land, jungle 2"),
    (0x3b60, "Savage Land, perimeter 1"),
    (0x3b62, "Savage Land, perimeter 2"),
    (0x3b64, CHAMBER),
    (0x3b66, "Space, maintenance shaft"),
    (0x3b68, "Space, elevator"),
    (0x3b6a, "Clone factory, floor"),
    (0x3b6c, CORRIDOR),
    (0x3b6e, BROOD),
];

/// The part being played, or "" for a scene that is none.
pub fn scene_name(ram: &[u8]) -> &'static str {
    let scene = ram.u16(SCENE);
    SCENES.iter().find(|(offset, _)| ram.u8(a5(*offset)) == scene).map_or("", |(_, name)| name)
}

#[derive(Clone, Debug, PartialEq)]
pub struct Status {
    /// False outside a stage: Cerebro's screens, the choice, logos, the title, a demonstration.
    pub on: bool,
    pub stage: &'static str,
    pub character: &'static str,
    /// In bars.
    pub health: i32,
    pub lives: i32,
    /// -1 for a character without the second bar.
    pub meter: i32,
}
say::fields!(Status { on, stage, character, health, lives, meter });

const OFF: Status = Status { on: false, stage: "", character: "", health: 0, lives: 0, meter: -1 };

impl Default for Status {
    fn default() -> Self {
        OFF
    }
}

/// The bars the game draws for a health.
pub fn health_bars(health: i32) -> i32 {
    if health <= 0 { 0 } else { (((health - 1) >> 8) + 1).min(HEALTH_BARS) }
}

pub fn status(ram: &[u8]) -> Status {
    let stage = scene_name(ram);
    let lives = ram.u16(LIVES);
    let Some(character) = CHARACTERS.get(ram.u8(CHARACTER) as usize) else { return OFF };
    if stage.is_empty() || ram.u8(DEMO) != 0 || lives > 99 {
        return OFF;
    }
    let meter = if ram.u8(HAS_METER) != 0 { ram.u16(PLAYER + 0x9e).min(METER_FULL) } else { -1 };
    Status { on: true, stage, character, health: health_bars(ram.u16(PLAYER + 0x68)), lives, meter }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bar_of_health_is_256_points_and_the_last_of_them_counts() {
        assert_eq!([0, 1, 0x100, 0x101, 0x700, 0x7fff].map(health_bars), [0, 1, 1, 2, 7, 9]);
    }
}
