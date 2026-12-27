// SPDX-License-Identifier: GPL-3.0-only
//! Greendog: The Beached Surfer Dude! (Sega, 1992).

pub mod game;
mod map;
mod sprites;
pub mod wideview;

use shared::{Module, View};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::new(Nothing),
    pages: None,
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

/// The game has no pages of its own, and so nothing to read.
struct Nothing;

impl View for Nothing {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}
