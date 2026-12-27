// SPDX-License-Identifier: GPL-3.0-only
//! The two checked cartridges: the second revision, whose addresses are used in this crate, and the first, where most of
//! the code lies $1A further on.

use shared::Bytes;

pub struct Code {
    /// What to add to an address of the second revision.
    pub moved: i32,
    /// The sprite list at $F800, and the one at $C100, goes to the chip.
    pub sent: [i32; 2],
    /// Where the trees that lean in the wind stand, how they look when they lean, the foot of one, and the third stage's
    /// rising floor.
    pub trees: i32,
    pub leaning: i32,
    pub root: i32,
    pub floor: i32,
    /// The 15 colours, from colour 1, of the status display's line and of the journey map's line.
    pub hud_colours: i32,
    pub map_colours: i32,
    /// Where the journey map's marker stands, a place across and down for each stage and half.
    pub marks: i32,
}

static REVISIONS: [Code; 2] = [
    Code {
        moved: 0,
        sent: [0x48a, 0x4b0],
        trees: 0x2eae,
        leaning: 0x3e12,
        root: 0x2ea6,
        floor: 0x31fa,
        hud_colours: 0x1812,
        map_colours: 0x17f4,
        marks: 0x4b30,
    },
    Code {
        moved: 0x1a,
        sent: [0x484, 0x4aa],
        trees: 0x2e9c,
        leaning: 0x3e32,
        root: 0x2e94,
        floor: 0x31e8,
        hud_colours: 0x1800,
        map_colours: 0x17e2,
        marks: 0x4b50,
    },
];

/// The code the addresses of this crate were read from (second revision).
const CODE: [(i32, u32); 18] = [
    (0xe196, 0x70001340),
    (0xe30e, 0x70001340),
    (0x104fa, 0x41f8f800),
    (0x10b0c, 0x36290000),
    // The chest, its two tables, the drops, the counters of the pots.
    (0x195a6, 0x246d32ce),
    (0x195ca, 0x004a0010),
    (0x1962c, 0x00040804),
    (0x1ab04, 0x54290042),
    (0x1a676, 0x532e0010),
    // Each weapon's limit of shots, and what a shot counts for.
    (0xe482, 0x0c2d0002),
    (0xe6f4, 0x0c2d0003),
    (0xeb56, 0x0c2d0002),
    (0xf1ea, 0x0c2d0001),
    (0xf290, 0x117c0002),
    (0xf524, 0x0c2d0002),
    (0xf7bc, 0x0c2d0002),
    (0xfc40, 0x0c2d0002),
    (0xfca2, 0x117c0003),
];

/// The first cells of the leaning trees and of the rising floor.
const TREES: u32 = 0x0b800b91;
const FLOOR: u32 = 0xe7d0e7d1;

/// Where the code lies in this cartridge; none for one we do not know.
pub fn of(rom: &[u8]) -> Option<&'static Code> {
    if rom.len() < 0xa0000 {
        return None;
    }
    REVISIONS.iter().find(|c| {
        rom.u32(c.trees) == TREES && rom.u32(c.floor) == FLOOR && CODE.iter().all(|&(at, code)| rom.u32(at + c.moved) == code)
    })
}
