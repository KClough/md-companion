// SPDX-License-Identifier: GPL-3.0-only
//! Status, Runners and People.

use super::deck::{button, deck, line, nav, pages, pair, person, photo, stats, wallet};
use super::{Ask, Rows, Sight, P};
use crate::guide::{Guide, Screen};
use crate::notebook::Contact;
use crate::offer::yen;
use crate::views::JUMP_HOUSE;
use mdpages::ui::when;

/// Units across of a portrait.
const FACE: f32 = 32.0;
const SMALL_FACE: f32 = 24.0;

pub fn status<'a>(p: &mut P<'a>, s: Sight<'a>, guide: &'a Guide) {
    let party = &s.v.party;
    let n = if s.pages.member < party.len().min(guide.crew.len()) { s.pages.member } else { 0 };
    let me = &party[n];
    deck(p, s, |p| {
        p.el("div", &["banner"], |p| {
            p.say("div", &["title"], "Crew");
            p.say("div", &["price"], &yen(party[0].nuyen));
            p.say("div", &[], &format!("{} karma", me.karma));
        });
        if guide.crew.len() > 1 {
            p.el("div", &["selector"], |p| {
                guide.crew.iter().enumerate().for_each(|(i, who)| button(p, &[when(i == n, "on")], Ask::Member(i), &who.name));
            });
        }
        person(p, s, &guide.crew[n], Some(me), if s.narrow() { SMALL_FACE } else { FACE });
        stats(p, &me.attributes, Some(me));
    });
}

pub fn runners<'a>(p: &mut P<'a>, s: Sight<'a>, guide: &'a Guide) {
    let party = &s.v.party;
    let nuyen = party[0].nuyen;
    let face = if guide.crew.len() > 2 || s.narrow() { SMALL_FACE } else { FACE };
    deck(p, s, |p| {
        p.el("div", &["banner"], |p| {
            p.say("div", &["title"], if guide.candidate.is_some() { "Hiring" } else { "On the team" });
            p.say("div", &["price"], &yen(nuyen));
        });
        let Some(c) = &guide.candidate else {
            for (who, member) in guide.crew.iter().zip(party).skip(1) {
                person(p, s, who, Some(member), face);
            }
            match &guide.crew[..] {
                [_] => p.say("div", &["note"], "No runners hired."),
                [_, _] => party.get(1).into_iter().for_each(|m| stats(p, &m.attributes, Some(m))),
                _ => {}
            }
            return;
        };
        person(p, s, &c.member, None, face);
        stats(p, &c.attributes, None);
        match c.fees {
            Some(fees) => p.el("div", &["glass"], |p| {
                for (term, fee) in ["One run", "For life"].into_iter().zip(fees) {
                    line(p, |p| {
                        p.say("div", &[], term);
                        p.say("div", &["price"], &yen(fee));
                        wallet(p, nuyen, fee, "left");
                    });
                }
            }),
            None if guide.screen == Screen::Recruit => p.say("div", &["glass"], "Ask about signing on to see both fees."),
            None => {
                let words = format!("Find {} at Jackal's Lantern in Redmond. Ask about signing on.", c.member.name);
                p.say("div", &["glass"], &words);
            }
        }
    });
}

fn met(c: &Contact) -> String {
    match &c.r#where[..] {
        "" if c.at > 0.0 => "Met: place not known".into(),
        "" => "Held when the companion first looked".into(),
        place => format!("Met: {place}"),
    }
}

pub fn notebook<'a>(p: &mut P<'a>, s: Sight<'a>, guide: &'a Guide) {
    let (contacts, clues) = (&s.v.notebook.contacts, &s.v.notebook.clues);
    let show_contacts = s.pages.contacts.unwrap_or(!contacts.is_empty() && clues.is_empty());
    deck(p, s, |p| {
        if guide.screen == Screen::Fixer {
            let here = s.v.map.area == JUMP_HOUSE;
            p.el("div", &["person"], |p| {
                let portrait = s.pages.display.as_ref().filter(|d| d.screen == Screen::Fixer).and_then(|d| d.image.as_ref());
                photo(p, s, portrait, SMALL_FACE);
                p.el("div", &["details"], |p| {
                    p.say("div", &["title"], if here { "Jump House" } else { "Fixer" });
                    p.say("div", &["price"], if here { "Mr. Gunderson" } else { "Mr. Johnson" });
                    if here {
                        ["A   Ask for information", "B   Ask for work", "C   Leave"].iter().for_each(|words| p.say("div", &[], words));
                    }
                });
            });
        }
        p.el("div", &["selector"], |p| {
            for (on, name, count) in [(false, "Clues", clues.len()), (true, "Contacts", contacts.len())] {
                button(p, &[when(on == show_contacts, "on")], Ask::Contacts(on), &format!("{name}  {count}"));
            }
        });
        if show_contacts {
            if contacts.is_empty() {
                p.say("div", &["glass"], "When someone gives you a number, their details appear here.");
            }
            pages(p, s, Rows::Contacts, [contacts.len(), 1, 0], "contacts", |p, n| {
                let c = &contacts[n];
                p.el("div", &["glass"], |p| {
                    pair(p, ["title", &c.name], ["price", &c.role]);
                    p.say("div", &["tag"], &met(c));
                    c.offers.iter().for_each(|offer| p.say("div", &[], offer));
                });
            });
            return;
        }
        let at = s.pages.clue.min(clues.len().saturating_sub(1));
        let Some(clue) = clues.get(at) else {
            let words = s.v.goals.current.as_ref().map_or("New clues from your Pocket Secretary appear here.", |g| g.body);
            return p.say("div", &["glass"], words);
        };
        nav(p, Ask::Clue(-1), Ask::Clue(1), |p| {
            p.say("div", &["title"], &format!("Clue {} of {}", at + 1, clues.len()));
            p.say("div", &["tag"], "Pocket Secretary");
        });
        p.el("div", &["glass"], |p| clue.iter().for_each(|text| p.say("div", &["note"], text)));
    });
}
