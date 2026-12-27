// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of RoboCop Versus The Terminator: health, lives and the guns.

mod draw;

use crate::status::{gun, mark_pixels, Gun, Reader, KINDS};
use mdpages::ui::Page;
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::watched::Watched;

const STYLE: &str = "
.board { width: 100%; height: 100%; }
.rvt-wait { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; font-size: calc(var(--mm) * 5.2); line-height: 1.4; color: #fff; }
";

/// The one button: all the guns, or the two.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    All,
}

pub struct Pages {
    pub watched: Watched<Reader>,
    /// Every gun and its mark, once the cartridge has been read.
    guns: Vec<Gun>,
    marks: Vec<Vec<Option<u32>>>,
    all: bool,
}

type P<'a> = Page<'a, Act<Ask>>;

/// What the program before this one kept: whether the list was open.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(all) = record("guns.json") {
        kept.fill("all", if all == b"true" { "on" } else { "off" });
    }
}

impl Pages {
    pub fn new(kept: &Kept) -> Pages {
        Pages { watched: Watched::new(Reader::default()), guns: Vec::new(), marks: Vec::new(), all: kept.is_on("all", false) }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[] };
    const FIRST: &'static str = "weapons";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
        if self.guns.is_empty() && self.watched.seen().is_some_and(|seen| seen.game.is_some()) {
            let ids = 0..KINDS.len() as i32;
            self.guns = ids.clone().map(|id| gun(c.rom, id)).collect();
            self.marks = ids.map(|id| mark_pixels(c.rom, id)).collect();
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("weapons", "Weapons")]
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.game.as_ref().map(|_| Wanted { page: "weapons", scene: "" })
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        let Some(game) = seen.game.as_ref().filter(|_| !self.guns.is_empty()) else {
            return p.say("div", &["rvt-wait"], "Your guns show here once a level starts.");
        };
        let unit = room.unit;
        let all = self.all.then_some(&self.guns[..]);
        p.board(&["board"], [Act::Do(Ask::All)], move |pen| draw::weapons(pen, unit, game, all, &self.marks));
    }

    fn ask(&mut self, Ask::All: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.all = !self.all;
        kept.turn("all", self.all);
        None
    }
}
