// SPDX-License-Identifier: GPL-3.0-only
//! Decompresses Nemesis and Kosinski, two formats many cartridges use for tiles and maps.

use crate::console::Bytes;
use std::collections::HashMap;

/// Tiles compressed in the Nemesis format, 32 bytes each; none when the data is not valid or holds more than `most`.
pub fn nemesis(rom: &[u8], at: usize, most: usize) -> Option<Vec<u8>> {
    let head = rom.get(at..at + 2)?.u16(0) as usize;
    let tiles = head & 0x7fff;
    if tiles == 0 || tiles > most {
        return None;
    }
    let mut at = at + 2;
    let mut next = || {
        at += 1;
        rom.get(at - 1).copied()
    };
    // The colour and the run length each code stands for.
    let mut codes: HashMap<(u8, u32), (u32, u32)> = HashMap::new();
    let mut colour = 0;
    loop {
        match next()? {
            0xff => break,
            b if b & 0x80 != 0 => colour = u32::from(b & 15),
            b => {
                codes.insert((b & 15, next()?.into()), (colour, u32::from(b >> 4 & 7) + 1));
            }
        }
    }
    let mut bit = at * 8;
    let mut read = |count: u32| {
        (0..count).try_fold(0u32, |all, _| {
            let byte = *rom.get(bit / 8)?;
            bit += 1;
            Some(all << 1 | u32::from(byte >> (7 - (bit - 1) % 8) & 1))
        })
    };
    let mut pixels = Vec::with_capacity(tiles * 64);
    while pixels.len() < tiles * 64 {
        let (mut code, mut length) = (0, 0);
        let (colour, times) = loop {
            code = code << 1 | read(1)?;
            length += 1;
            if length == 6 && code == 0x3f {
                let times = read(3)? + 1;
                break (read(4)?, times);
            }
            if let Some(&found) = codes.get(&(length, code)) {
                break found;
            }
            if length >= 8 {
                return None;
            }
        };
        pixels.extend(std::iter::repeat_n(colour as u8, times as usize));
    }
    pixels.truncate(tiles * 64);
    let mut out: Vec<u8> = pixels.chunks_exact(2).map(|two| two[0] << 4 | two[1]).collect();
    if head & 0x8000 != 0 {
        // Each row is XORed with the one before.
        for i in 4..out.len() {
            out[i] ^= out[i - 4];
        }
    }
    Some(out)
}

/// Bytes compressed in the Kosinski format; none when the data is not valid or holds more than 64 KB.
pub fn kosinski(rom: &[u8], at: usize) -> Option<Vec<u8>> {
    kosinski_to(rom, at).map(|(out, _)| out)
}

/// Bytes compressed in the Kosinski Moduled format: a word with the total size, then Kosinski streams of 4 KB each, every one
/// beginning a multiple of 16 bytes after the one before (Sega Retro, "Kosinski Moduled").
pub fn kosinski_parts(rom: &[u8], at: usize) -> Option<Vec<u8>> {
    let size = rom.get(at..at + 2)?.u16(0) as usize;
    let (mut out, mut at) = (Vec::with_capacity(size), at + 2);
    while out.len() < size {
        let (part, end) = kosinski_to(rom, at)?;
        out.extend(part);
        at += (end - at).next_multiple_of(16);
    }
    (out.len() == size).then_some(out)
}

/// The bytes, and where the compressed ones end.
fn kosinski_to(rom: &[u8], at: usize) -> Option<(Vec<u8>, usize)> {
    struct From<'a> {
        rom: &'a [u8],
        at: usize,
        flags: u32,
        left: u32,
    }
    impl From<'_> {
        fn byte(&mut self) -> Option<usize> {
            self.at += 1;
            self.rom.get(self.at - 1).map(|&b| b.into())
        }
        fn refill(&mut self) -> Option<()> {
            self.flags = (self.byte()? | self.byte()? << 8) as u32;
            self.left = 16;
            Some(())
        }
        fn bit(&mut self) -> Option<usize> {
            let bit = self.flags & 1;
            self.flags >>= 1;
            self.left -= 1;
            if self.left == 0 {
                self.refill()?;
            }
            Some(bit as usize)
        }
    }
    let mut from = From { rom, at, flags: 0, left: 0 };
    let mut out = Vec::new();
    from.refill()?;
    loop {
        if from.bit()? == 1 {
            out.push(from.byte()? as u8);
            continue;
        }
        let (back, count) = if from.bit()? == 1 {
            let (low, high) = (from.byte()?, from.byte()?);
            let back = 0x2000 - ((high & 0xf8) << 5 | low);
            match high & 7 {
                0 => match from.byte()? {
                    0 => return Some((out, from.at)),
                    1 => continue,
                    more => (back, more + 1),
                },
                count => (back, count + 2),
            }
        } else {
            let count = (from.bit()? << 1 | from.bit()?) + 2;
            (0x100 - from.byte()?, count)
        };
        let start = out.len().checked_sub(back)?;
        if out.len() + count > 0x10000 {
            return None;
        }
        for i in start..start + count {
            out.push(out[i]);
        }
    }
}
