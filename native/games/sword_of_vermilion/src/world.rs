// SPDX-License-Identifier: GPL-3.0-only
//! The world as the cartridge holds it: the overworld, the caves, and the names of items, spells and equipment. Formats and
//! addresses are from the public disassembly (RAMPKORV/sword-of-vermilion-disassembly, src/mapdata.asm and src/dungeon.asm).
//!
//! - The overworld is 16 by 8 sectors of 16 by 16 squares: 128 pointers, row after row. Four of them (column 15, rows 4 to 7)
//!   point at the table of the caves; nobody can walk there.
//! - The caves are 44 rooms of 16 by 16 squares.
//! - A sector or room is packed: a byte under $80 is one square; $80 + n repeats the next byte n + 1 times.

use shared::Bytes;

pub const SECTORS: [i32; 2] = [16, 8];
/// Squares of a sector or a room, across and down.
pub const SECTOR: i32 = 16;
pub const LAND: [i32; 2] = [SECTORS[0] * SECTOR, SECTORS[1] * SECTOR];
pub const CAVE_ROOMS: i32 = 44;

const OVERWORLD_TABLE: i32 = 0x3dfd4;
const CAVE_TABLE: i32 = 0x4009c;
/// Tables of pointers to texts that end in $FF, and how many there are.
const ITEM_NAMES: (i32, i32) = (0x25db4, 44);
const SPELL_NAMES: (i32, i32) = (0x25e64, 23);
/// Swords from 0, shields from $14, armour from $28.
const EQUIPMENT_NAMES: (i32, i32) = (0x25ec0, 57);

/// Where a sector is missing.
pub const NOWHERE: u8 = 0xfe;

/// The letter a square has on the map.
pub fn letter(square: u8) -> u8 {
    match square {
        0 => b'.',
        1 => b'T',
        2 => b'^',
        // The rock of the caves.
        5 => b'#',
        // A house.
        0x0f => b'H',
        // The way out of a cave.
        0xff => b'X',
        // A town's gate, its number in the low bits.
        0x80..=0x8f => b'@',
        // A cave's mouth or stairs: its room is the value less $10 or $90.
        0x10.. => b'c',
        // Scenery that cannot be walked on.
        _ => b'o',
    }
}

type Room = [u8; (SECTOR * SECTOR) as usize];

fn unpack(rom: &[u8], at: i32) -> Option<Room> {
    let mut room = [0; (SECTOR * SECTOR) as usize];
    let mut packed = rom.get(at as usize..)?.iter();
    let mut n = 0;
    while n < room.len() {
        let value = *packed.next()?;
        let (square, times) = if value < 0x80 { (value, 1) } else { (*packed.next()?, usize::from(value) - 0x7f) };
        let end = room.len().min(n + times);
        room[n..end].fill(square);
        n = end;
    }
    Some(room)
}

pub struct World {
    /// `LAND` squares, row after row.
    pub overworld: Vec<u8>,
    pub caves: Vec<Option<Room>>,
    pub items: Vec<String>,
    pub spells: Vec<String>,
    pub equipment: Vec<String>,
}

fn text(rom: &[u8], at: i32) -> Option<String> {
    let bytes = rom.get(at as usize..)?;
    let text = bytes[..bytes.iter().take(32).position(|&c| c == 0xff)?].to_vec();
    text.iter().all(|c| (0x20..0x7f).contains(c)).then(|| String::from_utf8(text).ok()).flatten().filter(|t| !t.is_empty())
}

fn names(rom: &[u8], (table, count): (i32, i32)) -> Option<Vec<String>> {
    (0..count).map(|i| text(rom, rom.address(table + i * 4))).collect()
}

impl World {
    /// None for a cartridge whose names are elsewhere, such as the Japanese one.
    pub fn read(rom: &[u8]) -> Option<World> {
        let mut overworld = vec![NOWHERE; (LAND[0] * LAND[1]) as usize];
        for n in 0..SECTORS[0] * SECTORS[1] {
            let at = rom.address(OVERWORLD_TABLE + n * 4);
            let Some(sector) = (at != CAVE_TABLE).then(|| unpack(rom, at)).flatten() else { continue };
            let corner = (n / SECTORS[0] * SECTOR * LAND[0] + n % SECTORS[0] * SECTOR) as usize;
            for (y, row) in sector.chunks(SECTOR as usize).enumerate() {
                overworld[corner + y * LAND[0] as usize..][..row.len()].copy_from_slice(row);
            }
        }
        Some(World {
            overworld,
            caves: (0..CAVE_ROOMS).map(|n| unpack(rom, rom.address(CAVE_TABLE + n * 4))).collect(),
            items: names(rom, ITEM_NAMES)?,
            spells: names(rom, SPELL_NAMES)?,
            equipment: names(rom, EQUIPMENT_NAMES)?,
        })
    }
}
