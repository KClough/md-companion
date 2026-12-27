// SPDX-License-Identifier: GPL-3.0-only
//! Asterix and the Great Rescue (Core Design, 1993), the US and European releases.

pub mod game;
pub mod pages;
mod pieces;
pub mod status;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(with.screen.ratio, with.run);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
