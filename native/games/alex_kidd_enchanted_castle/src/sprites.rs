// SPDX-License-Identifier: GPL-3.0-only
//! The things beside the console's picture. The game keeps a thing alive up to 352 pixels left of the picture and 480
//! right of it, and starts it at least 192 pixels ahead on the right, but lists sprites only for what is within 32
//! pixels. Its list builder ($3912) is watched here: what it leaves out for being too far to a side is listed too.

use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::Sprite;

/// The test of the place across: D4 is it less $60, D2 and D3 the place down and across, A0 the thing, A1 its pieces.
const TEST: u32 = 0x3944;
const NEAR: u32 = 0x180;
/// The builder has gone through everything.
const BUILT: u32 = 0x3976;
/// The list goes to the chip.
const SENT: u32 = 0x3706;
pub const WATCHED: [u32; 3] = [TEST, BUILT, SENT];
const MOST: usize = 128;

#[derive(Default)]
pub struct Pieces {
    making: Vec<Sprite>,
    made: Vec<Sprite>,
    /// What belongs to the picture being shown.
    pub shown: Vec<Sprite>,
}

impl Pieces {
    fn leave_in(&mut self, cpu: &M68k, rom: &[u8], ram: &[u8]) {
        let address = (cpu.r[9] & 0xff_ffff) as usize;
        let (from, first) = if address < rom.len() { (rom, address) } else { (ram, address & 0xffff) };
        // The thing's palette and priority.
        let look = ram.u8(((cpu.r[8] & 0xffff) as i32 + 0x13) & 0xffff) << 8;
        let [down, across] = [cpu.r[2], cpu.r[3]].map(|r| i32::from(r as i16));
        let count = (cpu.r[1] & 0xffff) as usize + 1;
        for piece in from.get(first..).unwrap_or_default().chunks_exact(5).take(count) {
            if self.making.len() >= MOST {
                return;
            }
            let x = across + i32::from(piece[4] as i8) - 128;
            let y = down + i32::from(piece[0] as i8) - 128;
            self.making.push(Sprite { x, y, size: i32::from(piece[1]), attr: piece.u16(2) | look, bank: false });
        }
    }

    pub fn reached(&mut self, cpu: &M68k, rom: &[u8], ram: &[u8]) {
        match cpu.pc {
            TEST if cpu.r[4] & 0xffff > NEAR => self.leave_in(cpu, rom, ram),
            BUILT => {
                std::mem::swap(&mut self.making, &mut self.made);
                self.making.clear();
            }
            SENT => self.shown.clone_from(&self.made),
            _ => {}
        }
    }

    /// After a jump to a saved moment the lists are another moment's.
    pub fn forget(&mut self) {
        *self = Pieces::default();
    }
}
