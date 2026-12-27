// SPDX-License-Identifier: GPL-3.0-only
//! The map's place while the party is at a cyberdeck: who jacks in, the programs, and what the Matrix's own screen says.

use super::deck::{deck, line, pair, photo};
use super::{Sight, P};
use crate::guide::{Guide, Screen};

const FACE: f32 = 32.0;

pub fn connection(p: &mut P, guide: &Guide) {
    let who = &guide.crew[guide.selected];
    let missing = match () {
        _ if !guide.deck => "Collect the deck from Michael's lockbox at the motel.",
        _ if !who.has_jack => "This character needs a datajack. Try a street doc or a hired decker.",
        _ => "",
    };
    p.el("div", &["glass"], |p| {
        pair(p, ["title", "Cyberspace"], ["price", if guide.deck { "Deck" } else { "No deck" }]);
        pair(p, ["", &who.name], if who.has_jack { ["note", "Datajack"] } else { ["danger", "No datajack"] });
        match missing {
            "" if guide.codes.is_empty() => p.say("div", &["note"], "No passcodes. Try a system search."),
            "" => p.say("div", &["note"], &guide.codes.join(" / ")),
            words => p.say("div", &[], words),
        }
    });
}

/// The first number in a text of the screen's.
fn number(text: &str) -> &str {
    let from = text.find(|c: char| c.is_ascii_digit());
    let digits = from.map_or("", |from| &text[from..]);
    let digits = &digits[..digits.find(|c: char| !c.is_ascii_digit()).unwrap_or(digits.len())];
    or_dash(digits)
}

fn or_dash(text: &str) -> &str {
    if text.is_empty() { "—" } else { text }
}

pub fn matrix<'a>(p: &mut P<'a>, s: Sight<'a>, guide: &'a Guide) {
    let who = &guide.crew[guide.selected];
    let display = s.pages.display.as_ref().filter(|d| d.screen == guide.screen);
    let said = |n: usize| display.and_then(|d| d.lines.get(n)).map_or("", |l| l);
    let title = match guide.screen {
        Screen::Matrix => "Matrix",
        Screen::Programs => "Programs",
        _ => "Jack in",
    };
    deck(p, s, |p| {
        p.el("div", &["banner"], |p| {
            p.say("div", &["title"], title);
            p.say("div", &["price"], &who.name);
        });
        if guide.screen == Screen::Cyberspace {
            connection(p, guide);
            if guide.deck && who.has_jack {
                p.say("div", &["note"], "Choose a system. Check your programs before you enter the host.");
            }
            return;
        }
        let programs = guide.screen == Screen::Programs;
        p.el("div", &["person"], |p| {
            photo(p, s, who.face.as_ref(), FACE);
            p.el("div", &["details"], |p| {
                if programs {
                    line(p, |p| {
                        photo(p, s, display.and_then(|d| d.image.as_ref()), 15.0);
                        p.say("div", &["title"], if said(6).is_empty() { "Selection" } else { said(6) });
                        p.say("div", &["price"], &format!("Rating {}", number(said(0))));
                    });
                    for (label, n, unit) in [("Size", 1, " Mp"), ("Free memory", 2, " Mp"), ("Load time", 3, " s")] {
                        pair(p, ["", label], ["note", &format!("{}{unit}", number(said(n)))]);
                    }
                    return;
                }
                // The game writes question marks for what is not known yet.
                let name = said(0).trim_end_matches('?').trim_end();
                p.say("div", &["title"], if name.is_empty() { "Connecting" } else { name });
                let hidden = said(1).chars().all(|c| c == '?');
                p.say("div", &["price"], if hidden { "Unidentified" } else { said(1) });
                p.say("div", &[], or_dash(said(2)));
                let calm = said(3).is_empty() || said(3).eq_ignore_ascii_case("No Alert");
                p.say("div", &[if calm { "note" } else { "danger" }], or_dash(said(3)));
            });
        });
        if programs {
            p.el("div", &["glass"], |p| {
                pair(p, ["", "Success"], ["price", or_dash(said(4))]);
                pair(p, ["", "Defence"], ["price", or_dash(said(5))]);
            });
            return p.say("div", &["note"], "Set up your deck, then press Start to enter the host.");
        }
        let words = if said(0).starts_with("SAN") {
            "System access node. Use Analyze to identify the security here."
        } else {
            "Check the alert before moving on. Use Analyze to identify the local defences."
        };
        p.say("div", &["glass"], words);
        if !guide.codes.is_empty() {
            p.say("div", &["note"], &guide.codes.join(" / "));
        }
    });
}
