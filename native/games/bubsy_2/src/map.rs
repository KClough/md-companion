// SPDX-License-Identifier: GPL-3.0-only
//! A level as the game keeps it: a plan in work RAM, one word for every 32 x 32 pixel block, and a table of blocks in the
//! cartridge, sixteen of the chip's entries each. Switches and other moving parts change the plan itself, so what is read
//! here is always the level as it is now. The hub goes round: its plan is a ring.

use mdengine::vdp::Vdp;
use shared::Bytes;

/// The plan's memory, up to the copy of plane A.
const PLAN: i32 = 0x7000;
const PLAN_END: i32 = 0xd000;
const BLOCKS: i32 = 0x1b06;
/// Each kind of place has a record in the cartridge, which names its map; the map says where its blocks are.
const PLACES: i32 = 0x2b31c;
const PLACE_SIZE: i32 = 0x10a;
const MAP: i32 = 0x82;
/// Blocks in a row of the plan, and rows.
const ACROSS: i32 = 0x1b12;
const DOWN: i32 = 0x1b14;
/// The last rows are a store of blocks that switches and doors swap in. Nobody sees them there.
const STORE: i32 = 6;
/// Not 0 where the plan goes round.
const RING: i32 = 0x33b4;

/// Which kind of place this is, and which of its kind.
pub const WORLD: i32 = 0x396;
pub const FLOOR: i32 = 0x3a8;
/// 3 in the east wing, 0 in the west.
pub const WING: i32 = 0x362;
pub const HUB: i32 = 6;
pub const MUSIC: i32 = 7;
pub const FLIGHT: i32 = 10;
pub const BOSS: i32 = 12;
/// The small games: the pond, the pipes, under water.
pub const POND: i32 = 13;
pub const PIPES: i32 = 14;
pub const WATER: i32 = 15;

pub const CAMERA_X: i32 = 0x31f6;
pub const CAMERA_Y: i32 = 0x31f8;
/// The camera's least and greatest place across.
pub const LEAST_X: i32 = 0x1afc;
pub const MOST_X: i32 = 0x1afa;

/// Cells of the picture that may differ from the plan.
const DIFFERENT: usize = 60;

/// Code of the checked cartridge: the plan's reader, the drawing of a thing, the making of one, the list sent to the chip,
/// the item button, the zones.
const CODE: [(i32, &[i32]); 10] = [
    (0x13df8, &[0xd7f9, 0x00ff, 0x1b06]),
    (0x37a8, &[0x23c2, 0x00ff, 0x1b0e]),
    (0xdfc8, &[0x4e56, 0xfffa, 0x48e7]),
    (0xde70, &[0x4e56, 0xffe8, 0x48e7]),
    (0xe55a, &[0x48e7, 0x3c18, 0x342f]),
    (0x8c94, &[0x20bc, 0x9402, 0x9300]),
    (0x9a5e, &[0x2679, 0x00ff, 0x2dc6]),
    (0x14f1e, &[0x5279, 0x00ff, 0x041c]),
    (0x5cc0, &[0x302c, 0x0008]),
    (0x1b7d0, &[1, 25, 10, 5]),
];

/// False for a copy whose code lies elsewhere or was changed there.
pub fn same_code(rom: &[u8]) -> bool {
    rom.len() >= 0x200000 && CODE.iter().all(|&(at, words)| (0..).zip(words).all(|(i, &w)| rom.u16(at + i * 2) == w))
}

#[derive(Clone, Copy, Default)]
pub struct Ground {
    /// The level's size in cells of 8 pixels, without the store.
    pub width: i32,
    pub height: i32,
    pub ring: bool,
    across: i32,
    /// Its blocks in the cartridge: another level, or the page of scores, has others.
    blocks: u32,
}

impl Ground {
    /// None when no level is there.
    pub fn read(ram: &[u8], rom: &[u8]) -> Option<Ground> {
        let world = ram.u16(WORLD);
        let across = ram.u16(ACROSS);
        let down = ram.u16(DOWN);
        if !(HUB..=WATER).contains(&world) || across == 0 || down <= STORE || PLAN + across * down * 2 > PLAN_END {
            return None;
        }
        // The title, the cards and the pages of scores have a map of their own, under the last level's number.
        let map = rom.u32(PLACES + world * PLACE_SIZE + MAP);
        let blocks = ram.u32(BLOCKS);
        let own = map.wrapping_add(rom.u32(map as i32 + 4));
        (blocks == own).then(|| Ground {
            width: across * 4,
            height: (down - STORE) * 4,
            ring: ram.u16(RING) != 0,
            across,
            blocks,
        })
    }

    /// False once another plan has taken this one's place.
    pub fn same(&self, ram: &[u8]) -> bool {
        ram.u32(BLOCKS) == self.blocks && ram.u16(ACROSS) == self.across
    }

    /// The chip's entry for a cell of the plan.
    pub fn entry(&self, ram: &[u8], rom: &[u8], x: i32, y: i32) -> i32 {
        let x = if self.ring { x.rem_euclid(self.width.max(1)) } else { x };
        if x < 0 || y < 0 || x >= self.width || y >= self.height {
            return 0;
        }
        let block = ram.u16(PLAN + ((y >> 2) * self.across + (x >> 2)) * 2);
        rom.u16(self.blocks as i32 + block * 32 + ((y & 3) * 4 + (x & 3)) * 2)
    }

    /// True while the ground in the console's picture is this plan.
    pub fn on_screen(&self, vdp: &Vdp, ram: &[u8], rom: &[u8], [camera_x, camera_y]: [i32; 2]) -> bool {
        if vdp.reg[12] & 0x81 != 0x81 || vdp.reg[16] != 1 || vdp.reg[11] & 4 != 0 {
            return false;
        }
        let plane = (i32::from(vdp.reg[2]) & 0x38) << 10;
        let [x0, y0] = [(camera_x + 7) >> 3, (camera_y + 7) >> 3];
        let cells = (y0..y0 + 27).flat_map(|y| (x0..x0 + 39).map(move |x| (x, y)));
        let differs = |&(x, y): &(i32, i32)| self.entry(ram, rom, x, y) != vdp.vram[..].u16(plane + (y & 31) * 128 + (x & 63) * 2);
        cells.filter(differs).nth(DIFFERENT).is_none()
    }
}

/// A part of the level where Up does something, or in the plane levels flying in, in cells of 8 pixels.
pub struct Zone {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
    pub kind: i32,
    /// Where a way leads, by how far the game is on.
    pub to: [i32; 2],
}

/// The kinds: a switch, a way to another part of the level (two kinds), a way into a level, a small game.
pub const WAY: i32 = 2;
pub const ENTRANCE: i32 = 3;
pub const GAME: i32 = 4;
pub const SHAFT: i32 = 5;
const ZONES: i32 = 0x19aa;
const ZONE_SIZE: usize = 22;
/// 0 to 2: how hard the game is, from the floor chosen first. A way can lead elsewhere on each.
const HARD: i32 = 0x199e;

/// The level's zones, from its list in the cartridge.
pub fn zones<'a>(ram: &[u8], rom: &'a [u8]) -> impl Iterator<Item = Zone> + 'a {
    let from = ram.u32(ZONES) as usize;
    let hard = ram.u16(HARD).min(2);
    let list = rom.get(from..).filter(|_| from != 0).unwrap_or_default();
    list.chunks_exact(ZONE_SIZE).take(64).take_while(|zone| zone.u16(8) != 0).map(move |zone| {
        let word = |n: i32| zone.u16(n * 2);
        // The high bit says which way Bubsy faces after it.
        let to = [word(5 + hard * 2) & 0x7fff, word(6 + hard * 2) & 0x7fff];
        Zone { left: word(0), top: word(1), right: word(2), bottom: word(3), kind: word(4), to }
    })
}
