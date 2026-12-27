// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Comix Zone: Page (the comic page, where the hero is and the ways on, with health and items
//! beside it), Moves (the buttons as the game has dealt them, the moves and what each costs) and Health (what takes or
//! gives health).

mod draw;
mod sheet;
mod style;

use crate::art::Album;
use crate::view::{Reader, Sight};
use mdpages::ui::{Land, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wish};
use shared::follow::{Around, Follow, Records};
use shared::watched::Watched;
use std::sync::Arc;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// An item slot, 0 to 2.
    Item(usize),
    /// The hints' switch.
    Hints,
    /// The Hint button: the nudge, then the answer, then closed again.
    More,
}

/// The name in `Kept` of the hints' switch.
const HINTS: &str = "hints";
pub const ITEM: &str = "item";

type P<'a> = Page<'a, Act<Ask>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    album: Album,
    /// The drawn page, and what it was drawn from: page, panel, trail and pictures.
    sheet: Option<((i32, i32, Vec<i32>, u32), Arc<Land>)>,
    hints: bool,
    opened: i32,
    hint: Option<(i32, i32, usize)>,
    asked: Option<usize>,
}

impl Pages {
    pub fn new(kept: &Kept) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            album: Album::default(),
            sheet: None,
            hints: kept.is_on(HINTS, false),
            opened: 0,
            hint: None,
            asked: None,
        }
    }

    fn redraw(&mut self) {
        let Some(sight) = self.watched.seen() else { return };
        let (Some(layout), page) = (&sight.layout, &sight.page) else { return };
        let key = (page.index, page.here, page.trail.clone(), self.album.version);
        if self.sheet.as_ref().is_some_and(|s| s.0 == key) {
            return;
        }
        let none = Default::default();
        let art = if self.album.page() == Some(page.index) { &self.album.panels } else { &none };
        let sheet = sheet::draw(layout, page.here, &page.trail, art);
        let (width, height) = (sheet.width as usize, sheet.height as usize);
        let land = Land::from_picture(width, height, |x, y| sheet.dots[y * width + x]);
        self.sheet = land.map(|land| (key, Arc::new(land)));
    }
}

impl Follow for Pages {
    fn open(&mut self, _rom: &[u8], _now: u64, around: Around) {
        self.album.keep_in(Records::new(around.notes));
    }

    fn close(&mut self, _now: u64) {
        let panels: Vec<i32> = self.album.panels.keys().copied().collect();
        for panel in panels {
            self.album.write(panel);
        }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.0, 6.25], look: &[] };
    const FIRST: &'static str = "page";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        let read = self.watched.after_frame(c);
        self.album.after_frame(c, self.watched.view.pages());
        if read {
            let hint = self.watched.seen().and_then(|s| s.hint).map(|h| h.0);
            if hint != self.hint {
                (self.hint, self.opened) = (hint, 0);
            }
            self.redraw();
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("page", "Page"), ("moves", "Moves"), ("health", "Health")].map(|(id, title)| Entry::new(id, title)).into()
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(sight @ Sight { card, .. }) = self.watched.seen() else { return };
        match id {
            "moves" => draw::moves(p, card),
            "health" => draw::health(p, card),
            _ => {
                let land = self.sheet.as_ref().map(|s| &s.1);
                let hint = sight.hint.filter(|_| self.hints);
                let shown = draw::Shown { sight, land, hints: self.hints, hint, opened: self.opened };
                draw::page(p, shown, room.unit);
            }
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Item(slot) => self.asked = Some(slot),
            Ask::Hints => {
                (self.hints, self.opened) = (!self.hints, 0);
                kept.turn(HINTS, self.hints);
            }
            Ask::More => self.opened = (self.opened + 1) % 3,
        }
        None
    }

    fn wish(&mut self) -> Option<Wish> {
        self.asked.take().map(|slot| Wish::Press { what: ITEM, numbers: [slot as i32, 0] })
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.watched.view.jumped();
        self.album.jumped();
    }
}
