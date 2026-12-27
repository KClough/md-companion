// SPDX-License-Identifier: GPL-3.0-only
//! Ranger X, Ex-Ranza in Japan (Gau/Sega, 1993).

pub mod buttons;
pub mod game;
pub mod memory;
pub mod pages;
pub mod sprites;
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
        let game = pages::Pages::new(&with.kept);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
