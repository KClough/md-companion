// SPDX-License-Identifier: GPL-3.0-only
//! Alisia Dragoon (Game Arts, Sega 1992).

pub mod caller;
pub mod game;
pub mod map;
pub mod pages;
pub mod sprites;
pub mod status;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares};
use shared::{facts, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&caller::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[],
    squares: Squares { left: false, top: false },
    open: |with| with.show(pages::Pages::default()),
    earlier: None,
};

impl Follows for pages::Pages {}
