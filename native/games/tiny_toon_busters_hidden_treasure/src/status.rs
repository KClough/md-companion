// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: Buster's figures and his place in the round.

use crate::wideview::{known, on_world_map, shows_round, CAMERA_X, CAMERA_Y, ROUND};
use shared::{Bytes, View};
use widescreen::{is_dark, Machine};

/// Buster is the first object: the routine he has, 0 for none, and his place as the chip counts.
const BUSTER: i32 = 0xa000;

#[derive(Clone, Debug, PartialEq)]
pub struct Status {
    pub round: i32,
    pub lives: i32,
    pub hearts: i32,
    pub max: i32,
    /// In pixels of the round.
    pub x: i32,
    pub y: i32,
}
say::fields!(Status { round, lives, hearts, max, x, y });

/// A round is played and shows its map.
pub fn in_round(m: &Machine) -> bool {
    !is_dark(m.vdp) && known(m.rom) && !on_world_map(m.ram) && m.ram.u16(BUSTER) != 0 && shows_round(m)
}

pub struct Seen {
    pub status: Option<Status>,
}
say::fields!(Seen { status });

#[derive(Default)]
pub struct Reader {
    /// `in_round` of the last frame.
    pub in_round: bool,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let status = self.in_round.then(|| Status {
            round: ram.u16(ROUND),
            lives: ram.u16(0xfb08),
            hearts: ram.u16(0xfb0a),
            max: ram.u16(0xfb0c),
            x: ram.u16(CAMERA_X) + 1 + ram.s16(BUSTER + 2) - 128,
            y: ram.u16(CAMERA_Y) + ram.s16(BUSTER + 6) - 128,
        });
        Seen { status }
    }

    fn after_frame(&mut self, m: &Machine) {
        self.in_round = in_round(m);
    }
}
