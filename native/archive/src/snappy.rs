// SPDX-License-Identifier: GPL-3.0-only
//! Decompresses Snappy's raw format, as described in Snappy's `format_description.txt`.

use crate::bytes::Bytes;
use crate::{damaged, Refusal, Result};

const WHAT: &str = "compressed data";

pub fn unpack(data: &[u8], limit: u64) -> Result<Vec<u8>> {
    let mut from = Bytes::new(data, WHAT);
    let size = from.varint()?;
    if size > limit {
        return Err(Refusal::TooLarge(WHAT));
    }
    let size = size as usize;
    // A false size must not reserve memory: three compressed bytes give at most 64.
    if size > data.len().saturating_mul(32) {
        return damaged("compressed data with a wrong size");
    }
    let mut out = Vec::with_capacity(size);
    while from.left() > 0 {
        let tag = from.u8()?;
        let high = tag >> 2;
        let (length, back) = match tag & 3 {
            0 => {
                let mut length = u64::from(high);
                if high >= 60 {
                    length = 0;
                    for (i, byte) in from.take(u64::from(high) - 59)?.iter().enumerate() {
                        length |= u64::from(*byte) << (8 * i);
                    }
                }
                let literal = from.take(length + 1)?;
                if literal.len() > size - out.len() {
                    return damaged("compressed data longer than it says");
                }
                out.extend_from_slice(literal);
                continue;
            }
            1 => (usize::from(high & 7) + 4, usize::from(tag >> 5) << 8 | usize::from(from.u8()?)),
            2 => (usize::from(high) + 1, usize::from(from.u16()?)),
            _ => (usize::from(high) + 1, from.u32()? as usize),
        };
        if back == 0 || back > out.len() || length > size - out.len() {
            return damaged("compressed data that points outside itself");
        }
        let start = out.len() - back;
        if back >= length {
            out.extend_from_within(start..start + length);
        } else {
            for i in start..start + length {
                out.push(out[i]);
            }
        }
    }
    if out.len() != size {
        return Err(Refusal::CutShort(WHAT));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn literals_and_copies() {
        // The description's own example: "xab", then four bytes from two back.
        assert_eq!(unpack(&[7, 2 << 2, b'x', b'a', b'b', 3 << 2 | 2, 2, 0], 100).unwrap(), b"xababab");
        assert_eq!(unpack(&[7, 2 << 2, b'x', b'a', b'b', 1, 2], 100).unwrap(), b"xababab");
    }

    #[test]
    fn refuses_what_does_not_fit() {
        assert!(matches!(unpack(&[7, 2 << 2, b'x', b'a', b'b'], 100), Err(Refusal::CutShort(_))));
        assert!(matches!(unpack(&[7, 2 << 2, b'x', b'a', b'b', 1, 2], 6), Err(Refusal::TooLarge(_))));
        assert!(matches!(unpack(&[7, 2 << 2, b'x', b'a', b'b', 1, 4], 100), Err(Refusal::Damaged(_))));
        assert!(matches!(unpack(&[7, 2 << 2, b'x', b'a', b'b', 1, 0], 100), Err(Refusal::Damaged(_))));
        assert!(unpack(&[0xff, 0xff, 0xff, 0xff, 0x0f, 0, 0], u64::MAX).is_err());
        assert!(unpack(&[], 100).is_err());
    }
}
