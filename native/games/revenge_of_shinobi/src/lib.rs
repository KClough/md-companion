// SPDX-License-Identifier: GPL-3.0-only
//! The Revenge of Shinobi (Sega, 1989). Addresses are those of revision 03; `pieces` knows where the earlier ones differ.

pub mod game;
pub mod pages;
pub mod pieces;
pub mod plan;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares};
use shared::{facts, Module};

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
