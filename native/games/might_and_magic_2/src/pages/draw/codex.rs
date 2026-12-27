// SPDX-License-Identifier: GPL-3.0-only
//! The codex tab of the Party page: foes, items, spells, skills and towns by name, with a search, and the details of
//! the entry opened.

use super::style::{button, Sight, P};
use crate::pages::{Ask, Level, Party, CODEX_SEARCH};

/// The letters for a search, for a screen without a keyboard.
const KEYS: [&str; 3] = ["abcdefghij", "klmnopqrst", "uvwxyz'"];

/// The button that opens and closes a search, in a row of buttons. `typed`: the text while the letters are open.
pub fn search(p: &mut P, typed: Option<&String>, kept: &str, words: &str, ask: fn(bool) -> Ask) {
    let query = typed.map_or(kept, |typed| typed);
    button(p, &["search"], false, ask(typed.is_none()), if query.is_empty() { words } else { query });
    if typed.is_some() {
        button(p, &[], false, Ask::Erase, "Delete");
        button(p, &[], false, ask(false), "Done");
    }
}

pub fn keys(p: &mut P) {
    for (n, row) in KEYS.iter().enumerate() {
        p.el("div", &["keys"], |p| {
            for key in row.chars() {
                button(p, &[], false, Ask::Letter(key), key.encode_utf8(&mut [0; 4]));
            }
            if n + 1 == KEYS.len() {
                button(p, &["wide"], false, Ask::Letter(' '), "Space");
            }
        });
    }
}

pub fn codex(p: &mut P, s: &Sight) {
    let v = s.codex();
    p.el("div", &["codexpane"], |p| {
        if let Some(entry) = &v.detail {
            p.el("div", &["codexrow"], |p| {
                button(p, &[], false, Ask::Entry(-1), "Back");
                p.say("div", &["ct"], &entry.title);
            });
            return p.el("div", &["scroll codexdetail"], |p| entry.lines.iter().for_each(|line| p.say("div", &[], line)));
        }
        let typed = s.pages.typed(CODEX_SEARCH);
        p.el("div", &["codexrow"], |p| {
            if typed.is_none() {
                button(p, &[], false, Ask::Party(Party::Members), "Party");
                let tab = v.tabs.iter().find(|t| t.value == v.section);
                let found = if v.query.is_empty() || !v.hidden.is_empty() { String::new() } else { format!("{}/", v.entries.len()) };
                let words = tab.map_or(String::new(), |t| format!("{} {found}{} ›", t.label, t.count));
                button(p, &[], false, Ask::Level(Level::Section), &words);
            }
            search(p, typed, &s.settings.codex_query, "Search names", Ask::Search);
        });
        if typed.is_some() {
            keys(p);
        }
        p.el("div", &["scroll codexlist"], |p| {
            if !v.hidden.is_empty() || v.entries.is_empty() {
                p.say("div", &["dim"], if v.hidden.is_empty() { &v.empty } else { &v.hidden });
            }
            v.entries.iter().for_each(|e| button(p, &[], false, Ask::Entry(e.id), &e.name));
        });
    });
}
