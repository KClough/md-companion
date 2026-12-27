// SPDX-License-Identifier: GPL-3.0-only
//! A headless second console, for something the game shows only on a screen that the player may not have seen, such as its
//! font.

use mdengine::game::Game;
use mdengine::genesis::{Genesis, Mem, Settings};
use mdengine::renderer::Image;
use mdengine::vdp::Vdp;

pub struct Blind;

impl Game for Blind {
    fn render_line(&mut self, _vdp: &mut Vdp, _mem: &Mem, _y: i32) {}

    fn image(&self) -> Image<'_> {
        Image { width: 0, height: 0, dots: &[], second: &[], rows: &[], palettes: &[], changed: false }
    }
}

/// A console at power-on.
pub fn console(rom: &[u8]) -> Box<Genesis<Blind>> {
    Box::new(Genesis::new(rom.to_vec(), Settings::default(), Blind))
}

pub fn run_frame(console: &mut Genesis<Blind>) {
    console.run_frame();
    // Otherwise the sound buffer would keep growing.
    console.board.sound.drain(&mut [0.0; 4096], &mut [0.0; 4096]);
}
