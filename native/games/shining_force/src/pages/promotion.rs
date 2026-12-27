// SPDX-License-Identifier: GPL-3.0-only
//! The Promotion page: what the priest makes of each member still in a first class, at once and after waiting.

use super::style::{choices, line, tone, P};
use super::{Ask, Sight};
use crate::facts::{Promotion, PROMOTES_FROM, PROMOTES_TO};
use crate::tables::GROWS;
use crate::units::Member;

fn told(p: &mut P, s: Sight, x: &Promotion, m: &Member) {
    let wait = x.at < PROMOTES_TO;
    line(p, "h3", (&m.name, ""), (&format!("{} to {}", s.tables.class(m.class_id), s.tables.class(x.to_class)), ""));
    match (x.ready, m.hp > 0) {
        (true, _) => p.say("p", &["good"], "Ready. Starts again at level 1."),
        (_, true) => p.say("p", &["bad"], &format!("The priest asks for level {PROMOTES_FROM}.")),
        _ => p.say("p", &["bad"], "Fallen: raise them first."),
    }
    let columns = if wait { "table n4" } else { "table n3" };
    let shown = || (0..5).filter(|&i| x.now[i] != 0 || x.after[i] != 0);
    let cell = |p: &mut P, n: i32, tone: &str| p.say("div", &[tone], &n.to_string());
    p.el("div", &[columns], |p| {
        p.say("div", &["first name"], "");
        p.say("div", &["first"], "Now");
        p.say("div", &["first"], &format!("At {}", x.at));
        if wait {
            p.say("div", &["first"], &format!("At {PROMOTES_TO}"));
        }
        for i in shown() {
            p.say("div", &["name"], GROWS[i]);
            cell(p, x.now[i], "");
            cell(p, x.after[i], tone(x.after[i], x.now[i]));
            if wait {
                cell(p, x.waited[i], tone(x.waited[i], x.now[i]));
            }
        }
    });
    p.say("p", &["gold"], "Twenty levels on, about:");
    p.el("div", &[columns], |p| {
        // The three that decide a fight: all five would not fit under the first table.
        for i in shown().filter(|i| matches!(i, 0 | 1 | 3)) {
            let first = if i == 0 { "first" } else { "" };
            p.say("div", &["name", first], GROWS[i]);
            p.say("div", &[first], "");
            p.say("div", &[first], &x.later[i].to_string());
            if wait {
                p.say("div", &[first, tone(x.waited_later[i], x.later[i])], &x.waited_later[i].to_string());
            }
        }
    });
}

pub fn promotion(p: &mut P, s: Sight) {
    let all = &s.v.promotions;
    let member = |x: &Promotion| s.v.members.iter().find(|m| m.id == x.id);
    let chosen = all.iter().find(|x| Some(x.id) == s.pages.promoted).or(all.first());
    p.el("div", &["sf1 page two"], |p| {
        let Some((chosen, m)) = chosen.and_then(|x| Some((x, member(x)?))) else {
            return p.say("p", &[], "Nobody in the Force is left to promote.");
        };
        let choice = |x: &Promotion| {
            let name = member(x).map_or(String::new(), |m| m.name.clone());
            (Ask::Promote(x.id), x.id == chosen.id, name, format!("Level {}", x.level), if x.ready { "good" } else { "" })
        };
        choices(p, all.iter().map(choice));
        p.el("div", &["told"], |p| told(p, s, chosen, m));
    });
}
