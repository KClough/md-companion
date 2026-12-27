// SPDX-License-Identifier: GPL-3.0-only
//! The things that are awake. The game keeps them alive up to 96 pixels past the picture and gives every piece of each its
//! own fixed place in the chip's list, with nine bits for the place across and none at all for one above or below the
//! picture. The pieces are counted again here, by the game's own sums, as the list goes to the chip, so that each entry
//! gets its whole place.

use shared::Bytes;

/// The list goes to the chip.
pub const SEND: u32 = 0x8c94;
pub const LIST: i32 = 0xf000;
/// Entries in the list.
pub const ENTRIES: usize = 80;
/// The things, one after the other, the first of them Bubsy, and the last one in use.
pub const THINGS: i32 = 0x1b1e;
pub const THINGS_END: i32 = 0x2a96;
pub const THING_SIZE: i32 = 0x5a;
pub const LAST_THING: i32 = 0x2dca;
/// A thing's words: its frame and the next one, its place on the screen and in the level, its first entry of the list,
/// flips, type.
pub const FRAME: i32 = 0x02;
pub const NEXT_FRAME: i32 = 0x06;
pub const SCREEN_X: i32 = 0x0a;
pub const SCREEN_Y: i32 = 0x0c;
pub const FIRST: i32 = 0x14;
const FLIPS: i32 = 0x30;
pub const TYPE: i32 = 0x32;
pub const X: i32 = 0x34;
pub const Y: i32 = 0x36;
/// In the first byte: the thing is in use.
pub const LIVE: i32 = 0x80;
/// In the second byte: not shown just now (it blinks).
const BLINKS: i32 = 4;
/// What the chip's list can hold above and below: past this an entry is put away.
const ABOVE: i32 = -31;
const BELOW: i32 = 256;

/// Gives each piece of a frame its place, from the thing's own. Every piece of a frame has the same size, 16 or 32 pixels.
pub fn pieces(word: impl Fn(i32) -> i32, frame: i32, flips: i32, [x, mut y]: [i32; 2], mut give: impl FnMut(usize, i32, i32)) {
    let long = |at: i32| (word(at) & 0xff) << 16 | word(at + 2);
    let signed = |at: i32| i32::from(word(at) as i16);
    let last = if word(frame + 0x0c) == 4 { 15 } else { 31 };
    let (left, down) = (flips & 0x800 != 0, flips & 0x1000 != 0);
    if down {
        y += signed(frame + 8) + signed(frame + 4);
    }
    let (across, high, count) = (long(frame + 0x0e), long(frame + 0x12), word(frame + 0x0a));
    for n in 0..count.clamp(0, ENTRIES as i32) {
        let (dx, dy) = (signed(across + n * 2), signed(high + n * 2));
        give(n as usize, if left { x - last - dx } else { x + dx }, if down { y - last - dy } else { y + dy });
    }
}

pub struct Things {
    /// Each entry's whole place, from the picture's corner, where it is known.
    pub place: [Option<(i32, i32)>; ENTRIES],
}

impl Default for Things {
    fn default() -> Self {
        Things { place: [None; ENTRIES] }
    }
}

impl Things {
    /// The list is on its way to the chip.
    pub fn sent(&mut self, rom: &[u8], ram: &[u8]) {
        self.place = [None; ENTRIES];
        let word = |at: i32| if (at as usize) < rom.len() { rom.u16(at) } else { ram.u16(at & 0xffff) };
        let end = ((ram.u32(LAST_THING) & 0xffff) as i32).min(THINGS_END - THING_SIZE);
        for at in (THINGS..=end).step_by(THING_SIZE as usize) {
            if ram.u8(at) & LIVE == 0 || ram.u8(at + 1) & BLINKS != 0 {
                continue;
            }
            let first = ram.u16(at + FIRST) as usize;
            let frame = (ram.u32(at + FRAME) & 0xff_ffff) as i32;
            if frame == 0 {
                continue;
            }
            let screen = [ram.s16(at + SCREEN_X), ram.s16(at + SCREEN_Y)];
            pieces(word, frame, ram.u16(at + FLIPS), screen, |n, x, y| {
                let entry = first + n;
                if entry >= ENTRIES {
                    return;
                }
                let (listed_y, listed_x) = (ram.u16(LIST + entry as i32 * 8), ram.u16(LIST + entry as i32 * 8 + 6));
                let out = y < ABOVE || y > BELOW;
                let right = (x + 128) & 0xffff == listed_x && if listed_y == 0 { out } else { y + 128 == listed_y };
                // An orb just made is listed for one picture without its frame's own offset.
                let orb = ram.u16(at + SCREEN_X) + 128 == listed_x && ram.u16(at + SCREEN_Y) + 128 == listed_y;
                // Another thing just made has a place in the list, but is not shown before its first turn.
                if right || orb {
                    self.place[entry] = Some((x, y));
                }
            });
        }
    }
}
