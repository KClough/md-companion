// SPDX-License-Identifier: GPL-3.0-only
//! Work RAM, after a public disassembly (brecert/ps3disasm, `ps3.constants.asm`), checked in the running game. The
//! Japanese copy uses the same places.

use shared::Bytes;

/// What the game is doing.
pub const SCREEN: i32 = 0xd012;
pub const SCREEN_MAP: i32 = 0x10;
/// 4 in free play, 0 while a map changes: its number is then the new one's, the rest still the old one's.
const ROUTINE: i32 = 0xd014;
/// The place, by its number in the disassembly's `SceneID_...` names.
pub const SCENE: i32 = 0xd022;
/// Every `SceneID_...World`.
const WORLDS: [i32; 15] = [0, 2, 4, 6, 8, 0xa, 0xc, 0xe, 0x10, 0xba, 0x1e4, 0x1e6, 0x1e8, 0x1ea, 0x378];
/// The step of a battle's or a window's routine; bit 15 is set when neither runs.
pub const WINDOW: i32 = 0xd284;
/// 0 Rhys, 1 Ayn, 2 Nial, then the four of the third generation.
pub const GENERATION: i32 = 0xd01e;
pub const MONEY: i32 = 0xc040;
/// A byte for each event of the story and for each chest, not 0 once it happened or was opened.
const EVENTS: i32 = 0xbf00;
const CHESTS: i32 = 0xbca0;

/// The number of members less one, and a word with the place of each one's record from $FFC000, the leader first.
pub const PARTY_LESS_ONE: i32 = 0xd026;
pub const PARTY: i32 = 0xd050;
pub const MOST_MEMBERS: i32 = 5;
/// The records, 128 bytes each, from the leader's. A member is an object on the map too.
pub const LEADER: i32 = 0xc080;
pub const RECORD_BYTES: i32 = 0x80;
/// In a record, and in any object: fallen (bit 7) and poisoned (bit 6); the place in pixels of the map plus 128; where it
/// faces (0 up, 1 right, 2 down, 3 left).
pub const STATE: i32 = 0x01;
pub const DOWN: i32 = 0x80;
pub const POISONED: i32 = 0x40;
pub const X: i32 = 0x08;
pub const Y: i32 = 0x0a;
pub const FACING: i32 = 0x0e;
pub const SPEED: i32 = 0x24;
pub const NAME: i32 = 0x27;
pub const LEVEL: i32 = 0x2c;
pub const HP_MOST: i32 = 0x2e;
pub const TP_MOST: i32 = 0x30;
pub const HP: i32 = 0x32;
pub const TP: i32 = 0x34;
pub const ATTACK: i32 = 0x36;
pub const DEFENCE: i32 = 0x38;
/// A bit for each member; those of `CASTERS` use techniques, the others' technique points mean nothing.
pub const WHO: i32 = 0x3e;
pub const CASTERS: i32 = 0xbe;
pub const LUCK: i32 = 0x52;
pub const SKILL: i32 = 0x53;
/// The sum of the weapons' attack, a part of `ATTACK`.
pub const WEAPON: i32 = 0x5c;

/// The enemies' objects in a battle, 64 bytes each, in use when bit 7 of the first byte is set. In one: hit points now, the
/// address of the name and of the enemy's data.
pub const ENEMIES: i32 = 0xc980;
pub const ENEMY_BYTES: i32 = 0x40;
pub const MOST_ENEMIES: i32 = 8;
pub const ENEMY_NAME: i32 = 0x34;
pub const ENEMY_DATA: i32 = 0x3c;

/// A scene that is the open land of a world.
pub fn in_world(scene: i32) -> bool {
    WORLDS.contains(&scene)
}

/// The battle scene, or that of the very last one.
pub fn in_battle(ram: &[u8]) -> bool {
    matches!(ram.u16(SCENE), 562 | 0x3b2)
}

/// No battle, menu or text box runs.
pub fn no_window(ram: &[u8]) -> bool {
    ram.u16(WINDOW) & 0x8000 != 0
}

/// The player walks a map that is whole in work RAM.
pub fn free(ram: &[u8]) -> bool {
    ram.u16(ROUTINE) == 4 && no_window(ram)
}

pub fn event(ram: &[u8], n: i32) -> bool {
    ram.u8(EVENTS + n) != 0
}

pub fn opened(ram: &[u8], chest: i32) -> bool {
    ram.u8(CHESTS + chest) != 0
}

/// How many members there are; 0 when the count is not one the game can have.
pub fn party_size(ram: &[u8]) -> i32 {
    Some(ram.u16(PARTY_LESS_ONE) + 1).filter(|n| *n <= MOST_MEMBERS).unwrap_or(0)
}
