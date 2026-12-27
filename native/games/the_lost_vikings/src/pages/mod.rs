// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of The Lost Vikings: the three Vikings, where a press switches to one, and the level's map.

mod draw;
mod read;

use crate::level::{area, cell, playing, NUMBER};
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::console::is_dark;
use mdpages::map::MapView;
use mdpages::ui::Gesture;
use mdpages::{Console, Entry, Game, Kept, Room, Shelf, Style};
use read::{Icon, Seen};
use shared::follow::{Around, Follow};
use shared::Bytes;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// Switch to this Viking.
    Switch(u8),
    /// The map, for dragging and pinching.
    Map,
}

/// Frames a press of the switch is held until the game has taken it.
const HELD: u8 = 8;
/// The controller's bits for the buttons that step to the next and the previous Viking.
const NEXT: u32 = 1 << 8;
const PREVIOUS: u32 = 1 << 10;

/// The level as the map's builder reads it.
struct Level;

impl Facts for Level {
    fn key(&mut self, c: &Console) -> String {
        c.ram.u16(NUMBER).to_string()
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        area(c.ram).map(|(width, height)| [width as usize, height as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        playing(c.vdp, c.ram)
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        cell(c.ram, layer, x, y) as u16
    }

    /// Animated colours on the ship need not settle; the bags' palette fades with the level.
    fn colours(&self, c: &Console) -> u32 {
        c.vdp.cram[17..20].iter().map(|&colour| u32::from(colour)).sum()
    }
}

pub struct Pages {
    map: Builder<Level>,
    view: MapView,
    /// The level's number.
    number: i32,
    /// None outside a level.
    seen: Option<Seen>,
    changed: bool,
    /// The bags and a colour of theirs, and for how many frames they have been so: their pictures are loaded a few
    /// frames after what they hold changes.
    bags: ([u8; 24], u16),
    age: u8,
    icons: [Option<Icon>; 12],
    /// The Viking a press asked for, and the frames left to get there.
    switch: Option<(u8, u8)>,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(ratio: f32, run: u32) -> Pages {
        Pages {
            map: Builder::new(Level, Pace::default(), run),
            view: MapView::new(ratio),
            number: 0,
            seen: None,
            changed: false,
            bags: ([0; 24], 0),
            age: 0,
            icons: Default::default(),
            switch: None,
        }
    }

    /// What the pages show, as lines of text.
    pub fn lines(&self) -> String {
        self.seen.as_ref().map_or(String::new(), say::lines)
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[draw::STYLE], letters: [5.2, 6.4], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        let before = self.map.picture().map(|p| p.key.clone());
        self.map.after_frame(c);
        self.changed |= self.map.picture().map(|p| &p.key) != before.as_ref();
        let live = !is_dark(c.vdp) && playing(c.vdp, c.ram);
        if live {
            let bags = (read::bags(c.ram), c.vdp.cram[21]);
            if bags != self.bags {
                (self.bags, self.age) = (bags, 0);
            }
            if self.age < 4 {
                self.age += 1;
                if self.age == 4 {
                    self.icons = read::icons(c.vdp, c.ram);
                    self.changed = true;
                }
            }
        } else {
            self.age = 0;
        }
        self.number = c.ram.u16(NUMBER);
        if c.frame % 4 == 3 || !live {
            let seen = live.then(|| read::read(c.ram));
            self.changed |= seen != self.seen;
            self.seen = seen;
        }
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("vikings", "Vikings"), Entry::new("map", "Map")]
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        for (name, picture) in self.icons.iter().flatten() {
            shelf.add(name, read::ICON, read::ICON, |x, y| picture[y * read::ICON + x]);
        }
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut draw::P<'a>) {
        match id {
            "map" => draw::map(self, room, p),
            _ => draw::vikings(self, room, p),
        }
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        if let (Ask::Switch(to), Some(_)) = (ask, &self.seen) {
            self.switch = Some((to, HELD));
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

impl Follow for Pages {
    fn open(&mut self, _rom: &[u8], _now: u64, _around: Around) {}

    /// Steps towards the Viking asked for. Released as soon as the game has switched, and never carried through a
    /// dialog: a button of the player's, a level left or a Viking who is out ends it.
    fn pad(&mut self, ram: &[u8], held: u32, any: bool) -> u32 {
        let Some((to, left)) = self.switch.take() else { return 0 };
        let current = ram.u16(read::ACTIVE) / 2;
        let out = ram.u16(read::HEALTH + 2 * i32::from(to)) == 0;
        if left == 0 || any || held != 0 || self.seen.is_none() || area(ram).is_none() || !(0..3).contains(&current) || out {
            return 0;
        }
        if current == i32::from(to) {
            return 0;
        }
        self.switch = Some((to, left - 1));
        if (current + 1) % 3 == i32::from(to) { NEXT } else { PREVIOUS }
    }
}
