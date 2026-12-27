// SPDX-License-Identifier: GPL-3.0-only
//! The page Dizzy: lives, stars and the bar, the three places of the pack, and behind them the clues, finds and quests.

use super::{button, classes, finds, pin_name, short_name, with_button, Ask, Pages, P};
use crate::items::ITEMS;
use crate::view::{area_name, PinKind, Reveal, Views, FULL};
use mdpages::signs::star_in;
use mdpages::ui::{when, Own, Pen};
use mdpages::{Act, Room};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
enum Shows {
    #[default]
    Pack,
    Clue,
    Help,
    Finds,
    Quests,
}

/// What the page shows. The choice belongs to the page and not to the playthrough.
#[derive(Default)]
pub struct Card {
    shows: Shows,
    /// How much was told of the thing chosen: 0 a question, 1 a clue, 2 the answer.
    told: usize,
    chosen: i32,
    key: String,
}

impl Card {
    /// A clue is closed when its subject moves or is lost, or the player is elsewhere.
    pub fn update(&mut self, v: &Views) {
        let pack: Vec<_> = v.carried.iter().map(|c| (c.slot, c.index)).collect();
        let area = v.map.as_ref().map(|here| here.area);
        let key = format!("{:?}", (v.on, v.revision, v.lives, area, v.reveal, v.moving, pack));
        if key != self.key {
            if self.shows == Shows::Clue || !v.on || self.shows == Shows::Quests && v.reveal != Reveal::Full {
                self.shows = Shows::Pack;
            }
            (self.told, self.key) = (0, key);
        }
    }

    pub fn ask(&mut self, ask: Ask, v: &Views) {
        self.shows = match ask {
            Ask::Thing(index) => {
                (self.chosen, self.told) = (index, if v.reveal == Reveal::Full { 2 } else { 0 });
                Shows::Clue
            }
            Ask::More => {
                self.told = (self.told + 1).min(2);
                Shows::Clue
            }
            Ask::Help => Shows::Help,
            Ask::Finds => Shows::Finds,
            Ask::Quests => Shows::Quests,
            _ => Shows::Pack,
        };
    }
}

fn heart_in(pen: &mut Pen) {
    let corners = [[50, 23], [70, 6], [90, 6], [100, 25], [100, 45], [50, 100], [0, 45], [0, 25], [10, 6], [30, 6]];
    let corners = corners.map(|[x, y]| [x as f32 / 100.0 * pen.width, y as f32 / 100.0 * pen.height]);
    pen.polygon(&corners, pen.colour);
}

fn vitals(p: &mut P, v: &Views, short: bool) {
    let danger = if v.air { v.damage <= FULL / 4 } else { v.damage >= FULL / 4 * 3 };
    let bar = match (v.air, danger) {
        (true, true) => "Low air",
        (true, false) => "Air",
        (false, true) => "Danger",
        (false, false) => "Damage",
    };
    p.el("div", &["stats"], |p| {
        p.el("div", &["lives"], |p| {
            if short {
                p.ornament(&["sign"], heart_in);
            }
            p.text(&if short { v.lives.to_string() } else { format!("Lives {}", v.lives) });
        });
        p.el("div", &["stars"], |p| {
            if short {
                p.ornament(&["sign"], star_in);
            }
            p.text(&match v.stars_left {
                n if short => format!("{n} left"),
                1 => "1 star left".into(),
                n => format!("{n} stars left"),
            });
        });
        p.el("div", &["meter", when(danger, "danger")], |p| {
            p.say("span", &["what"], bar);
            p.el("div", &["bar"], |p| p.sized("div", &["fill"], Own::percent(100.0 * v.damage as f32 / FULL as f32), |_| {}));
            if !short {
                p.say("span", &["count"], &format!("{} of {FULL}", v.damage));
            }
        });
    });
}

impl Pages {
    fn icon(&self, p: &mut P, room: Room, index: Option<i32>, size: f32) {
        p.el("div", &["illustration"], |p| {
            let icon = index.and_then(|index| self.reader.icons.get(index));
            if let Some(picture) = icon.and_then(|icon| room.picture(&icon.name)) {
                // Whole pixels to a dot, so that all dots are of one size.
                let side = ((size * room.unit / 16.0).floor() * 16.0).max(16.0);
                p.picture(&[], picture, side, side);
            }
        });
    }

    /// The three places of the pack.
    fn slots(&self, p: &mut P, v: &Views, room: Room, size: f32) {
        let b = &self.buttons[1];
        p.el("div", &["pack"], |p| {
            for slot in 0..3 {
                let thing = v.carried.iter().find(|c| c.slot == slot);
                let active = slot == 2 && thing.is_some() && !v.moving;
                let inside = |p: &mut P| {
                    p.say("span", &["badge"], &if active { b.clone() } else { (slot + 1).to_string() });
                    self.icon(p, room, thing.map(|c| c.index), size);
                    p.say("span", &["item-name"], thing.map_or("Empty", |c| short_name(c.index)));
                };
                let names = ["pocket", when(active, "active")];
                match thing.filter(|_| !v.moving) {
                    Some(c) => p.button(&names, Act::Do(Ask::Thing(c.index)), inside),
                    None => p.el("div", &names, inside),
                }
            }
        });
    }

    /// Under the pack: the next step, a clue, or what happened last.
    fn news(&self, p: &mut P, v: &Views, room: Room, short: bool) {
        let recent = v.pins.iter().find(|pin| pin.kind == PinKind::Drop);
        if short && !v.moving && v.reveal == Reveal::Off && recent.is_none() && v.picked.is_none() {
            return;
        }
        let at_b = v.carried.iter().find(|c| c.slot == 2);
        p.el("div", &["details"], |p| {
            if let Some(here) = v.map.as_ref().filter(|_| v.reveal != Reveal::Full && room.height >= 92.0 * room.unit && room.units() >= 100.0) {
                p.say("div", &["location"], &area_name(here.area));
            }
            if v.moving {
                p.say("div", &["slot"], "Items sliding");
            } else if v.reveal == Reveal::Full {
                p.say("div", &["goal"], &with_button(v.goal.as_deref().unwrap_or(""), &self.buttons[1]));
            } else if let Some(c) = at_b.filter(|_| v.reveal == Reveal::Hints) {
                p.say("div", &[], ITEMS[c.index as usize].question);
            } else if let Some(pin) = recent.filter(|_| v.picked.is_none()) {
                button(p, &["find"], Ask::Locate(PinKind::Drop, pin.index), &format!("Left {}", pin_name(pin)));
            } else if let Some(index) = v.picked {
                p.say("div", &[], &format!("Picked up {}", short_name(index)));
            } else {
                p.say("div", &["note"], match v.carried.len() {
                    0 => "New items slide in from the left.",
                    3 => "Pack full. Tap for a clue.",
                    _ => "Tap for a clue.",
                });
            }
        });
    }

    fn clue(&self, p: &mut P, room: Room, index: i32, short: bool) {
        let item = &ITEMS[index as usize];
        let told = self.card.told;
        p.el("div", &["row"], |p| {
            p.say("div", &["slot"], ["First clue", "Stronger clue", "Answer"][told]);
            button(p, &[], Ask::Back, "Back");
        });
        p.el("div", &["subject"], |p| {
            self.icon(p, room, Some(index), if short { 10.0 } else { 21.0 });
            p.say("div", &["name"], short_name(index));
        });
        p.say("div", &["answer"], &with_button([item.question, item.hint, item.answer][told], &self.buttons[1]));
        // The two steps have their buttons on different sides: a second tap at the same place cannot take both.
        p.el("div", &["actions", when(told == 1, "deliberate")], |p| match told {
            0 => button(p, &["next"], Ask::More, "Stronger clue"),
            1 => button(p, &["next"], Ask::More, "Show answer"),
            _ => button(p, &[], Ask::Back, "Close answer"),
        });
    }

    fn library(&self, p: &mut P, v: &Views) {
        let heading = match self.card.shows {
            Shows::Finds => "Left items and seen stars",
            Shows::Quests => "Quest items",
            _ => "Item help",
        };
        p.el("div", &["row"], |p| {
            p.say("span", &["name"], heading);
            button(p, &[], Ask::Back, "Back");
        });
        p.el("div", &["details library"], |p| match self.card.shows {
            Shows::Finds => finds(p, &v.pins),
            Shows::Quests => {
                for quest in v.quests.iter().flatten() {
                    p.el("div", &["entry"], |p| {
                        p.say("div", &["slot"], quest.name);
                        p.say("div", &["note"], &quest.place);
                        p.say("div", &[], &with_button(&quest.help, &self.buttons[1]));
                    });
                }
            }
            _ => {
                let b = &self.buttons[1];
                for (level, does) in [
                    (Reveal::Off, "Tap one item to ask for a clue.".into()),
                    (Reveal::Hints, format!("Show a gentle clue for the item at {b}.")),
                    (Reveal::Full, "Show solutions, errands and map markers.".into()),
                ] {
                    let label = if level == Reveal::Full { "Full help" } else { level.label() };
                    button(p, &["level", when(level == v.reveal, "on")], Ask::Reveal(level), label);
                    p.say("div", &["note"], &does);
                }
            }
        });
    }

    pub(super) fn pack<'a>(&'a self, p: &mut P<'a>, v: &'a Views, room: Room<'a>) {
        let (narrow, short) = (room.units() < 110.0, room.height < 76.0 * room.unit);
        let [a, b] = classes(narrow, short);
        p.el("div", &["dizzy", a, b], |p| {
            if !v.on {
                p.say("div", &["slot"], if v.practice.is_some() { "Practice" } else { "Adventure" });
                let words = v.practice.as_deref().unwrap_or("The pack fills as Dizzy picks things up.");
                return p.say("div", &["answer"], &with_button(words, &self.buttons[1]));
            }
            let chosen = v.carried.iter().any(|c| c.index == self.card.chosen);
            match self.card.shows {
                Shows::Clue if chosen => return self.clue(p, room, self.card.chosen, short),
                Shows::Finds | Shows::Quests | Shows::Help => return self.library(p, v),
                _ => {}
            }
            let actions = |p: &mut P| {
                p.el("div", &["actions"], |p| {
                    button(p, &[], Ask::Help, &format!("Help {}", v.reveal.label()));
                    button(p, &[], Ask::Finds, "Finds");
                    if v.reveal == Reveal::Full {
                        button(p, &[], Ask::Quests, "Quests");
                    }
                });
            };
            let size = if narrow || short { 10.0 } else { 16.0 };
            if short {
                self.slots(p, v, room, size);
                vitals(p, v, short);
                actions(p);
                self.news(p, v, room, short);
            } else {
                vitals(p, v, short);
                self.slots(p, v, room, size);
                self.news(p, v, room, short);
                actions(p);
            }
        });
    }

    /// A bar beside the picture, without anything to press.
    pub(super) fn beside(&self, p: &mut P, v: &Views) {
        p.el("div", &["dizzy"], |p| {
            let [a, b, c, start] = &self.buttons;
            if v.on {
                let left = v.stars_left;
                p.say("div", &["big"], &format!("{left} star{} left", if left == 1 { "" } else { "s" }));
                let at_b = v.carried.iter().find(|c| c.slot == 2);
                p.say("div", &["slot"], &match at_b {
                    _ if v.moving => "Sliding".into(),
                    Some(c) => format!("{b}   {}", short_name(c.index)),
                    None => "Pack empty".into(),
                });
                p.say("div", &["note"], &format!("Lives {}", v.lives));
            } else if let Some(advice) = &v.practice {
                p.say("div", &["slot"], "Practice");
                p.say("div", &[], &with_button(advice, b));
            } else {
                p.say("div", &["slot"], "Adventure");
                p.say("div", &[], &format!("{b} · Take or use"));
                p.say("div", &[], &format!("{c} · Jump"));
                p.say("div", &["goal"], "Practise a challenge");
                p.say("div", &[], &format!("At the title, press Right, Up, {b}, {a}, Down, Up, {b}, Down, Up, {b}."));
                p.say("div", &["note"], &format!("Choose with Down, then press {start}."));
            }
        });
    }
}
