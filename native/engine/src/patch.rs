// SPDX-License-Identifier: GPL-3.0-only
//! Patches to the console's copy of the ROM, like a cheat cartridge's: a list of addresses, the bytes expected there,
//! and their replacements. What a game's Tweaks are made of.
//!
//! A patch is applied only where every address holds exactly the bytes expected, so another revision of a game is
//! refused and never damaged. Removing it restores those bytes.

use alloc::vec::Vec;

/// One place in the ROM. `expect` and `put` have the same length.
#[derive(Clone)]
pub struct Edit {
    pub at: u32,
    pub expect: Vec<u8>,
    pub put: Vec<u8>,
}

/// Applied and removed as a whole. Only one patch with a given `id` can be on.
#[derive(Clone)]
pub struct Patch {
    pub id: &'static str,
    pub edits: Vec<Edit>,
}

/// Why a patch was not applied or removed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Refused {
    /// It is already on, or already off.
    Already,
    /// The ROM holds other bytes: another revision.
    Mismatch,
    /// A patch that is on changes some of the same bytes.
    Overlap,
    /// The 68000 is executing these bytes or about to return into them: try again after the next frame.
    Busy,
    /// The patch is malformed, or reaches past the end of this ROM.
    Invalid,
}

impl Edit {
    fn range(&self) -> core::ops::Range<usize> {
        self.at as usize..self.at as usize + self.expect.len()
    }
}

impl Patch {
    /// Whether it can be applied to this ROM.
    pub fn check(&self, rom: &[u8]) -> Result<(), Refused> {
        let whole = |e: &Edit| !e.expect.is_empty() && e.expect.len() == e.put.len() && e.range().end <= rom.len();
        if self.id.is_empty() || self.edits.is_empty() || !self.edits.iter().all(whole) {
            return Err(Refused::Invalid);
        }
        if self.edits.iter().any(|e| rom[e.range()] != e.expect[..]) {
            return Err(Refused::Mismatch);
        }
        Ok(())
    }

    pub(crate) fn overlaps(&self, other: &Patch) -> bool {
        let meet = |a: &Edit, b: &Edit| a.range().start < b.range().end && b.range().start < a.range().end;
        self.edits.iter().any(|a| other.edits.iter().any(|b| meet(a, b)))
    }

    pub(crate) fn covers(&self, address: u32) -> bool {
        self.edits.iter().any(|e| e.range().contains(&(address as usize)))
    }

    pub(crate) fn write(&self, rom: &mut [u8], on: bool) {
        for e in &self.edits {
            rom[e.range()].copy_from_slice(if on { &e.put } else { &e.expect });
        }
    }
}
