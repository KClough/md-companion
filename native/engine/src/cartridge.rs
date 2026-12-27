// SPDX-License-Identifier: GPL-3.0-only
//! The cartridge's save hardware and the console region it needs, read from the ROM header. A game's own crate
//! overrides this where the header is wrong or incomplete.

use crate::eeprom::Lines;

/// Battery-backed save RAM.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SaveMemory {
    /// First and last bus address, as the header gives them.
    pub start: u32,
    pub end: u32,
    /// The byte lanes it is wired to: 0 both, 1 odd addresses only, 2 even addresses only.
    pub lane: u32,
}

impl SaveMemory {
    /// Capacity in bytes.
    pub fn size(&self) -> usize {
        let span = (self.end - self.start) as usize;
        if self.lane == 0 {
            span + 1
        } else {
            (span >> 1) + 1
        }
    }
}

/// How a cartridge keeps saved games.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Saves {
    None,
    Memory(SaveMemory),
    /// A serial EEPROM at $200000-$3FFFFF.
    Eeprom(Lines),
}

fn u32_at(d: &[u8], o: usize) -> u32 {
    u32::from_be_bytes([d[o], d[o + 1], d[o + 2], d[o + 3]])
}

/// The save RAM the header declares. None when the range is reversed, outside the cartridge area, longer than 64 KB or
/// on the wrong lane: such a header holds something else there.
pub fn header_saves(rom: &[u8]) -> Saves {
    if rom.len() < 0x200 || &rom[0x1b0..0x1b2] != b"RA" {
        return Saves::None;
    }
    let lane = match rom[0x1b2] & 0x18 {
        0x18 => 1,
        0x10 => 2,
        _ => 0,
    };
    let start = u32_at(rom, 0x1b4);
    let end = u32_at(rom, 0x1b8);
    if end < start || end >= 0x400000 || end - start >= 0x10000 || (lane != 0 && start & 1 != lane & 1) {
        return Saves::None;
    }
    Saves::Memory(SaveMemory { start, end, lane })
}

/// The console's region, as its version register reports it to the game.
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub enum Region {
    /// Overseas, 60 Hz.
    #[default]
    Overseas,
    /// Domestic, 60 Hz.
    Japan,
    /// Overseas, 50 Hz (PAL): 313 lines a frame, 240 of them active where the game asks for it, and a slower clock.
    Europe,
}

impl Region {
    /// Europe when the header names Europe alone ("E", or "8" in the newer form), otherwise overseas.
    pub fn of_header(rom: &[u8]) -> Region {
        let mut letters = rom.get(0x1f0..0x1f3).unwrap_or(&[]).iter().filter(|c| c.is_ascii_alphanumeric());
        match (letters.next(), letters.next()) {
            (Some(b'E' | b'8'), None) => Region::Europe,
            _ => Region::Overseas,
        }
    }

    /// Bit 7 overseas, bit 6 50 Hz, bit 5 no expansion unit, bits 0 to 3 the console's version.
    pub fn version_register(self) -> u32 {
        match self {
            Region::Overseas => 0xa0,
            Region::Japan => 0x20,
            Region::Europe => 0xe0,
        }
    }

    pub fn pal(self) -> bool {
        self == Region::Europe
    }

    /// Master clocks a second.
    pub fn master_clock(self) -> f64 {
        if self.pal() {
            53_203_424.0
        } else {
            53_693_175.0
        }
    }
}
