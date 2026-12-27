// SPDX-License-Identifier: GPL-3.0-only
//! Bram Stoker's Dracula (Psygnosis and Traveller's Tales for Sony Imagesoft, 1993).

pub mod game;
pub mod pages;
pub mod sprites;
pub mod stage;
pub mod status;
pub mod weapons;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares};
use shared::{facts, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::View>::default()),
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
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
