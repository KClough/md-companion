// SPDX-License-Identifier: GPL-3.0-only
//! The Fight page: a card for each kind of foe in the fight, with what each member's blow, shot or spell does to it,
//! and the bestiary.

use super::style::{button, level, unsaved, Sight, P};
use crate::pages::{Ask, Fight, Level};
use mdpages::Act;

fn lines(p: &mut P, lines: &[String]) {
    lines.iter().for_each(|line| p.say("div", &[], line));
}

/// The style name for a change: better above 0, worse below.
pub fn tone(by: i32) -> &'static str {
    ["worse", "", "better"][(by.signum() + 1) as usize]
}

fn battle(p: &mut P, s: &Sight) {
    let v = s.battle();
    if !v.on || v.cards.is_empty() {
        return p.text(v.why);
    }
    for c in &v.cards {
        p.el("div", &["card"], |p| {
            let name = if c.count > 1 { format!("{} x {}", c.count, c.name) } else { c.name.clone() };
            p.say("b", &[], &name);
            if !c.hp.is_empty() {
                let hp: Vec<String> = c.hp.iter().map(i32::to_string).collect();
                p.say("span", &["hp"], &format!("  hit points now: {}", hp.join(", ")));
            }
            if let Some(odds) = c.odds.as_ref().filter(|odds| !odds.is_empty()) {
                p.el("div", &["odds"], |p| {
                    for o in odds {
                        p.say("div", &[], &o.name);
                        p.say("div", &[], &o.what);
                        p.say("div", &["chance", tone(o.tone)], &o.chance);
                    }
                });
            }
            lines(p, &c.lines);
        });
    }
    if v.state == "meeting" {
        p.say("div", &["dim"], "The fight has not been joined yet.");
    }
}

fn bestiary(p: &mut P, s: &Sight) {
    let v = s.bestiary();
    if !v.on || v.cards.is_empty() {
        return p.text(v.why);
    }
    for c in &v.cards {
        p.el("div", &["card"], |p| {
            let met = match c.fights {
                0 => "not met".into(),
                n => format!("met in {n} {}, up to {} at once", if n == 1 { "fight" } else { "fights" }, c.most),
            };
            p.press("div", &["summary"], Act::Do(Ask::Card(c.kind)), |p| p.text(&format!("{}  ({met})", c.name)));
            if s.pages.is_open(c.kind) {
                lines(p, &c.lines);
            }
        });
    }
}

pub fn fight(p: &mut P, s: &Sight) {
    let half = s.pages.fight;
    p.el("div", &["mm2 list fight"], |p| {
        p.el("div", &["buttons"], |p| {
            button(p, &[], half == Fight::Battle, Ask::Fight(Fight::Battle), "Battle");
            button(p, &[], half == Fight::Bestiary, Ask::Fight(Fight::Bestiary), "Bestiary");
            level(p, s, &[], false, Level::Foes, "Foe details", None);
        });
        if let Some((met, all)) = s.companion.kinds_met() {
            p.say("div", &["small"], &format!("{met} of {all} kinds met"));
        }
        unsaved(p, s);
        p.el("div", &["scroll", if half == Fight::Battle { "battle" } else { "bestiary" }], |p| match half {
            Fight::Battle => battle(p, s),
            Fight::Bestiary => bestiary(p, s),
        });
    });
}
