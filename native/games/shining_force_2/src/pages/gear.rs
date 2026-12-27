// SPDX-License-Identifier: GPL-3.0-only
//! What items, spells and equipping do, in words and figures. The Force and Items pages share it.

use super::style::{arrow, span, Sight, P};
use crate::decode::Member;
use crate::romdata::{item_info, spell_info, ItemInfo, SpellInfo};

const FIGURES: [&str; 4] = ["ATT", "DEF", "AGI", "MOV"];

fn signed(n: i32) -> String {
    if n > 0 { format!("+{n}") } else { n.to_string() }
}

/// A spell's effect in a few words; none for one whose effect is not in figures.
pub fn spell_words(s: &SpellInfo) -> String {
    let power = match s.kind {
        "attack" => Some(format!("Power {}", s.power)),
        "heal" if s.power == 255 => Some("Heals all".into()),
        "heal" if s.power > 0 => Some(format!("Heals {}", s.power)),
        _ => None,
    };
    let reach = (s.reach[1] > 1).then(|| format!("range {}", span(s.reach)));
    let area = (s.radius > 0).then(|| format!("area {}", s.radius));
    let words = [power, reach, area].into_iter().flatten().collect::<Vec<_>>().join(", ");
    let mut letters = words.chars();
    letters.next().map_or(String::new(), |c| c.to_uppercase().chain(letters).collect())
}

/// What an item adds while equipped, and what using it does.
pub fn item_words(s: &Sight, i: &ItemInfo) -> Vec<String> {
    let mut out: Vec<String> = FIGURES.iter().zip(i.adds()).filter(|(_, n)| *n != 0).map(|(name, n)| format!("{name} {}", signed(n))).collect();
    if i.kind == "weapon" && i.reach[1] > 1 {
        out.push(format!("Range {}", span(i.reach)));
    }
    out.extend(i.also.iter().cloned());
    if let Some(r#use) = i.r#use {
        let spell = spell_info(s.rom(), r#use.spell, r#use.level);
        let words = spell.as_ref().map_or(String::new(), spell_words);
        out.push(if spell.is_some_and(|s| s.kind == "heal" && s.power > 0) {
            words
        } else if words.is_empty() {
            format!("Use: {}", s.c.names.spell(r#use.spell))
        } else {
            format!("Use: {} ({})", s.c.names.spell(r#use.spell), words.to_lowercase())
        });
    }
    if i.cursed {
        out.push("Cursed".into());
    }
    out
}

/// A figure that equipping something changes, as it is and as it would be.
pub struct Change {
    pub name: &'static str,
    pub now: i32,
    pub after: i32,
}

/// What a member wears of a kind.
fn worn(s: &Sight, m: &Member, kind: &str) -> Option<(i32, ItemInfo)> {
    let all = m.items.iter().filter(|i| i.equipped);
    all.filter_map(|i| Some((i.index, item_info(s.rom(), i.index)?))).find(|(_, i)| i.kind == kind)
}

/// What an item would change for a member against what they wear of its kind; none when their class may not wear it.
pub fn changes(s: &Sight, m: &Member, item: i32) -> Option<(bool, Vec<Change>)> {
    let new = item_info(s.rom(), item).filter(|i| i.kind != "item" && i.worn_by(m.class))?;
    let old = worn(s, m, new.kind);
    let has = old.as_ref().is_some_and(|o| o.0 == item);
    let was = old.map_or([0; 4], |o| o.1.adds());
    let now = [m.attack, m.defence, m.agility, m.r#move];
    let change = |i: usize| Change { name: FIGURES[i], now: now[i], after: now[i] + new.adds()[i] - was[i] };
    Some((has, (0..4).map(change).filter(|c| c.now != c.after).collect()))
}

/// "ATT 14 > 20", green for more and red for less.
pub fn before_after(p: &mut P, c: &Change) {
    let tone = if c.after > c.now { "good" } else { "bad" };
    p.el("div", &["fig"], |p| {
        p.say("span", &[], c.name);
        p.say("span", &[], &c.now.to_string());
        arrow(p, tone);
        p.say("b", &[tone], &c.after.to_string());
    });
}
