// SPDX-License-Identifier: GPL-3.0-only
//! The planets that cost the ship: where landing crushes it, and the one that melts its hull in orbit.
//!
//! The game makes a planet's record from fifteen bytes for its kind ($E146 to $E180). The seventh is its class of gravity, 0
//! to 4, and a table turns that into the pull at landing ($1986A). At a pull of 6 the ship is crushed: the game warns once
//! ($19574), then ends ($74A8). Circling planet $74D melts the hull ($1C790).

use crate::addresses::{header_revision, Addresses};
use crate::state::{PLACES, PLACE_KINDS};
use shared::Bytes;

/// By place numbers.
#[derive(Clone, Debug, PartialEq)]
pub struct Perils {
    pub crush: Vec<i32>,
    /// -1 when there is none.
    pub melts: i32,
}
say::fields!(Perils { crush, melts });

const KINDS: i32 = 0x749f2;
const KIND: i32 = 15;
const GRAVITY: i32 = 6;
const PULLS: i32 = 0x198f9;
/// `cmpi.b #6,($BAFC).w`, at the warning and at the landing.
const TESTS: [i32; 2] = [0x19574, 0x74a8];
const COMPARE: i32 = 0x0c38;
/// Its star * 8 + orbit - 1: planet $74D counts the orbits the other way round ($1AF80).
const MELTING: i32 = 233 * 8 + 3;

pub fn read(rom: &[u8], a: &Addresses) -> Option<Perils> {
    header_revision(rom)?;
    let [first, second] = TESTS.map(|at| (rom.u16(a.code(at)), rom.u16(a.code(at) + 2)));
    if first != second || first.0 != COMPARE {
        return None;
    }
    let mut perils = Perils { crush: Vec::new(), melts: -1 };
    let (mut place, mut n) = (0, 0);
    while place < PLACES {
        let kind = *rom.get((a.code(PLACE_KINDS) + n) as usize)? as i32;
        if kind != 0 {
            let gravity = rom.u8(a.code(KINDS) + KIND * kind + GRAVITY);
            if gravity > 4 {
                return None;
            }
            if rom.u8(a.code(PULLS) + gravity) >= first.1 {
                perils.crush.push(place);
            }
            if n == MELTING {
                perils.melts = place;
            }
            place += 1;
        }
        n += 1;
    }
    Some(perils)
}
