// SPDX-License-Identifier: GPL-3.0-only
//! The Party page: the goal once it was asked for, each member's level, hit points, magic points and condition, and the gold.

use super::P;
use crate::panels::{MemberView, PartyView};
use mdpages::ui::{when, Own};

pub fn party(p: &mut P, v: &PartyView) {
    p.el("div", &["sitd", "party"], |p| {
        if !v.on {
            return p.say("div", &["note"], "Not in play: the party card fills once an adventure starts.");
        }
        if !v.goal.is_empty() {
            p.say("div", &["goal"], &format!("Next: {}", v.goal));
        }
        for (i, m) in v.members.iter().enumerate() {
            p.el("div", &["member", when(i == 0 && v.goal.is_empty(), "first")], |p| member(p, m));
        }
        p.say("div", &["gold"], &format!("Gold: {}", v.gold));
    });
}

fn member(p: &mut P, m: &MemberView) {
    let state = match &*m.condition {
        "Good" => "",
        "Dead" => "down",
        _ => "warn",
    };
    p.el("div", &["head"], |p| {
        p.say("span", &["name"], &m.name);
        let level = format!("Lv {}", m.level);
        p.say("span", &["meta", state], &if state.is_empty() { level } else { format!("{level}  {}", m.condition) });
    });
    p.el("div", &["bars"], |p| {
        bar(p, "HP", m.hp, m.hp_max, if m.hp == 0 { "down" } else { when(m.hp * 4 <= m.hp_max, "warn") });
        if m.mp_max > 0 || m.mp > 0 {
            bar(p, "MP", m.mp, m.mp_max, "mp");
        }
    });
}

fn bar(p: &mut P, label: &str, now: i32, max: i32, kind: &str) {
    let share = if max > 0 { (100.0 * now as f32 / max as f32).round().clamp(0.0, 100.0) } else { 0.0 };
    p.el("div", &["barrow"], |p| {
        p.say("span", &["label"], label);
        p.el("span", &["bar"], |p| {
            p.sized("span", &["fill", kind], Own::percent(share), |_| {});
            p.say("span", &["figures"], &format!("{now} / {max}"));
        });
    });
}
