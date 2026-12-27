// SPDX-License-Identifier: GPL-3.0-only
//! A side view's map, unpacked from the ROM for the fight at its end.
//!
//! In play the map is read from work RAM. At a side view's end the game stops the camera and unpacks the guardian's graphics
//! over the block tables ($00773E), so for the fight the same map is made here, laid out as the game's loader does
//! ($0071D0):
//!   $020002 + 32 x (stage - 1) + 16: two records of offset (from $020000) and packed length, the second for the map.
//!   Unpacked: the number of plane A blocks, of plane B blocks, the blocks (16 and 32 bytes each), plane B's columns,
//!   plane A's columns (8 bytes a column).
//! The packing ($00650C) is that of the old "compress" and ARC programs: codes of 9 to 12 bits that name longer and longer
//! strings, 256 to start afresh, then runs written as byte, $90, count.

use shared::Bytes;

const RECORDS: i32 = 0x20002;
const DATA: i32 = 0x20000;
const CLEAR: usize = 256;
const MOST_CODES: usize = 4096;
const RUN: u8 = 0x90;

/// How many columns of 32 pixels the game's loader puts in the side view's maps, by plane.
pub fn side_columns(plane: usize, stage: i32) -> i32 {
    match (stage & 1, plane) {
        (0, 0) => 504,
        (0, _) => 256,
        (_, 0) => 256,
        _ => 132,
    }
}

/// The codes in `packed`. They come in groups of eight, `width` bytes a group; a new width starts a new group.
struct Codes<'a> {
    packed: &'a [u8],
    group: usize,
    in_group: usize,
    width: usize,
}

impl Codes<'_> {
    fn widen(&mut self, to: usize) {
        if self.in_group > 0 {
            self.group += self.width;
        }
        (self.in_group, self.width) = (0, to);
    }

    fn next(&mut self) -> Option<usize> {
        if self.in_group == 8 {
            self.widen(self.width);
        }
        let bit = self.in_group * self.width;
        if self.group + (bit + self.width).div_ceil(8) > self.packed.len() {
            return None;
        }
        self.in_group += 1;
        let byte = |n: usize| self.packed.get(self.group + bit / 8 + n).map_or(0, |&b| (b as usize) << (n * 8));
        Some((byte(0) | byte(1) | byte(2)) >> (bit & 7) & ((1 << self.width) - 1))
    }
}

/// Undoes the runs.
#[derive(Default)]
struct Runs {
    out: Vec<u8>,
    last: u8,
    run: bool,
}

impl Runs {
    fn put(&mut self, byte: u8) {
        match (self.run, byte) {
            (true, 0) => self.out.push(RUN),
            (true, count) => self.out.extend((1..count).map(|_| self.last)),
            (false, RUN) => {}
            _ => {
                self.last = byte;
                self.out.push(byte);
            }
        }
        self.run = !self.run && byte == RUN;
    }
}

fn unpack(packed: &[u8]) -> Vec<u8> {
    let mut codes = Codes { packed, group: 0, in_group: 0, width: 9 };
    let mut runs = Runs::default();
    // Each string is another one and a byte more.
    let mut strings: Vec<(usize, u8)> = Vec::with_capacity(MOST_CODES);
    let mut previous = None;
    let mut text = Vec::new();
    loop {
        let named = CLEAR + 1 + strings.len();
        if named > (1 << codes.width) - 1 && codes.width < 12 {
            codes.widen(codes.width + 1);
        }
        let Some(code) = codes.next() else { return runs.out };
        if code == CLEAR {
            strings.clear();
            previous = None;
            codes.widen(9);
            continue;
        }
        // A code not named yet is the previous string and its own first byte again.
        let again = previous.filter(|_| code >= named);
        let mut from = again.unwrap_or(code);
        text.clear();
        while let Some(&(before, last)) = from.checked_sub(CLEAR + 1).and_then(|n| strings.get(n)) {
            text.push(last);
            from = before;
        }
        let first = from as u8;
        text.push(first);
        text.iter().rev().for_each(|&byte| runs.put(byte));
        if again.is_some() {
            runs.put(first);
        }
        if let Some(previous) = previous.filter(|_| named < MOST_CODES) {
            strings.push((previous, first));
        }
        previous = Some(code);
    }
}

/// A side view's block tables and columns at the places where the game keeps them in work RAM.
pub fn side_map(rom: &[u8], stage: i32) -> Vec<u8> {
    let record = RECORDS + (stage - 1) * 32 + 16 + 8;
    let from = (DATA + rom.address(record)) as usize;
    let data = unpack(rom.get(from..from.saturating_add(rom.u32(record + 4) as usize)).unwrap_or(&[]));
    let mut map = vec![0; 0x5000];
    let (blocks_a, blocks_b) = (data[..].u8(0) as usize * 16, data[..].u8(1) as usize * 32);
    let mut rest = data.get(2..).unwrap_or(&[]);
    let columns = |plane| side_columns(plane, stage) as usize * 8;
    for (to, count) in [(0x0000, blocks_a), (0x1000, blocks_b), (0x3000, columns(1)), (0x4000, columns(0))] {
        let count = count.min(rest.len()).min(map.len() - to);
        map[to..to + count].copy_from_slice(&rest[..count]);
        rest = &rest[count..];
    }
    map
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Packs codes of nine bits.
    fn packed(codes: &[usize]) -> Vec<u8> {
        let mut out = vec![0; codes.len().div_ceil(8) * 9];
        for (n, code) in codes.iter().enumerate() {
            for bit in (0..9).filter(|bit| code >> bit & 1 != 0) {
                let at = n * 9 + bit;
                out[at / 8] |= 1 << (at % 8);
            }
        }
        out.truncate((codes.len() * 9).div_ceil(8));
        out
    }

    #[test]
    fn strings_and_runs_unpack() {
        // "abab", then a string that is named by itself, "aba"; then a run of four and a plain $90.
        assert_eq!(unpack(&packed(&[97, 98, 257, 259])), b"abababa");
        assert_eq!(unpack(&packed(&[120, 0x90, 4, 0x90, 0])), [120, 120, 120, 120, 0x90]);
    }
}
