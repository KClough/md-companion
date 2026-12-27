// SPDX-License-Identifier: GPL-3.0-only
//! Crue Ball (NuFX, Electronic Arts, 1992). Addresses are those of the US and Europe cartridge.

pub mod game;
pub mod hand;
pub mod mission;
pub mod pages;
pub mod picture;
pub mod table;
pub mod view;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<Wide<wideview::Table>>::default(),
    view: || Box::<view::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&hand::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::TablePage::new(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::TablePage {}
