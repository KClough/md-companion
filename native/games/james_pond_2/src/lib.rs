// SPDX-License-Identifier: GPL-3.0-only
//! James Pond II: Codename RoboCod (Millennium, 1991): widescreen, a map of each level and of the factory's doors, the right
//! stick to look round, and a fourth button to stretch.

pub mod buttons;
pub mod game;
pub mod level;
pub mod pages;
pub mod things;
pub mod view;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(Wide::<wideview::Level>::default()),
    view: || Box::new(view::Reader),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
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
