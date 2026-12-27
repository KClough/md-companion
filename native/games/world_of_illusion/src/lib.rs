// SPDX-License-Identifier: GPL-3.0-only
//! World of Illusion Starring Mickey Mouse and Donald Duck (Sega, 1992). Addresses in work RAM are the same in the US,
//! European and Japanese releases; those in the cartridge are of the US one unless they are searched for.

pub mod game;
pub mod level;
pub mod pages;
pub mod status;
mod things;
mod waiting;

use shared::chunked::Act;
use shared::pages::{Follows, Pages, Squares};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<Act<level::Rooms>>::default()),
    view: || Box::new(status::Reader),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[],
    squares: Squares { left: false, top: true },
    open: |with| {
        let game = pages::Pages::new(with.screen.ratio, with.run);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
