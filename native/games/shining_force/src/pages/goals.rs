// SPDX-License-Identifier: GPL-3.0-only
//! The Goals page: the way to the next battle, how it is won, and after one tap what is easily missed.

use super::style::{button, P};
use super::{Ask, Sight};
use crate::facts::Chest;
use crate::story::{win_words, Place, BATTLES, CHAPTERS, CHAPTER_END, FINDS, HEROES};

/// What lies hidden about here, then who and what must be looked for.
fn hidden(p: &mut P, s: Sight, place: &Place) {
    let v = s.v;
    p.say("h3", &[], "Hidden");
    let holds = |c: &Chest| c.item.map_or(format!("{} coins", c.coins), |n| s.tables.item(n).map_or("something".into(), |i| i.name.clone()));
    let left: Vec<String> = v.chests.iter().filter(|c| !c.open).map(holds).collect();
    let heroes = HEROES.iter().filter(|h| h.chapter == place.chapter);
    let finds = FINDS.iter().filter(|f| (f.from..=f.to).contains(&place.battle));
    if v.chests.is_empty() && heroes.clone().count() + finds.clone().count() == 0 {
        return p.say("p", &[], "Nothing more to look for here.");
    }
    if !left.is_empty() {
        let page = if v.field.is_some() { "Battle page" } else { "Map" };
        p.say("p", &[], &format!("Chests here, not opened: {}. Gold squares on the {page} show where.", left.join(", ")));
    } else if !v.chests.is_empty() {
        p.say("p", &[], "Every chest here is open.");
    }
    for h in heroes {
        if v.joined >> h.id & 1 != 0 {
            p.say("p", &["good"], &format!("{} is with you.", h.name));
        } else {
            p.say("p", &[], &format!("{}: {}.", h.name, h.r#where));
        }
    }
    finds.for_each(|f| p.say("p", &[], f.what));
}

fn way(p: &mut P, s: Sight, place: &Place) {
    let chapter = place.chapter as usize - 1;
    p.say("h3", &[], &format!("Chapter {}: {}", place.chapter, CHAPTERS[chapter]));
    if place.over {
        p.say("p", &["good"], "The chapter's battles are won.");
        return CHAPTER_END[chapter].iter().for_each(|words| p.say("p", &[], words));
    }
    let next = &BATTLES[place.battle as usize - 1];
    let fighting = s.v.field.is_some();
    if !fighting {
        if let Some(goal) = s.v.goal {
            p.say("p", &["good"], goal);
        }
        (1..).zip(next.way).for_each(|(n, words)| p.say("p", &[], &format!("{n}. {words}")));
    }
    p.say("h3", &[], &format!("{} {}, {}", if fighting { "Battle" } else { "Next: battle" }, place.battle, next.name));
    p.say("p", &["gold"], &win_words(place.battle));
    next.fight.iter().for_each(|words| p.say("p", &[], words));
    p.say("p", &[], "Lost if Max falls.");
}

pub fn goals(p: &mut P, s: Sight) {
    let secrets = s.pages.secrets;
    p.el("div", &["sf1 page"], |p| {
        let Some(place) = &s.v.place else { return p.say("p", &[], super::WAITING) };
        way(p, s, place);
        let words = if secrets { "Cover what is hidden" } else { "Show hidden heroes and items" };
        button(p, if secrets { "on" } else { "" }, Ask::Secrets, words);
        if secrets {
            hidden(p, s, place);
        }
    });
}
