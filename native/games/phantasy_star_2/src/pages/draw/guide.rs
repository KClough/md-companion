// SPDX-License-Identifier: GPL-3.0-only
//! The Guide page: three hints, each behind its own button. It says nothing of the story until one is pressed.

use super::P;
use crate::pages::read::{Guide, Hint};
use crate::pages::Ask;
use mdpages::ui::when;
use mdpages::Act;
use shared::starpages::look::page;

pub const STYLE: &str = "
.ps2-guide .list { display: flex; flex-direction: column; gap: calc(var(--u) * 1); }
.ps2-guide .list > .box { flex: none; padding: calc(var(--u) * 0.8) calc(var(--u) * 1.4); }
";

const ABOUT: [&str; 3] = [
    "Next: the next step of the story.",
    "Friends: who comes to your house and when, and what each brings.",
    "Treasure: chests still shut that are worth a walk.",
];

pub fn guide(p: &mut P, g: &Guide, narrow: bool) {
    page(p, "ps2-guide", narrow, |p| {
        p.el("div", &["ps2-nav"], |p| {
            for (hint, name, label) in Hint::ALL {
                p.button(&[when(g.page == Some(name), "set")], Act::Do(Ask::Hint(hint)), |p| p.text(label));
            }
        });
        p.el("div", &["scroll"], |p| words(p, g));
    });
}

fn words(p: &mut P, g: &Guide) {
    if g.page == Some("next") {
        return p.say("p", &[], g.next.as_deref().unwrap_or("Nothing more to say here."));
    }
    if let Some(friends) = &g.friends {
        return p.el("div", &["list"], |p| {
            p.say("div", &[], "Four go at a time. In a battle, Party tells which foes are bio-monsters and which robots.");
            for f in friends {
                p.el("div", &["box", when(f.waits, "on")], |p| {
                    p.el("div", &["line", "apart"], |p| {
                        p.say("span", &["gold"], &format!("{} Lv {}", f.name, f.level));
                        p.say("span", &[when(f.waits, "green")], f.state);
                    });
                    p.say("div", &[], f.note);
                    p.say("div", &[], &f.gear);
                });
            }
        });
    }
    match &g.treasure {
        Some(left) if left.is_empty() => p.say("p", &[], "Every chest worth having is open."),
        Some(left) => p.el("div", &["list"], |p| {
            for t in left {
                p.el("div", &["box"], |p| {
                    p.say("div", &["gold"], t.place);
                    p.say("div", &[], &t.left.join(", "));
                });
            }
        }),
        None => ABOUT.iter().for_each(|words| p.say("p", &[], words)),
    }
}
