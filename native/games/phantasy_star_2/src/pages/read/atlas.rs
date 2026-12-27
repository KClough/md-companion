// SPDX-License-Identifier: GPL-3.0-only
//! Every floor of every dungeon as the cartridge holds it: its walls, its ways out and where each comes up, its chests with
//! what is in them, and its locked doors.
//!
//! The tables, named as in jon13doe/SEGA_ps2_disasm and read as its routines do: `Map_LoadData` ($9064), `Obj_Move` and the
//! block look-up ($6DA4 to $7104), the object loader ($A6E) and the chest routine ($E7C0).
//!
//! - Map headers at $27C0A, 20 bytes a map: planet (bit 7) and tile set (low nibble); height and width in units of 256 pixels,
//!   a nibble each; the two layouts, packed; how the map scrolls and, in the same long's top byte, which layout is walked
//!   on; the wall flags, one byte a block; the ways out.
//! - A packed layout is a run of 32-byte pieces: a count of repeated bytes (bit 7 ends it), for each a byte and the 32 places
//!   it goes to, then the bytes of the places that are left.
//! - Wall flags: bits 0 to 3 say which quarter of a block of 32 pixels is a wall, bits 4 to 7 which leads out.
//! - Ways out: six bytes each (y, x in cells of 16 pixels; kind, 0 for a map; the map, y, x), $FF ends. A place that leads out
//!   and is not listed goes to the map's own way out, three bytes at $28546.
//! - Some blocks drop the party through the floor at a fixed distance ($718A), or in the Crevice.
//! - Objects: words at $C34 lead to each map's list, six bytes each: kind less $14 in the top six bits and its number below,
//!   x, y. Chests: a word each at $E8C2 by the chest's number: money, or bit 15 and the thing's number.

use super::floors::CHEST;
use super::maze::Place;
use shared::Bytes;
use std::collections::HashMap;
use std::sync::OnceLock;

const HEADERS: i32 = 0x27c0a;
const WAYS_OUT: i32 = 0x28546;
const DROPS: i32 = 0x718a;
const OBJECT_LISTS: i32 = 0x0c34;
const CONTENTS: i32 = 0xe8c2;
pub const MAPS: usize = 0x65;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Kind {
    Way,
    Hole,
    Out,
}

/// A way off a floor: the cells that take it, and where it comes up.
#[derive(Debug)]
pub struct Lead {
    pub kind: Kind,
    pub cells: Vec<usize>,
    pub to: Place,
}

/// What is in it: money, or the number of a thing; both 0 when it is empty.
#[derive(Debug)]
pub struct Chest {
    pub id: i32,
    pub x: i32,
    pub y: i32,
    pub meseta: i32,
    pub item: i32,
}

/// Anything else that stands on a map: a door, a person, a console. `id` is the number of its event.
#[derive(Debug)]
pub struct Thing {
    pub kind: i32,
    pub id: i32,
    pub x: i32,
    pub y: i32,
}

/// What a cell of 16 pixels is.
pub const WALL: u8 = 1;
pub const LEADS: u8 = 2;
pub const HURTS: u8 = 4;

#[derive(Debug)]
pub struct Floor {
    pub tiles: i32,
    /// In cells of 16 pixels; `blocks` are two by two of them.
    pub width: usize,
    pub height: usize,
    pub cells: Vec<u8>,
    pub leads: Vec<Lead>,
    pub chests: Vec<Chest>,
    pub things: Vec<Thing>,
    lead_at: HashMap<usize, usize>,
}

impl Floor {
    pub fn lead(&self, cell: usize) -> Option<&Lead> {
        self.lead_at.get(&cell).map(|&n| &self.leads[n])
    }
}

/// Unpacks a layout (the routine at $5F04).
fn unpack(rom: &[u8], at: i32, size: usize) -> Vec<u8> {
    let mut out = vec![0; size + 32];
    let mut from = at;
    let mut next = || {
        from += 1;
        rom.u8(from - 1) as u8
    };
    for to in (0..size).step_by(32) {
        let count = next();
        if count & 0x80 != 0 {
            break;
        }
        let piece = &mut out[to..to + 32];
        let mut done = 0u32;
        for _ in 0..count {
            let value = next();
            let mask = u32::from_be_bytes(std::array::from_fn(|_| next()));
            done |= mask;
            piece.iter_mut().enumerate().filter(|(i, _)| mask & 0x8000_0000 >> i != 0).for_each(|(_, p)| *p = value);
        }
        piece.iter_mut().enumerate().filter(|(i, _)| done & 0x8000_0000 >> i == 0).for_each(|(_, p)| *p = next());
    }
    out.truncate(size);
    out
}

/// The cartridge has the tables where the routines that use them say.
pub fn reads(rom: &[u8]) -> bool {
    let uses = [(0x9066, HEADERS), (0x6e92, WAYS_OUT), (0x7084, DROPS), (0x0a70, OBJECT_LISTS), (0xe7d8, CONTENTS)];
    rom.len() == 0xc0000 && uses.iter().all(|&(at, table)| rom.u32(at) == table as u32)
}

struct Exit {
    x: i32,
    y: i32,
    kind: i32,
    to: Place,
}

fn place(rom: &[u8], at: i32) -> Place {
    Place { map: rom.u8(at), y: rom.u8(at + 1), x: rom.u8(at + 2) }
}

fn exits(rom: &[u8], map: i32) -> Vec<Exit> {
    let from = rom.address(HEADERS + map * 20 + 14) & 0xff_ffff;
    let all = (0..200).map(|n| from + n * 6).take_while(|&at| rom.u8(at) != 0xff);
    all.map(|at| Exit { y: rom.u8(at), x: rom.u8(at + 1), kind: rom.u8(at + 2), to: place(rom, at + 3) }).collect()
}

/// Where the marked quarter at a cell leads ($6E4E on, and the drops before it).
fn leads_to(rom: &[u8], map: i32, tiles: i32, exits: &[Exit], block: i32, x: i32, y: i32) -> Option<(Kind, Place)> {
    if tiles == 3 && (0x50..=0x62).contains(&block) {
        match map {
            0x15 => return Some((Kind::Hole, Place { map: 0x14, y: 0x0c, x: 0x06 })),
            0x16 if y < 0x10 => return Some((Kind::Hole, Place { map: 0x15, y: 0x0a, x: 0x34 })),
            0x16 => return Some((Kind::Hole, Place { map: 0x15, y: 0x22, x: 0x2c })),
            _ => {}
        }
    }
    if tiles == 5 && block == 0x3a || tiles == 6 && block == 4 {
        let [down, dy, dx] = [0, 1, 2].map(|i| rom.u8(DROPS + (map - 0x4e).max(0) * 3 + i) as i8 as i32);
        return Some((Kind::Hole, Place { map: map + down, y: y + dy * 2, x: x + dx * 2 }));
    }
    // Mother Brain's doorstep starts her scene, and leads nowhere.
    if tiles == 6 && block == 0x33 {
        return None;
    }
    // The first way listed whose cell touches the block, as the game looks it up.
    let (bx, by) = (x & !1, y & !1);
    match exits.iter().find(|e| (by..=by + 2).contains(&e.y) && (bx..=bx + 2).contains(&e.x)) {
        Some(e) => (e.kind == 0).then_some((Kind::Way, e.to)),
        None => (map >= 0x10).then(|| (Kind::Out, place(rom, WAYS_OUT + (map - 4) * 3))),
    }
}

fn build(rom: &[u8], map: i32) -> Floor {
    let at = HEADERS + map * 20;
    let tiles = rom.u8(at) & 15;
    let (high, wide) = ((rom.u8(at + 1) >> 4) as usize * 8, (rom.u8(at + 1) & 15) as usize * 8);
    let flags = rom.u32(at + 10);
    let second = flags >> 24 & 0x70 != 0;
    let blocks = unpack(rom, rom.address(at + if second { 2 } else { 6 }) & 0xff_ffff, wide * high);
    let flags = (flags & 0xff_ffff) as i32;
    let exits = exits(rom, map);
    let (width, height) = (wide * 2, high * 2);
    let mut cells = vec![0; width * height];
    let mut leads: Vec<Lead> = Vec::new();
    // A drop goes straight down from each cell, so its cells are one hole only while they fall the same way.
    let mut by_key: HashMap<(Kind, i32, i32, i32), usize> = HashMap::new();
    for (n, cell) in cells.iter_mut().enumerate() {
        let (x, y) = ((n % width) as i32, (n / width) as i32);
        let block = i32::from(blocks[(n / width / 2) * wide + n % width / 2]);
        let quarter = (y & 1) * 2 + (x & 1);
        let of_block = rom.u8(flags + block);
        let wall = of_block >> quarter & 1 != 0;
        *cell = if wall { WALL } else { 0 };
        if of_block >> (quarter + 4) & 1 == 0 {
            continue;
        }
        if !wall && (tiles == 3 && block == 0x63 || tiles == 5 && matches!(block, 0x1a | 0x46 | 0x77 | 0x78)) {
            *cell |= HURTS;
        } else if let Some((kind, to)) = leads_to(rom, map, tiles, &exits, block, x, y) {
            *cell |= LEADS;
            let key = if kind == Kind::Hole { (kind, to.map, to.x - x, to.y - y) } else { (kind, to.map, to.x, to.y) };
            let lead = *by_key.entry(key).or_insert_with(|| {
                leads.push(Lead { kind, cells: Vec::new(), to });
                leads.len() - 1
            });
            leads[lead].cells.push(n);
        }
    }
    let (mut chests, mut things) = (Vec::new(), Vec::new());
    let list = OBJECT_LISTS + rom.s16(OBJECT_LISTS + map * 2);
    for at in (0..32).map(|n| list + n * 6).take_while(|&at| rom.u16(at) != 0) {
        let word = rom.u16(at);
        let (kind, group, id) = ((word >> 10) + 0x14, word >> 8 & 3, word & 0xff);
        let (x, y) = (rom.u16(at + 2) >> 4, rom.u16(at + 4) >> 4);
        if CHEST.contains(&kind) && group != 0 {
            let what = rom.u16(CONTENTS + id * 2);
            let (meseta, item) = if what & 0x8000 != 0 { (0, what & 0x7f) } else { (what, 0) };
            chests.push(Chest { id, x, y, meseta, item });
        } else {
            things.push(Thing { kind, id, x, y });
        }
    }
    let lead_at = leads.iter().enumerate().flat_map(|(n, l)| l.cells.iter().map(move |&c| (c, n))).collect();
    Floor { tiles, width, height, cells, leads, chests, things, lead_at }
}

/// The floors of one cartridge, each read when it is first asked for.
pub struct Atlas {
    rom: Vec<u8>,
    floors: Vec<OnceLock<Floor>>,
}

impl Atlas {
    /// None for a cartridge that has the tables elsewhere.
    pub fn new(rom: &[u8]) -> Option<Atlas> {
        reads(rom).then(|| Atlas { rom: rom.to_vec(), floors: (0..MAPS).map(|_| OnceLock::new()).collect() })
    }

    /// `map` is one of a dungeon, or of a land.
    pub fn floor(&self, map: i32) -> &Floor {
        self.floors[map as usize].get_or_init(|| build(&self.rom, map))
    }

    /// Every place on these maps that a way from another map comes up at.
    pub fn ways_into(&self, maps: &[i32]) -> Vec<Place> {
        let others = (0..MAPS as i32).filter(|m| !maps.contains(m));
        // Kind 1 is a building, but for the Control Tower's door in Piata, which is a map ($6ED6).
        let comes = |e: &Exit| maps.contains(&e.to.map) && (e.kind == 0 || e.kind == 1 && e.to.map == 0x3e);
        others.flat_map(|m| exits(&self.rom, m)).filter(comes).map(|e| e.to).collect()
    }
}
