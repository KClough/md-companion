// SPDX-License-Identifier: GPL-3.0-only
//! Risky Woods (Electronic Arts, 1992): widescreen with the things that stand beside the console's picture, and a map of the
//! whole stage.

pub mod game;
pub mod level;
pub mod objects;
pub mod pages;
pub mod view;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(Wide::<wideview::Woods>::default()),
    view: || Box::new(view::Reader),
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
