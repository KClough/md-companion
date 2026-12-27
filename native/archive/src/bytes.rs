// SPDX-License-Identifier: GPL-3.0-only
//! A reader over a block of bytes. Reading past the end is a refusal.

use crate::{damaged, Refusal, Result};

pub struct Bytes<'a> {
    data: &'a [u8],
    at: usize,
    what: &'static str,
}

impl<'a> Bytes<'a> {
    pub fn new(data: &'a [u8], what: &'static str) -> Self {
        Bytes { data, at: 0, what }
    }

    pub fn left(&self) -> usize {
        self.data.len() - self.at
    }

    pub fn rest(&mut self) -> &'a [u8] {
        let out = &self.data[self.at..];
        self.at = self.data.len();
        out
    }

    pub fn take(&mut self, count: u64) -> Result<&'a [u8]> {
        if count > self.left() as u64 {
            return Err(Refusal::CutShort(self.what));
        }
        let from = self.at;
        self.at += count as usize;
        Ok(&self.data[from..self.at])
    }

    /// Skips these bytes if they come next, and says whether they did.
    pub fn skip(&mut self, wanted: &[u8]) -> bool {
        let found = self.data[self.at..].starts_with(wanted);
        if found {
            self.at += wanted.len();
        }
        found
    }

    pub fn u8(&mut self) -> Result<u8> {
        Ok(self.take(1)?[0])
    }

    pub fn u16(&mut self) -> Result<u16> {
        Ok(u16::from_le_bytes(self.array()?))
    }

    pub fn u32(&mut self) -> Result<u32> {
        Ok(u32::from_le_bytes(self.array()?))
    }

    pub fn u64(&mut self) -> Result<u64> {
        Ok(u64::from_le_bytes(self.array()?))
    }

    fn array<const N: usize>(&mut self) -> Result<[u8; N]> {
        let mut out = [0; N];
        out.copy_from_slice(self.take(N as u64)?);
        Ok(out)
    }

    /// Seven bits a byte, the lowest first; a set top bit says that another byte follows.
    pub fn varint(&mut self) -> Result<u64> {
        let mut value = 0u64;
        for shift in (0..64).step_by(7) {
            let byte = self.u8()?;
            let bits = u64::from(byte & 0x7f);
            if shift == 63 && bits > 1 {
                break;
            }
            value |= bits << shift;
            if byte < 0x80 {
                return Ok(value);
            }
        }
        damaged(format!("{}: a number is too long", self.what))
    }

    /// A length, then as many bytes.
    pub fn sized(&mut self) -> Result<&'a [u8]> {
        let length = self.varint()?;
        self.take(length)
    }
}
