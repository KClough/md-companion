// SPDX-License-Identifier: GPL-3.0-only
//! Landstalker (Climax, 1992). Work RAM is the same in the US and the French release, and most of the cartridge's tables.

pub mod area;
pub mod game;
pub mod look;
pub mod mark;
pub mod pages;
pub mod status;
pub mod steps;
pub mod story;
pub mod tables;
pub mod view;
pub mod wideview;
pub mod world;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<mark::Marked>::default(),
    view: || Box::<view::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[
        Row {
            name: pages::HEIGHTS,
            label: "Map heights",
            choices: &[("room", "The room's"), ("nigel", "From Nigel")],
            normal: "room",
            hint: "The room's: lighter ground is higher. From Nigel: teal is level with where he is, green is ground or a thing no more than one jump higher, dark is too high, blue is lower. It compares heights only, not how far away a ledge is.",
        },
        THEME,
    ],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept);
        with.show(game)
    },
    earlier: Some(<view::Guide as shared::opened::Opened>::earlier),
};

impl Follows for pages::Pages {}
