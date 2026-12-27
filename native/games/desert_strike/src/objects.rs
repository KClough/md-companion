// SPDX-License-Identifier: GPL-3.0-only
//! The games' own records of what is on a level.
//!
//! Structures are what the game stamps on plane A: buildings, tents, pads, the ship. A record points at the placement in
//! force, a piece header (long) and its rectangle in cells (y0, x0, y1, x1), and at the one the level started with, which
//! points back. Destroying a structure puts the rubble's placement there and leaves its armour at 0 or under. Armour of
//! 10,000 cannot be destroyed.
//!
//! Things are enemies, pickups, people and landing zones. A record begins with a long to its placement, whose first long
//! is the record of its kind and whose +8 points back. That record has a kind number at +$A, which the game's map list uses.
//!
//! A campaign's map list is a count and twelve bytes an entry: a long to the entry's page (its first byte is the kind, the
//! long at +6 the kind's record for one without a number), a long to a colour byte and the name, the mission's number, and
//! the number of the mission that must be done before the map shows where this one is.

use crate::facts::*;
use crate::level::{in_ram, in_rom, Level, Piece, BANKED};
use shared::Bytes;

/// Armour of what the game does not let the player destroy.
const NEVER: i32 = 10000;

pub struct Structure {
    /// Its record in work RAM.
    pub at: i32,
    /// ROM: the placement in force and the piece it names.
    pub placement: i32,
    pub piece: i32,
    /// The piece's top-left cell.
    pub cell_x: i32,
    pub cell_y: i32,
    /// The middle, in world pixels.
    pub x: i32,
    pub y: i32,
    /// On the map: the ship that brings the helicopter is taken off once it has sailed away.
    pub present: bool,
    pub armour: i32,
    /// 0 for most.
    pub kind: i32,
    /// Added to every tile's entry.
    pub attribute: i32,
    /// It has a type and can be destroyed.
    pub target: bool,
    pub destroyed: bool,
}

/// The structures; none while no level is in play.
pub fn structures(ram: &[u8], rom: &[u8], facts: &ObjectFacts) -> Vec<Structure> {
    let r = &facts.records;
    let Some(end) = in_ram(ram.u32(facts.structures_end)) else { return Vec::new() };
    if end <= facts.structures || end > 0xa000 || (end - facts.structures) % r.structure != 0 {
        return Vec::new();
    }
    let read = |at: i32| {
        let (placement, first) = (ram.address(at + r.placement), ram.address(at + r.first));
        if !in_rom(rom, placement, 0x10) || !in_rom(rom, first, r.back + 4) || rom.u32(first + r.back) != 0xff0000 | at as u32 {
            return None;
        }
        let piece = rom.address(placement);
        if !in_rom(rom, piece, 0x20) {
            return None;
        }
        let armour = ram.s16(at + r.armour);
        let kind_record = rom.address(first + r.type_at);
        let of_type = |field: i32| if in_rom(rom, kind_record, field + 2) { rom.u16(kind_record + field) } else { 0 };
        let start = if in_rom(rom, kind_record, 0xc) { rom.u16(kind_record + 0xa) } else { NEVER };
        let typed = r.typed.map_or(start > 0, |field| ram.u32(at + field) != 0);
        let (middle, base) = if r.middle.in_ram { (ram, at) } else { (rom, first) };
        Some(Structure {
            at,
            placement,
            piece,
            cell_y: rom.u16(placement + 4),
            cell_x: rom.u16(placement + 6),
            y: middle.u16(base + r.middle.y),
            x: middle.u16(base + r.middle.x),
            present: r.present.is_none_or(|field| ram.u8(at + field) & 1 != 0),
            armour,
            kind: if r.kind_in_type { of_type(r.kind) } else { rom.u16(first + r.kind) },
            attribute: r.attribute.map_or(0, of_type),
            target: typed && start < NEVER,
            destroyed: typed && (placement != first || armour <= 0),
        })
    };
    // One that does not read means that this is no level.
    (facts.structures..end).step_by(r.structure as usize).map(read).collect::<Option<_>>().unwrap_or_default()
}

pub struct Thing {
    pub at: i32,
    /// ROM: the record of its kind, and the number that holds, 0 for none.
    pub record: i32,
    pub kind: i32,
    pub flags: i32,
    /// In world pixels.
    pub x: i32,
    pub y: i32,
    pub armour: i32,
    /// Its live object in work RAM while the game runs it, near the player.
    pub object: Option<i32>,
    /// Where one that moves is now.
    pub moved: Option<(i32, i32)>,
    /// What winching it up does, -1 where the game does not say.
    pub pickup: i32,
    /// The winch has it.
    pub taken: bool,
    /// The game wakes it as the camera nears: it is not kept inside a structure.
    pub wakes: bool,
}

pub fn things(ram: &[u8], rom: &[u8], facts: &ObjectFacts) -> Vec<Thing> {
    let r = &facts.records;
    let mut out = Vec::new();
    let Some(start) = in_ram(ram.u32(facts.things_start)).filter(|&at| at >= 0x4000) else { return out };
    for at in (start..=0x10000 - r.thing).step_by(r.thing as usize) {
        let placement = ram.address(at);
        if !in_rom(rom, placement, 0x10) || rom.u32(placement + 8) != 0xff0000 | at as u32 {
            if r.thing_gaps {
                continue;
            }
            break;
        }
        let record = rom.address(placement);
        let (place, base) = if r.thing_at.in_ram { (ram, at) } else { (rom, placement) };
        let flags = ram.u16(at + r.thing_flags);
        let object = ram.u32(at + r.thing_live);
        out.push(Thing {
            at,
            record,
            kind: if in_rom(rom, record, 0xc) { rom.u16(record + 0xa) } else { 0 },
            flags,
            x: place.u16(base + r.thing_at.x),
            y: place.u16(base + r.thing_at.y),
            armour: ram.s16(at + r.thing_armour),
            object: (object != 0).then_some((object & 0xffff) as i32),
            pickup: r.pickup.filter(|field| in_rom(rom, record, field + 1)).map_or(-1, |field| rom.u8(record + field) & 15),
            taken: r.taken.is_some_and(|field| ram.u8(at + field) == 2),
            wakes: flags & r.wakes.0 == r.wakes.1,
            moved: r.moved.filter(|m| flags & m.0 != 0).map(|(_, x, y)| (ram.u16(at + x), ram.u16(at + y))),
        });
    }
    out
}

/// An entry of the game's own map list.
#[derive(Clone)]
pub struct MapEntry {
    /// As the ROM has it, without its number.
    pub name: String,
    pub kind: i32,
    pub record: i32,
    /// ROM: what the Mission page shows of it.
    pub page: i32,
    /// From 1; 0 for what is no mission.
    pub mission: i32,
    /// The mission that must be done before the map shows where this one is, 0 for none.
    pub after: i32,
}

/// The readable letters at a place of the ROM or of work RAM, `most` of them.
pub fn text(bytes: &[u8], at: i32, most: usize) -> String {
    let all = bytes.get(at.max(0) as usize..).unwrap_or(&[]);
    all.iter().take(most).take_while(|b| (0x20..0x7f).contains(*b)).map(|&b| b as char).collect()
}

/// The map list of a campaign, from 0.
pub fn map_list(rom: &[u8], facts: &ObjectFacts, campaigns: i32, campaign: i32) -> Vec<MapEntry> {
    let list = if (0..campaigns).contains(&campaign) { rom.address(facts.map_lists + campaign * 4) } else { 0 };
    let count = rom.u16(list);
    if !in_rom(rom, list, 2) || !(1..=24).contains(&count) || !in_rom(rom, list, 2 + count * 12) {
        return Vec::new();
    }
    let read = |i: i32| {
        let e = list + 2 + i * 12;
        let (page, label) = (rom.address(e), rom.address(e + 4));
        if !in_rom(rom, page, 10) || !in_rom(rom, label, 2) {
            return None;
        }
        let name = text(rom, label + 1, 32);
        let number = name.len() - name.trim_start_matches(|c: char| c.is_ascii_digit()).len();
        let name = if number > 0 { name[number..].strip_prefix('.').unwrap_or(&name) } else { &name };
        Some(MapEntry {
            name: name.trim().into(),
            kind: rom.u8(page),
            record: rom.address(page + 6),
            page,
            mission: rom.u8(e + 8),
            after: rom.u8(e + 9),
        })
    };
    (0..count).map(read).collect::<Option<_>>().unwrap_or_default()
}

/// Whether the game's map screen names a mission and shows where it is.
pub fn is_revealed(ram: &[u8], entry: &MapEntry, facts: &ObjectFacts, campaign: i32) -> bool {
    let done = |mission: i32| (1..=8).contains(&mission) && ram.s16(facts.progress + (mission - 1) * 2) >= 0;
    let first = (1..=8).find(|&mission| !done(mission)).unwrap_or(9);
    let named = !facts.one_by_one.contains(&campaign) || done(entry.mission) || entry.mission == first;
    named && (entry.after == 0 || done(entry.after))
}

/// The entry of the map list a thing belongs to: by its kind number, or by its kind's record for an entry that is no
/// mission (a mission's page names a record too, but not that of its targets).
pub fn entry_of(list: &[MapEntry], thing: &Thing) -> Option<usize> {
    list.iter().position(|e| thing.kind != 0 && e.kind == thing.kind || e.mission == 0 && e.record == thing.record)
}

/// The mission a structure is a target of.
pub fn mission_of(list: &[MapEntry], s: &Structure) -> Option<usize> {
    list.iter().position(|e| s.kind != 0 && e.mission > 0 && e.kind == s.kind)
}

/// Stamps a structure's piece into `cells`, an entry for each cell of the level, as the game's copy loop makes them.
pub fn stamp(cells: &mut [i32], level: &Level, rom: &[u8], s: &Structure, base: i32) {
    let Some(p) = Piece::read(rom, s.piece) else { return };
    for y in 0..p.height.min(level.height - s.cell_y) {
        for x in 0..p.width.min(level.width - s.cell_x) {
            let cell = &mut cells[((s.cell_y + y) * level.width + s.cell_x + x) as usize];
            let c = p.cell(x, y);
            // Cell 0 of a word piece is its set's first tile, an empty one: it does not cover a neighbour.
            if c == 0 && (p.bytes || *cell != 0) {
                continue;
            }
            *cell = (c + (base & 0xffff) + p.add + s.attribute) & 0xffff | base & BANKED;
        }
    }
}
