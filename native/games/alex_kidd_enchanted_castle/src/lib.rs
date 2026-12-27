// SPDX-License-Identifier: GPL-3.0-only
//! Alex Kidd in the Enchanted Castle (Sega, 1989). Addresses are those of the US release.

pub mod game;
mod hands;
mod map;
pub mod pages;
mod sprites;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::<pages::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
