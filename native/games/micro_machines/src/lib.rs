// SPDX-License-Identifier: GPL-3.0-only
//! Micro Machines (Codemasters, 1993).

pub mod game;
pub mod hand;
pub mod pages;
pub mod status;
pub mod track;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<Wide<wideview::Track>>::default(),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&hand::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::RacePages::new(with.rom, with.screen.ratio, with.run);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::RacePages {}
