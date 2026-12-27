// SPDX-License-Identifier: GPL-3.0-only
//! Golden Axe III (Sega, 1993). Addresses are those of the Japanese release, the only one.

pub mod game;
pub mod status;
pub mod wideview;

use shared::axepages::{AxePages, RememberFull};
use shared::pages::{Pages, Squares};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::new(RememberFull::new(status::view)),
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

pub fn pages() -> AxePages<RememberFull> {
    AxePages::new(RememberFull::new(status::view), "Magic pots")
}
