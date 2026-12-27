// SPDX-License-Identifier: GPL-3.0-only
//! Sonic the Hedgehog Spinball (Sega, 1993), US release. Addresses in work RAM and in the cartridge.

mod far;
pub mod flippers;
pub mod game;
pub mod pages;
pub mod status;
pub mod table;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Pinball>::default()),
    view: || Box::new(status::Reader),
    pages: Some(&PAGES),
    hands: Some(&flippers::HANDS),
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
