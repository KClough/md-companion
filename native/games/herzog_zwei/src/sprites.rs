// SPDX-License-Identifier: GPL-3.0-only
//! Herzog Zwei's far sprites: the units, the computer's mech and the outposts' bars the game keeps past the picture, as its
//! own sprite builder would place them if the screen were wider.
//!
//! Read from the US/Europe cartridge's sprite builder (the routine at $47CA and the ones it calls):
//!   Units: one list of 100 records of $50 bytes (both sides'). A record is drawn when its flags byte has bit 7 (in use)
//!   and not bit 3 (carried: drawn with the jet). Its sprite is the record's size word (+$20, the size in the high byte)
//!   and attribute word (+$1E) at its place (+$10, +$12). A turret (+$28 bit 7) adds a sprite in front with the attribute
//!   +$2C; a unit out of fuel (+$1A) or ammo (+$18) adds a 16 by 16 marker ($2590) in front of both, shown in the first 40
//!   of every 64 frames ($FFDC22).
//!   The other side's mech: 32 by 32 at its place, its attribute the word the builder keeps at $FF8050 (in robot form less
//!   bits $9800); in jet form its shadow ($A570) behind it, moved right by the altitude byte (+$0D).
//!   Outposts' bars: each record in use (bit 7; the list stops at the first unused one) gives up to two bars, one cell wide
//!   and +$02 / +$03 cells high (none at 0), tiles $A594 and $A598, 24 pixels left of and 16 right of its place (+$04), 24
//!   above it (+$06).
//!   Shots: one list of 64 records of $20 bytes at $FFACD4; in use with bit 7, in the air with bit 2. Those in the air are
//!   drawn in front of the units, those on the ground (the first 24 records, then 24 from $FFB0D4) behind them. A shot is 8
//!   by 8, or 16 by 16 with bit 5, its attribute word at +$0E, its place at +$02, +$04 (explosions are in the same list).
//!   A sprite's place on the screen is its place in the world less the view's origin (checked against the chip's sprite
//!   table, unit by unit, while flying in all four directions).

use crate::panels::{MECHS, OUTPOSTS, POSTS, POST_SIZE, SIDE_UNITS, UNIT_LISTS, UNIT_SIZE};
use shared::Bytes;
use widescreen::Sprite;

/// The attribute word the builder keeps for the other side's mech.
const MECH2_ATTR: i32 = 0x8050;
/// The blink counter (0 to 63): markers show while it is under 40.
const BLINK: i32 = 0xdc22;
const BLINK_SHOWN: i32 = 0x28;
const MARKER: i32 = 0x2590;
const SHADOW: i32 = 0xa570;
/// By side: the place beside the outpost, and the tile.
const BARS: [(i32, i32); 2] = [(-24, 0xa594), (16, 0xa598)];
const BIG: i32 = 0x0f;
const MIDDLE: i32 = 0x05;
const SHOTS: i32 = 0xacd4;
const SHOT_SIZE: i32 = 0x20;

/// Every sprite the builder would place for the player's view if nothing were off screen, front first, in world pixels.
pub fn far_pieces(ram: &[u8]) -> Vec<Sprite> {
    let mut out = Vec::new();
    let mut put = |x, y, size, attr| out.push(Sprite { x, y, size, attr, bank: false });
    let mech = MECHS[1];
    if ram.u8(mech) & 0xa0 == 0x80 {
        let (x, y) = (ram.u16(mech + 0x10), ram.u16(mech + 0x12));
        let jet = ram.u16(mech + 0x2c) != 0;
        let attr = ram.u16(MECH2_ATTR);
        put(x, y, BIG, if jet { attr } else { attr & 0x67ff });
        let altitude = ram.u8(mech + 0x0d);
        if jet && altitude != 0 {
            put(x + altitude, y, BIG, SHADOW);
        }
    }
    for p in (0..OUTPOSTS).map(|i| POSTS + i * POST_SIZE).take_while(|&p| ram.u8(p) & 0x80 != 0) {
        for (b, (dx, attr)) in (0..).zip(BARS) {
            let cells = ram.u8(p + 2 + b);
            if cells != 0 {
                put(ram.u16(p + 4) + dx, ram.u16(p + 6) - 24, (cells - 1) & 0x0f, attr);
            }
        }
    }
    let shot = |i: i32, air: bool| {
        let s = SHOTS + i * SHOT_SIZE;
        let flags = ram.u8(s);
        let size = if flags & 0x20 != 0 { MIDDLE } else { 0 };
        (flags & 0x80 != 0 && (flags & 0x04 != 0) == air).then(|| (ram.u16(s + 2), ram.u16(s + 4), size, ram.u16(s + 0x0e)))
    };
    (0..64).filter_map(|i| shot(i, true)).for_each(|(x, y, size, attr)| put(x, y, size, attr));
    let marks = ram.u16(BLINK) < BLINK_SHOWN;
    for u in (0..SIDE_UNITS * 2).map(|i| UNIT_LISTS[0] + i * UNIT_SIZE) {
        let flags = ram.u8(u);
        if flags & 0x80 == 0 || flags & 0x08 != 0 {
            continue;
        }
        let (x, y, size) = (ram.u16(u + 0x10), ram.u16(u + 0x12), ram.u8(u + 0x20) & 0x0f);
        if marks && (ram.u16(u + 0x1a) == 0 || ram.u16(u + 0x18) == 0) {
            put(x, y, MIDDLE, MARKER);
        }
        if ram.u8(u + 0x28) & 0x80 != 0 {
            put(x, y, size, ram.u16(u + 0x2c));
        }
        put(x, y, size, ram.u16(u + 0x1e));
    }
    (0..24).chain(32..56).filter_map(|i| shot(i, false)).for_each(|(x, y, size, attr)| put(x, y, size, attr));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_unit_out_of_fuel_has_its_marker_in_front_while_it_blinks() {
        let mut ram = vec![0; 0x10000];
        let u = UNIT_LISTS[0] as usize;
        (ram[u], ram[u + 0x20], ram[u + 0x19]) = (0x80, 0x05, 9);
        let attrs = |ram: &[u8]| far_pieces(ram).iter().map(|s| s.attr).collect::<Vec<_>>();
        assert_eq!(attrs(&ram), [MARKER, 0]);
        ram[BLINK as usize + 1] = BLINK_SHOWN as u8;
        assert_eq!(attrs(&ram), [0]);
    }
}
