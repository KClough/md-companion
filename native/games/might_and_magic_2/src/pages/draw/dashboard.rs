// SPDX-License-Identifier: GPL-3.0-only
//! The bar beside the game's picture on one wide screen: where the party is, the day, each member's hit points and
//! condition, the gold, and the least food any of them has. Nothing on it can be pressed.

use super::party::{ails, health};
use super::style::{Sight, P};
use mdpages::ui::when;

pub fn dashboard(p: &mut P, s: &Sight) {
    let party = &s.companion.party;
    p.el("div", &["mm2 list dash"], |p| {
        let Some(least) = party.iter().min_by_key(|m| m.food) else { return };
        p.say("div", &["title"], if s.map().title.is_empty() { "Might and Magic" } else { &s.map().title });
        p.say("div", &["dim"], &s.calendar().text);
        for m in party {
            p.el("div", &["member"], |p| {
                p.say("b", &[], &m.name);
                let ailing = if ails(&m.condition) { format!(" {}", m.condition) } else { String::new() };
                p.say("span", &["nums", health(m.hp, m.hp_max, &m.condition)], &format!("{}/{}{ailing}", m.hp, m.hp_max));
            });
        }
        p.say("div", &["nums"], &format!("Gold {}", party.iter().map(|m| m.gold).sum::<i64>()));
        let whose = if party.iter().all(|m| m.food == least.food) { "each".into() } else { format!("least ({})", least.name) };
        p.say("div", &["nums", when(least.food == 0, "down")], &format!("Food {} {whose}", least.food));
        if let Some(warning) = s.calendar().warnings.first() {
            p.say("div", &["warn"], warning);
        }
    });
}
