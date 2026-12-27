// SPDX-License-Identifier: GPL-3.0-only
//! The second screen. Dr Grant: the weapons with what is left and how many hits each takes on which dinosaur, and a tap to
//! take one. The raptor: its energy. Both: the level's map, with more on it when asked for.

mod art;
mod draw;

use crate::buttons::WEAPON;
use crate::level::{Reader, Seen};
use crate::pictures::{pictures, Pictures};
use art::Art;
use draw::{picture_name, Shown, BACK};
use mdpages::artmap::{Builder, Pace};
use mdpages::map::{Follow, Map, MapView, Open};
use mdpages::sheet::Sheet;
use mdpages::ui::{Gesture, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Shelf, Style, Wanted, Wish};
use shared::watched::Watched;

const STYLE: &str = "
.jp { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.4); line-height: 1.15; color: #fff; }
.jp-room { flex: 1; min-height: 0; }
.jp-map { height: 100%; }
.jp-bar { width: 100%; height: calc(var(--mm) * 14); }
.jp-page { width: 100%; height: 100%; }
.jp-wait { padding: 1em; }
";
/// The names under which the two buttons of the Map page are kept.
const SUPPLIES: &str = "mapSupplies";
const WAYS: &str = "mapWays";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Weapon(i32),
    Supplies,
    Ways,
    /// The map: dragged and pinched.
    Map,
}

type P<'a> = Page<'a, Act<Ask>>;

/// The record of the two buttons in earlier versions: bit 0 the supplies, bit 1 the ways out.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&bits) = record("map-shown").as_deref().and_then(<[u8]>::first) {
        for (name, bit) in [(SUPPLIES, 1), (WAYS, 2)] {
            kept.fill(name, if bits & bit != 0 { "on" } else { "off" });
        }
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    art: Builder<Art>,
    view: MapView,
    pictures: Option<Pictures>,
    shown: Shown,
    /// The weapon a tap asked for that is not in hand yet, or 0.
    wanted: i32,
    wish: Option<Wish>,
}

impl Pages {
    pub fn new(rom: &[u8], kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader),
            art: Builder::new(Art::default(), Pace::default(), run),
            view: MapView::new(ratio),
            pictures: pictures(rom),
            shown: Shown { supplies: kept.is_on(SUPPLIES, false), ways: kept.is_on(WAYS, false) },
            wanted: 0,
            wish: None,
        }
    }

    fn map<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, room: Room<'a>) {
        let wait = |p: &mut P<'a>, words| p.el("div", &["jp"], |p| p.say("div", &["jp-wait"], words));
        let Some(place) = &v.place else { return wait(p, "The map shows here in a level.") };
        let level = format!("level {}#", place.level);
        let Some(made) = self.art.picture().filter(|made| made.key.starts_with(&level)) else { return wait(p, "Drawing the map…") };
        p.el("div", &["jp"], |p| {
            p.el("div", &["jp-room"], |p| {
                p.grip(&["jp-map"], Act::Do(Ask::Map), move |pen| {
                    // The whole level where it is large enough to read, else as tall as the page, going with the player.
                    let fit = (pen.width / made.land.width() as f32).min(pen.height / made.land.height() as f32) / room.ratio;
                    let open = if fit >= 0.7 { Open::Fit } else { Open::Cover(1.0) };
                    let target = [place.x as f32, place.y as f32];
                    let map = Map { follow: Follow::After(4.0), ..Map::new(&made.key, &made.land, Some(target), open) };
                    self.view.draw(pen, room.now, &map, |pen, at| {
                        draw::marks(pen, at, room, place, self.shown, self.pictures.as_ref());
                    });
                });
            });
            let actions = vec![Act::Do(Ask::Ways), Act::Do(Ask::Supplies)];
            p.board(&["jp-bar"], actions, move |pen| draw::bar(&mut Sheet::new(pen, BACK), room, place, self.shown));
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.4, 6.2], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.art.after_frame(c);
        self.watched.after_frame(c);
        if let Some(weapons) = self.watched.seen_mut().and_then(|v| v.weapons.as_mut()) {
            weapons.wanted = self.wanted;
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("weapons", "Weapons"), Entry::new("map", "Map"), Entry::new("raptor", "Raptor")]
    }

    fn wanted(&self) -> Option<Wanted> {
        let v = self.watched.seen()?;
        let page = if v.raptor.is_some() { "raptor" } else if v.weapons.is_some() { "weapons" } else { return None };
        Some(Wanted { page, scene: "" })
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        let Some(art) = &self.pictures else { return };
        for (kind, set) in [("w", &art.weapons), ("s", &art.supplies), ("d", &art.dinosaurs)] {
            for (n, p) in set.iter().enumerate().filter(|(_, p)| p.w > 0) {
                shelf.add(&picture_name(kind, n), p.w, p.h, |x, y| art.pixel(p, x, y));
            }
        }
        // The weapons with half their light taken away.
        for (n, p) in art.weapons.iter().enumerate().filter(|(_, p)| p.w > 0) {
            shelf.add(&picture_name("dark", n), p.w, p.h, |x, y| {
                let [r, g, b, a] = art.pixel(p, x, y);
                [r / 2, g / 2, b / 2, a]
            });
        }
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        let art = self.pictures.as_ref();
        let wait = |p: &mut P<'a>, words| p.el("div", &["jp"], |p| p.say("div", &["jp-wait"], words));
        let name = v.place.as_ref().map_or("", |place| place.name);
        match id {
            "map" => self.map(p, v, room),
            "raptor" => match &v.raptor {
                Some(raptor) => p.drawing(&["jp-page"], move |pen| draw::raptor(&mut Sheet::new(pen, BACK), room, raptor, name, art)),
                None => wait(p, "This page is for the raptor's game."),
            },
            _ => match &v.weapons {
                Some(weapons) => p.board(&["jp-page"], draw::weapon_actions(), move |pen| {
                    draw::weapons(&mut Sheet::new(pen, BACK), room, weapons, name, art);
                }),
                None if v.raptor.is_some() => wait(p, "The raptor has no weapons."),
                None => wait(p, "Your weapons show here in a level."),
            },
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Weapon(weapon) => {
                let left = self.watched.seen().and_then(|v| v.weapons.as_ref()).and_then(|w| w.counts.get(weapon as usize - 1));
                if left.is_some_and(|&left| left > 0) {
                    self.wanted = weapon;
                    self.wish = Some(Wish::Press { what: WEAPON, numbers: [weapon, 0] });
                }
            }
            Ask::Supplies => {
                self.shown.supplies ^= true;
                kept.turn(SUPPLIES, self.shown.supplies);
            }
            Ask::Ways => {
                self.shown.ways ^= true;
                kept.turn(WAYS, self.shown.ways);
            }
            Ask::Map => {}
        }
        None
    }

    fn wish(&mut self) -> Option<Wish> {
        self.wish.take()
    }

    fn came(&mut self, _said: &[String], busy: bool) {
        if !busy {
            self.wanted = 0;
        }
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
