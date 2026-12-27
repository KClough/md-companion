// SPDX-License-Identifier: GPL-3.0-only
//! Golden Axe (Sega, 1989). Addresses are those of both World releases, which agree in work RAM.

pub mod game;
pub mod status;
pub mod wideview;

use shared::axepages::{AxePages, AxeReader};
use shared::pages::{Pages, Squares};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::new(AxeReader(status::view)),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[],
    squares: Squares { left: false, top: true },
    open: |with| {
        let game = pages();
        with.show(game)
    },
    earlier: None,
};

pub fn pages() -> AxePages<AxeReader> {
    AxePages::new(AxeReader(status::view), "Magic pots")
}
