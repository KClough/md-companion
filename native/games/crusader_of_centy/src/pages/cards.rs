// SPDX-License-Identifier: GPL-3.0-only
//! The Next and Partners pages.

use super::map::way_words;
use super::{Ask, P};
use crate::animals::{Pair, Partners};
use crate::view::NextView;
use mdpages::ui::when;
use mdpages::Act;

pub fn next(p: &mut P, v: &NextView) {
    p.el("div", &["cc"], |p| {
        if !v.show {
            p.say("h3", &[], "Where to go next");
            p.say("div", &[], "Show the way puts the next step of the story here and on the map. It names places and helpers before you meet them.");
        } else if let Some((line, place)) = &v.now {
            p.say("h3", &[], line.title);
            p.say("div", &["where"], place);
            p.say("div", &[], &line.text);
        } else {
            p.say("h3", &[], "The story is told");
        }
        if !v.beside.is_empty() {
            p.el("div", &["part"], |p| {
                p.say("h3", &[], "Also worth doing");
                for line in &v.beside {
                    p.el("div", &["card"], |p| {
                        p.say("b", &[], line.title);
                        p.say("div", &[], &line.text);
                    });
                }
            });
        }
        p.el("div", &["part tally"], |p| {
            p.el("div", &[], |p| {
                for (what, (found, all)) in [("Apples of Life", v.apples), ("Money bags", v.bags)] {
                    p.say("div", &[], &format!("{what}: {found} of {all}"));
                }
            });
            p.button(&[when(v.show, "on")], Act::Do(Ask::Way), |p| p.text(way_words(v.show)));
        });
    });
}

fn card(p: &mut P, pair: &Pair, without: &str) {
    p.el("div", &["card"], |p| {
        let without = if without.is_empty() { String::new() } else { format!(", without {without}") };
        p.say("b", &[], &format!("{}{without}", pair.names.join(" and ")));
        let tried = !pair.action.is_empty();
        p.say("div", &[when(!tried, "open")], if tried { &pair.action } else { "Not tried yet" });
    });
}

pub fn partners(p: &mut P, v: &Partners, all_pairs: bool) {
    let untried = |p: &mut P| {
        if v.animals.len() > 1 {
            p.el("div", &["foot"], |p| {
                let words = if all_pairs { "Hide untried pairs" } else { "Show untried pairs" };
                p.button(&[when(all_pairs, "on")], Act::Do(Ask::Pairs), |p| p.text(words));
            });
        }
    };
    p.el("div", &["cc"], |p| {
        if v.animals.is_empty() {
            p.say("div", &[], "No animal travels with you yet. What each one does shows here.");
            return;
        }
        p.say("h3", &[], if v.swap.is_some() { "Now" } else { "Equipped" });
        match &v.current {
            Some(pair) => card(p, pair, ""),
            None => p.say("div", &[], "No partner equipped"),
        }
        if let Some(swap) = &v.swap {
            p.el("div", &["part"], |p| {
                p.say("h3", &[], &format!("With {}: {}", swap.name, swap.alone));
                p.el("div", &["cards", when(swap.slots.len() < 2, "one")], |p| {
                    swap.slots.iter().for_each(|slot| card(p, &slot.pair, slot.out));
                });
            });
            untried(p);
            return;
        }
        if !v.choices.is_empty() {
            p.el("div", &["part"], |p| {
                p.say("h3", &[], "Tried together");
                v.choices.iter().for_each(|pair| card(p, pair, ""));
            });
        }
        untried(p);
        p.el("div", &["part"], |p| {
            p.say("h3", &[], "What each one does");
            p.el("div", &["list"], |p| {
                for animal in &v.animals {
                    p.say("b", &[], animal.name);
                    p.say("span", &[], animal.alone);
                }
            });
        });
    });
}
