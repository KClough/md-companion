// SPDX-License-Identifier: GPL-3.0-only
//! BattleTech: A Game of Armored Combat (Malibu, 1994). Addresses are those of the US release.

pub mod game;
pub mod missions;
pub mod objects;
pub mod pages;
pub mod panels;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::{facts, Module, View};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Field>::default()),
    view: || Box::new(Reader),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

const RADAR: Row = Row {
    name: "radarFull",
    label: "Whole-map radar",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "Off: circular radar with a turning sweep. On: turns the sweep off and shows the whole mission map in radar style with every mark lit all the time.",
};

static PAGES: Pages = Pages {
    rows: &[RADAR, THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}

struct Reader;

impl View for Reader {
    type Seen = panels::Views;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> panels::Views {
        panels::Views::read(ram)
    }
}
