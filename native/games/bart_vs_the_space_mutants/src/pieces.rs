// SPDX-License-Identifier: GPL-3.0-only
//! Sprites that the chip cannot place, too far from the console's picture. The game goes through all that can be seen
//! ($25730), people, effects and items, and leaves out what lies outside. There each sprite is caught, with its way of
//! facing, its frame and what the glasses show already worked out.

use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::Sprite;

/// The list begins; a sprite's x (D3) is about to be tested; the list is finished.
const BEGINS: u32 = 0x25730;
const DECIDES: u32 = 0x258e2;
const FINISHED: u32 = 0x25890;
pub const WATCHED: [u32; 3] = [BEGINS, DECIDES, FINISHED];
/// At most so many extra sprites.
const MOST: usize = 160;

#[derive(Default)]
pub struct Pieces {
    building: Vec<Sprite>,
    /// Those of the last finished list. A picture shown twice keeps them.
    pub finished: Vec<Sprite>,
}

impl Pieces {
    pub fn known(rom: &[u8]) -> bool {
        // ble.s, then cmp.w d5,d3
        rom.u32(DECIDES as i32) == 0x6f32_b645
    }

    pub fn reached(&mut self, cpu: &M68k, board: &Board) {
        match cpu.pc {
            BEGINS => self.building.clear(),
            DECIDES => {
                let (rom, ram, r) = (board.mem.rom(), &board.mem.ram[..], &cpu.r);
                // What the chip can place is in its list, inside the picture or not.
                if (1..=511).contains(&(r[3] & 0xffff)) || self.building.len() == MOST {
                    return;
                }
                let (object, data) = (r[11] as i32 & 0xffff, r[13] as i32 & 0xff_ffff);
                let mirrored = if ram.u8(object) & 0x20 != 0 { 0x800 } else { 0 };
                let attr = ((ram.u8(object + 0x20) << 8 | rom.u16(data + 1)) + 0x50 | mirrored) & 0xffff;
                let (x, y) = (r[3] as i16 as i32 - 128, (r[2] as i32 & 511) - 128);
                self.building.push(Sprite { x, y, size: rom.u8(data) & 15, attr, bank: false });
            }
            _ => self.finished.clone_from(&self.building),
        }
    }
}
