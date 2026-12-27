// SPDX-License-Identifier: GPL-3.0-only
//! The Humans (GameTek, 1992): widescreen with the level's own ground at the sides, a page with the whole level, and taps
//! and shoulder buttons that choose a human or an action by the game's own buttons.

pub mod buttons;
pub mod game;
pub mod level;
mod orders;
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
    open: |with| with.show(pages::Pages::new()),
    earlier: None,
};

impl Follows for pages::Pages {}
