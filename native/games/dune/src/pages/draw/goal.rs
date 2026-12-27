// SPDX-License-Identifier: GPL-3.0-only
//! The Goal page: what the mission asks for and how far it is, and, at the press of a button, what the enemy has.

use super::look::{page, Sight, P};
use crate::mission::{ComingUnits, GoalView, Named};
use crate::pages::Ask;
use mdpages::ui::{when, Own};
use mdpages::Act;

pub const STYLE: &str = "
.d-page .bar { height: 0.45em; margin-bottom: 0.35em; background: var(--band); }
.d-page .bar i { display: block; height: 100%; background: var(--figure); }
.d-page .wide { height: 1.8em; margin: 0.35em 0 0.2em; }
";

/// Units that are several men each: their names are no plurals.
const SQUADS: [&str; 2] = ["Infantry", "Troopers"];

/// "10 Tanks", "1 Launcher", "2 squads of Troopers".
fn count_of(n: &Named) -> String {
    let squad = SQUADS.contains(&&n.name[..]);
    let one = if squad { "squad" } else { &n.name };
    let name = match one.strip_suffix('y') {
        _ if n.count == 1 || one.ends_with('s') => one.to_string(),
        Some(stem) => format!("{stem}ies"),
        None => format!("{one}s"),
    };
    if squad { format!("{} {name} of {}", n.count, n.name) } else { format!("{} {name}", n.count) }
}

fn list_of<'a>(all: impl IntoIterator<Item = &'a Named>) -> String {
    all.into_iter().map(count_of).collect::<Vec<_>>().join(", ")
}

fn goal_words(g: &GoalView) -> String {
    match (g.quota, g.left) {
        (1.., None) => format!("Bring your credits to {} by harvesting spice.", g.quota),
        (1.., _) => format!("Bring your credits to {}, or bring down every enemy building.", g.quota),
        _ => "Bring down every enemy building.".into(),
    }
}

/// A sentence for each house, for what it builds in, and for what is on its way.
fn enemy_words(g: &GoalView) -> Vec<String> {
    let mut out = Vec::new();
    for e in &g.enemies {
        if !e.units.is_empty() || !e.turrets.is_empty() {
            out.push(format!("{}: {}.", e.name, list_of(e.units.iter().chain(&e.turrets))));
        }
        if !e.factories.is_empty() {
            out.push(format!("More come from {} until you bring them down.", list_of(&e.factories)));
        }
    }
    let comes = |c: &&ComingUnits| format!("{} in {} min", list_of(&c.units), ((c.seconds + 30) / 60).max(1));
    // The next two of each: the rest is far off.
    let next = |mine: bool| g.coming.iter().filter(|c| c.mine == mine).take(2).collect::<Vec<_>>();
    let words = |all: &[&ComingUnits]| all.iter().map(comes).collect::<Vec<_>>().join("; ");
    let (theirs, yours) = (next(false), next(true));
    if !theirs.is_empty() {
        let again = if theirs.iter().any(|c| c.again) { " And again after that." } else { "" };
        out.push(format!("On the way: {}.{again}", words(&theirs)));
    }
    if !yours.is_empty() {
        out.push(format!("Help for you: {}.", words(&yours)));
    }
    out
}

fn row(p: &mut P, label: &str, value: &str) {
    p.el("div", &["apart"], |p| {
        p.say("span", &[], label);
        p.say("span", &["figure"], value);
    });
}

pub fn goal(p: &mut P, s: &Sight) {
    let g = &s.views.goal;
    let enemy = s.pages.enemy;
    page(p, "", |p| {
        if !g.on {
            return p.say("div", &[], "Shown on the battlefield.");
        }
        p.say("div", &["head"], &format!("Mission {}: {}", g.mission, goal_words(g)));
        p.el("div", &["gap"], |_| {});
        if g.quota > 0 {
            let quota = g.quota as u32;
            row(p, "Credits", &format!("{} of {quota}", g.credits.min(quota)));
            p.el("div", &["bar"], |p| {
                let share = (g.credits as f32 / quota as f32).min(1.0);
                p.sized("i", &[], Own::percent(share * 100.0), |_| {});
            });
            let silos = quota.saturating_sub(g.room).div_ceil(1000);
            if g.room > 0 && silos > 0 {
                let what = if silos == 1 { "a Spice Silo".into() } else { format!("{silos} Spice Silos") };
                p.say("div", &["bad"], &format!("You can store {}. Build {what} or the rest is lost.", g.room));
            }
        }
        if let Some(left) = g.left {
            row(p, "Enemy buildings left", &left.to_string());
        }
        // The enemy's list needs the room these two take.
        if !enemy {
            if g.left.is_some() {
                p.say("div", &[], "Turrets, walls and units need not fall. A building you capture counts too.");
            }
            p.say("div", &[], "You lose when your last building falls.");
        }
        let words = if enemy { "Hide what the enemy brings" } else { "Show what the enemy brings" };
        p.button(&["wide", when(enemy, "on")], Act::Do(Ask::Enemy), |p| p.text(words));
        if enemy {
            enemy_words(g).iter().for_each(|line| p.say("div", &[], line));
        }
    });
}
