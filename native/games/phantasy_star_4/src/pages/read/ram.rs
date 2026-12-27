// SPDX-License-Identifier: GPL-3.0-only
//! Work RAM addresses of the party and of what is going on, for the US release.

use mdpages::Bytes;

pub const MODE: usize = 0xef00;
pub const ROUTINE: usize = 0xec20;
pub const MAP: usize = 0xec28;
/// How many windows are open.
pub const WINDOWS: usize = 0xec9a;
const LEADER_X: usize = 0xc030;
const LEADER_Y: usize = 0xc034;
const LEADER_FACE: usize = 0xc006;
/// From the leader's place to their feet, in pixels.
pub const FEET: i32 = 16;
const PARTY: usize = 0xf40a;
pub const MEMBERS: i32 = 11;
const RECORDS: usize = 0xf500;
const RECORD_BYTES: usize = 0x80;

/// The map is on, or being loaded, by `MODE`.
pub const MODE_MAP: i32 = 12;
pub const MODE_MAP_LOADING: i32 = 8;
/// What goes on on the map, by `ROUTINE`.
pub const WALKING: i32 = 0;
pub const MENU: i32 = 4;
pub const BATTLE_STARTING: i32 = 20;
pub const SHOP: i32 = 24;
pub const PLACE_NAME: i32 = 0x1c;

/// Offsets in a member's record.
pub const PROFESSION: usize = 0x06;
pub const LEVEL: usize = 0x08;
pub const EXPERIENCE: usize = 0x0a;
pub const HP: usize = 0x0e;
pub const HP_MAX: usize = 0x10;
pub const TP: usize = 0x12;
pub const TP_MAX: usize = 0x14;
pub const STATUS: usize = 0x16;
/// Each of these is the byte in use; the usual figure stands one before it.
pub const STRENGTH: usize = 0x1a;
pub const MENTAL: usize = 0x1d;
pub const AGILITY: usize = 0x20;
pub const DEXTERITY: usize = 0x23;
/// Words; the usual figure stands two before.
pub const ATTACK: usize = 0x26;
pub const DEFENCE: usize = 0x2a;
pub const MAGIC_DEFENCE: usize = 0x2e;
/// Right hand, left hand, head, body.
pub const WORN: usize = 0x4c;
pub const TECHS: usize = 0x52;
pub const SKILLS: usize = 0x62;
/// For each skill: uses left, uses in all.
pub const USES: usize = 0x6a;

pub const POISONED: i32 = 1;
pub const HELD: i32 = 2;
pub const ASLEEP: i32 = 0x28;
pub const SEALED: i32 = 0x10;
/// Dead, or an android out of order.
pub const DOWN: i32 = 0x44;

pub const BAG: usize = 0xf410;
pub const BAG_SIZE: usize = 40;
pub const MESETA: usize = 0xf438;
const STORY_FLAGS: usize = 0xf100;
/// The bytes of all 256 flags.
pub type StoryFlags = [u8; 32];

pub fn record(id: i32) -> usize {
    RECORDS + id as usize * RECORD_BYTES
}

pub fn mode(ram: &[u8]) -> i32 {
    ram.u16(MODE)
}

pub fn routine(ram: &[u8]) -> i32 {
    ram.u16(ROUTINE)
}

/// The leader's feet, in pixels of the map.
pub fn leader(ram: &[u8]) -> [i32; 2] {
    [ram.s16(LEADER_X), ram.s16(LEADER_Y) + FEET]
}

/// 0 down, 4 up, 8 right, 12 left.
pub fn facing(ram: &[u8]) -> i32 {
    ram.u16(LEADER_FACE)
}

/// How often a member can still use a skill; `base` is where the member's record is.
pub fn uses_left(ram: &[u8], base: usize, skill: i32) -> i32 {
    (0..8).find(|i| ram.u8(base + SKILLS + i) == skill).map_or(0, |i| ram.u8(base + USES + i * 2))
}

/// Who is in the party, in its order.
pub fn party(ram: &[u8]) -> Vec<i32> {
    (0..5).map(|i| ram.u8(PARTY + i)).take_while(|&id| id < MEMBERS).collect()
}

/// Whether a game is loaded, told by the mode and by nobody being in the party twice.
pub fn in_game(ram: &[u8]) -> bool {
    let all = party(ram);
    mode(ram) >= 8 && all.iter().enumerate().all(|(i, id)| !all[..i].contains(id))
}

pub fn in_battle(ram: &[u8]) -> bool {
    matches!(mode(ram), 16 | 20) || mode(ram) == MODE_MAP && routine(ram) == BATTLE_STARTING
}

pub fn story_flag(ram: &[u8], n: i32) -> bool {
    ram.u8(STORY_FLAGS + (n >> 3) as usize) & 0x80 >> (n & 7) != 0
}

pub fn story_flags(ram: &[u8]) -> StoryFlags {
    std::array::from_fn(|i| ram[STORY_FLAGS + i])
}

/// The bag's slots, each with the number of a thing.
pub fn bag(ram: &[u8]) -> &[u8] {
    &ram[BAG..BAG + BAG_SIZE]
}

pub fn is_android(ram: &[u8], id: i32) -> bool {
    ram.u16(record(id) + PROFESSION) == 5
}
