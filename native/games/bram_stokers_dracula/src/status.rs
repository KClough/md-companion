// SPDX-License-Identifier: GPL-3.0-only
//! What the two pages are told, from work RAM and the cartridge. Nothing is written.

use crate::stage::{arms, feared, guardian_up, place, same_code, Arms, Place};
use shared::View;

#[derive(Clone, Default)]
pub struct Seen {
    pub at: Option<Place>,
    /// The player has asked for the way.
    pub show: bool,
    pub arms: Option<Arms>,
    /// The weapon the guardian fears most, or 0.
    pub feared: i32,
    pub guardian: bool,
}
say::fields!(Seen { at, show, arms, feared, guardian });

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        if !same_code(rom) {
            return Seen::default();
        }
        Seen {
            at: place(rom, ram),
            show: false,
            arms: Some(arms(rom, ram)),
            feared: feared(rom, ram),
            guardian: guardian_up(ram),
        }
    }
}
