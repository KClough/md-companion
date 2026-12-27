// SPDX-License-Identifier: GPL-3.0-only
//! CRC-32 and CRC-32C.

const fn table(polynomial: u32) -> [u32; 256] {
    let mut out = [0; 256];
    let mut n = 0;
    while n < 256 {
        let mut c = n as u32;
        let mut bit = 0;
        while bit < 8 {
            c = if c & 1 != 0 { polynomial ^ (c >> 1) } else { c >> 1 };
            bit += 1;
        }
        out[n] = c;
        n += 1;
    }
    out
}

static CRC32: [u32; 256] = table(0xedb8_8320);
static CRC32C: [u32; 256] = table(0x82f6_3b78);

fn sum(table: &[u32; 256], parts: &[&[u8]]) -> u32 {
    let mut c = !0u32;
    for byte in parts.iter().copied().flatten() {
        c = table[((c ^ u32::from(*byte)) & 0xff) as usize] ^ (c >> 8);
    }
    !c
}

/// The checksum of ZIP and PNG files, and of the app's backup file.
pub fn crc32(data: &[u8]) -> u32 {
    sum(&CRC32, &[data])
}

/// LevelDB's masked CRC-32C: rotated and offset, because the CRC of data that contains CRCs is weak.
pub fn leveldb(parts: &[&[u8]]) -> u32 {
    sum(&CRC32C, parts).rotate_right(15).wrapping_add(0xa282_ead8)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn published_check_values() {
        assert_eq!(crc32(b"123456789"), 0xcbf4_3926);
        assert_eq!(sum(&CRC32C, &[b"1234", b"56789"]), 0xe306_9283);
    }
}
