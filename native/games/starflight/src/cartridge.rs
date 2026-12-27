// SPDX-License-Identifier: GPL-3.0-only
//! What the pages need of the cartridge, read once.

use crate::addresses::{addresses_of, Addresses};
use crate::colony::{self, ColonyRule};
use crate::perils::{self, Perils};
use crate::port::{self, Port};
use crate::screen::Font;
use crate::stars::{self, Star};
use crate::trade;

pub struct Cartridge {
    pub a: &'static Addresses,
    pub stars: Vec<Star>,
    pub font: Option<Font>,
    /// Each of these is None where its tables or instructions are not what they should be.
    pub port: Option<Port>,
    pub prices: Option<Vec<i32>>,
    pub perils: Option<Perils>,
    pub colony: Option<ColonyRule>,
}

impl Cartridge {
    pub fn read(rom: &[u8]) -> Cartridge {
        let a = addresses_of(rom);
        Cartridge {
            a,
            stars: stars::find(rom),
            font: Font::find(rom),
            port: port::read(rom, a),
            prices: trade::prices(rom, a),
            perils: perils::read(rom, a),
            colony: colony::rule(rom, a),
        }
    }
}
