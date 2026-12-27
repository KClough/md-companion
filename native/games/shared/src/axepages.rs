// SPDX-License-Identifier: GPL-3.0-only
//! The pages of the three Golden Axe games, and the data they show: the enemies on the screen and their health, the magic
//! held, and the progress through the stages.

mod draw;

use crate::watched::Watched;
use crate::View;
use mdpages::sheet::Sheet;
use mdpages::ui::Page;
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use std::collections::HashMap;

#[derive(Default)]
pub struct AxeHero {
    pub number: i32,
    pub name: String,
    /// `x` across the screen, `z` how deep into the ground, in the game's own pixels.
    pub x: i32,
    pub z: i32,
    pub lives: i32,
    pub health: i32,
    pub magic: i32,
    /// The most the hero can hold, where the cartridge says.
    pub most: Option<i32>,
    /// The damage a cast does to each foe on screen, by the number held, from 0.
    pub harm: Option<&'static [i32]>,
    /// How many of those held the cast uses up, where it is not all of them.
    pub spends: Option<&'static [i32]>,
}
say::fields!(AxeHero { number, name, x, z, lives, health, magic, most, harm, spends });

#[derive(Default)]
pub struct AxeFoe {
    pub x: i32,
    pub z: i32,
    pub left: i32,
    /// Its strength when unhurt, where known.
    pub full: Option<i32>,
    /// Which fighter it is, for a game that does not store the full health.
    pub id: Option<String>,
}
say::fields!(AxeFoe { x, z, left, full, id });

#[derive(Default)]
pub struct AxeView {
    pub players: Vec<AxeHero>,
    pub foes: Vec<AxeFoe>,
    pub stage: i32,
    pub stages: i32,
    /// The stage as the game names it, where a number is not enough.
    pub stage_name: Option<&'static str>,
    pub continues: Option<i32>,
    /// What the game counts a player's health in, such as "life bars".
    pub health_word: Option<&'static str>,
}
say::fields!(AxeView { players, foes, stage, stages, stage_name, continues, health_word });

/// For a game that stores each foe's full health.
pub struct AxeReader(pub fn(&[u8]) -> Option<AxeView>);

impl View for AxeReader {
    type Seen = Option<AxeView>;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Option<AxeView> {
        (self.0)(ram)
    }
}

/// For a game that does not store a foe's full health. A foe that appears in an empty slot is unhurt, so its health then is
/// the full one. A foe that was there already, because the page was opened or a state loaded in mid fight, gets none.
pub struct RememberFull {
    read: fn(&[u8]) -> Option<AxeView>,
    /// By the foe's id, as of the last read. None: nothing is known of the fight.
    before: Option<HashMap<String, Option<i32>>>,
    last: u64,
}

impl RememberFull {
    pub fn new(read: fn(&[u8]) -> Option<AxeView>) -> Self {
        RememberFull { read, before: None, last: 0 }
    }
}

impl View for RememberFull {
    type Seen = Option<AxeView>;

    fn read(&mut self, _rom: &[u8], ram: &[u8], frame: u64) -> Option<AxeView> {
        let before = self.before.take().filter(|_| (self.last..=self.last + 120).contains(&frame));
        self.last = frame;
        let mut view = (self.read)(ram)?;
        let mut now = HashMap::new();
        for foe in &mut view.foes {
            let id = foe.id.clone().unwrap_or_default();
            let full = before.as_ref().and_then(|b| b.get(&id).copied().unwrap_or(Some(foe.left)));
            foe.full = full.filter(|&f| f != 0).map(|f| f.max(foe.left));
            now.insert(id, foe.full);
        }
        self.before = Some(now);
        Some(view)
    }
}

/// The pages Fight, Magic and Journey. They have no buttons.
pub struct AxePages<V: View<Seen = Option<AxeView>>> {
    pub watched: Watched<V>,
    /// What the game's magic is counted in, such as "Magic books".
    word: &'static str,
}

impl<V: View<Seen = Option<AxeView>>> AxePages<V> {
    pub fn new(view: V, word: &'static str) -> Self {
        AxePages { watched: Watched::new(view), word }
    }
}

impl<V: View<Seen = Option<AxeView>>> crate::pages::Follows for AxePages<V> {}

impl<V: View<Seen = Option<AxeView>>> Game for AxePages<V> {
    type Ask = ();

    const STYLE: Style = Style {
        sheets: &[".axe-page { width: 100%; height: 100%; } .axe-note { font-size: calc(4.5 * var(--mm)); }"],
        letters: [4.5, 4.5],
        look: &[],
    };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("fight", "Fight"), Entry::new("magic", "Magic"), Entry::new("journey", "Journey")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        let Some(view) = self.watched.seen().and_then(Option::as_ref) else {
            return p.say("div", &["axe-note"], "This page fills when a stage starts.");
        };
        let (magic, journey) = (id == "magic", id == "journey");
        p.drawing(&["axe-page"], move |pen| {
            let s = &mut Sheet::new(pen, draw::BACK);
            if magic {
                draw::magic(s, view, room.unit, self.word);
            } else if journey {
                draw::journey(s, view, room.unit);
            } else {
                draw::fight(s, view, room.unit);
            }
        });
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}
