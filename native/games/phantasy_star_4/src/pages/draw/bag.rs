// SPDX-License-Identifier: GPL-3.0-only
//! The Items page: what is in the bag in three parts, and for gear who can wear it.

use super::look::{page, unknown, Sight, P};
use crate::pages::read::sheets::{BagLine, Group};
use crate::pages::Ask;
use mdpages::ui::{thousands, when};
use mdpages::Act;

pub const STYLE: &str = "
.p4-bag .b-line { display: grid; grid-template-columns: 10.2em 1fr; gap: 0 calc(var(--u) * 1.5); align-items: center; padding: calc(var(--u) * 0.9) calc(var(--u) * 0.6); border-bottom: 1px solid var(--dark); }
.p4-bag .b-faces { display: flex; gap: calc(var(--u) * 0.4); margin-top: calc(var(--u) * 0.4); }
.p4-bag.narrow .b-line { grid-template-columns: 1fr; }
";

const GROUPS: [(Group, &str, &str); 3] = [
    (Group::Use, "Use", "Nothing to use in the bag."),
    (Group::Gear, "Gear", "No spare gear in the bag."),
    (Group::Key, "Story", "No story things in the bag."),
];

fn row(p: &mut P, s: &Sight, l: &BagLine) {
    p.el("div", &["b-line"], |p| {
        p.el("span", &["line apart"], |p| {
            p.say("span", &["nowrap"], &l.name);
            if l.count > 1 {
                p.say("span", &["gold nowrap"], &format!("x{}", l.count));
            }
        });
        p.el("span", &[], |p| {
            p.text(&l.text);
            match l.wearers.as_deref() {
                Some([]) => p.say("span", &[], "Nobody here can wear it"),
                Some(who) => p.el("span", &["b-faces"], |p| who.iter().for_each(|&id| s.face(p, id, 1.0))),
                None => {}
            }
        });
    });
}

pub fn bag(p: &mut P, s: &Sight) {
    page(p, "p4-bag", s.narrow(), |p| {
        let Some(more) = &s.views.more else { return unknown(p) };
        let bag = &more.bag;
        if bag.size == 0 {
            return p.say("p", &[], "The bag shows here once a game is loaded.");
        }
        let shown = s.pages.group;
        let room = bag.size - bag.used;
        p.el("div", &["line apart"], |p| {
            p.el("span", &[], |p| {
                p.say("span", &["t5 gold"], &thousands(bag.meseta));
                p.text(" meseta");
            });
            let words = if room > 0 { format!("Room for {room} more") } else { "The bag is full".into() };
            p.say("span", &[when(room == 0, "red")], &words);
        });
        p.el("div", &["tabs"], |p| {
            for (group, title, _) in GROUPS {
                let n: usize = bag.lines.iter().filter(|l| l.group == group).map(|l| l.count).sum();
                let on = when(group == shown, "on gold");
                p.button(&["box tab", on], Act::Do(Ask::Group(group)), |p| p.text(&format!("{title} {n}")));
            }
        });
        p.el("div", &["scroll"], |p| {
            let mut none = true;
            for l in bag.lines.iter().filter(|l| l.group == shown) {
                row(p, s, l);
                none = false;
            }
            for (_, _, words) in GROUPS.iter().filter(|g| none && g.0 == shown) {
                p.say("p", &[], words);
            }
        });
    });
}
