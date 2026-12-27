// SPDX-License-Identifier: GPL-3.0-only
//! Lemmings 2: The Tribes (Psygnosis, 1994). Addresses are those of the US release, and the Europe release keeps the same work RAM.

pub mod game;
pub mod hand;
pub mod level;
pub mod pages;
pub mod skills;

use mdengine::renderer::Renderer;
use shared::pages::{Follows, Pages, Squares};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(Renderer::new()),
    view: || Box::<level::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&hand::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[],
    squares: Squares { left: false, top: false },
    open: |with| with.show(pages::LevelPages::new()),
    earlier: None,
};

impl Follows for pages::LevelPages {}
