// SPDX-License-Identifier: GPL-3.0-only
//! The interface between the console and a game's own code: rendering, and callbacks while a frame runs.
//!
//! A game only observes the console, except in `change`. The addresses it registers in `Watches` are execution
//! breakpoints; while there are none the console runs a loop without the checks.

use crate::genesis::{Board, Mem};
use crate::m68k::M68k;
use crate::renderer::Image;
use crate::state::Stream;
use crate::vdp::Vdp;
use alloc::vec::Vec;

/// `renderer::Renderer`, the console's own picture, is the implementation that adds nothing.
pub trait Game {
    /// The console was switched on: discards everything remembered, and registers the addresses to watch.
    fn power_on(&mut self, _mem: &Mem, _watches: &mut Watches) {}

    /// The 68000 is about to execute the watched instruction at `cpu.pc`. Registers and memory are as that instruction
    /// will see them.
    fn reached(&mut self, _cpu: &M68k, _board: &Board) {}

    /// Called right after `reached`. The only place that may change the console while a frame runs, for features that
    /// do so at the player's request.
    fn change(&mut self, _board: &mut Board) {}

    /// Called before each frame that is rendered.
    fn before_frame(&mut self, _vdp: &mut Vdp, _mem: &Mem) {}

    /// Draws active scanline `y`, right after `Vdp::start_line` for that line. Not called for a frame that is not
    /// rendered: nothing the console does depends on it.
    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32);

    fn image(&self) -> Image<'_>;

    /// Saves or restores what the game remembers from earlier frames.
    fn keep(&mut self, _s: &mut Stream) {}
}

/// The addresses at which a game is called. May be changed between two frames.
#[derive(Default)]
pub struct Watches {
    /// One bit per word of the cartridge, up to the last one watched.
    code: Vec<u64>,
}

impl Watches {
    /// Calls `Game::reached` before every execution of the instruction at `pc`. Addresses outside the cartridge are
    /// ignored.
    pub fn code(&mut self, pc: u32) {
        let word = pc as usize >> 7;
        if pc < 0x400000 {
            if word >= self.code.len() {
                self.code.resize(word + 1, 0);
            }
            self.code[word] |= 1 << (pc >> 1 & 63);
        }
    }

    pub fn clear(&mut self) {
        *self = Watches::default();
    }

    pub(crate) fn any(&self) -> bool {
        !self.code.is_empty()
    }

    #[inline(always)]
    pub(crate) fn has_code(&self, pc: u32) -> bool {
        self.code.get(pc as usize >> 7).is_some_and(|word| word >> (pc >> 1 & 63) & 1 != 0)
    }
}
