// SPDX-License-Identifier: GPL-3.0-only
//! What stands in a part: the list in the cartridge, and what the game has already brought out, used up or sent away.

use crate::level::is_tall;
use shared::Bytes;

/// The list of the part: how many, then six bytes each ($45C4).
const LIST: i32 = 0x8ee;
/// Where a bit for each lies: awake now, used up or gone, brought out by something else.
const AWAKE: i32 = 0x464;
const GONE: i32 = 0x468;
const OUT: i32 = 0x46c;
/// A thing placed out of sight is there once the player has set this off at or past its place; the other way round where
/// the picture's edge is $A0.
const PASSED: i32 = 0x73e;
const EDGE: i32 = 0x766;
/// Four bytes for each kind of thing ($D9C2): how much it takes, 0 for what is only touched, the harm it does, its points.
const KINDS: i32 = 0xd9c2;
/// Touching or beating one of these brings out everything hidden near by ($5478, $54D4).
const BRINGS_OUT: [i32; 2] = [5, 11];

pub const NOTE: i32 = 0x2c;
pub const STONE: i32 = 0x1f;
pub const DOOR: i32 = 0x40;

#[derive(Clone, Copy)]
pub struct Thing {
    pub x: i32,
    /// Its foot.
    pub y: i32,
    pub kind: i32,
    /// What touching or beating it does; $60 taken away it is the game's own number for that ($5350).
    pub act: i32,
    /// How it moves, and which way it looks.
    pub moves: i32,
    pub awake: bool,
    pub gone: bool,
    /// Not there yet: something else brings it out.
    pub hidden: bool,
}

pub fn things(rom: &[u8], ram: &[u8]) -> Vec<Thing> {
    let list = ram.u32(LIST) as i32;
    if list < 0x200 || list as usize >= rom.len().saturating_sub(2) {
        return Vec::new();
    }
    let tall = is_tall(ram);
    let bit = |list: i32, n: i32| ram.u8((ram.u32(list) & 0xffff) as i32 + (n >> 3)) & (1 << (n & 7)) != 0;
    let thing = |n: i32| {
        let at = list + 2 + n * 6;
        let word = rom.u16(at);
        let along = (word & 0x7ff) * 8;
        let other = (rom.u8(at + 2) & 0x7f) * 8;
        let passed = ram.u16(PASSED);
        let reached = if ram.u16(EDGE) == 0xa0 { passed <= along } else { passed >= along };
        Thing {
            x: if tall { other } else { along },
            y: if tall { along } else { other },
            kind: rom.u8(at + 5) & 0x7f,
            act: rom.u8(at + 3) & 0x9f,
            moves: rom.u8(at + 4),
            awake: bit(AWAKE, n),
            gone: bit(GONE, n),
            hidden: word & 0x8000 == 0 && !reached && !bit(OUT, n),
        }
    };
    (0..rom.u16(list).min(160)).map(thing).collect()
}

/// What brings out a hidden thing, and how: the nearest one that does so and is still there.
pub fn bringer(rom: &[u8], all: &[Thing], hidden: &Thing) -> Option<([i32; 2], &'static str)> {
    let far = |t: &Thing| f64::from(t.x - hidden.x).hypot(f64::from(t.y - hidden.y));
    // Only what the game has awake comes out, so the two are less than a screen apart.
    let best = all
        .iter()
        .filter(|t| !t.gone && !t.hidden && BRINGS_OUT.contains(&t.act) && far(t) < 300.0)
        .min_by(|a, b| far(a).total_cmp(&far(b)))?;
    let how = match () {
        _ if best.kind == STONE => "stand",
        _ if rom.u8(KINDS + best.kind * 4) == 0 => "touch",
        _ => "beat",
    };
    Some(([best.x, best.y], how))
}
