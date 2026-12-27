// SPDX-License-Identifier: GPL-3.0-only
//! What a thing in the starport would change: what is there now and what it would be, better or worse by an arrow and a
//! colour, and one sentence. It follows the game's own highlight; its buttons look at the other things in the same list.

use super::style::{button, patch, press, P};
use crate::choice::{Comparison, Row};
use crate::choosing::{Choice, Room};
use crate::pages::desk::ShipPage;
use crate::pages::sight::{ink, Sight, Size};
use crate::pages::Ask;
use mdpages::ui::{when, Colour};
use serde_json::json;

/// Names the highlight: when the game moves it, what the player had turned to is let go.
fn key(c: &Choice) -> String {
    format!("{}|{}", c.id, c.pick)
}

/// The option on show: the one looked at, else the one the game's highlight is on.
pub fn looked_at(s: &Sight, c: &Choice) -> usize {
    let look = s.desk.look.as_ref().filter(|(at, n)| *at == key(c) && *n < c.options.len());
    look.map_or(c.pick, |l| l.1)
}

/// An arrow head across the drawing, to the right or `back`.
fn step(p: &mut P, back: bool) {
    p.drawing(&["step"], move |pen| {
        let (w, h, colour) = (pen.width, pen.height, pen.colour);
        let x = |n: f32| if back { w - n } else { n };
        pen.polygon(&[[x(0.0), 0.0], [x(w), h / 2.0], [x(0.0), h]], colour);
    });
}

fn row(p: &mut P, r: &Row) {
    p.el("div", &["cmp", when(r.on == Some(true), "on")], |p| {
        p.say("span", &[], &r.name);
        p.say("b", &["h"], &r.now);
        p.ornament(&["to"], |pen| {
            let (w, h) = (pen.width, pen.height);
            pen.fill(0.0, h * 0.36, w * 0.6, h * 0.28, ink::DIM);
            pen.polygon(&[[w * 0.6, 0.0], [w, h / 2.0], [w * 0.6, h]], ink::DIM);
        });
        let (name, colour): (_, Colour) = match r.better {
            1 => ("ok", ink::OK),
            -1 => ("bad", ink::BAD),
            _ => ("", [0; 4]),
        };
        p.say("b", &["h", name], &r.after);
        let up = r.better > 0;
        if r.better == 0 {
            p.el("i", &[], |_| {});
        } else {
            p.drawing(&["mark"], move |pen| {
                let (w, h) = (pen.width, pen.height);
                let corners = if up { [[w / 2.0, 0.0], [w, h], [0.0, h]] } else { [[0.0, 0.0], [w, 0.0], [w / 2.0, h]] };
                pen.polygon(&corners, colour);
            });
        }
    });
}

/// `goal`: what the part saved for still takes, under the figures.
fn comparison(p: &mut P, s: &Sight, o: &Comparison, goal: &str) {
    p.el("div", &["scroll gap"], |p| {
        p.el("div", &["card row wrap offer"], |p| {
            p.el("span", &["grow stack"], |p| {
                p.say("b", &["h"], &o.title);
                p.say("b", &["lead"], &o.price);
            });
            if !o.purse.is_empty() {
                p.say("b", &["h", when(o.short, "bad")], &o.purse);
            }
        });
        p.el("div", &["card verdict"], |p| {
            patch(p, "rim", ink::LEAD);
            p.say("b", &["h"], &o.say);
        });
        p.el("div", &[], |p| {
            if !o.rows.is_empty() {
                p.el("div", &["cmp label"], |p| {
                    p.say("span", &[], o.about.unwrap_or(""));
                    p.say("span", &[], &o.heads[0]);
                    p.el("i", &[], |_| {});
                    p.say("span", &[], &o.heads[1]);
                    p.el("i", &[], |_| {});
                });
            }
            // With larger letters the least useful figures give way.
            let most = [3, 2, 1][s.options.size as usize];
            for r in o.rows.iter().filter(|r| r.drop.is_none_or(|n| n < most)) {
                row(p, r);
            }
            if !o.more.is_empty() && s.options.size < Size::Large {
                p.say("div", &["more"], &o.more);
            }
            if !goal.is_empty() {
                p.say("div", &["more towards"], goal);
            }
        });
    });
}

pub fn choice(p: &mut P, s: &Sight, c: &Choice, goal: &str) {
    let (at, n) = (looked_at(s, c), c.options.len());
    comparison(p, s, &c.options[at], goal);
    p.el("div", &["row acts choose"], |p| {
        let look = |n: usize| Ask::Look(key(c), n);
        if n > 1 && c.options.iter().all(|o| o.tag.chars().count() < 3) {
            for (i, o) in c.options.iter().enumerate() {
                press(p, &["big", when(i == at, "on")], look(i), &o.tag);
            }
        } else if n > 1 {
            button(p, &[], "", look((at + n - 1) % n), |p| step(p, true));
            p.say("span", &["count dim"], &format!("{} of {n}", at + 1));
            button(p, &[], "", look((at + 1) % n), |p| step(p, false));
        }
        if let Some(id) = &c.options[at].goal {
            let is_it = s.seen.goal.as_ref().is_some_and(|g| g.id == *id);
            let ask = Ask::Do(json!({ "kind": "buy", "id": if is_it { "" } else { id } }));
            press(p, &[when(is_it, "on")], ask, if is_it { "Drop goal" } else { "Set goal" });
        }
        let (page, word) = match c.room {
            Room::Yard => (ShipPage::Ship, "Ship"),
            Room::People => (ShipPage::Crew, "Crew"),
            Room::Depot => (ShipPage::Hold, "Hold"),
        };
        press(p, &[], Ask::Ship(page), word);
    });
}
