// SPDX-License-Identifier: GPL-3.0-only
//! A checklist of a game's story. The game's own flags open each goal and complete it; the player can tick and untick goals,
//! and ask for a hint. The game defines its flags, of type `M`, and says which are set.

use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

pub enum When<M: 'static> {
    Is(M),
    /// Another goal is done.
    Done(&'static str),
    All(&'static [When<M>]),
    Any(&'static [When<M>]),
}

impl<M> When<M> {
    fn holds(&self, is: &dyn Fn(&M) -> bool, done: &BTreeMap<&str, &str>) -> bool {
        match self {
            When::Is(mark) => is(mark),
            When::Done(id) => done.contains_key(id),
            When::All(all) => all.iter().all(|w| w.holds(is, done)),
            When::Any(any) => any.iter().any(|w| w.holds(is, done)),
        }
    }
}

/// The groups in the order in which their goals come first.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Group {
    Start,
    Main,
    Side,
}

impl Group {
    pub const ALL: [Group; 3] = [Group::Start, Group::Main, Group::Side];
}

impl say::Say for Group {
    fn say(&self, at: &str, out: &mut String) {
        ["start", "main", "side"][*self as usize].say(at, out);
    }
}

pub struct Goal<M: 'static> {
    pub id: &'static str,
    pub group: Group,
    pub title: &'static str,
    pub body: &'static str,
    pub hint: &'static str,
    pub unlock: When<M>,
    /// None where the game has no lasting flag: only the player can tick it.
    pub complete: Option<When<M>>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct GoalView {
    pub id: &'static str,
    pub group: Group,
    /// "active" or "done".
    pub state: &'static str,
    pub title: &'static str,
    pub body: &'static str,
    pub hint: &'static str,
    pub hint_shown: bool,
    /// Who ticked it: "game" or "player".
    pub done_how: Option<&'static str>,
    pub manual: bool,
}
say::fields!(GoalView { id, group, state, title, body, hint, hint_shown, done_how, manual });

impl GoalView {
    pub fn is_done(&self) -> bool {
        self.done_how.is_some()
    }
}

/// What the player ticked, by the goals' ids: kept between plays.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Ticks {
    done: Vec<String>,
    undone: Vec<String>,
    hints: Vec<String>,
}

fn put(list: &mut Vec<String>, id: &str, on: bool) {
    let has = list.iter().position(|i| i == id);
    match (has, on) {
        (None, true) => list.push(id.into()),
        (Some(at), false) => drop(list.remove(at)),
        _ => {}
    }
}

impl Ticks {
    /// Reads the record `record` makes; what is damaged is left out.
    pub fn read(record: &Value) -> Ticks {
        let list = |name: &str| {
            let mut ids = Vec::new();
            for id in record[name].as_array().into_iter().flatten().filter_map(Value::as_str).filter(|id| !id.is_empty()) {
                put(&mut ids, id, true);
            }
            ids
        };
        Ticks { done: list("done"), undone: list("undone"), hints: list("hints") }
    }

    pub fn record(&self) -> Value {
        json!({ "done": self.done, "undone": self.undone, "hints": self.hints })
    }

    pub fn mark(&mut self, id: &str, done: bool) {
        put(&mut self.done, id, done);
        put(&mut self.undone, id, !done);
    }

    pub fn hint(&mut self, id: &str, shown: bool) {
        put(&mut self.hints, id, shown);
    }

    pub fn shows_hint(&self, id: &str) -> bool {
        self.hints.iter().any(|i| i == id)
    }
}

/// The goals that are open or done now.
pub fn goals<M>(all: &'static [Goal<M>], is: impl Fn(&M) -> bool, ticks: &Ticks) -> Vec<GoalView> {
    let ticked = |list: &[String], id: &str| list.iter().any(|i| i == id);
    let mut open = BTreeSet::new();
    let mut done = BTreeMap::new();
    // One goal can open the next, also one that stands before it in the list.
    loop {
        let before = (open.len(), done.len());
        for g in all {
            if !open.contains(g.id) && g.unlock.holds(&is, &done) {
                open.insert(g.id);
            }
            if !open.contains(g.id) || done.contains_key(g.id) {
                continue;
            }
            if g.complete.as_ref().is_some_and(|w| w.holds(&is, &done)) && !ticked(&ticks.undone, g.id) {
                done.insert(g.id, "game");
            } else if ticked(&ticks.done, g.id) {
                done.insert(g.id, "player");
            }
        }
        if before == (open.len(), done.len()) {
            break;
        }
    }
    let view = |g: &Goal<M>| GoalView {
        id: g.id,
        group: g.group,
        state: if done.contains_key(g.id) { "done" } else { "active" },
        title: g.title,
        body: g.body,
        hint: g.hint,
        hint_shown: ticks.shows_hint(g.id),
        done_how: done.get(g.id).copied(),
        manual: g.complete.is_none(),
    };
    all.iter().filter(|g| open.contains(g.id)).map(view).collect()
}

/// The current goal: the first open one, by group.
pub fn current(goals: &[GoalView]) -> Option<&GoalView> {
    Group::ALL.into_iter().find_map(|group| goals.iter().find(|g| g.group == group && !g.is_done()))
}

/// Asserts that the ids and texts of a game's list are complete, and that every `Done` names one of its goals. For the games'
/// tests.
pub fn check<M>(all: &[Goal<M>]) {
    fn walk<M>(w: &When<M>, ids: &BTreeSet<&str>) {
        match w {
            When::Is(_) => {}
            When::Done(id) => assert!(ids.contains(id), "no goal {id}"),
            When::All(list) | When::Any(list) => {
                assert!(!list.is_empty());
                list.iter().for_each(|w| walk(w, ids));
            }
        }
    }
    let ids: BTreeSet<&str> = all.iter().map(|g| g.id).collect();
    assert_eq!(ids.len(), all.len());
    for g in all {
        assert!([g.id, g.title, g.body, g.hint].iter().all(|text| !text.trim().is_empty()), "{}", g.id);
        walk(&g.unlock, &ids);
        g.complete.iter().for_each(|w| walk(w, &ids));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    static ALL: &[Goal<u8>] = &[
        goal("b", When::Done("a"), None),
        goal("a", When::Is(1), Some(When::Any(&[When::Is(2), When::All(&[When::Is(3), When::Is(4)])]))),
    ];

    const fn goal(id: &'static str, unlock: When<u8>, complete: Option<When<u8>>) -> Goal<u8> {
        Goal { id, group: Group::Main, title: "t", body: "b", hint: "h", unlock, complete }
    }

    fn states(marks: &[u8], ticks: &Ticks) -> String {
        goals(ALL, |m| marks.contains(m), ticks).iter().map(|g| format!("{} {} ", g.id, g.done_how.unwrap_or("open"))).collect()
    }

    #[test]
    fn goals_open_one_another() {
        check(ALL);
        let mut ticks = Ticks::default();
        assert_eq!([states(&[], &ticks), states(&[1, 3], &ticks), states(&[1, 3, 4], &ticks)], ["", "a open ", "b open a game "]);
        ticks.mark("b", true);
        assert_eq!(states(&[1, 2], &ticks), "b player a game ");
        // The player says that it is not done after all.
        ticks.mark("a", false);
        assert_eq!(states(&[1, 2], &ticks), "a open ");
        assert_eq!(Ticks::read(&ticks.record()), ticks);
        assert_eq!(Ticks::read(&json!({ "done": [1, "", "x", "x"] })).done, ["x"]);
    }
}
