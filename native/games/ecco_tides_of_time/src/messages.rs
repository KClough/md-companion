// SPDX-License-Identifier: GPL-3.0-only
//! The messages the game shows Ecco, read from the cartridge.
//!
//! One routine shows nearly all of them (ROM $BBD6E). From $BBE2E on it has a text to show: D3 is the message's number and
//! A3 the record that speaks. A second one shows two story messages from $BC26C on; the record is at $FFA9E0. The texts are
//! named by the longs at ROM $6534: letters ended by 0, $0A a new line, $0D a new page. Some have several parts, one for each
//! time they are heard, each ended by $0B; the game counts the times in 16 pairs at $FFD448. The font (ROM $BACF2) has
//! letters and a few signs, and shows nothing for the marks.

use crate::level::Tides;
use shared::ecco::{level_size, Ecco};
use shared::Bytes;
use std::sync::Mutex;

pub const TALK: u32 = 0xbbe2e;
pub const TALK_2: u32 = 0xbc26c;
pub const SPEAKER: i32 = 0xa9e0;
const TEXTS: i32 = 0x6534;
const PART_END: i32 = 0x0b;
/// Pairs of bytes: a message's number and how many times it was shown.
const HEARD: i32 = 0xd448;
/// The records of all things in a level.
pub const FIRST_RECORD: i32 = 0xb134;
pub const RECORD_BYTES: i32 = 0x80;
pub const RECORDS: i32 = 0x3c;
/// The most bytes read of one text, and of one part.
const LONGEST: i32 = 2000;
const LONGEST_PART: i32 = 800;

/// A message the game has begun to show, and where the one who speaks was.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Message {
    pub number: i32,
    pub part: i32,
    pub at: [i32; 2],
}

/// The console tells only the picture's code when it reaches an instruction. This is the way from there to the pages.
static TOLD: Mutex<Vec<Message>> = Mutex::new(Vec::new());

/// The messages begun since the last call.
pub fn told() -> Vec<Message> {
    TOLD.lock().map(|mut told| std::mem::take(&mut *told)).unwrap_or_default()
}

/// The processor is at `TALK` or `TALK_2`.
pub fn tell(rom: &[u8], ram: &[u8], number: u32, speaker: u32) {
    let number = (number & 0xff) as i32;
    let (record, from) = ((speaker & 0xffff) as i32, (speaker & 0xffff) as i32 - FIRST_RECORD);
    let is_record = speaker >> 16 == 0xffff && (0..RECORDS * RECORD_BYTES).contains(&from) && from % RECORD_BYTES == 0;
    let place = if is_record { [0x24, 0x28].map(|at| ram.s16(record + at)) } else { Tides::place(ram) };
    let at = level_size::<Tides>(ram).map_or([0; 2], |size| [place[0].rem_euclid(size[0]), place[1].rem_euclid(size[1])]);
    let times = (0..16).find(|n| ram.u8(HEARD + n * 2) == number).map_or(0, |n| ram.u8(HEARD + n * 2 + 1));
    let part = times.min(parts(rom, number) - 1).max(0);
    if let Ok(mut told) = TOLD.lock() {
        told.push(Message { number, part, at });
    }
}

fn start(rom: &[u8], number: i32) -> Option<i32> {
    let at = rom.address(TEXTS + number * 4);
    ((0..256).contains(&number) && at > 0 && rom.u8(at) != 0).then_some(at)
}

/// How many parts a message has; 0 when it has no text.
fn parts(rom: &[u8], number: i32) -> i32 {
    let Some(at) = start(rom, number) else { return 0 };
    1 + (at..at + LONGEST).map(|at| rom.u8(at)).take_while(|&c| c != 0).filter(|&c| c == PART_END).count() as i32
}

/// A part of a message as the game shows it, page by page. None when what is there is no text.
pub fn pages(rom: &[u8], number: i32, part: i32) -> Option<Vec<String>> {
    let first = start(rom, number)?;
    let ends = (first..first + LONGEST).take_while(|&at| rom.u8(at) != 0).filter(|&at| rom.u8(at) == PART_END);
    let mut at = if part == 0 { first } else { ends.map(|at| at + 1).take(part as usize).last().unwrap_or(first) };
    // The mark that begins a part.
    at += (rom.u8(at) == b'*' as i32) as i32;
    let mut pages = vec![String::new()];
    for at in at..at + LONGEST_PART {
        match rom.u8(at) as u8 {
            0 | 0x0b => {
                let pages = pages.iter().map(|page| page.split_whitespace().collect::<Vec<_>>().join(" "));
                let pages: Vec<String> = pages.filter(|page| !page.is_empty()).collect();
                return (!pages.is_empty()).then_some(pages);
            }
            0x0d => pages.push(String::new()),
            c @ (0x09 | 0x0a | 0x20..0x7f) => {
                let is_drawn = c.is_ascii_alphabetic() || b"!',.:?-".contains(&c);
                pages.last_mut()?.push(if is_drawn { c.to_ascii_uppercase() as char } else { ' ' });
            }
            _ => return None,
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_message_is_read_by_parts_and_pages() {
        let mut rom = vec![0; 0x7000];
        rom[TEXTS as usize + 4 * 5..][..4].copy_from_slice(&0x6900u32.to_be_bytes());
        let text = b"*Swim\nto  me\rnow!\x0b*Again\x0b\0";
        rom[0x6900..][..text.len()].copy_from_slice(text);
        assert_eq!(pages(&rom, 5, 0).unwrap(), ["SWIM TO ME", "NOW!"]);
        assert_eq!(pages(&rom, 5, 1).unwrap(), ["AGAIN"]);
        assert_eq!((parts(&rom, 5), pages(&rom, 6, 0)), (3, None));
    }
}
