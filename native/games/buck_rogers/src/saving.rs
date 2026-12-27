// SPDX-License-Identifier: GPL-3.0-only
//! Counts how often the game reads and writes the cartridge's memory for saved games. That tells a save from a restore:
//! after either, work RAM looks the same.
//!
//! The picture is the console's own. It is only the picture that hears of single instructions, so the counting is here;
//! the watch of the play takes the counts from `traffic`.

use mdengine::game::{Game, Watches};
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::renderer::{Image, Renderer};
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};
use widescreen::{Asked, Picture, Spot};

static READS: AtomicU32 = AtomicU32::new(0);
static WRITES: AtomicU32 = AtomicU32::new(0);

/// How many bytes were read and written since the program began. Both wrap.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Traffic {
    pub reads: u32,
    pub writes: u32,
}

pub fn traffic() -> Traffic {
    Traffic { reads: READS.load(Relaxed), writes: WRITES.load(Relaxed) }
}

/// The instructions that touch that memory: where, the address register, what is added to it, and whether it writes.
const TOUCHES: [(u32, usize, u32, bool); 11] = [
    // The test for a cartridge that has the memory.
    (0x1250, 0, 5, true),
    (0x1254, 0, 7, true),
    (0x1258, 0, 5, false),
    (0x125e, 0, 7, false),
    // A byte of a save: written, and read back by the unpacker, which mostly reads the cartridge.
    (0x2240, 3, 0, true),
    (0x2246, 3, 0, true),
    (0xa09e, 0, 0, false),
    // The list of slots in use.
    (0x223c, 2, 0, false),
    (0x2250, 0, 0, false),
    (0x2268, 0, 0, true),
    (0x226a, 0, 0, false),
];

/// The chip has the odd bytes only.
fn is_saved(address: u32) -> bool {
    (0x200001..=0x203fff).contains(&address) && address & 1 == 1
}

#[derive(Default)]
pub struct Counting(Renderer);

impl Game for Counting {
    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.0.power_on(mem, watches);
        TOUCHES.iter().for_each(|t| watches.code(t.0));
    }

    fn reached(&mut self, cpu: &M68k, _board: &Board) {
        let touch = |t: &&(u32, usize, u32, bool)| t.0 == cpu.pc && is_saved(cpu.r[8 + t.1].wrapping_add(t.2) & 0xff_ffff);
        if let Some((.., writes)) = TOUCHES.iter().find(touch) {
            if *writes { &WRITES } else { &READS }.fetch_add(1, Relaxed);
        }
    }

    fn before_frame(&mut self, vdp: &mut Vdp, mem: &Mem) {
        self.0.before_frame(vdp, mem);
    }

    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        self.0.render_line(vdp, mem, y);
    }

    fn image(&self) -> Image<'_> {
        self.0.image()
    }

    fn keep(&mut self, s: &mut Stream) {
        self.0.keep(s);
    }
}

impl Picture for Counting {
    fn ask(&mut self, asked: Asked) {
        self.0.ask(asked);
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        self.0.spot(x, y)
    }
}
