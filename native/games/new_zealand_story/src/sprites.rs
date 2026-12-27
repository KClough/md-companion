// SPDX-License-Identifier: GPL-3.0-only
//! What stands outside the console's picture. The game makes a round's enemies and things when the round begins and keeps
//! each in its place, asleep or not; only then it leaves out what its own picture does not show ($B9A2). Those are laid out
//! here the way the game lays out the others ($B9EC), from the same records. Their tiles are in video memory from the start.

use crate::level::{CAMERA_X, CAMERA_Y, HEIGHT, WIDTH};
use crate::status::{ACROSS, COUNT, DOWN, THING, THINGS};
use shared::Bytes;
use widescreen::{Margins, Sprite};

const MOST: usize = 200;
const SHOWN: i32 = 0x80;
const BLINKED_OUT: i32 = 0x10;
/// In a thing's place: base tile, picture list, picture, time left of it, turned round.
const BASE: i32 = 0x1c;
const LIST: i32 = 0x1e;
const PICTURE: i32 = 0x22;
const TIMER: i32 = 0x26;
const TURNED: i32 = 0x27;

fn add(out: &mut Vec<Sprite>, x: i32, y: i32, size: i32, attr: i32) {
    if out.len() < MOST {
        out.push(Sprite { x, y, size: size & 15, attr: attr & 0xffff, bank: false });
    }
}

/// Fills `out` with the things that reach into the margins round the console's picture.
pub fn collect(rom: &[u8], ram: &[u8], Margins { left, right, top, bottom }: Margins, out: &mut Vec<Sprite>) {
    out.clear();
    if left + right + top + bottom == 0 {
        return;
    }
    let (camera_x, camera_y) = (ram.s16(CAMERA_X), ram.s16(CAMERA_Y));
    for at in (0..COUNT).map(|i| THINGS + i * THING) {
        if ram.u16(at) == 0 || ram.u8(at) & (SHOWN | BLINKED_OUT) != 0 {
            continue;
        }
        let (x, y) = (ram.s16(at + ACROSS) - camera_x, ram.s16(at + DOWN) - camera_y);
        if x < -left - 64 || x > WIDTH + right + 32 || y < -top - 64 || y > HEIGHT + bottom + 32 {
            continue;
        }
        let base = ram.u16(at + BASE);
        let turn = if ram.u8(at + TURNED) != 0 { 0x800 } else { 0 };
        if ram.u32(at + LIST) == 0 {
            // One picture that stays: its size and its entry are in the record itself.
            if ram.u8(at + TIMER) != 0 {
                add(out, x, y, ram.u8(at + PICTURE), (ram.u16(at + PICTURE + 2) ^ turn) + base);
            }
            continue;
        }
        let mut from = (ram.u32(at + PICTURE) & 0xff_ffff) as i32;
        for _ in 0..32 {
            if from + 6 >= rom.len() as i32 {
                break;
            }
            let entry = rom.u16(from);
            let flags = rom.u8(from + 2);
            from += 3;
            // Each offset is there only if its bit says so: down, across, and across for a thing turned round.
            let [down, across, turned] = [0x40, 0x20, 0x10].map(|bit| {
                if flags & bit == 0 {
                    return 0;
                }
                from += 1;
                i32::from(rom.u8(from - 1) as u8 as i8)
            });
            add(out, x + if turn != 0 { turned } else { across }, y + down, flags, (entry ^ turn) + base);
            if flags & 0x80 == 0 {
                break;
            }
        }
    }
}
