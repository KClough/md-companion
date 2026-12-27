// SPDX-License-Identifier: GPL-3.0-only
//! Space Harrier II (Sega, 1988): its buttons by name. The picture stays the console's: the floor is one plane of 512 pixels
//! whose drawing ends in steps beside the console's picture, on some lines under 20 pixels from it, and nothing further out
//! is kept.

pub mod game;

use mdengine::renderer::Renderer;
use shared::{Module, View};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(Renderer::new()),
    view: || Box::new(Nothing),
    pages: None,
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

struct Nothing;

impl View for Nothing {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}
