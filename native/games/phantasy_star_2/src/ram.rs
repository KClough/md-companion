// SPDX-License-Identifier: GPL-3.0-only
//! Work RAM of the US and European revision 02, after the names of a public disassembly (jon13doe/SEGA_ps2_disasm,
//! `ps2.constants.asm`), checked in the running game.

use shared::Bytes;

/// A byte: what the game is doing.
pub const MODE: i32 = 0xf600;
pub const MODE_MAP: i32 = 0x0c;
pub const MODE_BATTLE: i32 = 0x14;
pub const MAP: i32 = 0xc640;
/// In pixels.
pub const MAP_WIDTH: i32 = 0xf722;
pub const MAP_HEIGHT: i32 = 0xf720;
/// Plane A's camera.
pub const CAMERA: [i32; 2] = [0xf71e, 0xf71c];

/// The things on a map: 64 bytes each, in use when the first word, the kind, is not 0.
pub const OBJECTS: core::ops::Range<i32> = 0xe400..0xf000;
pub const OBJECT_BYTES: usize = 64;
/// In an object: its place on the map in pixels, and where it faces (0 up, 3 down, 6 left, 9 right).
pub const X: i32 = 0x0a;
pub const Y: i32 = 0x0e;
pub const FACING: i32 = 0x2a;
/// The leader's object is the first.
pub const LEADER: i32 = 0xe400;

/// The eight members' records, 64 bytes each.
pub const RECORDS: i32 = 0xc000;
pub const RECORD_BYTES: i32 = 0x40;
/// In a record: poisoned (bit 7), asleep (bit 6) and others that a battle sets; then a count of paralysis.
pub const STATUS: i32 = 0x00;
pub const POISONED: i32 = 0x80;
pub const ASLEEP: i32 = 0x40;
pub const PARALYSIS: i32 = 0x01;
pub const HP: i32 = 0x02;
pub const HP_MOST: i32 = 0x04;
pub const TP: i32 = 0x06;
pub const TP_MOST: i32 = 0x08;
pub const LEVEL: i32 = 0x0a;
pub const AGILITY: i32 = 0x14;
pub const DEXTERITY: i32 = 0x18;
pub const STRENGTH: i32 = 0x1a;
pub const ATTACK: i32 = 0x1c;
pub const DEFENCE: i32 = 0x1e;
/// Five bytes: head, right hand, left hand, body, feet.
pub const WORN: i32 = 0x20;
/// How many techniques the member has for battles, and for the map.
pub const BATTLE_ARTS: i32 = 0x25;
pub const MAP_ARTS: i32 = 0x26;
/// How many things the member carries, and which: 16 bytes.
pub const CARRIED: i32 = 0x27;
pub const BAG: i32 = 0x28;
/// Eight letters.
pub const NAME: i32 = 0x38;
/// By member: 16 bytes of techniques for the map, then 16 for battles.
pub const ARTS: i32 = 0xc800;

/// The number of members less one, and a word with the number of each, the leader first.
pub const PARTY_LESS_ONE: i32 = 0xc600;
pub const PARTY: i32 = 0xc608;
pub const MOST_MEMBERS: i32 = 4;
pub const MESETA: i32 = 0xc620;
/// 0 on Motavia, 1 on Dezolis.
pub const PLANET: i32 = 0xc658;
/// A byte for each event of the story, and one for each chest.
pub const EVENTS: i32 = 0xc710;
pub const CHESTS: i32 = 0xc780;

pub fn on_map(ram: &[u8]) -> bool {
    ram.u8(MODE) == MODE_MAP
}

/// The party's records, in its order; empty when the count is not one the game can have.
pub fn members(ram: &[u8]) -> Vec<i32> {
    let count = ram.u16(PARTY_LESS_ONE) + 1;
    let record = |i: i32| RECORDS + (ram.u16(PARTY + i * 2) & 7) * RECORD_BYTES;
    if count > MOST_MEMBERS { Vec::new() } else { (0..count).map(record).collect() }
}

/// A member's name in capitals.
pub fn member_name(ram: &[u8], record: i32) -> String {
    let letter = |i: i32| match ram.u8(record + NAME + i) {
        c @ 0x27..=0x40 => (c as u8 + 26) as char,
        _ => ' ',
    };
    (0..8).map(letter).collect::<String>().trim().to_string()
}

/// An event of the story has happened.
pub fn event(ram: &[u8], n: i32) -> bool {
    ram.u8(EVENTS + n) & 0x7f != 0
}

/// A chest was opened.
pub fn chest(ram: &[u8], n: i32) -> bool {
    ram.u8(CHESTS + n) & 0x7f != 0
}

/// A member of the party carries this thing or wears it.
pub fn has(ram: &[u8], item: i32) -> bool {
    members(ram).iter().any(|at| (0..16).any(|i| ram.u8(at + BAG + i) & 0x7f == item))
}
