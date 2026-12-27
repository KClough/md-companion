// SPDX-License-Identifier: GPL-3.0-only
//! An enemy's tiles are copied to a place of its own in video memory for each picture of it, and only while it is near the
//! console's picture ($87C8). Past that they are missing, or another picture's: here they come from the cartridge, into a
//! bank of our own.

use shared::Bytes;

const TILES: i32 = 0x800;
/// By kind of enemy: its pictures, each a list of copies: length, source and place.
const PICTURES: i32 = 0x8774;
const KINDS: i32 = 13;
/// The places in video memory: this many tiles for each slot.
const OWN_TILES: i32 = 0x2e4;
const EACH: i32 = 0x30;
/// In a thing: its kind of pictures, its slot, the picture whose tiles stand in video memory, its picture, its first tile.
const KIND: i32 = 0x40;
const SLOT: i32 = 0x41;
const COPIED: i32 = 0x42;
const PICTURE: i32 = 0x10;
const FIRST: i32 = 0x14;

pub struct TileBank {
    pub bytes: Vec<u8>,
    /// Counts what was copied in.
    pub copies: u32,
    /// The first tile of each picture here, by kind and picture.
    places: Vec<(i32, i32)>,
    next: i32,
}

impl Default for TileBank {
    fn default() -> Self {
        TileBank { bytes: vec![0; TILES as usize * 32], copies: 0, places: Vec::new(), next: 0 }
    }
}

impl TileBank {
    /// What to add to a thing's tile numbers to find them here; 0 where video memory has them; none where nobody does.
    pub fn move_to(&mut self, rom: &[u8], ram: &[u8], thing: i32, started: bool) -> Option<i32> {
        let first = ram.u16(thing + FIRST) & 0x7ff;
        if first != OWN_TILES + ram.u8(thing + SLOT) * EACH {
            return Some(0);
        }
        let picture = ram.u8(thing + PICTURE);
        if started && ram.u8(thing + COPIED) == picture {
            return Some(0);
        }
        let key = ram.u8(thing + KIND) * 256 + picture;
        let at = match self.places.iter().find(|p| p.0 == key) {
            Some(&(_, at)) => at,
            None => {
                if self.next + EACH > TILES {
                    self.next = 0;
                }
                let at = self.next;
                self.copy(rom, ram.u8(thing + KIND), picture, at * 32)?;
                self.next += EACH;
                self.places.retain(|p| p.1 != at);
                self.places.push((key, at));
                at
            }
        };
        Some(at - first)
    }

    fn copy(&mut self, rom: &[u8], kind: i32, picture: i32, to: i32) -> Option<()> {
        if kind >= KINDS {
            return None;
        }
        let pictures = rom.address(PICTURES + kind * 4);
        if pictures < 0 || (pictures + picture * 2) as usize >= rom.len() {
            return None;
        }
        let mut at = pictures + rom.u16(pictures + picture * 2);
        let count = rom.u16(at);
        if !(1..=16).contains(&count) {
            return None;
        }
        at += 2;
        self.copies += 1;
        for _ in 0..count {
            // The chip's own words: the length's and the source's bytes, each after its register's number.
            let length = (rom.u8(at + 3) << 8 | rom.u8(at + 1)) * 2;
            let from = ((rom.u8(at + 9) & 0x7f) << 16 | rom.u8(at + 7) << 8 | rom.u8(at + 5)) * 2;
            let place = rom.u16(at + 10);
            if place + length > EACH * 32 || (from + length) as usize > rom.len() {
                return None;
            }
            self.bytes[(to + place) as usize..][..length as usize].copy_from_slice(&rom[from as usize..][..length as usize]);
            at += 12;
        }
        Some(())
    }
}
