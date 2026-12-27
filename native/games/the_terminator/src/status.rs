// SPDX-License-Identifier: GPL-3.0-only
//! What the second screen reads from work RAM.

use crate::stage::{place, same_code, Place};
use shared::View;

#[derive(Clone, Default)]
pub struct Seen {
    pub at: Option<Place>,
}
say::fields!(Seen { at });

#[derive(Default)]
pub struct Reader {
    /// Whether the cartridge is one that is read, once looked at.
    known: Option<bool>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let known = *self.known.get_or_insert_with(|| same_code(rom));
        Seen { at: known.then(|| place(ram)).flatten() }
    }
}
