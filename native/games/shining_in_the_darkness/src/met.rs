// SPDX-License-Identifier: GPL-3.0-only
//! The chests, fountains and altars the party has faced from the square beside them. The game keeps no record of that, only
//! of the squares walked, so it is remembered here for as long as play runs on: a rewind, a loaded moment or another
//! adventure forgets it all, which shows too little and never too much.

use crate::panels::{in_dungeon, FACING_ADDR, FLOOR_ADDR, GRID_SIZE, MAP_RAM, MAX_FLOOR, MET, POS_X_ADDR, POS_Y_ADDR, VISITED_RAM, VISITED_STRIDE};
use shared::Bytes;
use std::collections::BTreeSet;

/// More squares walked between two looks than this is another adventure, not steps.
const STEPS: u32 = 8;

#[derive(Default)]
pub struct Met {
    at: BTreeSet<i32>,
    walked: Vec<u8>,
}

impl Met {
    pub fn forget(&mut self) {
        self.at.clear();
    }

    /// The squares met so far (floor * 1024 + y * 32 + x), with the one the party faces now.
    pub fn look(&mut self, ram: &[u8]) -> &BTreeSet<i32> {
        let now = &ram[VISITED_RAM as usize..][..((MAX_FLOOR + 1) * VISITED_STRIDE) as usize];
        let lost = self.walked.iter().zip(now).any(|(was, now)| was & !now != 0);
        let more: u32 = self.walked.iter().zip(now).map(|(was, now)| (now & !was).count_ones()).sum();
        if lost || more > STEPS {
            self.at.clear();
        }
        self.walked = now.to_vec();
        if in_dungeon(ram) {
            let facing = ram.u8(FACING_ADDR) as usize & 3;
            let x = ram.u8(POS_X_ADDR) + [0, 1, 0, -1][facing];
            let y = ram.u8(POS_Y_ADDR) + [-1, 0, 1, 0][facing];
            let at = y * GRID_SIZE + x;
            if MET.contains(&ram.u8(MAP_RAM + at)) {
                self.at.insert(ram.u8(FLOOR_ADDR) * 1024 + at);
            }
        }
        &self.at
    }
}
