// SPDX-License-Identifier: GPL-3.0-only
//! Thunder Force II (Technosoft, 1989). Addresses are those of the US release. The Japanese one has the same places in
//! work RAM, and the same code 6 bytes earlier.

pub mod game;
mod ground;
mod removed;
mod sidemap;
mod sprites;
pub mod status;
pub mod wideview;

use shared::pages::{Pages, Squares};
use shared::weaponcards::ShipPages;
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::new(status::Reader),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[],
    squares: Squares { left: false, top: true },
    open: |with| with.show(ShipPages::new(status::Reader)),
    earlier: None,
};
