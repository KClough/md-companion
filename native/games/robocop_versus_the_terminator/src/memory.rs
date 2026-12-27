// SPDX-License-Identifier: GPL-3.0-only
//! Where RoboCop Versus The Terminator keeps what is read here: work RAM of the US cartridge, read from its own code.
//! A copy with other code is left alone (`known_code`).

use shared::Bytes;

/// The level's map: a word a 16-pixel block, the block's place in the table of four cells at `BLOCKS`.
pub const LAYOUT: i32 = 0x0d44;
pub const BLOCKS: i32 = 0x0024;
/// Bytes a row, blocks a row, pixels across; rows, pixels down.
pub const ROW_BYTES: i32 = 0x0016;
pub const ROW_BLOCKS: i32 = 0x0018;
pub const LEVEL_WIDTH: i32 = 0x001a;
pub const ROWS: i32 = 0x001c;
pub const LEVEL_HEIGHT: i32 = 0x001e;
pub const CAMERA_X: i32 = 0x0056;
pub const CAMERA_Y: i32 = 0x0058;
pub const LEVEL: i32 = 0x008c;
/// Steps once with every turn of the game's loop.
pub const TURN: i32 = 0x008e;
pub const LIVES: i32 = 0x009c;
/// Not zero while RoboCop faces left.
pub const FACES_LEFT: i32 = 0x00a7;
/// The things of a level: records of `THING_SIZE` bytes; kind, health, place.
pub const THINGS: i32 = 0x0132;
pub const THING_SIZE: i32 = 0x4a;
/// The game's own routine for each of its three uses of a button: fire, change guns, jump (its options move them).
pub const FIRE: i32 = 0x0034;
pub const HEALTH: i32 = 0xf08c;
pub const FULL_HEALTH: i32 = 0xf08d;
/// Turns until the next shot while fire is held; let go, it is 0 at once.
pub const WAIT: i32 = 0xf08f;
/// Not zero: rising in a jump; on the ground, still so for the first third of a second of a jump; on a ladder; ducking;
/// hanging from a wire.
pub const RISES: i32 = 0xf0a7;
pub const ON_GROUND: i32 = 0xf0aa;
pub const ON_LADDER: i32 = 0xf0b2;
pub const DUCKS: i32 = 0xf0b7;
pub const HANGS: i32 = 0xf0c1;
/// Not zero in the stages that are flown.
pub const FLIES: i32 = 0xf0c5;
/// The list of sprites for the next picture, which begins with the status display, and how that begins.
pub const SPRITES: i32 = 0xf204;
pub const DISPLAY: [i32; 3] = [0x008a, 0x0c01, 0xe3b5];
/// Which of the two guns is in hand, and the two.
pub const HAND: i32 = 0xf1a9;
pub const GUNS: i32 = 0xf1aa;
/// Two of the game's tables, a byte a gun: turns between shots with fire held, and what a hit takes.
pub const WAITS: i32 = 0x17d5c0;
pub const HITS: i32 = 0x17d5c8;

/// The code these addresses were read from: the pad into a direction, and a pick-up into the hand that is not in use.
pub fn known_code(rom: &[u8]) -> bool {
    let has = |at: i32, words: &[i32]| words.iter().zip((at..).step_by(2)).all(|(&word, at)| rom.u16(at) == word);
    has(0x17f814, &[0x4240, 0x4a39, 0x00ff, 0xf09d])
        && has(0x17d68c, &[0x1039, 0x00ff, 0xf08f])
        && has(0x17fa00, &[0x1a39, 0x00ff, 0xf1ac])
        && has(0x1882ba, &[0x4a39, 0x00ff, 0xf1a9])
}
