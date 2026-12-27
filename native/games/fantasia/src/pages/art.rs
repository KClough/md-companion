// SPDX-License-Identifier: GPL-3.0-only
//! What the map's picture is made with: the ground alone, since what passes in front of it has a speed of its own.

use crate::level::*;
use mdpages::artmap::Facts;
use mdpages::Console;
use shared::Bytes;

/// What begins the name of a part's picture.
pub fn key(world: i32, part: i32) -> String {
    format!("world {world} part {part}")
}

#[derive(Default)]
pub struct Art {
    screens: Screens,
}

impl Facts for Art {
    fn key(&mut self, c: &Console) -> String {
        key(c.ram.u8(WORLD), c.ram.u8(PART))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        part_size(c.rom, c.ram).map(|size| size.map(|cells| cells as usize * 8))
    }

    fn in_play(&mut self, c: &Console) -> bool {
        same_code(c.rom) && c.ram.u8(PART) != GOES && part_up(c.rom, c.ram, c.vdp)
    }

    /// One entry for both layers.
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        self.screens.cell(c.rom, c.ram, 0, x, y) as u16
    }
}
