// SPDX-License-Identifier: GPL-3.0-only
//! Ecco the Dolphin (Novotrade and Sega, 1992). Addresses are for the US and European release.

pub mod game;
pub mod level;
pub mod pages;
pub mod status;

use shared::ecco::{chart, wideview};
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Level<level::Dolphin>>::default()),
    view: || Box::new(chart::Swim::<level::Dolphin>::new(status::status)),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
