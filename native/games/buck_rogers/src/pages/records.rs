// SPDX-License-Identifier: GPL-3.0-only
//! Journal, Team and Goals: what has happened, who is there, and what is to be done.

use super::{Ask, P};
use crate::companion::{BuckViews, MemberView};
use crate::facts::{CAREERS, RACES};
use crate::goals::GoalView;
use mdpages::ui::{thousands, Own};
use mdpages::Act;

/// What the player must know of the record itself.
pub fn notices(p: &mut P, tag: &str, v: &BuckViews) {
    if v.unread {
        p.say(tag, &["sub"], "The record of your games could not be read whole: it is damaged, or another version of the app made it. It is left as it is. A new record is kept beside it from now on. What you see here goes into the new one, and places you walked before may be missing.");
    }
    if v.partial {
        p.say(tag, &["sub"], "A part of this game is not on record for certain, so some places and events may be missing here.");
    }
}

pub fn journal(p: &mut P, v: &BuckViews) {
    p.el("div", &["buck", "journal"], |p| {
        if !v.on {
            p.say("section", &[], "Begin or restore a game to see its journal.");
        } else if v.journal.is_empty() {
            p.say("section", &[], "Nothing has happened yet.");
        }
        // The latest place on top.
        for part in v.journal.iter().rev() {
            p.el("section", &[], |p| {
                p.say("h3", &[], &part.title);
                if !part.lines.is_empty() {
                    p.el("div", &["list"], |p| part.lines.iter().for_each(|line| p.say("div", &[], line)));
                }
            });
        }
        notices(p, "section", v);
    });
}

fn condition(m: &MemberView) -> &'static str {
    match m.condition {
        "away" => "Away",
        "unconscious" => "Unconscious",
        "dying" => "Dying",
        "down" => "Down",
        "dead" => "Dead",
        _ => "",
    }
}

fn member(p: &mut P, m: &MemberView) {
    let state = condition(m);
    let bad = !state.is_empty() || m.hits == 0;
    let class = if bad { "bad" } else if m.hits * 2 <= m.most_hits { "hurt" } else { "" };
    p.el("section", &[class], |p| {
        p.el("div", &["row"], |p| {
            p.say("h3", &[], &m.name);
            let hits = format!("Hits {} of {}", m.hits, m.most_hits);
            p.say("span", &["state"], if state.is_empty() { &hits } else { state });
        });
        p.el("div", &["bar"], |p| {
            let share = if m.most_hits > 0 { (100.0 * m.hits as f32 / m.most_hits as f32).min(100.0) } else { 0.0 };
            p.sized("div", &["fill"], Own::percent(share), |_| {});
        });
        let words = |all: &[&str], between: &str| all.iter().filter(|w| !w.is_empty()).copied().collect::<Vec<_>>().join(between);
        let career = CAREERS.get(m.career as usize).unwrap_or(&"").to_lowercase();
        let kind = words(&[RACES.get(m.race as usize).unwrap_or(&""), &career], " ");
        p.say("div", &[], &format!("{kind} · Level {} · Armour class {}", m.level, m.armour));
        let gear = words(&[&m.weapon, &m.wears], ", ");
        let gear = if gear.is_empty() { gear } else { format!(" · {gear}") };
        p.say("div", &[], &format!("{} experience{gear}", thousands(m.experience)));
    });
}

pub fn team(p: &mut P, v: &BuckViews) {
    p.el("div", &["buck", "team"], |p| {
        if !v.on || v.team.is_empty() {
            return p.say("div", &["sub"], "Begin or restore a game to see the team.");
        }
        p.say("div", &[], &format!("{} credits", thousands(v.credits)));
        v.team.iter().for_each(|m| member(p, m));
    });
}

/// `way` and `missed`: what the player asked to be told.
pub fn goals(p: &mut P, v: &BuckViews, way: bool, missed: bool) {
    let goal = |p: &mut P, g: &GoalView| {
        p.el("section", &[], |p| {
            p.say("h3", &[], g.title);
            p.say("div", &[], g.now);
            if way {
                p.say("div", &["on"], g.way);
            }
            if missed && !g.missed.is_empty() {
                p.say("div", &["on"], "Easily missed:");
                p.el("div", &["list"], |p| g.missed.iter().for_each(|m| p.say("div", &[], &format!("- {m}"))));
            }
        });
    };
    p.el("div", &["buck", "goals"], |p| {
        let Some(g) = v.goals.as_ref().filter(|_| v.on) else {
            return p.say("div", &[], "Begin or restore a game to see its goals.");
        };
        // The buttons stand first, so that what they show never moves them.
        if g.main.is_some() || !g.side.is_empty() {
            p.el("div", &["picks"], |p| {
                p.button(&[], Act::Do(Ask::Way), |p| p.text(if way { "Hide the way" } else { "Show the way" }));
                p.button(&[], Act::Do(Ask::Missed), |p| p.text(if missed { "Hide missed" } else { "Easily missed" }));
            });
        }
        match &g.main {
            Some(main) => goal(p, main),
            None => p.say("section", &[], "Earth is safe. The story is done."),
        }
        if !g.side.is_empty() {
            p.say("div", &[], "Also open:");
            g.side.iter().for_each(|g| goal(p, g));
        }
        if !g.places.is_empty() {
            p.el("section", &[], |p| {
                p.say("h3", &[], "Where the ship can go");
                for port in g.places.iter().filter(|port| port.land.len() > 1) {
                    p.say("div", &[], &format!("{}: {}", port.at, port.land.join(", ")));
                }
                let ports: Vec<&str> = g.places.iter().filter(|port| port.land.len() == 1).map(|port| port.at).collect();
                p.say("div", &[], &format!("Ports in the belt and beyond: {}", ports.join(", ")));
            });
        }
        p.say("div", &[], &format!("Story: {} of {} parts done", g.behind, g.of));
    });
}
