// SPDX-License-Identifier: GPL-3.0-only
//! Alien Soldier (Treasure, 1995), the European and Japanese cartridges. They share work RAM; their code sits at
//! different addresses.

pub mod buttons;
pub mod game;
pub mod memory;
pub mod pages;
pub mod status;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new();
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
