// SPDX-License-Identifier: GPL-3.0-only
//! Ecco's air and health, and the level's name.

use crate::level::LEVEL;
use shared::ecco::chart::{part, Status};
use shared::Bytes;

/// Two signed words of Ecco's record at $FFA9D4, and what they are when full (ROM $90058, $9BB2E). When he dies his health
/// may be less than nothing.
pub const AIR: i32 = 0xaa18;
pub const HEALTH: i32 = 0xaa16;
const AIR_FULL: i32 = 0x380;
const HEALTH_FULL: i32 = 0x38;
/// A long, the address of the level's record in the cartridge, which has the name at +$20 as text, mostly in small letters.
const RECORD: i32 = 0xa7d2;
const NAME: i32 = 0x20;
const LONGEST: i32 = 32;

/// The name with capitals; empty when there is no name at that address.
pub fn level_name(rom: &[u8], record: i32) -> String {
    let text: Vec<u8> = (0..LONGEST).map(|n| rom.u8(record + NAME + n) as u8).take_while(|&c| c != 0).collect();
    if !text.iter().all(|c| c.is_ascii_alphabetic() || matches!(c, b' ' | b'\'')) {
        return String::new();
    }
    let text = String::from_utf8_lossy(&text);
    // The bay after the title, where a new game or a password is chosen.
    if text == "selection scr" {
        return "Opening bay".into();
    }
    let word = |(n, word): (usize, &str)| {
        if n > 0 && ["of", "to", "the"].contains(&word) || word.is_empty() {
            return word.to_string();
        }
        word[..1].to_ascii_uppercase() + &word[1..]
    };
    text.split(' ').enumerate().map(word).collect::<Vec<_>>().join(" ")
}

pub fn status(rom: &[u8], ram: &[u8]) -> Status {
    Status {
        level: ram.u8(LEVEL),
        name: level_name(rom, ram.address(RECORD)),
        air: part(ram.s16(AIR), AIR_FULL),
        health: part(ram.s16(HEALTH), HEALTH_FULL),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_has_capitals() {
        let named = |name: &[u8]| level_name(&[&[0; 0x20], name, &[0]].concat(), 0);
        assert_eq!([named(b"tube of medusa"), named(b"selection scr"), named(b"a\x80")], ["Tube of Medusa", "Opening bay", ""]);
    }
}
