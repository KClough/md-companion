// SPDX-License-Identifier: GPL-3.0-only
//! The Last time card, for a player who was away an hour or more: over whichever page is shown, until they carry on.

use super::style::{button, P};
use crate::pages::Ask;
use crate::story::RecapView;
use mdpages::ui::when;

pub fn recap(p: &mut P, v: &RecapView) {
    p.el("div", &["mm2 list recap"], |p| {
        p.el("div", &["scroll"], |p| {
            p.say("h2", &[], &format!("Last time ({} ago)", v.away));
            let day = if v.when.is_empty() { String::new() } else { format!(" {}.", v.when) };
            p.say("div", &["line"], &format!("Where: {}.{day}", v.r#where));
            let hurt = if v.hurt.is_empty() { "Nobody was hurt.".into() } else { format!("Hurt: {}.", v.hurt.join("; ")) };
            p.say("div", &["line", when(!v.hurt.is_empty(), "warn")], &hurt);
            if !v.old.is_empty() {
                p.say("div", &["line warn"], &format!("Old: {}.", v.old.join("; ")));
            }
            if !v.lines.is_empty() {
                p.say("div", &["dim"], "Last lines seen:");
                v.lines.iter().for_each(|l| p.say("div", &["line"], &format!("{} ({})", l.text, l.r#where)));
            }
        });
        button(p, &[], false, Ask::CarryOn, "Carry on");
    });
}
