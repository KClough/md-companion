// SPDX-License-Identifier: GPL-3.0-only
//! The game's sprite graphics in the ROM: pieces of up to 4 by 4 tiles, packed in one of three ways.

use shared::Bytes;

/// The pictures of a sprite piece. Flags bit 7: a run-length stream for each of the four byte columns of the tile
/// column (ROM $0259DA); bit 6 alone: the tiles as they are ($025B24); neither: one run-length stream ($025AAA).
/// None when the stream leaves the ROM.
pub fn unpack(rom: &[u8], at: usize, tiles: usize, flags: i32) -> Option<Vec<u8>> {
    let mut out = vec![0; tiles * 32];
    match flags & 0xc0 {
        0 => runs(rom, at, &mut out)?,
        0x40 => out.copy_from_slice(rom.get(at..at + tiles * 32)?),
        _ => columns(rom, at, &mut out)?,
    }
    Some(out)
}

/// A count of 1 to 128 for a code from $80 on: a run of one byte, which follows when bit 6 is set and is blank when not.
fn run(rom: &[u8], at: &mut usize, code: u8) -> Option<(usize, u8)> {
    let value = if code & 0x40 != 0 { next(rom, at)? } else { 0 };
    Some((256 - (code | 0x40) as usize, value))
}

fn next(rom: &[u8], at: &mut usize) -> Option<u8> {
    *at += 1;
    rom.get(*at - 1).copied()
}

fn columns(rom: &[u8], mut at: usize, out: &mut [u8]) -> Option<()> {
    let rows = out.len() / 4;
    for column in 0..4 {
        let mut row = 0;
        while row < rows {
            let code = next(rom, &mut at)?;
            // Below $40: that many bytes as they are. From $40: two bytes that take turns (bit 5) or $FF.
            let (count, pair) = if code >= 0x80 {
                let (count, value) = run(rom, &mut at, code)?;
                (count, Some([value; 2]))
            } else if code >= 0x40 {
                let value = if code & 0x20 != 0 { Some(next(rom, &mut at)?) } else { None };
                ((code & 0x1f) as usize, Some(value.map_or([0xff; 2], |v| [v, v.rotate_left(4)])))
            } else {
                (code as usize, None)
            };
            if count == 0 || row + count > rows {
                return None;
            }
            for i in 0..count {
                out[(row + i) * 4 + column] = match pair {
                    Some(pair) => pair[i & 1],
                    None => next(rom, &mut at)?,
                };
            }
            row += count;
        }
    }
    Some(())
}

fn runs(rom: &[u8], mut at: usize, out: &mut [u8]) -> Option<()> {
    let mut to = 0;
    while to < out.len() {
        let code = next(rom, &mut at)?;
        // Below $40: that many bytes as they are. From $40: a run of $FF.
        let (count, value) = if code >= 0x80 {
            let (count, value) = run(rom, &mut at, code)?;
            (count, Some(value))
        } else if code >= 0x40 {
            ((code & 0x3f) as usize, Some(0xff))
        } else {
            (code as usize, None)
        };
        if count == 0 || to + count > out.len() {
            return None;
        }
        match value {
            Some(value) => out[to..to + count].fill(value),
            None => {
                out[to..to + count].copy_from_slice(rom.get(at..at + count)?);
                at += count;
            }
        }
        to += count;
    }
    Some(())
}

/// One piece of a sprite descriptor: its tiles, its place from the thing's position, and the flags.
pub struct Piece {
    pub width: i32,
    pub height: i32,
    pub dx: i32,
    pub dy: i32,
    /// Bits 0 and 1: the palette line; 6 and 7: how the tiles are packed.
    pub flags: i32,
    pub tiles: usize,
}

impl Piece {
    pub fn unpack(&self, rom: &[u8]) -> Option<Vec<u8>> {
        unpack(rom, self.tiles, (self.width * self.height) as usize, self.flags)
    }
}

/// The pieces of the sprite descriptor at `at`: a count, then from byte 4 on ten bytes each. `flipped` takes the X of
/// the mirrored sprite.
pub fn pieces(rom: &[u8], at: u32, flipped: bool) -> impl Iterator<Item = Piece> + '_ {
    let at = at as i32;
    let inside = |end: i32| end as usize <= rom.len();
    let count = if at >= 0x10000 && inside(at + 14) { rom.u8(at) } else { 0 };
    let count = if count <= 8 && inside(at + 4 + count * 10) { count } else { 0 };
    (0..count).filter_map(move |n| {
        let o = at + 4 + n * 10;
        let (width, height) = (rom.u8(o), rom.u8(o + 1));
        if !(1..=4).contains(&width) || !(1..=4).contains(&height) {
            return None;
        }
        let dx = rom.u8(o + if flipped { 4 } else { 2 }) as i8 as i32;
        let dy = rom.u8(o + 3) as i8 as i32;
        Some(Piece { width, height, dx, dy, flags: rom.u8(o + 5), tiles: rom.u32(o + 6) as usize })
    })
}
