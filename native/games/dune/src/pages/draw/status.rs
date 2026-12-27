// SPDX-License-Identifier: GPL-3.0-only
//! The Status page: the warnings first, each of which takes the game's view to its place, then for each house on the
//! battlefield its credits, power, units and buildings, and the mission's spice quota. The player's house stands first;
//! its power is red when more is used than made, as the game then turns the radar off.

use super::look::{page, Sight, P};
use crate::pages::Ask;
use crate::status::HouseStatus;
use mdpages::ui::when;
use mdpages::Act;

pub const STYLE: &str = "
.d-page .warning { height: 1.7em; border-color: var(--bad); padding: 0 0.5em; margin-bottom: 0.25em; flex-direction: row; justify-content: space-between; align-items: center; }
.d-page .houses { display: grid; grid-template-columns: repeat(5, auto); justify-content: space-between; text-align: right; white-space: nowrap; margin-top: 0.35em; }
.d-page .houses .row { line-height: 2; }
.d-page .houses .name { text-align: left; }
.d-page .houses .credits { padding-right: 1em; }
.d-page .rule { grid-column: 1 / 6; height: 0.05em; background: var(--edge); }
";

const MOST: usize = 4;
const HEADS: [&str; 4] = ["Credits", "Power", "Units", "Buildings"];

/// How wide the table is, in letters: the headings, and the longest name and power in the capitals of the game.
fn width_of(houses: &[HouseStatus]) -> f32 {
    let name = houses.iter().map(|h| h.name.len()).max().unwrap_or(0);
    let power = houses.iter().map(|h| format!("{}{}", h.power_used, h.power_made).len()).max().unwrap_or(0);
    17.7 + (name + power) as f32 * 0.8
}

pub fn status(p: &mut P, s: &Sight) {
    let view = &s.views.status;
    let space = s.space(width_of(&view.houses));
    page(p, space.size, |p| {
        if !view.on || view.houses.is_empty() {
            return p.say("div", &[], "Shown on the battlefield.");
        }
        for w in s.views.warnings.iter().take(MOST) {
            let both = format!("{}. {}", w.text, w.help);
            // A letter is hardly wider than three quarters of its size. Where the help has no room it is left out.
            let fits = !w.help.is_empty() && both.chars().count() as f32 * 0.75 <= space.width - 5.0;
            p.button(&["warning"], Act::Do(Ask::Show { x: w.x, y: w.y }), |p| {
                p.say("span", &["bad"], if fits { &both } else { &w.text });
                p.say("span", &["lit"], "Show");
            });
        }
        if s.views.warnings.is_empty() {
            p.say("div", &["good"], "Nothing needs you now.");
        }
        p.el("div", &["houses"], |p| {
            p.el("div", &[], |_| {});
            HEADS.iter().for_each(|head| p.say("div", &["head"], head));
            for h in &view.houses {
                p.el("div", &["rule"], |_| {});
                p.say("div", &["row name", when(h.mine, "lit")], &h.name);
                p.say("div", &["row figure credits"], &h.credits.to_string());
                let short = h.power_used > h.power_made;
                p.say("div", &["row", if short { "bad" } else { "figure" }], &format!("{} / {}", h.power_used, h.power_made));
                p.say("div", &["row figure"], &h.units.to_string());
                p.say("div", &["row figure"], &h.buildings.to_string());
            }
            p.el("div", &["rule"], |_| {});
        });
        p.say("div", &["gap head"], "Power: used / made.");
        let quota = if view.quota > 0 {
            let mine = view.houses.iter().find(|h| h.mine).map_or(String::new(), |h| format!(" (you have {})", h.credits));
            format!("Spice quota: {} credits{mine}", view.quota)
        } else {
            "No spice quota on this mission.".into()
        };
        p.say("div", &[], &quota);
        if view.sandworms > 0 {
            p.say("div", &[], &format!("Sandworms: {}", view.sandworms));
        }
    });
}
