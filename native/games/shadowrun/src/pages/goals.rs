// SPDX-License-Identifier: GPL-3.0-only
//! Goals: the one in hand first, the other open ones by group, then those done. A hint is shown only when asked for.

use super::deck::button;
use super::{group_name, Ask, Sight, P};
use mdpages::signs::tick_in;
use mdpages::ui::when;
use mdpages::Act;
use shared::goals::{GoalView, Group};

/// How a goal came to be done, or that only the player can tick it.
fn label(g: &GoalView, current: bool) -> &'static str {
    match (g.done_how, current, g.manual) {
        (Some("player"), ..) => "Ticked",
        (Some(_), ..) => "Done",
        (None, true, true) => "Now · manual",
        (None, true, false) => "Now",
        (None, false, true) => "Manual",
        (None, false, false) => "",
    }
}

fn card<'a>(p: &mut P<'a>, s: Sight<'a>, g: &'a GoalView, current: bool) {
    let done = g.is_done();
    // With room to spare the open goals are always unfolded.
    let folds = s.low() || done;
    let open = !folds || s.pages.open.contains(g.id);
    p.el("div", &["goal", when(current, "current"), when(done, "done")], |p| {
        let row = |p: &mut P<'a>| {
            p.el("span", &["tick"], |p| {
                if done {
                    p.ornament(&["sign"], tick_in);
                }
            });
            p.say("span", &["name"], g.title);
            p.say("span", &["tag"], label(g, current));
            if folds {
                p.ornament(&["fold"], move |pen| pen.arrow(false));
            }
        };
        if folds {
            p.button(&["row"], Act::Do(Ask::Goal(g.id)), row);
        } else {
            p.el("div", &["row"], row);
        }
        if !open {
            return;
        }
        p.say("div", &["body"], g.body);
        if g.hint_shown {
            p.say("div", &["hint"], &format!("Hint: {}", g.hint));
        }
        p.el("div", &["acts"], |p| {
            button(p, &[when(g.hint_shown, "on")], Ask::Hint(g.id, !g.hint_shown), if g.hint_shown { "Hide hint" } else { "Hint" });
            if done {
                button(p, &[], Ask::Tick(g.id, false), "Not done");
                p.say("span", &["tag"], if g.done_how == Some("player") { "Ticked by you." } else { "Ticked from game flags." });
            } else {
                button(p, &[], Ask::Tick(g.id, true), "Mark done");
                if g.manual {
                    p.say("span", &["tag"], "Manual goal.");
                }
            }
        });
    });
}

pub fn goals<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let v = &s.v.goals;
    p.el("div", &["goals", when(s.narrow(), "skinny")], |p| {
        if !s.pages.goals_on {
            p.say("div", &[], "Goals are off. Turn them back on to follow the story checklist.");
            return p.el("div", &["acts"], |p| button(p, &[], Ask::Goals(true), "Turn goals on"));
        }
        p.el("div", &["head"], |p| {
            p.say("div", &["where"], &format!("{} open, {} done.", v.active, v.done));
            button(p, &[], Ask::Goals(false), "Goals: On");
            button(p, &[], Ask::ResetGoals, s.twice(Ask::ResetGoals, "Reset"));
        });
        p.el("div", &["list"], |p| {
            let current = v.current.as_ref().map(|g| g.id);
            match v.goals.iter().find(|g| Some(g.id) == current) {
                Some(g) => {
                    p.say("div", &["group"], "Current goal");
                    card(p, s, g, true);
                }
                None => p.say("div", &["tag"], "Every open goal is done."),
            }
            for group in Group::ALL {
                let mut all = v.goals.iter().filter(|g| g.group == group && !g.is_done() && Some(g.id) != current).peekable();
                if all.peek().is_some() {
                    p.say("div", &["group"], group_name(group));
                }
                all.for_each(|g| card(p, s, g, false));
            }
            if v.done > 0 {
                let open = s.pages.done.unwrap_or(!s.low());
                p.button(&["row folded"], Act::Do(Ask::Done(!open)), |p| p.text(&format!("Completed ({})", v.done)));
                if open {
                    v.goals.iter().filter(|g| g.is_done()).for_each(|g| card(p, s, g, false));
                }
            }
        });
    });
}
