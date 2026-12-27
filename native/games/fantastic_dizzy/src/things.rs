// SPDX-License-Identifier: GPL-3.0-only
//! The 62 objects Dizzy can carry. The cartridge has a record of 16 bytes for each at $2B68, which the game copies to
//! $FFAC62 as it begins: area, x, y, kind, number, picture, and the address of the routine that runs when the object is used.
//! That routine tests the area and then a box round Dizzy, so where each one is used is read from its code.

use crate::area::HEIGHT;
use shared::Bytes;

pub const COUNT: i32 = 62;
const TABLE: i32 = 0x2b68;
const LIVE: i32 = 0xac62;
/// The three places of the pack, an object's number or $FFFF in each. The last one is what button B uses.
pub const CARRIED: [i32; 3] = [0x82a4, 0x82a6, 0x82a8];
/// The area of an object that is carried, and that of one used up.
pub const IN_PACK: i32 = 0xffff;
pub const USED_UP: i32 = 100;
/// The x of one that somebody gives later.
const WAITS: i32 = 0xff00;

/// Where an object is used: an area, and the box in which Dizzy must stand.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Use {
    pub area: i32,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl Use {
    pub fn middle(&self) -> i32 {
        self.x + (self.width >> 1)
    }
}

pub struct Thing {
    /// Where it is as a game begins.
    pub area: i32,
    pub x: i32,
    pub y: i32,
    pub uses: Vec<Use>,
}

/// Empty for another cartridge: the first object is the key of Dizzy's own door, at 108, 40 in area 21.
pub fn read(rom: &[u8]) -> Vec<Thing> {
    if [0, 2, 4].map(|at| rom.u16(TABLE + at)) != [21, 108, 40] {
        return Vec::new();
    }
    let read = |at: i32| Thing { area: rom.u16(at), x: rom.u16(at + 2), y: rom.u16(at + 4), uses: uses(rom, rom.address(at + 12)) };
    (0..COUNT).map(|n| read(TABLE + n * 16)).collect()
}

/// The areas and boxes that a routine tests before its first `rts`.
fn uses(rom: &[u8], mut at: i32) -> Vec<Use> {
    let (mut uses, mut area) = (Vec::new(), None);
    for _ in 0..400 {
        match (rom.u16(at), rom.u16(at + 2), rom.u16(at + 4)) {
            (0x4e75, ..) => break,
            // cmpi.w #area,$80C2.w
            (0x0c78, n, 0x80c2) => (area, at) = (Some(n), at + 6),
            // tst.w $80C2.w
            (0x4a78, 0x80c2, _) => (area, at) = (Some(0), at + 4),
            // lea box(pc),a1
            (0x43fa, ..) if area.is_some() => {
                let spot = at + 2 + rom.s16(at + 2);
                let [x, y, width, height] = [0, 2, 4, 6].map(|n| rom.u16(spot + n));
                uses.extend(area.map(|area| Use { area, x, y, width, height }));
                at += 4;
            }
            _ => at += 2,
        }
    }
    uses
}

pub fn area(ram: &[u8], index: i32) -> i32 {
    ram.u16(LIVE + index * 16)
}

pub fn place(ram: &[u8], index: i32) -> [i32; 2] {
    [2, 4].map(|at| ram.u16(LIVE + index * 16 + at))
}

/// Its small picture (`pickups::sprite`).
pub fn picture(ram: &[u8], index: i32) -> i32 {
    ram.u16(LIVE + index * 16 + 10)
}

/// An object and where it lies.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Lying {
    pub index: i32,
    pub x: i32,
    pub y: i32,
}

/// The object, unless somebody gives it later or it lies nowhere.
pub fn lies(ram: &[u8], index: i32) -> Option<Lying> {
    let [x, y] = place(ram, index);
    (x < WAITS && y < HEIGHT).then_some(Lying { index, x, y })
}

/// The objects that lie in an area now.
pub fn lying(ram: &[u8], area: i32) -> impl Iterator<Item = Lying> + '_ {
    (0..COUNT).filter(move |&n| self::area(ram, n) == area).filter_map(|n| lies(ram, n))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_routine_tells_where_its_object_is_used() {
        // cmpi.w #21,$80C2.w ; a branch ; lea 6(pc),a1 ; rts ; a word ; the box
        let code = [0x0c78, 21, 0x80c2, 0x6602, 0x43fa, 6, 0x4e75, 0, 210, 40, 30, 60u16];
        let rom: Vec<u8> = code.into_iter().flat_map(u16::to_be_bytes).collect();
        assert_eq!(uses(&rom, 0), [Use { area: 21, x: 210, y: 40, width: 30, height: 60 }]);
    }
}
