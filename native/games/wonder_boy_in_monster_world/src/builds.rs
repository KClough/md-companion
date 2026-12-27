// SPDX-License-Identifier: GPL-3.0-only
//! The game came out in two builds, one for the US and Europe and one for Japan (Wonder Boy V: Monster World III). The code
//! is the same but lies at other addresses, and one block of the Japanese build's work RAM lies $2E bytes higher. The
//! Japanese addresses were found by matching the code instruction by instruction.

use shared::Bytes;

#[derive(Clone, Copy)]
pub struct Build {
    /// How much higher the block of work RAM from `MOVED` lies than in the US/Europe build.
    pub moved: i32,
    /// The routine that builds a frame's sprite list, and where the main loop's call of it returns.
    pub sprites: i32,
    pub sprites_done: i32,
    /// Signed chunk-base words, one per map byte.
    pub chunk_offsets: i32,
    /// The `movea.l` operand that names the directory of names, and that directory's long.
    pub names: [i32; 2],
    /// Names are in the Japanese font's codes, not ASCII.
    pub kana: bool,
    pub prices: i32,
    pub stats: i32,
    /// The picture reference of each thing, and the table of tile pages.
    pub icons: [i32; 2],
    /// Where the Start menu waits: the first page, a gear list, Item and Magic.
    pub menu_waits: [i32; 4],
    /// The small form counts every thing worn as its eighth.
    pub small_gear: bool,
    /// The last eight bytes of the ROM's $FF padding.
    padding: i32,
}

pub static WESTERN: Build = Build {
    moved: 0,
    sprites: 0x53aa,
    sprites_done: 0x4bf0,
    chunk_offsets: 0x25ca,
    names: [0x1ed8, 0x1cc10],
    kana: false,
    prices: 0x1dae,
    stats: 0x77a2,
    icons: [0x13ad0, 0x41000],
    menu_waits: [0x759e, 0x764a, 0x79b8, 0x7694],
    small_gear: true,
    padding: 0xbfff8,
};

pub static JAPANESE: Build = Build {
    moved: 0x2e,
    sprites: 0x5326,
    sprites_done: 0x4b46,
    chunk_offsets: 0x2576,
    names: [0x1eb0, 0x1c410],
    kana: true,
    prices: 0x1d86,
    stats: 0x73be,
    icons: [0x13668, 0x3f000],
    menu_waits: [0x71cc, 0x7278, 0x75d4, 0x72c2],
    small_gear: false,
    padding: 0x9fff8,
};

/// The block of work RAM that moves, by its US/Europe addresses.
const MOVED: std::ops::Range<usize> = 0x8a8c..0xa340;
/// The byte below it: the towns with cheaper prices, which the Japanese build does not have.
const CHEAPER: usize = 0x8a8b;
/// The two layers' chunk-map pointers, which point into the block.
const MAP_POINTERS: [usize; 2] = [0x9754 + 0x22, 0x97d4 + 0x22];

/// The build a ROM is, known by its own code, so that a Tweak does not hide it.
pub fn of(rom: &[u8]) -> Option<&'static Build> {
    [&WESTERN, &JAPANESE].into_iter().find(|b| {
        rom.len() as i32 > b.padding + 7
            // lea ($8AE8).w,a0 opens the sprite routine.
            && rom.u16(b.sprites) == 0x41f8
            && rom.u16(b.sprites + 2) == 0x8ae8 + b.moved
            // move.l 4(pc,d0.w),d0; rts: the price table follows it.
            && [rom.u16(b.prices - 6), rom.u16(b.prices - 4), rom.u16(b.prices - 2)] == [0x203b, 0x0004, 0x4e75]
            && rom.u32(b.names[0]) as i32 == b.names[1]
    })
}

/// Work RAM with everything where the US/Europe build has it.
pub fn western_ram(build: &Build, ram: &[u8]) -> Vec<u8> {
    let mut out = ram.to_vec();
    let moved = build.moved as usize;
    if moved == 0 {
        return out;
    }
    out.copy_within(MOVED.start + moved..MOVED.end + moved, MOVED.start);
    out[CHEAPER] = 0;
    for at in MAP_POINTERS {
        let to = out.u16(at as i32) as usize;
        if (MOVED.start + moved..MOVED.end + moved).contains(&to) {
            out[at..at + 2].copy_from_slice(&((to - moved) as u16).to_be_bytes());
        }
    }
    out
}
