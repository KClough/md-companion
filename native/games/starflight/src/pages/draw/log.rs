// SPDX-License-Identifier: GPL-3.0-only
//! The Log: every message the game showed, the newest first, with its date and the place it was heard. Coordinates in a
//! message are marked, and a tap shows them on the galaxy map. "With places" keeps only the messages that name one.

use super::style::{tabs, P};
use crate::leads::Lead;
use crate::pages::sight::{Message, Sight};
use crate::pages::Ask;
use mdpages::Act;
use shared::sentence::paragraphs;

/// The most messages a page shows.
const SHOWN: usize = 120;

/// The text with each lead's coordinates as a button.
fn marked(p: &mut P, text: &str, leads: &[&Lead]) {
    let upper = text.to_ascii_uppercase();
    let mut marks: Vec<(usize, usize, &str)> = Vec::new();
    for l in leads.iter().filter(|l| !l.text.is_empty()) {
        let words = l.text.to_ascii_uppercase();
        for (at, _) in upper.match_indices(&words) {
            let end = at + words.len();
            if marks.iter().all(|m| at >= m.1 || end <= m.0) {
                marks.push((at, end, &l.id));
            }
        }
    }
    marks.sort_unstable();
    let mut from = 0;
    for (at, end, id) in marks {
        p.text(&text[from..at]);
        p.press("span", &["b inline place"], Act::Do(Ask::LeadMap(id.into())), |p| p.text(&text[at..end]));
        from = end;
    }
    p.text(&text[from..]);
}

pub fn log(p: &mut P, s: &Sight) {
    let only = s.desk.with_places;
    let named = |m: &Message| -> Vec<&Lead> { s.leads().iter().filter(|l| l.system.is_some() && (m.first..=m.last).contains(&l.seq)).collect() };
    let all = s.log().map_or(&[][..], |l| &l.messages).iter().rev();
    let shown: Vec<_> = all.map(|m| (m, named(m))).filter(|m| !only || !m.1.is_empty()).take(SHOWN).collect();
    tabs(p, [("All".into(), !only, Ask::WithPlaces(false)), ("With places".into(), only, Ask::WithPlaces(true))]);
    if shown.is_empty() {
        return p.el("div", &["scroll"], |p| {
            p.say("b", &["h"], if only { "No message has named a place yet" } else { "Nothing read yet" });
            p.say("p", &["dim"], "Every message the game shows is kept here, newest first.");
        });
    }
    p.el("div", &["scroll gap tight"], |p| {
        for (m, leads) in shown {
            p.el("div", &["card msg"], |p| {
                p.el("span", &["row dim"], |p| {
                    p.say("span", &["grow"], m.stardate.as_deref().unwrap_or(""));
                    if let Some(at) = m.galaxy {
                        p.say("span", &[], &format!("Heard at {}", at.key()));
                    }
                });
                let parts = if s.options.easy { paragraphs(&m.lines) } else { vec![m.lines.join(" ")] };
                for part in parts {
                    p.el("p", &[], |p| marked(p, &s.say(&part), &leads));
                }
            });
        }
    });
}
