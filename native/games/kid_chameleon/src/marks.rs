// SPDX-License-Identifier: GPL-3.0-only
//! What the level on screen still holds: teleporters, hidden blocks, helmets and the other prizes, from the lists the game
//! keeps in work RAM.

use crate::levels::{level_of, By, Chart, Way, ELSEWHERE, SECRET, SECRET_PLACE};
use crate::wideview::{HEIGHT_BLOCKS, LEVEL, WIDTH_BLOCKS};
use shared::Bytes;

/// In the order they are drawn: later ones lie over the earlier.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Hidden,
    Prize,
    Helmet,
    /// Where a teleporter comes out.
    Arrive,
    Pad,
    Secret,
    Flag,
}

impl Kind {
    pub const ALL: [Kind; 7] = [Kind::Hidden, Kind::Prize, Kind::Helmet, Kind::Arrive, Kind::Pad, Kind::Secret, Kind::Flag];

    pub fn name(self) -> &'static str {
        ["hidden", "prize", "helmet", "arrive", "pad", "secret", "flag"][self as usize]
    }
}

impl say::Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        self.name().say(at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Mark {
    /// In pixels of the level: the middle of the block or blocks.
    pub x: i32,
    pub y: i32,
    pub kind: Kind,
    pub sign: String,
}
say::fields!(Mark { x, y, kind, sign });

/// By helmet number, one letter each.
pub static HELMET_SIGNS: [&str; 10] = ["", "S", "C", "R", "E", "J", "K", "B", "M", "X"];

const PRIZES: i32 = 0xf8d4;
const PADS: i32 = 0xf8e0;
const HIDDEN: i32 = 0xf8ec;
/// What each of two players has taken for good: a count, then block and level. And who plays.
const TAKEN: [i32; 2] = [0xfc84, 0xfd26];
const PLAYER: i32 = 0xfc39;

/// The entries, of `size` bytes, of a list the game made when the level began.
pub fn list(ram: &[u8], pointer: i32, size: i32) -> impl Iterator<Item = i32> {
    let from = ram.u32(pointer) as i32 & 0xffff;
    let count = ram.u16(pointer - 2);
    let known = from >= 0x3b24 && from + count * size <= 0x43bc;
    (0..if known { count } else { 0 }).map(move |i| from + i * size)
}

/// Where the flag stands, in a level that has one. Some levels have rows of blocks put above the map.
pub fn flag(ram: &[u8]) -> Option<(i32, i32)> {
    let (x, y) = (ram.u16(0xfc2e), ram.u16(0xfc30));
    let there = x != 0 && y != 0 && x < ram.u16(WIDTH_BLOCKS) * 16 && y < ram.u16(HEIGHT_BLOCKS) * 16;
    there.then_some((x, y + ram.u8(0xfad2) * 16))
}

pub fn marks(ram: &[u8], rom: &[u8], chart: &Chart) -> Vec<Mark> {
    let level = ram.u16(LEVEL);
    let mut found = Vec::new();
    // `x` and `y` count blocks.
    let mark = |(x, y): (i32, i32), kind: Kind, sign: &str| Mark { x: x * 16 + 8, y: y * 16 + 8, kind, sign: sign.into() };
    let place = |entry: i32| (ram.u16(entry + 2), ram.u16(entry + 4));
    let block = |entry: i32| ram.u16(ram.u16(entry)) & 0xff00;
    // Not touched yet: the game empties a block's word when it is broken or found.
    const UNFOUND: i32 = 0x2000;
    let mut unfound = Vec::new();
    for entry in list(ram, HIDDEN, 8) {
        if block(entry) == UNFOUND && ram.u8(entry + 6) & 31 != 4 {
            unfound.push(ram.u16(entry));
            found.push(mark(place(entry), Kind::Hidden, ""));
        }
    }
    let taken_by = TAKEN[(ram.u8(PLAYER) != 0) as usize];
    let taken = |block: i32| (0..40).any(|i| ram.u16(taken_by + 4 + i * 4) == level && ram.u16(taken_by + 2 + i * 4) == block);
    for entry in list(ram, PRIZES, 8) {
        let own = ram.u16(entry);
        if block(entry) != 0xe100 && !(block(entry) == UNFOUND && unfound.contains(&own)) {
            continue;
        }
        // A life, a clock or a continue already taken here comes out as a diamond the next time.
        let (kind, sign) = match ram.u16(entry + 6) & 15 {
            n @ 2..=10 => (Kind::Helmet, HELMET_SIGNS[n as usize - 1]),
            n @ 11..=13 if !taken(own) => (Kind::Prize, ["L", "T", "N"][n as usize - 11]),
            _ => continue,
        };
        found.push(mark(place(entry), kind, sign));
    }
    let mut inside: Vec<(i32, i32)> = Vec::new();
    for entry in list(ram, PADS, 10) {
        let to = level_of(rom, ram.u8(entry + 6)).unwrap_or(-1);
        let sign = if to != level {
            let leads = |w: &Way| if to >= ELSEWHERE { w.over == to } else { w.over < 0 && w.ends[0].to == to };
            let Some(n) = chart.ways(level).iter().filter(|w| w.by == By::Pad).position(leads) else { continue };
            (n + 1).to_string()
        } else {
            // Pads that come out at one place are one way.
            let end = (ram.u16(entry + 8), ram.u8(entry + 7));
            let known = inside.iter().position(|&e| e == end);
            let n = known.unwrap_or(inside.len());
            let sign = char::from(b'a' + (n % 26) as u8).to_string();
            if known.is_none() {
                inside.push(end);
                found.push(mark((end.0, end.1 - 1), Kind::Arrive, &sign));
            }
            sign
        };
        let pad = mark(place(entry), Kind::Pad, &sign);
        // Two blocks wide.
        found.push(Mark { x: pad.x + 8, ..pad });
    }
    if level == SECRET.0 {
        found.push(Mark { x: SECRET_PLACE.0, y: SECRET_PLACE.1, kind: Kind::Secret, sign: "!".into() });
    }
    found.extend(flag(ram).map(|(x, y)| Mark { x, y, kind: Kind::Flag, sign: "F".into() }));
    found
}
