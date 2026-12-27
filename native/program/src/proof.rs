// SPDX-License-Identifier: GPL-3.0-only
//! Checks of single games' cartridge saves, where known. A game clears a save that fails its check, so memory copied in
//! the middle of a write must not count as the best save.

use crate::store::Proof;

pub fn of(game: &str) -> Option<Proof> {
    match game {
        "phantasy-star-4" => Some(phantasy_star_4),
        _ => None,
    }
}

/// The same, by the key of the cartridge's save.
pub fn of_key(key: &str) -> Option<Proof> {
    of(key.strip_prefix("save/")?.strip_suffix("/battery.bin")?)
}

/// A header text, and a sum of the bytes for each of the three slots. A slot of zeros is empty.
fn phantasy_star_4(save: &[u8]) -> bool {
    const SLOT: usize = 0xa00;
    save.len() == 0x2000
        && save[2..].starts_with(b"PHANTASY STAR 4")
        && (0..3).all(|slot| {
            let bytes = &save[0x100 + slot * SLOT..][..SLOT];
            let sum = bytes.iter().fold(0u16, |sum, &b| sum.wrapping_add(b as u16));
            let kept = u16::from_be_bytes([save[0x14 + slot * 2], save[0x15 + slot * 2]]);
            sum == 0 || sum == kept
        })
}
