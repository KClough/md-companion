// SPDX-License-Identifier: GPL-3.0-only
//! Where the game keeps what is read here.

use shared::Bytes;

/// The level under way; not zero while the player is the raptor; the difficulty (0 to 2); not zero while a recording plays.
pub const LEVEL: i32 = 0x0ae6;
pub const RAPTOR: i32 = 0xc028;
pub const DIFFICULTY: i32 = 0xcb7e;
pub const RECORDING: i32 = 0xc333;
/// Counts the turns of a level: it stands still while the game is paused.
pub const TURNS: i32 = 0xc056;
/// The player's thing, and the level's record: both 0 outside a level.
pub const PLAYER: i32 = 0xc00c;
pub const RECORD: i32 = 0x0ade;
/// Energy: bars left (3 at most) and what is left of the last one (32 at most).
pub const BARS: i32 = 0x0052;
pub const ENERGY: i32 = 0x0054;
pub const BAR: i32 = 32;
/// A byte for each weapon from 1; then the one in use, a word.
pub const COUNTS: i32 = 0x003a;
pub const CHOSEN: i32 = 0x0044;
pub const WEAPONS: i32 = 7;
/// The control type, and what the game last read from the pad, turned round by it. Bit 5 is the next weapon.
pub const CONTROLS: i32 = 0x0006;
pub const PAD: i32 = 0x07bd;
pub const PAD_NEXT: i32 = 0x20;

/// The things alive: 50 records of $56 bytes.
pub const THINGS: i32 = 0x0aec;
pub const THING_SIZE: i32 = 0x56;
pub const THING_COUNT: i32 = 50;
/// In one: its sprite list, its looks, its place in eighths of a pixel.
pub const SPRITES: i32 = 0x0c;
pub const LOOKS: i32 = 0x1c;
pub const LOOKS_2: i32 = 0x1e;
pub const AT_X: i32 = 0x28;
pub const AT_Y: i32 = 0x2a;

/// What is placed in the level: records of $22 bytes, ended by a word of 0.
pub const PLACED: i32 = 0xccc4;
pub const PLACED_SIZE: i32 = 0x22;
/// In one: turns until it is looked at again (bit 15: made), its number, the routine that makes it.
pub const STATE: i32 = 0;
pub const INDEX: i32 = 2;
pub const MAKE: i32 = 0x04;
/// Its place in pixels, or with the first flag the corner and the far corner of a room that calls it.
pub const X: i32 = 0x0c;
pub const Y: i32 = 0x0e;
pub const FAR_X: i32 = 0x10;
pub const FAR_Y: i32 = 0x12;
/// How many are still to come.
pub const LEFT: i32 = 0x18;

/// The camera in pixels.
pub const CAMERA_X: i32 = 0x2438;
pub const CAMERA_Y: i32 = 0x243a;

/// Code the addresses were read from, by place in the American cartridge.
const CODE: [(i32, u32); 6] = [
    (0x2890, 0x9a7900ff),
    (0x567e, 0x2f077e00),
    (0x40424, 0x4bf900ff),
    (0xf08cc, 0x08390005),
    (0xf0926, 0x33c000ff),
    (0xf88c8, 0x53310000),
];
const EARLY: i32 = 0x46000;

/// What to add to a place after $46000 in the American cartridge: 0 or -2; none for a copy with other code.
pub fn shift(rom: &[u8]) -> Option<i32> {
    let is = |by: i32| CODE.iter().all(|&(at, code)| rom.u32(if at < EARLY { at } else { at + by }) == code);
    [0, -2].into_iter().find(|&by| rom.len() >= 0x200000 && is(by))
}

/// A level is loaded and its player is there: not the title, the story, the island's map.
pub fn in_level(ram: &[u8]) -> bool {
    ram.u32(PLAYER) == 0xff0000 + THINGS as u32 && ram.u32(RECORD) != 0 && matches!(ram.u8(THINGS), 1 | 2)
}

/// A place the game keeps in eighths of a pixel.
pub fn pixels(ram: &[u8], at: i32) -> i32 {
    ram.s16(at) >> 3
}

/// The game has made what is placed there, or will.
pub fn present(ram: &[u8], at: i32) -> bool {
    ram.u16(at + STATE) & 0x8000 != 0 || ram.u8(at + LEFT) > 0
}

/// Where each record of what is placed in the level begins.
pub fn placed(ram: &[u8]) -> impl Iterator<Item = i32> + '_ {
    (PLACED..=ram.len() as i32 - PLACED_SIZE).step_by(PLACED_SIZE as usize).take_while(|&at| ram.u16(at) != 0)
}
