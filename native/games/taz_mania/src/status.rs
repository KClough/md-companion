// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: Taz's figures, how far the camera is through the level, and the land seen on the way.

use crate::trail::Trail;
use crate::wideview::{camera, level, Camera};
use shared::{Bytes, View};

pub const MOST_HEALTH: i32 = 12;

pub struct Status {
    pub level: i32,
    pub lives: i32,
    pub health: i32,
    pub timer: i32,
    /// Of the camera's way from one end of the level to the other, in percent.
    pub position: i32,
    /// `trail::WIDTH` by `trail::HEIGHT` cells.
    pub terrain: Option<Vec<u8>>,
}
say::fields!(Status { level, lives, health, timer, position, terrain });

#[derive(Default)]
pub struct Reader {
    /// To be told of every frame.
    pub trail: Trail,
}

impl View for Reader {
    type Seen = Option<Status>;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Option<Status> {
        let level = level(ram)?;
        let Camera { x, least, most } = camera(ram);
        let health = ram.u8(0xd4bc);
        if least < 0 || most <= least || !(least..=most).contains(&x) || health > MOST_HEALTH {
            return None;
        }
        Some(Status {
            level,
            lives: ram.u16(0xd45a),
            health,
            timer: ram.u16(0xd4ca),
            position: (200 * (x - least) + (most - least)) / (2 * (most - least)),
            terrain: self.trail.cells().filter(|&(of, _)| of == level).map(|(_, cells)| cells.to_vec()),
        })
    }
}
