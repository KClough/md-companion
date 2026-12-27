// SPDX-License-Identifier: GPL-3.0-only
//! The game sends things well outside the picture to the chip: its two walks of the object list accept centres in
//! [-120, 439] and [-150, 409] ($31EF4, $32096). But both writers keep only nine bits of each piece's X. X is taken here
//! before that, so that a piece in a margin stands where the game has it.

use mdengine::game::Watches;
use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{Place, Round, Sprite};

/// The sprite list in work RAM.
const BUFFER: i32 = 0xeeb0;
/// Where the backwards list copies its last entry into slot zero.
const LAST_TO_FIRST: u32 = 0x31f24;
/// `andi.w #$1ff,d0`, with A1 at the entry.
const MASKS: [u32; 2] = [0x31ff4, 0x32188];

/// The copy has these routines. Another build could put ordinary pieces of the picture into a margin.
pub fn has_sprite_layout(rom: &[u8]) -> bool {
    rom.u16(0x31f24) == 0x23e9
        && rom.u16(0x31f26) == 0xfff8
        && rom.u16(0x31f2a) == BUFFER
        && MASKS.iter().all(|&at| rom.u16(at as i32) == 0x0240 && rom.u16(at as i32 + 2) == 0x01ff)
}

/// Each entry's X before the mask, as the chip counts (128 is the first column).
pub struct Wrapped([i32; 80]);

impl Default for Wrapped {
    fn default() -> Self {
        Wrapped([0; 80])
    }
}

impl Wrapped {
    pub fn watch(rom: &[u8], watches: &mut Watches) {
        if has_sprite_layout(rom) {
            MASKS.into_iter().chain([LAST_TO_FIRST]).for_each(|at| watches.code(at));
        }
    }

    pub fn reached(&mut self, cpu: &M68k, _board: &Board) {
        let entry = ((cpu.r[9] & 0xffff) as i32 - BUFFER) >> 3;
        if cpu.pc == LAST_TO_FIRST {
            self.0[0] = self.0.get((entry - 1) as usize).copied().unwrap_or(0);
        } else if let Some(x) = self.0.get_mut(entry as usize) {
            *x = cpu.r[0] as i16 as i32;
        }
    }

    pub fn place(&self, vdp: &Vdp, round: &mut Round) {
        round.sprites.fill(Place::Game);
        let table = (vdp.reg[5] as i32 & 126) << 9;
        let vram = &vdp.vram[..];
        for (n, &x) in self.0.iter().enumerate().filter(|(_, x)| !(0..512).contains(*x)) {
            let at = table + n as i32 * 8;
            // The chip has the list of the frame before until the next blank. Zero may be made one ($32006).
            let shown = vram.u16(at + 6);
            if shown == x & 511 || x & 511 == 0 && shown == 1 {
                let sprite = Sprite {
                    x: x - 128,
                    y: (vram.u16(at) & 511) - 128,
                    size: vram.u8(at + 2),
                    attr: vram.u16(at + 4),
                    bank: false,
                };
                round.sprites[n] = Place::Round(sprite);
            }
        }
    }
}
