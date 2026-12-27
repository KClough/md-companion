// SPDX-License-Identifier: GPL-3.0-only

/// Big-endian numbers in the console's memory. Reads outside it give 0, so that a wrong pointer in a cartridge, or a game
/// half way through a change, does not cause a panic.
pub trait Bytes {
    fn u8(&self, at: i32) -> i32;
    fn u16(&self, at: i32) -> i32;
    fn s16(&self, at: i32) -> i32;
    fn u32(&self, at: i32) -> u32;
    /// Four bytes that hold an address.
    fn address(&self, at: i32) -> i32 {
        self.u32(at) as i32
    }
}

/// The `N` bytes at `at`, or zeros.
#[inline(always)]
fn some<const N: usize>(bytes: &[u8], at: i32) -> [u8; N] {
    bytes.get(at as usize..).and_then(|b| b.first_chunk()).copied().unwrap_or([0; N])
}

impl Bytes for [u8] {
    #[inline(always)]
    fn u8(&self, at: i32) -> i32 {
        some::<1>(self, at)[0] as i32
    }
    #[inline(always)]
    fn u16(&self, at: i32) -> i32 {
        u16::from_be_bytes(some(self, at)) as i32
    }
    #[inline(always)]
    fn s16(&self, at: i32) -> i32 {
        i16::from_be_bytes(some(self, at)) as i32
    }
    #[inline(always)]
    fn u32(&self, at: i32) -> u32 {
        u32::from_be_bytes(some(self, at))
    }
}

/// The 32-bit FNV-1a hash of some bytes.
pub fn fnv(bytes: impl IntoIterator<Item = u8>) -> u32 {
    bytes.into_iter().fold(0x811c_9dc5, |h, b| (h ^ b as u32).wrapping_mul(0x0100_0193))
}

/// `fnv` as 8 hex digits.
pub fn hash_bytes(bytes: impl IntoIterator<Item = u8>) -> String {
    format!("{:08x}", fnv(bytes))
}
