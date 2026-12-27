// SPDX-License-Identifier: GPL-3.0-only
//! What lies and stands in an act, read from work RAM: the marks to reach and the supplies, and the guards.

use shared::Bytes;

/// One of the 32 slots at $4E00 that the game's radar and item pass read. Kind 0 is a mark to reach, the others are
/// supplies. State 0 is one still there.
pub struct Site {
    pub kind: i32,
    pub x: i32,
    pub y: i32,
    pub state: i32,
}
say::fields!(Site { kind, x, y, state });

pub fn sites(ram: &[u8]) -> impl Iterator<Item = Site> + '_ {
    let slot = |at| Site { kind: ram.u16(at), x: ram.u16(at + 2), y: ram.u16(at + 4), state: ram.u16(at + 6) };
    (0x4e00..0x4f00).step_by(8).map(slot).filter(|s| s.kind <= 3 && s.state <= 2 && s.x < 512 && s.y < 256)
}

/// The name-table entry with which a site is drawn, as a piece of 2 by 2 tiles ($E0C6).
pub fn item_entry(rom: &[u8], site: &Site) -> i32 {
    let at = site.state * 12 + site.kind * 2;
    rom.u16(0xe14c + at) | rom.u16(0xe170 + at)
}

/// Whether one player plays: only then does the camera stay on them and are the figures theirs.
pub fn single(ram: &[u8]) -> bool {
    ram.u16(0x3020) == 0xffff && ram.u16(0x3000) != 0xffff
}

/// A guard at rest, in the pose it was left in: its place in the act and its name-table entry.
pub struct Guard {
    pub x: i32,
    pub y: i32,
    pub entry: i32,
}

/// The guards the game does not draw while the camera is away. Each has 32 bytes from $3040 on, up to the number at
/// $E158; bit 7 of the first marks one at rest, bit 6 one that is gone. The frame is found as the game's own drawing
/// does ($81AC), through four tables; tile numbers count from where its graphics lie in video memory now.
pub fn resting<'a>(rom: &'a [u8], ram: &'a [u8]) -> impl Iterator<Item = Guard> + 'a {
    let last = ram.u16(0xe158);
    let last = if last < (0x4e00 - 0x3040) / 32 { last } else { -1 };
    (0..=last).filter_map(move |n| guard(rom, ram, n))
}

fn guard(rom: &[u8], ram: &[u8], n: i32) -> Option<Guard> {
    let at = 0x3040 + n * 32;
    let (flags, kind, pose, frame) = (ram.u8(at), ram.u8(at + 1), ram.u8(at + 3), ram.u8(at + 5));
    let (x, y, palette) = (ram.u16(at + 6), ram.u16(at + 8), ram.u16(at + 10));
    let shown = flags & 0xc0 == 0x80 && ram.u16(0xb900 + 2 * n) & 0xc000 == 0;
    if !shown || !matches!(kind, 2..=7 | 13) || x >= 512 || y >= 256 || palette > 3 || pose > 26 {
        return None;
    }
    let by_kind = |table: i32| rom.address(table + kind * 4);
    let counts = by_kind(0x252ae);
    if counts == 0 || (counts + pose) as usize >= rom.len() || frame >= rom.u8(counts + pose) {
        return None;
    }
    let step = frame + (0..pose).map(|k| rom.u8(counts + k)).sum::<i32>();
    let pattern = rom.u16(by_kind(0x253d2) + 2 * step);
    // Only figures of 2 by 2 tiles.
    if pattern >> 8 & 15 != 5 {
        return None;
    }
    let tile = rom.u16(by_kind(0x24e4c) + 2 * (pattern & 255));
    // Which graphics are loaded ($EB20), and from which tile on ($EB00).
    let graphics = rom.u16(0x75300 + kind * 2);
    let loaded = (0..8).map(|k| (k, ram.u16(0xeb20 + 2 * k)));
    let place = loaded.take_while(|&(_, id)| id != 0).find(|&(_, id)| id == graphics)?.0;
    let entry = (tile + ram.u16(0xeb00 + 2 * place)) | (pattern & 0x3000) >> 1 | palette << 13;
    Some(Guard { x, y, entry: entry & 0xffff })
}
