// SPDX-License-Identifier: GPL-3.0-only
//! What the pages are told: the shop's figures, and where the player is on the part of the level.

use crate::map::{place, Place};
use crate::memory::{in_play, known_layout, level};
use crate::shop::{shop_of, Shop};
use shared::View;

#[derive(Clone)]
pub struct Seen {
    pub shop: Option<Shop>,
    pub at: Option<Place>,
    /// The player has asked where things are.
    pub show: bool,
}
say::fields!(Seen { shop, at, show });

#[derive(Default)]
pub struct Reader {
    at: Option<Place>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let mut shop = None;
        if known_layout(rom) {
            shop = shop_of(rom, ram);
            if in_play(ram) {
                self.at = place(ram);
            } else if level(ram) == 0 {
                self.at = None;
            }
        }
        Seen { shop, at: self.at.clone(), show: false }
    }
}
