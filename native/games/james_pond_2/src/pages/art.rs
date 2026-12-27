// SPDX-License-Identifier: GPL-3.0-only
//! What the Map page's picture is made with: the ground alone, since what is behind it repeats and moves at a speed of its
//! own, with every piece of the level that has come loose back in its place.

use crate::level::*;
use crate::view::part;
use mdpages::artmap::Facts;
use mdpages::Console;
use shared::Bytes;

/// Where the level's map begins and how wide it is, in blocks.
const ACROSS: i32 = 0xb496;

/// The memory with the loose pieces put back into the map ($8F84).
fn whole(ram: &[u8]) -> Vec<u8> {
    let mut copy = ram.to_vec();
    let across = ram.u16(ACROSS);
    for n in 0..LOOSE_COUNT {
        let at = LOOSE + n * LOOSE_SIZE;
        let what = ram.u16(at);
        let home = (ram.u32(at + 0x1a) & 0xffff) as i32;
        if what == 0 || what >= 0xe000 || home == 0 {
            continue;
        }
        let first = ((ram.u16(home + 2) >> 4) + 1) * across + (ram.u16(home) >> 4);
        let shape = ram.u8(at + 0x1f);
        for i in 0..if shape == 1 { 8 } else { 4 } {
            let word = ram.u16(at + 10 + i * 2);
            if word == 0 {
                break;
            }
            let step = match shape {
                1 => i,
                2 => i * across,
                _ => (i & 1) + (i >> 1) * across,
            };
            let to = (first + step) * 2;
            if to >= 0x8000 {
                break;
            }
            copy[to as usize..to as usize + 2].copy_from_slice(&(word as u16).to_be_bytes());
        }
    }
    copy
}

#[derive(Default)]
pub struct Art {
    still: Vec<u8>,
}

impl Facts for Art {
    fn key(&mut self, c: &Console) -> String {
        format!("level {}", c.ram.u16(LEVEL))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        let [across, down] = level_size(c.ram)?;
        Some([part(c.ram.u16(LEVEL), across)[1] as usize, down as usize * 16])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        let reg = &c.vdp.reg;
        let up = level_size(c.ram).is_some() && reg[1] & 0x40 != 0 && reg[16] == 1 && reg[2] == 0x30;
        same_code(c.rom) && up && c.ram.u16(LEVEL) < 0x50
    }

    fn prepare(&mut self, c: &Console) -> bool {
        self.still = whole(c.ram);
        true
    }

    /// One entry for both layers.
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        level_cell(c.rom, &self.still, x + part(self.still.u16(LEVEL), 0)[0] / 8, y) as u16
    }
}
