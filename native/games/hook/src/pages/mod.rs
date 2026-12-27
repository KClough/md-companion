// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the room in the game's own art with the player's place and how far they can fly; on a tap, the way
//! out and what lies about.

mod art;
mod draw;

use crate::view::{Place, Reader, FULL};
use art::Art;
use mdpages::artmap::{Builder, Pace};
use mdpages::map::{Folding, Follow, Map, MapView, Open};
use mdpages::ui::{Gesture, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::watched::Watched;

/// The name under which the button is kept.
const SHOW: &str = "wayOutShown";
/// Between two pieces of a folded level.
const SEAM: [u8; 4] = [0x4a, 0x5a, 0xa8, 0xff];

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Show,
    /// The map: dragged and pinched.
    Map,
}

type P<'a> = Page<'a, Act<Ask>>;

/// The record of the button in earlier versions: one byte.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&shown) = record("way-out-shown").as_deref().and_then(<[u8]>::first) {
        kept.fill(SHOW, if shown == 1 { "on" } else { "off" });
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    art: Builder<Art>,
    view: MapView,
    show: bool,
}

impl Pages {
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader),
            art: Builder::new(Art, Pace::default(), run),
            view: MapView::new(ratio),
            show: kept.is_on(SHOW, false),
        }
    }

    /// Where the player is, how long they can fly, the button, and once asked for the key to the signs.
    fn words<'a>(&'a self, p: &mut P<'a>, at: &'a Place) {
        p.el("div", &["hk-row"], |p| {
            p.say("div", &[], &draw::title(at));
            p.el("div", &["hk-fly"], |p| {
                p.say("div", &[], "FLY");
                let part = at.frames as f32 / FULL as f32;
                p.drawing(&["hk-bar"], move |pen| pen.fill(0.0, 0.0, pen.width * part, pen.height, draw::REACH));
                p.say("div", &["hk-left"], &draw::seconds(at));
            });
            if !at.spots.is_empty() {
                let (names, words): (&[&str], _) =
                    if self.show { (&["hk-button", "on"], "Hide signs") } else { (&["hk-button"], "Show the way out") };
                p.button(names, Act::Do(Ask::Show), |p| p.text(words));
            }
        });
        p.say("div", &[], draw::flying(at));
        if !self.show || at.spots.is_empty() {
            return;
        }
        p.el("div", &["hk-key"], |p| {
            for (letter, look, words) in draw::key(at) {
                p.say("div", &["hk-mark", look], &letter);
                p.say("div", &[], &words);
            }
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[draw::STYLE], letters: [5.2, 6.0], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.art.after_frame(c);
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.at.as_ref()?;
        Some(Wanted { page: "map", scene: "" })
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let wait = |p: &mut P<'a>, words| p.el("div", &["hk"], |p| p.say("div", &["hk-wait"], words));
        let Some(at) = self.watched.seen().and_then(|v| v.at.as_ref()) else { return wait(p, "Start the game to see the map.") };
        // In a dark stretch of a cave the last picture stays.
        let part = format!("{}#", at.key);
        let Some(made) = self.art.picture().filter(|made| made.key.starts_with(&part)) else { return wait(p, "Drawing the level…") };
        p.el("div", &["hk"], |p| {
            p.el("div", &["hk-room"], |p| {
                p.grip(&["hk-map"], Act::Do(Ask::Map), move |pen| {
                    // The level is shown whole. A pinch or the wheel changes that until the next level.
                    let target = [at.x as f32, at.y as f32];
                    let map = Map {
                        follow: Follow::After(4.0),
                        fold: Folding::Far,
                        seam: SEAM,
                        ..Map::new(&made.key, &made.land, Some(target), Open::Fit)
                    };
                    self.view.draw(pen, room.now, &map, |pen, on| draw::marks(pen, on, room, at, self.show, target));
                });
            });
            p.el("div", &["hk-words"], |p| self.words(p, at));
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Show {
            self.show ^= true;
            kept.turn(SHOW, self.show);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.art.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
