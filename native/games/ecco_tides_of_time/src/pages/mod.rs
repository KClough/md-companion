// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: a map of the level with what Ecco has met, his air and health, and the messages he has heard.

mod clues;
mod map;

use crate::guide::{Do, Guide, GuideView};
use crate::level::Tides;
use crate::status::status;
use map::Show;
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::ecco::chart::{Swim, Views};
use shared::ecco::look;
use shared::lookwatch::{LookWatch, Presses};
use shared::ecco::pages::{self as common, Sheet};
use shared::follow::Follow;
use shared::watched::Watched;
use shared::View;
use widescreen::Machine;

/// The name of the menu's row "Map marks".
pub const MARKS: &str = "map-marks";

const START: u32 = 1 << 7;
const LEFT_AND_B: u32 = 1 << 2 | 1 << 4;
/// From power-on to the screen for passwords, where the game has its letters: he swims left from the first bay.
const TO_THE_LETTERS: Presses =
    &[(300, 0), (8, START), (120, 0), (8, START), (120, 0), (8, START), (200, 0), (600, LEFT_AND_B), (200, 0)];

#[derive(Clone, Debug, Default)]
pub struct TidesViews {
    pub swim: Views,
    pub guide: GuideView,
}

impl say::Say for TidesViews {
    fn say(&self, at: &str, out: &mut String) {
        let all: [(&str, &dyn say::Say); 3] = [("map", &self.swim.map), ("status", &self.swim.status), ("guide", &self.guide)];
        say::named(all.map(|(name, value)| (name.to_string(), value)).into(), at, out);
    }
}

pub struct Reader {
    pub swim: Swim<Tides>,
    pub guide: Guide,
}

impl Default for Reader {
    fn default() -> Self {
        Reader { swim: Swim::new(status), guide: Guide::default() }
    }
}

impl View for Reader {
    type Seen = TidesViews;

    fn after_frame(&mut self, m: &Machine) {
        self.swim.after_frame(m);
    }

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> TidesViews {
        TidesViews { swim: self.swim.read(rom, ram, frame), guide: self.guide.view(rom, ram) }
    }

    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(&mut self.guide)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Shows or hides the map's key.
    Key,
    /// Sets or clears the player's mark.
    Pin,
    Unpin,
    /// Pressed twice, it forgets what is kept of the level.
    Forget,
}

pub struct Pages {
    pub watched: Watched<Reader>,
    look: LookWatch,
    sheet: Sheet,
    view: MapView,
    show: Show,
    /// The map's key lies over the map.
    key_open: bool,
    /// The button to forget the level was pressed once, while the page said this.
    forgets: Option<String>,
}

impl Pages {
    /// `ratio` is that of the screen.
    pub fn new(kept: &Kept, ratio: f32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            look: look::watch(kept, 2, TO_THE_LETTERS),
            sheet: Sheet::new(1),
            view: MapView::new(ratio),
            show: Show::default(),
            key_open: false,
            forgets: None,
        }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style {
        sheets: &[common::STYLE, map::STYLE, clues::STYLE],
        letters: [5.2, 6.4],
        look: &[common::LOOK, map::LOOK, clues::LOOK],
    };

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.look.after_frame(c);
        self.show = Show::of(kept.get(MARKS));
        View::after_frame(&mut self.watched.view, &Machine { rom: c.rom, ram: c.ram, vdp: c.vdp });
        if self.watched.after_frame(c) {
            if let Some(views) = self.watched.seen() {
                self.sheet.update(&views.swim.map);
                self.forgets.take_if(|said| *said != clues::kept_line(&views.guide));
            }
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map"), Entry::new("status", "Status"), Entry::new("clues", "Clues")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let views = self.watched.seen();
        match (id, views) {
            ("status", _) => common::status(p, views.map(|v| &v.swim)),
            ("clues", Some(views)) => clues::clues(p, views, self.forgets.is_some()),
            ("map", Some(views)) if views.swim.map.on => self.map(p, views, room),
            ("map", _) => p.el("div", &["eccomap"], |p| p.say("div", &["note"], common::NO_MAP)),
            _ => {}
        }
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::Key => self.key_open = !self.key_open,
            Ask::Pin => self.change(Do::Pin),
            Ask::Unpin => self.change(Do::Unpin),
            Ask::Forget if self.forgets.take().is_some() => self.change(Do::Forget),
            Ask::Forget => self.forgets = self.watched.seen().map(|v| clues::kept_line(&v.guide)),
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.watched.view.swim.chart.forget();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

impl Pages {
    fn change(&mut self, what: Do) {
        self.watched.view.guide.change(what);
    }
}
