// SPDX-License-Identifier: GPL-3.0-only
//! The Roster page: each member with their figures, things and spells, and in a battle the board and every unit before them.

use super::map::{board, cursor_line, forecast_lines, key, summary, turn_line, unit_name};
use super::shop::fits;
use super::style::P;
use super::Sight;
use crate::tables::SHORT;
use crate::units::Member;

struct Person {
    name: String,
    what: String,
    hp: [i32; 2],
    mp: [i32; 2],
    figures: Vec<(&'static str, i32)>,
    foe: bool,
}

fn person(p: &mut P, who: &Person, more: impl FnOnce(&mut P)) {
    let points = |[now, most]: [i32; 2]| format!("{now}/{most}");
    p.el("div", &["card"], |p| {
        p.el("div", &["line"], |p| {
            p.say("b", &[if who.foe { "dear" } else { "" }], &who.name);
            p.say("span", &[], &who.what);
        });
        p.el("div", &["line"], |p| {
            p.say("span", &[if who.hp[0] * 4 <= who.hp[1] { "low" } else { "" }], &format!("HP {}", points(who.hp)));
            if who.mp[1] > 0 {
                p.say("span", &[], &format!("MP {}", points(who.mp)));
            }
        });
        p.el("div", &["five"], |p| {
            for (short, n) in &who.figures {
                p.el("div", &[], |p| {
                    p.say("div", &[], short);
                    p.say("div", &["num"], &n.to_string());
                });
            }
        });
        more(p);
    });
}

/// Two cards across where there is room for them.
fn cards(p: &mut P, s: Sight, all: impl FnOnce(&mut P)) {
    p.el("div", &["force", if s.room.units() >= 120.0 { "pair" } else { "" }], all);
}

/// Gear a member carries but does not wear, and what it would change.
fn unworn(s: Sight, m: &Member) -> Vec<String> {
    let mut all: Vec<i32> = Vec::new();
    for held in m.items.iter().filter(|h| !h.equipped) {
        if !all.contains(&held.item) {
            all.push(held.item);
        }
    }
    let words = |item: i32| {
        let item = s.tables.item(item)?;
        let fit = fits(item, std::slice::from_ref(m), s.tables).pop().filter(|f| !f.changes.is_empty())?;
        let changes: Vec<String> = fit.changes.iter().map(|c| format!("{} {} to {}", SHORT[c.stat], c.now, c.after)).collect();
        Some(format!("Not worn: {}, {}", item.name, changes.join(", ")))
    };
    all.into_iter().filter_map(words).collect()
}

fn member(p: &mut P, s: Sight, m: &Member) {
    let who = Person {
        name: m.name.clone(),
        what: format!("{} L{}", s.tables.class(m.class_id), m.level),
        hp: [m.hp, m.max_hp],
        mp: [m.mp, m.max_mp],
        figures: vec![("AT", m.attack), ("DF", m.defence), ("AG", m.agility), ("MV", m.r#move), ("EXP", m.exp)],
        foe: false,
    };
    person(p, &who, |p| {
        let held = m.items.iter().map(|h| format!("{}{}", s.tables.item_name(h.item), if h.equipped { " (E)" } else { "" }));
        let held = held.collect::<Vec<_>>().join(", ");
        p.say("div", &[], if held.is_empty() { "No items" } else { &held });
        unworn(s, m).iter().for_each(|words| p.say("div", &["up"], words));
        if !m.spells.is_empty() {
            let spells: Vec<String> = m.spells.iter().map(|k| format!("{} {}", s.tables.spell(k.spell), k.level)).collect();
            p.say("div", &[], &spells.join(", "));
        }
    });
}

/// Beside the game's picture on a device with one screen: the battle, or the purse, and everyone's health.
pub fn dashboard<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let v = s.v;
    p.el("div", &["sf1 strip"], |p| {
        if let Some(f) = &v.field {
            p.say("b", &[], &summary(f));
            board(p, f, [s.room.width * 0.95, s.room.height * 0.4], s.room.unit, false);
            p.say("div", &[], &cursor_line(s, f));
            forecast_lines(s, f).iter().for_each(|words| p.say("div", &[], words));
            if let Some(words) = turn_line(s, f, 4) {
                p.say("div", &[], &words);
            }
        } else {
            p.say("b", &[], v.goal.unwrap_or_default());
            p.say("div", &[], &format!("{} coins", v.gold));
        }
        p.el("div", &["names"], |p| {
            for m in &v.members {
                p.say("div", &[if m.hp * 4 <= m.max_hp { "low" } else { "" }], &format!("{} {}/{}", m.name, m.hp, m.max_hp));
            }
        });
    });
}

pub fn roster<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let v = s.v;
    p.el("div", &["sf1"], |p| {
        if let Some(goal) = v.goal {
            p.say("b", &[], goal);
        }
        if let Some(f) = &v.field {
            if let Some(objective) = f.objective {
                p.say("b", &[], objective);
            }
            p.say("b", &[], &summary(f));
            board(p, f, [s.room.width * 0.95, s.room.height * 0.54], s.room.unit, false);
            forecast_lines(s, f).iter().for_each(|words| p.say("div", &[], words));
            key(p, s, f);
            if let Some(words) = turn_line(s, f, usize::MAX) {
                p.say("div", &[], &words);
            }
            p.say("div", &[], "Nearest first, counting squares across and down. Terrain ignored.");
            let mut near: Vec<_> = f.units.iter().map(|u| ((f.x - u.x).abs() + (f.y - u.y).abs(), u)).collect();
            near.sort_by_key(|(far, _)| *far);
            cards(p, s, |p| {
                for (far, u) in near {
                    let away = if far > 0 { format!("{far} away") } else { "on cursor".into() };
                    let who = Person {
                        name: unit_name(s, u),
                        what: format!("({}, {}) {away}", u.x, u.y),
                        hp: [u.hp, u.max_hp],
                        mp: [u.mp, u.max_mp],
                        figures: vec![("AT", u.attack), ("DF", u.defence), ("AG", u.agility), ("MV", u.r#move)],
                        foe: u.enemy,
                    };
                    person(p, &who, |_| {});
                }
            });
        }
        p.say("div", &[], &format!("{} in the Force, {} coins", v.members.len(), v.gold));
        cards(p, s, |p| v.members.iter().for_each(|m| member(p, s, m)));
    });
}
