// SPDX-License-Identifier: GPL-3.0-only
//! The Quests page: the next goal with the two before it, and the jobs of the Hunters' Guild.

use super::look::{page, star, unknown, Sight, P};
use crate::pages::read::story::{Quest, State};
use crate::pages::read::{More, Views};
use mdpages::signs;
use mdpages::ui::thousands;

fn money(n: i32) -> String {
    if n > 0 { format!("{} meseta", thousands(n)) } else { "No reward".into() }
}

fn part(p: &mut P, title: &str, colour: &str, note: &str, rows: &[&Quest], row_colour: &str) {
    if rows.is_empty() {
        return;
    }
    p.el("div", &["line apart q-head", colour], |p| {
        p.say("span", &[], title);
        if !note.is_empty() {
            p.say("span", &[], note);
        }
    });
    for q in rows {
        p.el("div", &["q-job line apart", row_colour], |p| {
            p.say("span", &[], q.name);
            p.say("span", &["nowrap"], &money(q.reward));
        });
    }
}

fn jobs(p: &mut P, all: &[Quest]) {
    let of = |state: State| all.iter().filter(|q| q.state == state).collect::<Vec<_>>();
    for q in of(State::Taken) {
        p.el("div", &["box q-job q-now"], |p| {
            p.el("span", &["line apart"], |p| {
                p.say("span", &["t5 gold"], q.name);
                p.say("span", &["nowrap"], &money(q.reward));
            });
            p.say("span", &[], q.next);
        });
    }
    part(p, "Ask at the guild", "green", "in Aiedo", &of(State::Open), "");
    let later = of(State::Later);
    let mut opens: Vec<&str> = Vec::new();
    for q in &later {
        if !opens.contains(&q.next) {
            opens.push(q.next);
        }
    }
    for when in opens {
        let rows: Vec<&Quest> = later.iter().copied().filter(|q| q.next == when).collect();
        part(p, when, "", "", &rows, "dim");
    }
    part(p, "Finished", "green", "", &of(State::Paid), "dim");
    part(p, "No longer offered", "", "", &of(State::Gone), "dim");
}

/// Whether there is anything to show.
pub fn any(views: &Views) -> bool {
    views.more.as_ref().is_some_and(|m| !m.quests.is_empty() || m.journal.as_ref().is_some_and(|j| !j.is_empty()))
}

fn inside(p: &mut P, more: &More) {
    let journal = more.journal.as_deref().unwrap_or(&[]);
    p.el("div", &["quests"], |p| {
        if let Some(goal) = more.goal {
            p.el("div", &["box on q-goal"], |p| {
                star(p, &["t5"]);
                p.say("span", &["t5"], goal);
            });
        }
        if !more.before.is_empty() {
            p.el("div", &["q-done"], |p| {
                for goal in &more.before {
                    p.el("span", &["q-before dim"], |p| {
                        p.ornament(&["tick"], signs::tick_in);
                        p.say("span", &[], goal);
                    });
                }
            });
        }
        if journal.is_empty() {
            p.say("div", &["q-guild t5 gold"], "Hunters' Guild jobs");
            jobs(p, &more.quests);
        }
        for q in journal {
            p.el("div", &["box q-job"], |p| {
                p.say("span", &["t5", if q.status == "Finished" { "green" } else { "gold" }], q.name);
                p.say("span", &[], q.status);
            });
        }
    });
}

pub fn quests(p: &mut P, s: &Sight) {
    page(p, "p4-quests", s.narrow(), |p| {
        let Some(more) = &s.views.more else { return unknown(p) };
        p.el("div", &["scroll"], |p| {
            if any(s.views) {
                inside(p, more);
            }
        });
    });
}
